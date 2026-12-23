"""
routes/ideas.py — Single source of truth for Home, Ideas, Idea Page, and Make a Video.
"""

from __future__ import annotations

import os
from flask import Blueprint, jsonify, request

import ai
import db
import ideas
import youtube_client as yt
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

    ai_st = ai.status_payload()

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
        "engine_mode": payload.get("engine_mode") or "lexical",
        "ai_configured": ai_st["configured"],
        "ai_model": ai_st["model"],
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
        items = [
            i for i in items
            if i.get("label") == label_filter or label_filter in (i.get("labels") or [])
        ]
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
            or q in (i.get("winning_angle") or "").lower()
            or any(q in (p.get("title") or "").lower() for p in (i.get("proof_videos") or []))
        ]

    weak_count = sum(1 for i in items if i.get("proof_strength") == "weak")
    if not include_weak:
        visible = [i for i in items if i.get("proof_strength") != "weak"]
    else:
        visible = items

    ai_st = ai.status_payload()
    return jsonify({
        "ideas": visible,
        "hidden_weak_count": weak_count if not include_weak else 0,
        "counts": payload.get("counts") or {},
        "my_channel_id": payload.get("my_channel_id"),
        "my_loaded_videos": payload.get("my_loaded_videos", 0),
        "engine_mode": payload.get("engine_mode") or "lexical",
        "ai_configured": ai_st["configured"],
        "ai_model": ai_st["model"],
        "last_updated": payload.get("last_updated"),
    })


@bp.route("/api/ideas/enrich", methods=["POST"])
def enrich_ideas():
    """Run Gemini Embedding 2 + 3.5 Flash-Lite hit tagging on demand and rebuild ideas."""
    res = shared.enrich_videos_with_ai(max_embed=260, max_tag=80)
    payload = shared.get_ideas_payload(force=True)
    return jsonify({
        "success": True,
        **res,
        "engine_mode": payload.get("engine_mode") or "lexical",
        "ideas_count": (payload.get("counts") or {}).get("total", 0),
    })


@bp.route("/api/ideas/<idea_id>", methods=["GET"])
def get_idea(idea_id: str):
    payload = shared.get_ideas_payload()
    found = next((i for i in (payload.get("ideas") or []) if i["id"] == idea_id), None)
    if not found:
        return jsonify({"error": "Idea not found."}), 404
    cached_analysis = db.get_idea_analysis(idea_id)
    cached_demand = db.get_search_demand_cached((found.get("phrase") or found.get("name") or "").lower())
    ai_st = ai.status_payload()
    return jsonify({
        "idea": found,
        "deep_analysis": cached_analysis,
        "search_demand": cached_demand,
        "ai_configured": ai_st["configured"],
        "ai_model": ai_st["model"],
        "models": ai_st["models"],
    })


@bp.route("/api/ideas/<idea_id>/demand", methods=["GET"])
def idea_search_demand(idea_id: str):
    """Free live YouTube Autocomplete search demand check (0 YT API quota, cached 24h)."""
    payload = shared.get_ideas_payload()
    found = next((i for i in (payload.get("ideas") or []) if i["id"] == idea_id), None)
    if not found:
        return jsonify({"error": "Idea not found."}), 404
    query = str(found.get("phrase") or found.get("name") or "").strip()
    demand = yt.fetch_youtube_autocomplete(query)
    return jsonify({"idea_id": idea_id, "search_demand": demand})


