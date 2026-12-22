"""
routes/settings.py — Simple 3-section Settings: My channel, AI (optional), Advanced.
"""

from __future__ import annotations

import os

from flask import Blueprint, jsonify, request

import ai
import db
from routes import shared

bp = Blueprint("settings", __name__)


@bp.route("/api/settings", methods=["GET"])
def get_settings():
    cfg = db.load_app_settings()
    channels = db.load_channels()
    my_ch = next((c for c in channels if c.get("is_mine")), None)
    return jsonify({
        "my_channel_id": my_ch["id"] if my_ch else None,
        "channels": [{"id": c["id"], "name": c.get("name", ""), "is_mine": bool(c.get("is_mine"))} for c in channels],
        "ai": ai.status_payload(),
        "ignored_words": cfg.get("ignored_words") if isinstance(cfg.get("ignored_words"), list) else [],
        "setup_done": bool(cfg.get("setup_done", False)),
        "password_protected": bool(os.getenv("APP_PASSWORD", "").strip()),
        "quota_used_today": db.get_daily_quota_spend(),
    })


@bp.route("/api/settings", methods=["POST"])
def update_settings():
    body = request.get_json(silent=True) or {}
    updates: dict = {}

    if "ignored_words" in body:
        raw = body["ignored_words"]
        if isinstance(raw, str):
            words = [w.strip().lower() for w in raw.split(",") if w.strip()]
        elif isinstance(raw, list):
            words = [str(w).strip().lower() for w in raw if str(w).strip()]
        else:
            words = []
        updates["ignored_words"] = list(dict.fromkeys(words))[:100]

    if "gemini_model" in body:
        updates["gemini_model"] = str(body["gemini_model"]).strip()

    if body.get("clear_gemini_key"):
        updates["gemini_api_key"] = ""
    elif body.get("gemini_api_key"):
        updates["gemini_api_key"] = str(body["gemini_api_key"]).strip()

    if "setup_done" in body:
        updates["setup_done"] = bool(body["setup_done"])

    storage = "db"
    if updates:
        _, storage = db.save_app_settings(updates)
        shared.invalidate_ideas_cache()

    return jsonify({
        "success": True,
        "storage": storage,
        "ai": ai.status_payload(),
        "ignored_words": db.load_app_settings().get("ignored_words", []),
    })


@bp.route("/api/settings/ai/test", methods=["POST"])
def test_ai():
    body = request.get_json(silent=True) or {}
    ok, payload = ai.test_connection(
        api_key=str(body.get("api_key") or "").strip() or None,
        model=str(body.get("model") or "").strip() or None,
    )
    return jsonify(payload), (200 if ok else 400)


@bp.route("/api/settings/reset", methods=["POST"])
def reset_data():
    """Clear dismissed ideas and local caches (does not delete tracked channels unless requested)."""
    body = request.get_json(silent=True) or {}
    if body.get("reset_setup"):
        db.save_app_settings({"setup_done": False})
    shared.invalidate_channel_cache()
    return jsonify({"success": True})
