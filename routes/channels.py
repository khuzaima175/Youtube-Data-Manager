"""
routes/channels.py — Tracked channels, channel page data, search, proxy, CSV export.
"""

from __future__ import annotations

import csv
import io
import threading
import time
import urllib.parse
import urllib.request
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

from flask import Blueprint, Response, jsonify, request

import db
import ideas
import youtube_client as yt
from routes import shared

bp = Blueprint("channels", __name__)

_img_cache_lock = threading.Lock()
_img_cache: dict[str, dict] = {}
_IMG_CACHE_TTL = 60 * 60

# Exact video fields needed by the Channel Page UI (strips heavy embedding/description/tags bloat).
_CHANNEL_VIDEO_KEYS = (
    "id",
    "title",
    "url",
    "thumb",
    "date",
    "published_at",
    "age_days",
    "view_count",
    "like_count",
    "like_rate_pct",
    "comment_count",
    "comment_rate_pct",
    "duration",
    "duration_secs",
    "is_short",
    "too_new",
    "is_hit",
    "is_early_breakout",
    "multiplier",
    "age_adjusted_multiplier",
    "views_per_day",
    "velocity_per_day",
    "velocity_multiplier",
    "views_gained_7d",
)


def _slim_channel_video(v: dict) -> dict:
    return {k: v[k] for k in _CHANNEL_VIDEO_KEYS if k in v}


def _err(msg: str, code: int = 400):
    return jsonify({"error": msg}), code


@bp.route("/api/channels", methods=["GET"])
def list_channels():
    channels = db.load_channels()
    payload = shared.get_ideas_payload()
    summaries = payload.get("channel_summaries") or {}
    enriched = []
    for ch in channels:
        s = summaries.get(ch["id"], {})
        enriched.append({
            **ch,
            "usual_views": s.get("usual_views"),
            "usual_sample_size": s.get("usual_sample_size", 0),
            "loaded_videos": s.get("loaded_videos", 0),
            "hit_count": s.get("hit_count", 0),
            "hit_rate_pct": s.get("hit_rate_pct"),
            "views_per_sub_pct": s.get("views_per_sub_pct"),
            "best_velocity": s.get("best_velocity"),
            "uploads_per_month": s.get("uploads_per_month"),
            "latest_upload": s.get("latest_upload") or (ch.get("video") or {}).get("date") or "",
            "latest_hit": s.get("latest_hit"),
        })
    return jsonify({
        "channels": enriched,
        "last_updated": payload.get("last_updated"),
        "quota_used_today": db.get_daily_quota_spend(),
    })


@bp.route("/api/channels/search-suggest", methods=["GET"])
def search_suggest():
    q = (request.args.get("q") or "").strip()
    if len(q) < 2:
        return jsonify({"results": []})
    try:
        results = yt.search_channel_suggestions(q, max_results=6)
        return jsonify({"results": results})
    except Exception as exc:
        return _err(f"Could not search YouTube right now: {exc}", 502)


@bp.route("/api/channels/add", methods=["POST"])
def add_channel():
    body = request.get_json(silent=True) or {}
    query = str(body.get("query") or body.get("q") or "").strip()
    channel_id = str(body.get("channel_id") or "").strip() or None
    mark_as_mine = bool(body.get("is_mine", False))
    fetch_catalog = bool(body.get("fetch_videos", True))

    if not query and not channel_id:
        return _err("Paste a channel link, @handle, or name.")

    existing = db.load_channels()
    if len(existing) >= yt.MAX_CHANNELS:
        return _err(f"You can track up to {yt.MAX_CHANNELS} channels.", 400)

    try:
        ch_data, err = yt.fetch_full_channel(query=query or None, channel_id=channel_id)
    except Exception as exc:
        return _err(f"Could not read channel from YouTube: {exc}", 502)
    if err or not ch_data:
        return _err(err or "Channel not found.", 404)

    # Already tracked?
    found = next((c for c in existing if c["id"] == ch_data["id"]), None)
    if found:
        if mark_as_mine:
            db.set_mine_channel(found["id"])
            found["is_mine"] = True
            found["is_primary"] = True
            shared.invalidate_ideas_cache()
        return jsonify({"success": True, "channel": found, "already_added": True})

    ch_data["is_mine"] = mark_as_mine
    ch_data["is_primary"] = mark_as_mine
    ch_data["added_at"] = datetime.now(timezone.utc).isoformat()

    try:
        if mark_as_mine:
            for c in existing:
                if c.get("is_mine"):
                    db.update_channel(c["id"], {"is_mine": False, "is_primary": False})
        saved = db.add_channel(ch_data)
        db.save_channel_snapshot(
            saved["id"],
            int(saved.get("subscribers_raw") or 0),
            int(saved.get("total_views_raw") or 0),
        )
    except Exception as exc:
        return _err(f"Could not save channel: {exc}", 500)

    loaded_count = 0
    if fetch_catalog:
        try:
            max_v = 500 if mark_as_mine else 150
            vids = yt.fetch_videos(saved["id"], max_videos=max_v)
            loaded_count = db.upsert_videos(saved["id"], vids)
            shared.set_channel_videos_cache(saved["id"], vids)
        except Exception as exc:
            print(f"[channels] Initial video load skipped for {saved['id']}: {exc}")

    shared.invalidate_ideas_cache()
    return jsonify({"success": True, "channel": saved, "videos_loaded": loaded_count}), 201


