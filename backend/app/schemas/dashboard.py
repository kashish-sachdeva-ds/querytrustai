from typing import List, Optional
from datetime import datetime
from pydantic import BaseModel


class MetricItem(BaseModel):
    name: str
    value: int
    percentage: Optional[float] = None


class RecentEventItem(BaseModel):
    id: int
    device_id: int
    asset_tag: str
    event_type: str
    severity: str
    status: str
    opened_at: datetime


class ExternalTableSummary(BaseModel):
    table_name: str
    row_count: int
    column_count: int


class ExternalSourceSummary(BaseModel):
    source_id: Optional[str] = None
    source_name: str
    database_name: str
    host: str
    table_count: int
    column_count: int
    total_rows: int
    tables: List[ExternalTableSummary] = []
    error_message: Optional[str] = None


class DashboardSummaryResponse(BaseModel):
    total_devices: int
    active_devices: int
    expiring_warranties_30d: int
    open_service_events: int
    total_sites: int
    devices_by_type: List[MetricItem]
    devices_by_status: List[MetricItem]
    events_by_severity: List[MetricItem]
    recent_service_events: List[RecentEventItem]
    warranties_by_bucket: List[MetricItem] = []
    top_sites_by_expiring_warranties: List[MetricItem] = []
    reference_date: str = "2026-10-14"
    mode: str = "fleet"
    external_summary: Optional[ExternalSourceSummary] = None
