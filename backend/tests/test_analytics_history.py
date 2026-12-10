"""
Integration tests for /api/v1/analytics/history endpoint.
"""


def test_history_requires_authentication(client):
    resp = client.get("/api/v1/analytics/history")
    assert resp.status_code == 401


def test_history_pagination_and_ownership(client, analyst_headers, viewer_headers):
    # Analyst creates and executes a query
    prev_resp = client.post(
        "/api/v1/analytics/preview",
        json={"question": "Find routers with warranty expiring in 60 days"},
        headers=analyst_headers,
    )
    run_id = prev_resp.json()["query_run_id"]
    client.post("/api/v1/analytics/execute", json={"query_run_id": run_id}, headers=analyst_headers)

    # Analyst retrieves history -> query is present
    hist_resp = client.get("/api/v1/analytics/history?page=1&page_size=10", headers=analyst_headers)
    assert hist_resp.status_code == 200
    data = hist_resp.json()
    assert data["total"] >= 1
    assert any(item["id"] == run_id for item in data["items"])

    # Viewer retrieves history -> Analyst's query MUST NOT be in Viewer's list
    viewer_hist_resp = client.get("/api/v1/analytics/history", headers=viewer_headers)
    assert viewer_hist_resp.status_code == 200
    viewer_data = viewer_hist_resp.json()
    assert not any(item["id"] == run_id for item in viewer_data["items"])


def test_admin_can_view_all_history(client, admin_headers, analyst_headers):
    # Analyst creates a query
    prev_resp = client.post(
        "/api/v1/analytics/preview",
        json={"question": "Count offline devices"},
        headers=analyst_headers,
    )
    analyst_run_id = prev_resp.json()["query_run_id"]

    # Admin retrieves history -> Analyst query is visible
    admin_hist_resp = client.get("/api/v1/analytics/history", headers=admin_headers)
    assert admin_hist_resp.status_code == 200
    admin_data = admin_hist_resp.json()
    assert any(item["id"] == analyst_run_id for item in admin_data["items"])


def test_viewer_sql_masked_on_preview_and_history(client, viewer_headers):
    """Operations Viewers receive governed answers/status without raw SQL exposure."""
    prev_resp = client.post(
        "/api/v1/analytics/preview",
        json={"question": "How many active devices are in each region?"},
        headers=viewer_headers,
    )
    assert prev_resp.status_code == 200
    prev_data = prev_resp.json()
    assert prev_data["status"] == "previewed"
    assert prev_data["can_execute"] is True
    assert prev_data["sql_preview"] is None

    hist_resp = client.get("/api/v1/analytics/history", headers=viewer_headers)
    assert hist_resp.status_code == 200
    hist_data = hist_resp.json()
    matching = [item for item in hist_data["items"] if item["id"] == prev_data["query_run_id"]]
    assert len(matching) == 1
    assert matching[0]["generated_sql"] == ""