@bp.route("/api/channels/<channel_id>", methods=["DELETE"])
def remove_channel(channel_id: str):
    try:
        db.delete_channel(channel_id)
        shared.invalidate_channel_cache(channel_id)
        return jsonify({"success": True})
    except Exception as exc:
        return _err(f"Could not remove channel: {exc}", 500)


@bp.route("/api/channels/<channel_id>/set-mine", methods=["POST"])
def set_mine(channel_id: str):
    channels = db.set_mine_channel(channel_id)
    shared.invalidate_ideas_cache()
    target = next((c for c in channels if c["id"] == channel_id), None)
    if not target:
        return _err("Channel not found.", 404)
    return jsonify({"success": True, "channel": target, "channels": channels})


@bp.route("/api/channels/<channel_id>/refresh", methods=["POST"])
def refresh_channel(channel_id: str):
    body = request.get_json(silent=True) or {}
    channels = db.load_channels()
    existing = next((c for c in channels if c["id"] == channel_id), None)
    if not existing:
        return _err("Channel not found.", 404)

    try:
        fresh, err = yt.fetch_full_channel(channel_id=channel_id)
        if err or not fresh:
            return _err(err or "Could not refresh channel.", 404)
        fresh["is_mine"] = bool(existing.get("is_mine"))
        fresh["is_primary"] = bool(existing.get("is_mine"))
        db.update_channel(channel_id, {
            k: v for k, v in fresh.items()
            if k not in ("id", "added_at")
        })
        db.save_channel_snapshot(
            channel_id,
            int(fresh.get("subscribers_raw") or 0),
            int(fresh.get("total_views_raw") or 0),
        )
        max_v = int(body.get("max_videos") or (500 if existing.get("is_mine") else 150))
        max_v = max(10, min(500, max_v))
        vids = yt.fetch_videos(channel_id, max_videos=max_v)
        saved_vids = db.upsert_videos(channel_id, vids)
        shared.set_channel_videos_cache(channel_id, vids)
        return jsonify({
            "success": True,
            "channel": fresh,
            "videos_loaded": saved_vids,
        })
    except Exception as exc:
        return _err(f"Could not update data: {exc}", 502)


