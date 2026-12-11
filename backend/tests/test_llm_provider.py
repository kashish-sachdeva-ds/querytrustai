"""
Unit tests for the LLM Provider abstraction and DemoLLMProvider.
"""

import asyncio
from app.core.llm_provider import DemoLLMProvider, get_llm_provider


def test_demo_provider_active_devices_by_region():
    provider = DemoLLMProvider()
    resp = asyncio.run(provider.generate_sql_preview("How many active devices are in each region?"))
    assert resp.intent_status == "ready"
    assert "devices" in resp.sql.lower()
    assert "sites" in resp.sql.lower()
    assert "region" in resp.sql.lower()
    assert "active_device" in resp.business_terms_used


def test_demo_provider_warranty_horizon():
    provider = DemoLLMProvider()
    resp = asyncio.run(provider.generate_sql_preview("Show routers with warranty expiring in the next 90 days"))
    assert resp.intent_status == "ready"
    assert "warranty_expiry" in resp.sql.lower()
    assert "90 days" in resp.sql.lower()
    assert "Router" in resp.sql


def test_demo_provider_clarification_on_high_risk():
    provider = DemoLLMProvider()
    resp = asyncio.run(provider.generate_sql_preview("Show high-risk devices in New York"))
    assert resp.intent_status == "clarification_needed"
    assert resp.clarification_question is not None
    assert "How would you like to define 'high-risk devices'?" in resp.clarification_question
    assert resp.sql is None


def test_demo_provider_clarification_on_unhealthy():
    provider = DemoLLMProvider()
    resp = asyncio.run(provider.generate_sql_preview("Find unhealthy devices"))
    assert resp.intent_status == "clarification_needed"
    assert "unhealthy" in resp.clarification_question.lower()


def test_demo_provider_unsupported_revenue():
    provider = DemoLLMProvider()
    resp = asyncio.run(provider.generate_sql_preview("What is our total quarterly revenue?"))
    assert resp.intent_status == "unsupported"
    assert "revenue" in resp.interpreted_question.lower()
    assert resp.sql is None


def test_demo_provider_unsupported_churn():
    provider = DemoLLMProvider()
    resp = asyncio.run(provider.generate_sql_preview("Predict customer churn rate for next month"))
    assert resp.intent_status == "unsupported"
    assert resp.sql is None


def test_get_llm_provider_default():
    provider = get_llm_provider()
    assert provider.name == "demo"
    assert provider.is_demo is True


def test_demo_provider_telemetry_and_vendor_aggregation():
    provider = DemoLLMProvider()
    tel_resp = asyncio.run(
        provider.generate_sql_preview("Find core routers with temperature > 65C and packet loss > 0.05")
    )
    assert tel_resp.intent_status == "ready"
    assert "telemetry_readings" in tel_resp.sql.lower()
    assert "temperature_c > 65" in tel_resp.sql.lower()
    assert "packet_loss_percent > 0.05" in tel_resp.sql.lower()

    vendor_resp = asyncio.run(provider.generate_sql_preview("Count switches grouped by vendor"))
    assert vendor_resp.intent_status == "ready"
    assert "group by devices.vendor" in vendor_resp.sql.lower()
    assert "switch" in vendor_resp.sql.lower()


def test_demo_provider_multi_turn_context_preserved():
    provider = DemoLLMProvider()
    history = [
        {"role": "user", "content": "Show active devices in the North region."},
        {"role": "assistant", "content": "Querying active devices in North region."},
    ]
    resp = asyncio.run(provider.generate_sql_preview("Now group those by device type.", history=history))
    assert resp.intent_status == "ready"
    sql_l = resp.sql.lower()
    assert "north" in sql_l
    assert "active" in sql_l
    assert "group by" in sql_l
    assert "device_type" in sql_l


def test_demo_provider_unknown_out_of_domain_returns_unsupported():
    provider = DemoLLMProvider()
    resp = asyncio.run(provider.generate_sql_preview("Show me the weather forecast in Tokyo"))
    assert resp.intent_status == "unsupported"
    assert resp.sql is None