@bp.route("/api/ideas/<idea_id>/deep-analyze", methods=["POST"])
def deep_analyze_idea(idea_id: str):
    """
    On-demand Unfair Edge teardown:
      - Top comments on top 3 proof videos (1 YT quota unit each)
      - Free live YouTube Autocomplete demand
      - Optional free transcript snippets
      - Multimodal Gemini Vision thumbnail autopsy + strategic blueprint
    Cached in Supabase / local cache so reopening is instant and 0 quota.
    """
    body = request.get_json(silent=True) or {}
    force = bool(body.get("force", False))
    preferred_model = str(body.get("model") or "").strip() or None

    payload = shared.get_ideas_payload()
    found = next((i for i in (payload.get("ideas") or []) if i["id"] == idea_id), None)
    if not found:
        return jsonify({"error": "Idea not found."}), 404

    if not force:
        cached = db.get_idea_analysis(idea_id)
        if cached and (not preferred_model or cached.get("model") == preferred_model):
            return jsonify({"idea_id": idea_id, "analysis": cached, "from_cache": True})

    # 1. Live YouTube Autocomplete search demand (free, 0 YT quota)
    query = str(found.get("phrase") or found.get("name") or "").strip()
    search_demand = yt.fetch_youtube_autocomplete(query)

    # 2. Fetch top viewer comments on up to top 3 proof videos (1 YT unit per video)
    comments_by_video: list[dict] = []
    proof_vids = found.get("proof_videos") or []
    if os.getenv("YOUTUBE_API_KEY") and not os.getenv("PYTEST_CURRENT_TEST"):
        for pv in proof_vids[:3]:
            vid_id = pv.get("id")
            if not vid_id:
                continue
            cmts = yt.fetch_video_comments(vid_id, max_comments=25)
            if cmts:
                comments_by_video.append({
                    "video_id": vid_id,
                    "video_title": pv.get("title", ""),
                    "comments": cmts,
                })

    # 3. Optional free transcript snippets for top 2 hits
    transcripts: list[dict[str, str]] = []
    if not os.getenv("PYTEST_CURRENT_TEST"):
        for pv in proof_vids[:2]:
            vid_id = pv.get("id")
            if not vid_id:
                continue
            snip = yt.fetch_video_transcript_snippet(vid_id, max_chars=1800)
            if snip:
                transcripts.append({"title": pv.get("title", ""), "snippet": snip})

    channels = payload.get("channels") or db.load_channels()
    my_ch = next((c for c in channels if c.get("is_mine") or c.get("is_primary")), None)

    analysis = ai.deep_analyze_idea(
        idea=found,
        comments_by_video=comments_by_video,
        flop_videos=found.get("flop_videos") or [],
        search_demand=search_demand,
        transcripts=transcripts,
        my_channel_name=(my_ch or {}).get("name", ""),
        preferred_model=preferred_model,
    )
    storage = db.save_idea_analysis(
        idea_id=idea_id,
        idea_name=found.get("name", ""),
        analysis=analysis,
        model=analysis.get("model", ""),
    )
    return jsonify({
        "idea_id": idea_id,
        "analysis": analysis,
        "from_cache": False,
        "storage": storage,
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
    idea_id = str(body.get("idea_id") or "").strip()
    idea_name = str(body.get("idea_name") or "").strip()
    proof_titles = [str(t) for t in (body.get("proof_titles") or []) if t]
    winning_angle = str(body.get("winning_angle") or "").strip()
    if not idea_name:
        return jsonify({"error": "Idea name is required."}), 400

    cached_analysis = db.get_idea_analysis(idea_id) if idea_id else None
    search_sugg = ((cached_analysis or {}).get("search_demand") or {}).get("suggestions") or []
    unanswered_q = (cached_analysis or {}).get("unanswered_questions") or []
    if not winning_angle and cached_analysis:
        winning_angle = str(cached_analysis.get("winning_angle") or "")

    channels = db.load_channels()
    my_ch = next((c for c in channels if c.get("is_mine")), None)
    res = ai.suggest_titles(
        idea_name,
        proof_titles,
        channel_name=(my_ch or {}).get("name", ""),
        winning_angle=winning_angle,
        search_suggestions=search_sugg,
        unanswered_questions=unanswered_q,
    )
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
    idea_id = str(body.get("idea_id") or "").strip()
    title = str(body.get("title") or "").strip()
    idea_name = str(body.get("idea_name") or title).strip()
    fmt = str(body.get("format") or "tutorial").strip().lower()
    proof_titles = [str(t) for t in (body.get("proof_titles") or []) if t]

    deep_ctx = db.get_idea_analysis(idea_id) if idea_id else None
    channels = db.load_channels()
    my_ch = next((c for c in channels if c.get("is_mine")), None)
    res = ai.write_outline(
        title=title or idea_name,
        idea_name=idea_name,
        fmt=fmt,
        channel_name=(my_ch or {}).get("name", ""),
        proof_titles=proof_titles,
        deep_context=deep_ctx,
    )
    return jsonify(res)
