"""
routes/ideas.py — Single source of truth for Home, Ideas, Idea Page, and Make a Video.
"""

from __future__ import annotations

from flask import Blueprint, jsonify, request

import ai
import db
import ideas
from routes import shared

bp = Blueprint("ideas", __name__)


@bp.route("/api/home", methods=["GET"])
def home_summary():
    payload = shared.get_ideas_payload()
    channels = payload.get("channels") or []
    my_ch = next((c for c in channels if c.get("is_mine") or c.get("is_primary")), None)
    all_ideas = [i for i in (payload.get("ideas") or []) if not i.get("dismissed")]

    # Pick up to 3 top ideas for Home: prefer 1 Gap, 1 Repeat ("Do it again"), 1 Popular/Rising
    top_picks = []
    used_ids: set[str] = set()
    for wanted_label in ("gap", "repeat", "popular", "rising"):
        pick = next(
            (i for i in all_ideas if i.get("label") == wanted_label and i.get("proof_strength") != "weak" and i["id"] not in used_ids),
            None,
        )
        if pick:
            top_picks.append(pick)
            used_ids.add(pick["id"])
        if len(top_picks) == 3:
            break
    if len(top_picks) < 3:
        for i in all_ideas:
            if i["id"] not in used_ids and i.get("proof_strength") != "weak":
                top_picks.append(i)
                used_ids.add(i["id"])
            if len(top_picks) == 3:
                break

    plan_items, plan_storage = db.list_plan_items()
    making_count = sum(1 for p in plan_items if p.get("stage") == "making")
    ideas_in_plan = sum(1 for p in plan_items if p.get("stage") == "ideas")

    my_summary = (payload.get("channel_summaries") or {}).get(my_ch["id"], {}) if my_ch else {}
    settings = db.load_app_settings()
    setup_needed = not bool(channels) or not my_ch or not bool(settings.get("setup_done") or len(channels) >= 2)

    return jsonify({
        "setup_needed": setup_needed,
        "has_channels": len(channels) > 0,
        "my_channel": my_ch,
        "my_usual_views": payload.get("my_usual_views"),
        "my_last_upload": my_summary.get("latest_upload") or "",
        "my_last_10": payload.get("my_last_10") or [],
        "top_ideas": top_picks,
        "recent_hits": payload.get("recent_hits") or [],
        "recent_hits_window": payload.get("recent_hits_window") or "7 days",
        "plan_summary": {
            "making": making_count,
            "ideas": ideas_in_plan,
            "total": len(plan_items),
            "storage": plan_storage,
        },
        "last_updated": payload.get("last_updated"),
        "channel_count": len(channels),
        "ai_configured": ai.status_payload()["configured"],
    })


@bp.route("/api/ideas", methods=["GET"])
def list_ideas():
    force = request.args.get("refresh") == "1"
    include_weak = request.args.get("include_weak") == "1"
    hide_made = request.args.get("hide_made", "1") != "0"
    label_filter = (request.args.get("label") or "all").strip().lower()
    q = (request.args.get("q") or "").strip().lower()

    payload = shared.get_ideas_payload(force=force)
    items = [i for i in (payload.get("ideas") or []) if not i.get("dismissed")]

    if label_filter != "all":
        items = [i for i in items if i.get("label") == label_filter]
    if hide_made:
        items = [
            i for i in items
            if i.get("is_repeat") or (i.get("coverage") or {}).get("status") != "made"
        ]
    if q:
        items = [
            i for i in items
            if q in (i.get("name") or "").lower()
            or q in (i.get("phrase") or "").lower()
            or any(q in (p.get("title") or "").lower() for p in (i.get("proof_videos") or []))
        ]

    weak_count = sum(1 for i in items if i.get("proof_strength") == "weak")
    if not include_weak:
        visible = [i for i in items if i.get("proof_strength") != "weak"]
    else:
        visible = items

    return jsonify({
        "ideas": visible,
        "hidden_weak_count": weak_count if not include_weak else 0,
        "counts": payload.get("counts") or {},
        "my_channel_id": payload.get("my_channel_id"),
        "my_loaded_videos": payload.get("my_loaded_videos", 0),
        "last_updated": payload.get("last_updated"),
    })