def test_demo_provider_cartesian_join_triggers_ast_block():
    from app.core.sql_validator import validate_and_sanitize_sql

    provider = DemoLLMProvider()
    resp = asyncio.run(provider.generate_sql_preview("SELECT * FROM devices, sites"))
    assert resp.intent_status == "ready"
    val = validate_and_sanitize_sql(resp.sql)
    assert val.is_valid is False
    assert any("cartesian" in v.lower() for v in val.violations)


def test_demo_provider_fleet_replica_schema_context_uses_fleet_rules():
    provider = DemoLLMProvider()
    replica_schema = {
        "table_names": ["alembic_version", "devices", "sites", "service_events", "telemetry_readings"],
        "tables": [{"table_name": "alembic_version", "columns": [{"name": "version_num"}]}],
    }
    clarify = asyncio.run(provider.generate_sql_preview("Show all high-risk devices", schema_context=replica_schema))
    assert clarify.intent_status == "clarification_needed"

    region_q = asyncio.run(
        provider.generate_sql_preview("How many active devices are in each region?", schema_context=replica_schema)
    )
    assert region_q.intent_status == "ready"
    assert "sites.region" in region_q.sql.lower()


def test_demo_provider_custom_schema_rejects_out_of_domain_without_table_dump():
    provider = DemoLLMProvider()
    retail_schema = {
        "table_names": ["invoices", "orders", "products"],
        "tables": [
            {
                "table_name": "invoices",
                "columns": [
                    {"name": "id", "data_type": "integer"},
                    {"name": "status", "data_type": "character varying"},
                    {"name": "amount", "data_type": "numeric"},
                ],
            },
            {
                "table_name": "orders",
                "columns": [
                    {"name": "id", "data_type": "integer"},
                    {"name": "region", "data_type": "character varying"},
                    {"name": "total_amount", "data_type": "numeric"},
                ],
            },
        ],
    }

    ood = asyncio.run(provider.generate_sql_preview("show india data", schema_context=retail_schema))
    assert ood.intent_status == "unsupported"
    assert ood.sql is None
    assert "india" in ood.interpreted_question.lower()

    scoped = asyncio.run(provider.generate_sql_preview("show india orders", schema_context=retail_schema))
    assert scoped.intent_status == "ready"
    assert "orders" in scoped.sql.lower()
    assert "india" in scoped.sql.lower()

    generic = asyncio.run(provider.generate_sql_preview("What data is available?", schema_context=retail_schema))
    assert generic.intent_status == "ready"
    assert "invoices" in generic.sql.lower()


def test_gemini_provider_falls_back_on_404_and_503(monkeypatch):
    import httpx
    from app.core.llm_provider import GeminiLLMProvider, get_llm_provider
    from app.config import Settings

    cfg = Settings(_env_file=None, LLM_PROVIDER="gemini", GEMINI_API_KEY="test-key")
    selected = get_llm_provider(cfg)
    assert isinstance(selected, GeminiLLMProvider)
    assert selected.model == "gemini-flash-lite-latest"

    called_urls = []

    class FakeAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        async def post(self, url, headers=None, json=None):
            called_urls.append(url)
            req = httpx.Request("POST", url)
            if "gemini-flash-latest" in url:
                return httpx.Response(503, request=req)
            if "gemini-flash-lite-latest" in url:
                return httpx.Response(404, request=req)
            body = {
                "candidates": [
                    {
                        "content": {
                            "parts": [
                                {
                                    "text": '```json\n{"intent_status": "clarification_needed", "interpreted_question": "Device name is undefined.", "clarification_question": "Did you mean asset_tag or vendor?", "sql": null, "assumptions": [], "business_terms_used": ["devices"]}\n```'
                                }
                            ]
                        }
                    }
                ]
            }
            return httpx.Response(200, json=body, request=req)

    monkeypatch.setattr(httpx, "AsyncClient", FakeAsyncClient)

    provider = GeminiLLMProvider(api_key="test-key", model="gemini-flash-latest")
    res = asyncio.run(provider.generate_sql_preview("show all devices whose name is kashish"))
    assert res.intent_status == "clarification_needed"
    assert provider.model == "gemini-3-flash-preview"
    assert len(called_urls) == 3
