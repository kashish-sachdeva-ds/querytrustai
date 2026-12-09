from datetime import date, timedelta
import logging
import re
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session
from sqlalchemy import func, text

from app.database import get_db
from app.models import Device, Site, ServiceEvent, User
from app.models.data_source import DataSource
from app.core.auth import get_current_user, is_demo_workspace
from app.core.cache import ttl_cache
from app.services.data_source_service import (
    DataSourceConnectionManager,
    decrypt_secret,
    sanitize_db_error,
)
from app.schemas.dashboard import (
    DashboardSummaryResponse,
    ExternalSourceSummary,
    ExternalTableSummary,
    MetricItem,
    RecentEventItem,
)

logger = logging.getLogger("querytrust.api.dashboard")
router = APIRouter(prefix="/dashboard", tags=["Dashboard"])

REFERENCE_DATE = date(2026, 10, 14)
SAFE_PG_IDENT = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")
FLEET_CORE_TABLES = {"devices", "sites", "service_events"}


def _build_external_summary(active_ds: DataSource) -> ExternalSourceSummary:
    """Query live row counts from an active non-fleet PostgreSQL data source in read-only mode."""
    schema_cache = active_ds.schema_cache or {}
    raw_tables = schema_cache.get("tables", []) if isinstance(schema_cache, dict) else []
    table_count = int(schema_cache.get("table_count", len(raw_tables))) if isinstance(schema_cache, dict) else len(raw_tables)
    column_count = int(schema_cache.get("column_count", 0)) if isinstance(schema_cache, dict) else 0

    col_counts_by_table: dict[str, int] = {}
    ordered_tables: list[str] = []
    for entry in raw_tables[:30]:
        if isinstance(entry, dict) and entry.get("table_name"):
            tname = str(entry["table_name"])
            if SAFE_PG_IDENT.match(tname):
                ordered_tables.append(tname)
                col_counts_by_table[tname] = len(entry.get("columns", []) or [])

    if not ordered_tables and isinstance(schema_cache, dict):
        for tname in (schema_cache.get("table_names", []) or [])[:30]:
            if isinstance(tname, str) and SAFE_PG_IDENT.match(tname):
                ordered_tables.append(tname)
                col_counts_by_table.setdefault(tname, 0)

    table_summaries: list[ExternalTableSummary] = []
    total_rows = 0
    error_message = None

    if ordered_tables:
        try:
            plain_pw = decrypt_secret(active_ds.encrypted_password)
            engine = DataSourceConnectionManager.get_engine(
                host=active_ds.host,
                port=active_ds.port,
                database_name=active_ds.database_name,
                username=active_ds.username,
                password=plain_pw,
                ssl_mode=active_ds.ssl_mode,
            )
            with engine.connect() as conn:
                with conn.begin():
                    conn.execute(text("SET TRANSACTION READ ONLY;"))
                    conn.execute(text("SET LOCAL statement_timeout = '3000';"))
                    for tname in ordered_tables:
                        cnt = conn.execute(text(f'SELECT COUNT(*) FROM "{tname}"')).scalar() or 0
                        cnt_int = int(cnt)
                        total_rows += cnt_int
                        table_summaries.append(
                            ExternalTableSummary(
                                table_name=tname,
                                row_count=cnt_int,
                                column_count=col_counts_by_table.get(tname, 0),
                            )
                        )
        except Exception as exc:
            sanitized = sanitize_db_error(exc)
            logger.warning("Failed to count rows for external source %s: %s", active_ds.id, sanitized)
            error_message = sanitized
            table_summaries = [
                ExternalTableSummary(
                    table_name=tname,
                    row_count=0,
                    column_count=col_counts_by_table.get(tname, 0),
                )
                for tname in ordered_tables
            ]

    return ExternalSourceSummary(
        source_id=str(active_ds.id),
        source_name=active_ds.name,
        database_name=active_ds.database_name,
        host=active_ds.host,
        table_count=table_count or len(table_summaries),
        column_count=column_count or sum(t.column_count for t in table_summaries),
        total_rows=total_rows,
        tables=table_summaries,
        error_message=error_message,
    )


