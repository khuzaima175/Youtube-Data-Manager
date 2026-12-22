"""
routes/plan.py — Database-backed My Plan (Ideas -> Making -> Published).
"""

from __future__ import annotations

from flask import Blueprint, jsonify, request

import db
import ideas
from routes import shared

bp = Blueprint("plan", __name__)


def _enrich_plan_item(
    item: dict,
    my_videos_by_id: dict[str, dict],
    my_usual: int | None,
) -> dict:
    out = dict(item)
    vid_id = out.get("linked_video_id")
    out["result"] = None
    if vid_id and vid_id in my_videos_by_id:
        v = my_videos_by_id[vid_id]
        age = ideas.days_since(v.get("published_at") or v.get("date"))
        views = int(v.get("view_count") or 0)
        too_new = age is None or age < ideas.TOO_NEW_DAYS
        mult = None
        if not too_new and my_usual and my_usual > 0:
            mult = round(views / my_usual, 1)
        out["result"] = {
            "video_id": vid_id,
            "title": v.get("title", ""),
            "url": v.get("url", ""),
            "thumb": v.get("thumb", ""),
            "views": views,
            "usual_views": my_usual,
            "age_days": round(age, 1) if age is not None else None,
            "too_new": too_new,
            "multiplier": mult,
        }
    return out


@bp.route("/api/plan", methods=["GET"])
def list_plan():
    items, storage = db.list_plan_items()
    channels = db.load_channels()
    my_ch = next((c for c in channels if c.get("is_mine")), None)
    my_videos = shared.get_channel_videos_cached(my_ch["id"]) if my_ch else []
    my_usual, _ = ideas.compute_usual_views(my_videos) if my_videos else (None, 0)
    my_by_id = {v["id"]: v for v in my_videos}

    recent_uploads = [
        {
            "id": v["id"],
            "title": v.get("title", ""),
            "date": v.get("date", ""),
            "thumb": v.get("thumb", ""),
            "views": int(v.get("view_count") or 0),
        }
        for v in my_videos[:10]
    ]
    return jsonify({
        "items": [_enrich_plan_item(it, my_by_id, my_usual) for it in items],
        "recent_uploads": recent_uploads,
        "my_usual_views": my_usual,
        "storage": storage,
    })


@bp.route("/api/plan", methods=["POST"])
def create_plan():
    body = request.get_json(silent=True) or {}
    title = str(body.get("title") or "").strip()
    if not title:
        return jsonify({"error": "Title is required."}), 400
    item, storage = db.create_plan_item(body)
    return jsonify({"success": True, "item": item, "storage": storage}), 201


@bp.route("/api/plan/<item_id>", methods=["PATCH"])
def update_plan(item_id: str):
    body = request.get_json(silent=True) or {}
    item, storage = db.update_plan_item(item_id, body)
    if not item:
        return jsonify({"error": "Plan item not found."}), 404
    return jsonify({"success": True, "item": item, "storage": storage})


@bp.route("/api/plan/<item_id>", methods=["DELETE"])
def delete_plan(item_id: str):
    storage = db.delete_plan_item(item_id)
    return jsonify({"success": True, "storage": storage})


@bp.route("/api/plan/<item_id>/link-video", methods=["POST"])
def link_video(item_id: str):
    body = request.get_json(silent=True) or {}
    video_id = str(body.get("video_id") or "").strip()
    if not video_id:
        return jsonify({"error": "Pick one of your videos to link."}), 400

    channels = db.load_channels()
    my_ch = next((c for c in channels if c.get("is_mine")), None)
    my_videos = shared.get_channel_videos_cached(my_ch["id"]) if my_ch else []
    vid = next((v for v in my_videos if v["id"] == video_id), None)
    if not vid:
        return jsonify({"error": "Could not find that video in your channel."}), 404

    item, storage = db.update_plan_item(item_id, {
        "stage": "published",
        "linked_video_id": vid["id"],
        "linked_video_title": vid.get("title", ""),
        "linked_video_published_at": vid.get("published_at") or vid.get("date") or None,
    })
    if not item:
        return jsonify({"error": "Plan item not found."}), 404

    my_usual, _ = ideas.compute_usual_views(my_videos)
    return jsonify({
        "success": True,
        "item": _enrich_plan_item(item, {vid["id"]: vid}, my_usual),
        "storage": storage,
    })