@bp.route("/api/channels/<channel_id>/detail", methods=["GET"])
def channel_detail(channel_id: str):
    """Data for the 3-tab Channel page: Videos, Their hits, Upload habits."""
    channels = db.load_channels()
    ch = next((c for c in channels if c["id"] == channel_id), None)
    if not ch:
        return _err("Channel not found.", 404)

    with ThreadPoolExecutor(max_workers=3) as pool:
        f_vids = pool.submit(shared.get_channel_videos_cached, channel_id, False)
        f_snaps = pool.submit(db.load_video_snapshots, 35, channel_id)
        f_growth = pool.submit(db.load_snapshots, channel_id)
        vids = f_vids.result()
        snapshots = f_snaps.result()
        growth_map = f_growth.result()

    usual, sample_n = ideas.compute_usual_views(vids)
    annotated = ideas.annotate_videos_with_baseline(
        vids, usual, ch.get("name", ""), video_snapshots=snapshots
    )
    hits = sorted(
        [v for v in annotated if v.get("is_hit")],
        key=lambda v: float(v.get("multiplier") or 0),
        reverse=True,
    )

    # Upload habits — only shown when channel has at least 20 loaded videos
    habits = None
    long_vids = [v for v in annotated if not v.get("is_short") and v.get("date")]
    if len(annotated) >= 20:
        day_counts = Counter()
        day_views: dict[str, list[int]] = {}
        dates = []
        for v in long_vids or annotated:
            dt = ideas._parse_iso_dt(v.get("published_at") or v.get("date"))
            if not dt:
                continue
            dates.append(dt)
            day = dt.strftime("%A")
            day_counts[day] += 1
            if not v.get("too_new"):
                day_views.setdefault(day, []).append(int(v.get("view_count") or 0))
        dates.sort(reverse=True)
        uploads_per_month = None
        if len(dates) >= 2:
            span_days = max(14.0, (dates[0] - dates[min(len(dates) - 1, 19)]).total_seconds() / 86400.0)
            sample = min(len(dates), 20)
            uploads_per_month = round((sample / span_days) * 30.0, 1)
        best_day = None
        best_day_median = None
        for day, views_list in day_views.items():
            if len(views_list) >= 3:
                med = int(sorted(views_list)[len(views_list) // 2])
                if best_day_median is None or med > best_day_median:
                    best_day = day
                    best_day_median = med
        habits = {
            "sample_count": len(annotated),
            "uploads_per_month": uploads_per_month,
            "best_day": best_day,
            "best_day_median": best_day_median,
            "day_counts": dict(day_counts),
        }

    # Duration sweet-spot buckets across eligible long videos
    bucket_defs = [
        ("under_5", "Under 5 min", 1, 299),
        ("5_10", "5 – 10 min", 300, 599),
        ("10_20", "10 – 20 min", 600, 1199),
        ("over_20", "20+ min", 1200, 999999),
    ]
    duration_buckets = []
    for key, label, lo, hi in bucket_defs:
        b_vids = [
            v for v in long_vids
            if (not v.get("too_new") or v.get("is_early_breakout"))
            and lo <= int(v.get("duration_secs") or 0) <= hi
        ]
        if not b_vids:
            continue
        b_views = sorted(int(v.get("view_count") or 0) for v in b_vids)
        b_hits = sum(1 for v in b_vids if v.get("is_hit"))
        duration_buckets.append({
            "key": key,
            "label": label,
            "count": len(b_vids),
            "median_views": b_views[len(b_views) // 2],
            "hits": b_hits,
            "hit_rate_pct": int(round((b_hits / len(b_vids)) * 100)),
        })

    # Long vs Shorts performance split
    short_vids = [v for v in annotated if v.get("is_short")]
    def _fmt_summary(vlist):
        if not vlist:
            return {"count": 0, "median_views": 0, "avg_like_rate_pct": None}
        vs = sorted(int(v.get("view_count") or 0) for v in vlist)
        lr = [float(v.get("like_rate_pct") or 0) for v in vlist if float(v.get("like_rate_pct") or 0) > 0]
        return {
            "count": len(vlist),
            "median_views": vs[len(vs) // 2],
            "avg_like_rate_pct": round(sum(lr) / len(lr), 2) if lr else None,
        }

    # Top recurring hit topics / phrases on this channel (deduping reversed word pairs)
    ignored = ideas.build_channel_name_tokens(channels)
    pillar_counts: Counter = Counter()
    pillar_display: dict[tuple[str, ...], str] = {}
    for h in hits:
        if h.get("ai_topic"):
            txt = str(h["ai_topic"]).strip()
            key = tuple(sorted(txt.lower().split()))
            pillar_counts[key] += 1
            pillar_display.setdefault(key, txt)
        else:
            seen_keys = set()
            for p in ideas.extract_phrases(h.get("title", ""), ignored):
                words = p.split()
                if all(w in ideas.GENERIC_SINGLE_WORDS for w in words):
                    continue
                key = tuple(sorted(words))
                if key not in seen_keys:
                    seen_keys.add(key)
                    pillar_counts[key] += 1
                    pillar_display.setdefault(key, p.title())
    top_hit_pillars = [
        {"topic": pillar_display[k], "hits": c}
        for k, c in pillar_counts.most_common(8)
        if c >= 2
    ]
    if not top_hit_pillars:
        top_hit_pillars = [{"topic": pillar_display[k], "hits": c} for k, c in pillar_counts.most_common(6)]

    growth_snapshots = growth_map.get(channel_id, [])[-30:]
    slim_videos = [_slim_channel_video(v) for v in annotated]

    return jsonify({
        "channel": ch,
        "usual_views": usual,
        "usual_sample_size": sample_n,
        "videos": slim_videos,
        "hit_count": len(hits),
        "habits": habits,
        "duration_buckets": duration_buckets,
        "format_split": {
            "long": _fmt_summary(long_vids),
            "short": _fmt_summary(short_vids),
        },
        "top_hit_pillars": top_hit_pillars,
        "growth_snapshots": growth_snapshots,
        "loaded_videos": len(slim_videos),
    })


@bp.route("/api/channels/compare", methods=["POST"])
def compare_channels():
    body = request.get_json(silent=True) or {}
    ids = [str(x) for x in (body.get("channel_ids") or [])][:3]
    if len(ids) < 2:
        return _err("Pick 2 or 3 channels to compare.")
    channels = db.load_channels()
    payload = shared.get_ideas_payload()
    summaries = payload.get("channel_summaries") or {}
    selected = []
    for ch in channels:
        if ch["id"] in ids:
            s = summaries.get(ch["id"], {})
            selected.append({
                "id": ch["id"],
                "name": ch.get("name", ""),
                "logo_url": ch.get("logo_url", ""),
                "is_mine": bool(ch.get("is_mine")),
                "subscribers_raw": int(ch.get("subscribers_raw") or 0),
                "total_videos_raw": int(ch.get("total_videos_raw") or 0),
                "usual_views": s.get("usual_views"),
                "views_per_sub_pct": s.get("views_per_sub_pct"),
                "hit_rate_pct": s.get("hit_rate_pct"),
                "uploads_per_month": s.get("uploads_per_month"),
                "best_velocity": s.get("best_velocity"),
                "latest_upload": s.get("latest_upload") or "",
                "latest_hit": s.get("latest_hit"),
            })
    return jsonify({"channels": selected})


@bp.route("/api/img-proxy", methods=["GET"])
def img_proxy():
    url = (request.args.get("url") or "").strip()
    if not url:
        return "", 400
    parsed = urllib.parse.urlparse(url)
    allowed_hosts = ("yt3.ggpht.com", "yt3.googleusercontent.com", "i.ytimg.com", "i9.ytimg.com")
    if parsed.scheme not in ("http", "https") or not any(parsed.netloc.endswith(h) for h in allowed_hosts):
        return "", 403

    now = time.time()
    with _img_cache_lock:
        cached = _img_cache.get(url)
        if cached and (now - cached["ts"] < _IMG_CACHE_TTL):
            return Response(cached["data"], mimetype=cached["mime"])
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "YTTracker/1.0"})
        with urllib.request.urlopen(req, timeout=6) as resp:
            data = resp.read()
            mime = resp.headers.get("Content-Type", "image/jpeg").split(";")[0]
            with _img_cache_lock:
                _img_cache[url] = {"data": data, "mime": mime, "ts": now}
            return Response(data, mimetype=mime)
    except Exception:
        return "", 404


@bp.route("/api/export/csv", methods=["GET"])
def export_csv():
    channels = db.load_channels()
    payload = shared.get_ideas_payload()
    summaries = payload.get("channel_summaries") or {}
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(["Name", "Handle", "Is Mine", "Subscribers", "Usual Views", "Total Videos", "Last Upload", "Latest Hit"])
    for ch in channels:
        s = summaries.get(ch["id"], {})
        hit = s.get("latest_hit") or {}
        writer.writerow([
            ch.get("name", ""),
            ch.get("handle", ""),
            "Yes" if ch.get("is_mine") else "No",
            ch.get("subscribers_raw", 0),
            s.get("usual_views") or "",
            ch.get("total_videos_raw", 0),
            s.get("latest_upload") or "",
            f'{hit.get("title", "")} ({hit.get("multiplier", "")}x)' if hit else "",
        ])
    return Response(
        out.getvalue(),
        mimetype="text/csv; charset=utf-8",
        headers={"Content-Disposition": "attachment; filename=yt-tracker-channels.csv"},
    )
