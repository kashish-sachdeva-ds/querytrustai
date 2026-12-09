from app.core.cache import ttl_cache
from app.models.data_source import DataSource
from app.services.data_source_service import DataSourceConnectionManager, encrypt_secret


def test_dashboard_summary_requires_authentication(client):
    """Unauthenticated calls to /api/v1/dashboard/summary must be rejected with 401."""
    response = client.get("/api/v1/dashboard/summary")
    assert response.status_code == 401
    assert "detail" in response.json()


def test_dashboard_summary_returns_live_counts(client, viewer_headers):
    """Authenticated calls to /api/v1/dashboard/summary return live database metrics."""
    response = client.get("/api/v1/dashboard/summary", headers=viewer_headers)
    assert response.status_code == 200
    data = response.json()

    # Invariants from seed data
    assert data["total_devices"] == 5000
    assert data["total_sites"] == 50
    assert data["active_devices"] > 0
    assert data["active_devices"] <= data["total_devices"]
    assert data["expiring_warranties_30d"] > 0
    assert data["open_service_events"] > 0

    # Categorical breakdown lists
    assert {item["name"] for item in data["devices_by_type"]} == {
        "Switch",
        "Router",
        "Access Point",
        "Gateway",
        "Firewall",
    }
    assert len(data["devices_by_status"]) > 0
    assert len(data["events_by_severity"]) > 0
    assert len(data["recent_service_events"]) <= 5
    assert len(data["recent_service_events"]) > 0

    # Expanded metrics for Milestone 2
    assert len(data["warranties_by_bucket"]) > 0
    assert len(data["top_sites_by_expiring_warranties"]) > 0

    # Verify recent event shape
    first_event = data["recent_service_events"][0]
    assert "id" in first_event
    assert "asset_tag" in first_event
    assert "severity" in first_event
    assert "status" in first_event


def test_dashboard_summary_switches_for_external_non_fleet_source(client, admin_headers, db_session, monkeypatch):
    """When an external non-fleet database is active, /dashboard/summary reports its live table & row counts."""

    class _FakeScalarResult:
        def __init__(self, value):
            self._value = value

        def scalar(self):
            return self._value

    class _FakeTx:
        def __enter__(self):
            return self

        def __exit__(self, exc_type, exc_val, exc_tb):
            return False

    class _FakeConn:
        def __init__(self):
            self.executed_sql = []

        def __enter__(self):
            return self

        def __exit__(self, exc_type, exc_val, exc_tb):
            return False

        def begin(self):
            return _FakeTx()

        def execute(self, stmt):
            sql = str(stmt)
            self.executed_sql.append(sql)
            if 'SELECT COUNT(*) FROM "invoices"' in sql:
                return _FakeScalarResult(5)
            if 'SELECT COUNT(*) FROM "orders"' in sql:
                return _FakeScalarResult(7)
            if 'SELECT COUNT(*) FROM "products"' in sql:
                return _FakeScalarResult(3)
            return _FakeScalarResult(0)

    fake_conn = _FakeConn()

    class _FakeEngine:
        def connect(self):
            return fake_conn

    monkeypatch.setattr(DataSourceConnectionManager, "get_engine", classmethod(lambda cls, **kwargs: _FakeEngine()))

    prior_active_ids = [
        row[0]
        for row in db_session.query(DataSource.id)
        .filter(DataSource.workspace_name == "Default Workspace", DataSource.is_active == True)
        .all()
    ]
    db_session.query(DataSource).filter(DataSource.workspace_name == "Default Workspace").update({"is_active": False})

    ext_ds = DataSource(
        workspace_name="Default Workspace",
        name="retail_analytics_test",
        db_type="postgresql",
        host="db.example.com",
        port=5432,
        database_name="neondb",
        username="qt_external_reader",
        encrypted_password=encrypt_secret("secret_pw"),
        ssl_mode="require",
        status="connected",
        is_active=True,
        schema_cache={
            "table_count": 3,
            "column_count": 6,
            "table_names": ["invoices", "orders", "products"],
            "tables": [
                {"table_name": "invoices", "columns": [{"column_name": "id"}, {"column_name": "total"}]},
                {"table_name": "orders", "columns": [{"column_name": "id"}, {"column_name": "region"}]},
                {"table_name": "products", "columns": [{"column_name": "id"}, {"column_name": "name"}]},
            ],
        },
    )
    db_session.add(ext_ds)
    db_session.commit()
    db_session.refresh(ext_ds)
    ttl_cache.delete("dashboard_summary:Default Workspace")

    try:
        resp = client.get("/api/v1/dashboard/summary?refresh=true", headers=admin_headers)
        assert resp.status_code == 200
        body = resp.json()
        assert body["mode"] == "external"
        assert body["total_devices"] == 0
        ext = body["external_summary"]
        assert ext["source_name"] == "retail_analytics_test"
        assert ext["table_count"] == 3
        assert ext["column_count"] == 6
        assert ext["total_rows"] == 15
        assert {t["table_name"]: t["row_count"] for t in ext["tables"]} == {
            "invoices": 5,
            "orders": 7,
            "products": 3,
        }
        assert any("SET TRANSACTION READ ONLY" in s for s in fake_conn.executed_sql)
    finally:
        db_session.delete(ext_ds)
        db_session.commit()
        if prior_active_ids:
            db_session.query(DataSource).filter(DataSource.id.in_(prior_active_ids)).update(
                {"is_active": True}, synchronize_session=False
            )
            db_session.commit()
        ttl_cache.delete("dashboard_summary:Default Workspace")