@router.get("/summary", response_model=DashboardSummaryResponse)
def get_dashboard_summary(
    refresh: bool = Query(False, description="Bypass cache and force recalculation"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Return live database-derived KPI metrics, distributions, and recent incidents.

    Requires authenticated user (any role: Viewer, Analyst, Admin).
    """
    workspace = current_user.workspace_name or "Default Workspace"
    cache_key = f"dashboard_summary:{workspace}"
    if not refresh:
        cached_val = ttl_cache.get(cache_key)
        if cached_val is not None:
            return cached_val

    active_ds = (
        db.query(DataSource)
        .filter(
            DataSource.workspace_name == workspace,
            DataSource.is_active == True,
        )
        .first()
    )

    # Enforce workspace data isolation: new company workspaces start empty until a database is connected or sample data is loaded
    if not active_ds and not is_demo_workspace(current_user):
        return DashboardSummaryResponse(
            total_devices=0,
            total_sites=0,
            active_devices=0,
            expiring_warranties_30d=0,
            open_service_events=0,
            devices_by_type=[],
            devices_by_status=[],
            events_by_severity=[],
            recent_service_events=[],
            warranties_by_bucket=[],
            top_sites_by_expiring_warranties=[],
            mode="unconfigured",
        )

    # When an external non-fleet database is active, return live introspected table & row metrics
    if active_ds:
        schema_names = set((active_ds.schema_cache or {}).get("table_names", []) or [])
        if not FLEET_CORE_TABLES.issubset(schema_names):
            ext_summary = _build_external_summary(active_ds)
            ext_res = DashboardSummaryResponse(
                total_devices=0,
                active_devices=0,
                expiring_warranties_30d=0,
                open_service_events=0,
                total_sites=0,
                devices_by_type=[],
                devices_by_status=[],
                events_by_severity=[],
                recent_service_events=[],
                warranties_by_bucket=[],
                top_sites_by_expiring_warranties=[],
                reference_date=REFERENCE_DATE.isoformat(),
                mode="external",
                external_summary=ext_summary,
            )
            ttl_cache.set(cache_key, ext_res, ttl=15 if ext_summary.error_message else 60)
            return ext_res

    # 1. Total devices
    total_devices = db.query(func.count(Device.id)).scalar() or 0

    # 2. Active devices: lower(trim(status)) = 'active'
    active_devices = (
        db.query(func.count(Device.id))
        .filter(func.lower(func.trim(Device.status)) == "active")
        .scalar()
        or 0
    )

    # 3. Warranties expiring in next 30 days
    expiry_end = REFERENCE_DATE + timedelta(days=30)
    expiring_warranties_30d = (
        db.query(func.count(Device.id))
        .filter(
            Device.warranty_expiry >= REFERENCE_DATE,
            Device.warranty_expiry < expiry_end,
        )
        .scalar()
        or 0
    )

    # 4. Open service events (status not in resolved, closed, cancelled)
    open_service_events = (
        db.query(func.count(ServiceEvent.id))
        .filter(
            func.lower(func.trim(ServiceEvent.status)).notin_(
                ["resolved", "closed", "cancelled"]
            )
        )
        .scalar()
        or 0
    )

    # 5. Total sites
    total_sites = db.query(func.count(Site.id)).scalar() or 0

    # 6. Devices by type. The source dataset deliberately includes casing and
    # whitespace variants; the overview is an operational aggregate, so it
    # presents the approved category vocabulary while Data health retains the
    # finding that identifies the source-quality issue.
    type_rows = (
        db.query(func.lower(func.trim(Device.device_type)).label("dtype"), func.count(Device.id))
        .group_by("dtype")
        .order_by(func.count(Device.id).desc())
        .all()
    )
    approved_type_names = {
        "switch": "Switch",
        "router": "Router",
        "access point": "Access Point",
        "gateway": "Gateway",
        "firewall": "Firewall",
    }
    normalized_type_counts: dict[str, int] = {}
    for raw_type, count in type_rows:
        normalized_key = re.sub(r"\s+", " ", (raw_type or "").strip().lower())
        display_name = approved_type_names.get(normalized_key, normalized_key.title() or "Unknown")
        normalized_type_counts[display_name] = normalized_type_counts.get(display_name, 0) + count

    devices_by_type = [
        MetricItem(
            name=name,
            value=count,
            percentage=round((count / total_devices * 100), 1) if total_devices > 0 else 0,
        )
        for name, count in sorted(normalized_type_counts.items(), key=lambda item: item[1], reverse=True)
    ]

    # 7. Devices by status
    status_rows = (
        db.query(func.lower(func.trim(Device.status)).label("dstatus"), func.count(Device.id))
        .group_by("dstatus")
        .order_by(func.count(Device.id).desc())
        .all()
    )
    devices_by_status = [
        MetricItem(
            name=row[0].title(),
            value=row[1],
            percentage=round((row[1] / total_devices * 100), 1) if total_devices > 0 else 0,
        )
        for row in status_rows
    ]

    # 8. Service events by severity
    total_events = db.query(func.count(ServiceEvent.id)).scalar() or 0
    sev_rows = (
        db.query(ServiceEvent.severity, func.count(ServiceEvent.id))
        .group_by(ServiceEvent.severity)
        .order_by(func.count(ServiceEvent.id).desc())
        .all()
    )
    events_by_severity = [
        MetricItem(
            name=row[0].title(),
            value=row[1],
            percentage=round((row[1] / total_events * 100), 1) if total_events > 0 else 0,
        )
        for row in sev_rows
    ]

    # 9. Recent service events
    recent_events_raw = (
        db.query(ServiceEvent, Device.asset_tag)
        .join(Device, ServiceEvent.device_id == Device.id)
        .order_by(ServiceEvent.opened_at.desc())
        .limit(5)
        .all()
    )
    recent_service_events = [
        RecentEventItem(
            id=event.id,
            device_id=event.device_id,
            asset_tag=asset_tag,
            event_type=event.event_type,
            severity=event.severity,
            status=event.status,
            opened_at=event.opened_at,
        )
        for event, asset_tag in recent_events_raw
    ]

    # 10. Warranty expiry buckets
    d30 = REFERENCE_DATE + timedelta(days=30)
    d90 = REFERENCE_DATE + timedelta(days=90)
    d180 = REFERENCE_DATE + timedelta(days=180)

    count_expired = db.query(func.count(Device.id)).filter(Device.warranty_expiry < REFERENCE_DATE).scalar() or 0
    count_30d = expiring_warranties_30d
    count_90d = db.query(func.count(Device.id)).filter(Device.warranty_expiry >= d30, Device.warranty_expiry < d90).scalar() or 0
    count_180d = db.query(func.count(Device.id)).filter(Device.warranty_expiry >= d90, Device.warranty_expiry < d180).scalar() or 0
    count_beyond = db.query(func.count(Device.id)).filter(Device.warranty_expiry >= d180).scalar() or 0
    count_null = db.query(func.count(Device.id)).filter(Device.warranty_expiry.is_(None)).scalar() or 0

    warranties_by_bucket = [
        MetricItem(name="Already Expired", value=count_expired),
        MetricItem(name="0 - 30 Days", value=count_30d),
        MetricItem(name="31 - 90 Days", value=count_90d),
        MetricItem(name="91 - 180 Days", value=count_180d),
        MetricItem(name="> 180 Days", value=count_beyond),
        MetricItem(name="Missing Date", value=count_null),
    ]

    # 11. Top sites with upcoming warranty expirations (next 30d)
    top_sites_raw = (
        db.query(Site.site_name, func.count(Device.id).label("site_cnt"))
        .join(Device, Device.site_id == Site.id)
        .filter(Device.warranty_expiry >= REFERENCE_DATE, Device.warranty_expiry < expiry_end)
        .group_by(Site.site_name)
        .order_by(func.count(Device.id).desc())
        .limit(5)
        .all()
    )
    top_sites_by_expiring_warranties = [
        MetricItem(name=row[0], value=row[1])
        for row in top_sites_raw
    ]

    res = DashboardSummaryResponse(
        total_devices=total_devices,
        active_devices=active_devices,
        expiring_warranties_30d=expiring_warranties_30d,
        open_service_events=open_service_events,
        total_sites=total_sites,
        devices_by_type=devices_by_type,
        devices_by_status=devices_by_status,
        events_by_severity=events_by_severity,
        recent_service_events=recent_service_events,
        warranties_by_bucket=warranties_by_bucket,
        top_sites_by_expiring_warranties=top_sites_by_expiring_warranties,
        reference_date="2026-10-14",
    )
    ttl_cache.set(cache_key, res, ttl=60)
    return res