@bp.route("/api/ideas/<idea_id>", methods=["GET"])
def get_idea(idea_id: str):
    payload = shared.get_ideas_payload()
    found = next((i for i in (payload.get("ideas") or []) if i["id"] == idea_id), None)
    if not found:
        return jsonify({"error": "Idea not found."}), 404
    return jsonify({
        "idea": found,
        "ai_configured": ai.status_payload()["configured"],
    })


@bp.route("/api/ideas/<idea_id>/dismiss", methods=["POST"])
def dismiss_idea(idea_id: str):
    body = request.get_json(silent=True) or {}
    name = str(body.get("name") or "")
    storage = db.dismiss_idea(idea_id, name)
    shared.invalidate_ideas_cache()
    return jsonify({"success": True, "storage": storage})


@bp.route("/api/ideas/<idea_id>/dismiss", methods=["DELETE"])
def undismiss_idea(idea_id: str):
    storage = db.undismiss_idea(idea_id)
    shared.invalidate_ideas_cache()
    return jsonify({"success": True, "storage": storage})


@bp.route("/api/ideas/suggest-titles", methods=["POST"])
def suggest_titles():
    body = request.get_json(silent=True) or {}
    idea_name = str(body.get("idea_name") or "").strip()
    proof_titles = [str(t) for t in (body.get("proof_titles") or []) if t]
    if not idea_name:
        return jsonify({"error": "Idea name is required."}), 400

    channels = db.load_channels()
    my_ch = next((c for c in channels if c.get("is_mine")), None)
    res = ai.suggest_titles(idea_name, proof_titles, channel_name=(my_ch or {}).get("name", ""))
    if res["powered_by"] == "template":
        res["titles"] = ideas._build_title_ideas(idea_name, proof_titles, is_repeat=bool(body.get("is_repeat")))
    return jsonify(res)


@bp.route("/api/ideas/ask", methods=["POST"])
def ask_about_idea():
    body = request.get_json(silent=True) or {}
    question = str(body.get("question") or "").strip()
    idea_name = str(body.get("idea_name") or "").strip()
    proof_titles = [str(t) for t in (body.get("proof_titles") or []) if t]
    own_titles = [str(t) for t in (body.get("own_titles") or []) if t]
    return jsonify(ai.ask_about_idea(question, idea_name, proof_titles, own_titles))


@bp.route("/api/title/check", methods=["POST"])
def title_check():
    body = request.get_json(silent=True) or {}
    title = str(body.get("title") or "").strip()
    topic = str(body.get("topic") or "").strip()

    channels = db.load_channels()
    my_ch = next((c for c in channels if c.get("is_mine")), None)
    my_videos = shared.get_channel_videos_cached(my_ch["id"]) if my_ch else []
    result = ideas.check_title(title, topic=topic, own_videos=my_videos)
    return jsonify(result)


@bp.route("/api/outline", methods=["POST"])
def write_outline():
    body = request.get_json(silent=True) or {}
    title = str(body.get("title") or "").strip()
    idea_name = str(body.get("idea_name") or title).strip()
    fmt = str(body.get("format") or "tutorial").strip().lower()
    proof_titles = [str(t) for t in (body.get("proof_titles") or []) if t]

    channels = db.load_channels()
    my_ch = next((c for c in channels if c.get("is_mine")), None)
    res = ai.write_outline(
        title=title or idea_name,
        idea_name=idea_name,
        fmt=fmt,
        channel_name=(my_ch or {}).get("name", ""),
        proof_titles=proof_titles,
    )
    return jsonify(res)
