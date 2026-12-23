"""
routes/jobs.py — One daily update job protected by JOB_SECRET.

Called once a day by Railway Cron (or GitHub Actions):
  POST /api/jobs/daily-update
  Header: X-Job-Secret: <JOB_SECRET>
"""

from __future__ import annotations

import hmac
import os
from datetime import datetime, timezone

from flask import Blueprint, jsonify, request

import db
import ideas
import youtube_client as yt
from routes import shared

bp = Blueprint("jobs", __name__)


def _check_job_secret() -> bool:
    expected = os.getenv("JOB_SECRET", "").strip()
    if not expected:
        return False
    provided = request.headers.get("X-Job-Secret", "").strip()
    if not provided:
        auth = request.headers.get("Authorization", "").strip()
        if auth.lower().startswith("bearer "):
            provided = auth[7:].strip()
    if not provided:
        return False
    return hmac.compare_digest(provided.encode("utf-8"), expected.encode("utf-8"))


@bp.route("/api/jobs/daily-update", methods=["POST"])
def daily_update():
    if not _check_job_secret():
        return jsonify({"error": "Missing or invalid job secret."}), 403

    channels = db.load_channels()
    refreshed_channels = 0
    new_videos_saved = 0
    snapshots_saved = 0
    errors: list[str] = []

    now = datetime.now(timezone.utc)
    recent_ids_to_snapshot: list[tuple[str, str]] = []

    for ch in channels:
        cid = ch["id"]
        try:
            fresh, err = yt.fetch_full_channel(channel_id=cid)
            if fresh and not err:
                db.update_channel(cid, {
                    "name": fresh["name"],
                    "subscribers": fresh["subscribers"],
                    "subscribers_raw": fresh["subscribers_raw"],
                    "subscriber_count": fresh["subscriber_count"],
                    "total_views": fresh["total_views"],
                    "total_views_raw": fresh["total_views_raw"],
                    "total_videos": fresh["total_videos"],
                    "total_videos_raw": fresh["total_videos_raw"],
                    "video_count": fresh["video_count"],
                    "avg_views": fresh["avg_views"],
                    "avg_views_raw": fresh["avg_views_raw"],
                    "video": fresh["video"],
                })
                db.save_channel_snapshot(cid, fresh["subscribers_raw"], fresh["total_views_raw"])
                refreshed_channels += 1

            # Grab newest uploads (1 page = 2 units per channel)
            latest = yt.fetch_videos(cid, max_videos=25)
            new_videos_saved += db.upsert_videos(cid, latest)
            existing = db.load_videos(channel_id=cid, limit=500, include_embeddings=False)
            for v in existing:
                age = ideas.days_since(v.get("published_at") or v.get("date"), now)
                if age is not None and age <= 60:
                    recent_ids_to_snapshot.append((v["id"], cid))
        except Exception as exc:
            errors.append(f"{ch.get('name') or cid}: {exc}")

    # Batch-refresh view counts for videos younger than 60 days (1 unit per 50 videos)
    if recent_ids_to_snapshot:
        try:
            id_to_ch = {vid: cid for vid, cid in recent_ids_to_snapshot}
            stats = yt.batch_fetch_video_stats(list(id_to_ch.keys()))
            rows = [
                {"video_id": vid, "channel_id": id_to_ch[vid], "views": views}
                for vid, views in stats.items()
            ]
            snapshots_saved = db.save_video_snapshots(rows)
        except Exception as exc:
            errors.append(f"video_snapshots: {exc}")

    # Enrich new hits with Gemini Embedding 2 + 3.5 Flash-Lite tags (safe no-op if no key)
    ai_enriched = {"embedded": 0, "tagged": 0}
    try:
        if channels:
            ai_enriched = shared.enrich_videos_with_ai(max_embed=128, max_tag=40)
    except Exception as exc:
        errors.append(f"ai_enrich: {exc}")

    # Rebuild ideas cache
    shared.invalidate_channel_cache()
    payload = shared.get_ideas_payload(force=True)

    return jsonify({
        "success": True,
        "refreshed_channels": refreshed_channels,
        "videos_synced": new_videos_saved,
        "video_snapshots_saved": snapshots_saved,
        "ai_embedded": ai_enriched.get("embedded", 0),
        "ai_tagged": ai_enriched.get("tagged", 0),
        "ideas_count": (payload.get("counts") or {}).get("total", 0),
        "quota_used_today": db.get_daily_quota_spend(),
        "errors": errors,
    })
