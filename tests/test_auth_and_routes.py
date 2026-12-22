"""Tests for login guard, JOB_SECRET protection, plan API, and zero fake scores."""

from unittest.mock import patch

import app as app_module


def test_app_locked_when_password_set(monkeypatch):
    monkeypatch.setenv("APP_PASSWORD", "super-secret-pw")
    monkeypatch.setenv("JOB_SECRET", "cron-secret-123")
    client = app_module.create_app().test_client()

    # /ping stays open
    assert client.get("/ping").status_code == 200

    # Root redirects to /login
    r = client.get("/")
    assert r.status_code == 302
    assert "/login" in r.headers["Location"]

    # API routes require auth
    assert client.get("/api/ideas").status_code == 401
    assert client.get("/api/settings").status_code == 401
    assert client.get("/api/plan").status_code == 401

    # Wrong password rejected
    bad = client.post("/api/auth/login", json={"password": "wrong"})
    assert bad.status_code == 401

    # Correct password grants access
    good = client.post("/api/auth/login", json={"password": "super-secret-pw"})
    assert good.status_code == 200
    assert client.get("/api/auth/status").get_json()["authenticated"] is True

    # Daily job requires JOB_SECRET header even when logged in
    assert client.post("/api/jobs/daily-update").status_code == 403
    assert client.post("/api/jobs/daily-update", headers={"X-Job-Secret": "bad"}).status_code == 403


def test_daily_job_runs_with_valid_secret(monkeypatch):
    monkeypatch.setenv("JOB_SECRET", "cron-secret-123")
    monkeypatch.delenv("APP_PASSWORD", raising=False)
    client = app_module.create_app().test_client()

    with patch("routes.jobs.db.load_channels", return_value=[]), \
         patch("routes.jobs.db.get_daily_quota_spend", return_value=0), \
         patch("routes.jobs.shared.get_ideas_payload", return_value={"counts": {"total": 0}}):
        r = client.post("/api/jobs/daily-update", headers={"X-Job-Secret": "cron-secret-123"})
        assert r.status_code == 200
        body = r.get_json()
        assert body["success"] is True
        assert body["refreshed_channels"] == 0


def test_title_check_and_outline_have_no_fake_scores(monkeypatch):
    monkeypatch.delenv("APP_PASSWORD", raising=False)
    client = app_module.create_app().test_client()

    with patch("routes.ideas.db.load_channels", return_value=[]), \
         patch("routes.ideas.db.load_app_settings", return_value={}), \
         patch("ai.get_gemini_config", return_value=("", "none", "gemini-3.5-flash-lite")):
        res = client.post("/api/title/check", json={"title": "SolidWorks Sheet Metal Guide", "topic": "Sheet Metal"})
        assert res.status_code == 200
        data = res.get_json()
        assert "score" not in data
        assert len(data["checks"]) == 5

        out = client.post("/api/outline", json={"title": "SolidWorks Sheet Metal Guide", "idea_name": "Sheet Metal"})
        assert out.status_code == 200
        odata = out.get_json()
        assert odata["powered_by"] == "template"
        assert "opening_line" in odata
        assert len(odata["sections"]) >= 3


def test_deep_analyze_and_demand_routes_fallback_cleanly(monkeypatch):
    monkeypatch.delenv("APP_PASSWORD", raising=False)
    client = app_module.create_app().test_client()

    fake_idea = {
        "id": "idea_abc123",
        "phrase": "sheet metal",
        "name": "Sheet Metal",
        "label": "gap",
        "labels": ["gap", "rising"],
        "hit_count": 3,
        "attempt_count": 4,
        "win_rate_pct": 75,
        "proof_videos": [{"id": "v1", "title": "Sheet Metal Guide", "multiplier": 3.2, "views": 12000, "channel_name": "Ch A"}],
        "flop_videos": [{"id": "v2", "title": "Sheet Metal Quick Tip", "multiplier": 0.7, "views": 2000, "channel_name": "Ch A"}],
    }
    fake_demand = {
        "query": "sheet metal",
        "suggestions": ["sheet metal solidworks", "sheet metal beginners"],
        "demand_level": "medium",
        "source": "youtube_autocomplete",
    }

    with patch("routes.ideas.shared.get_ideas_payload", return_value={"ideas": [fake_idea], "channels": []}), \
         patch("routes.ideas.db.get_idea_analysis", return_value=None), \
         patch("routes.ideas.db.save_idea_analysis", return_value="cache"), \
         patch("routes.ideas.yt.fetch_youtube_autocomplete", return_value=fake_demand), \
         patch("ai.get_gemini_config", return_value=("", "none", "gemini-3.5-flash-lite")):
        d = client.get("/api/ideas/idea_abc123/demand")
        assert d.status_code == 200
        assert d.get_json()["search_demand"]["demand_level"] == "medium"

        r = client.post("/api/ideas/idea_abc123/deep-analyze", json={})
        assert r.status_code == 200
        body = r.get_json()
        assert body["analysis"]["powered_by"] == "data"
        assert body["analysis"]["search_demand"]["suggestions"][0] == "sheet metal solidworks"


def test_plan_crud_and_dismiss(monkeypatch):
    monkeypatch.delenv("APP_PASSWORD", raising=False)
    client = app_module.create_app().test_client()

    # Use memory fallback cleanly without touching real Supabase
    fake_store = {}

    def fake_create(data):
        item = {"id": "p1", "title": data["title"], "stage": data.get("stage", "ideas")}
        fake_store["p1"] = item
        return item, "memory"

    def fake_list():
        return list(fake_store.values()), "memory"

    def fake_update(item_id, patch_data):
        fake_store[item_id].update(patch_data)
        return fake_store[item_id], "memory"

    def fake_delete(item_id):
        fake_store.pop(item_id, None)
        return "memory"

    with patch("routes.plan.db.create_plan_item", side_effect=fake_create), \
         patch("routes.plan.db.list_plan_items", side_effect=fake_list), \
         patch("routes.plan.db.update_plan_item", side_effect=fake_update), \
         patch("routes.plan.db.delete_plan_item", side_effect=fake_delete), \
         patch("routes.plan.db.load_channels", return_value=[]):
        c = client.post("/api/plan", json={"title": "Sheet Metal Basics"})
        assert c.status_code == 201
        assert c.get_json()["item"]["id"] == "p1"

        listed = client.get("/api/plan").get_json()
        assert len(listed["items"]) == 1

        moved = client.patch("/api/plan/p1", json={"stage": "making"}).get_json()
        assert moved["item"]["stage"] == "making"

        deleted = client.delete("/api/plan/p1")
        assert deleted.status_code == 200
        assert len(client.get("/api/plan").get_json()["items"]) == 0
