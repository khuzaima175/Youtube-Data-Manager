"""
routes/shared.py — Small shared helpers and in-memory cache for routes.
"""

from __future__ import annotations

import threading
import time
from typing import Any

import db
import ideas

_cache_lock = threading.Lock()
_videos_cache: dict[str, dict[str, Any]] = {}
_ideas_cache: dict[str, Any] = {"data": None, "ts": 0.0}
_last_fallback_sync: str | None = None
VIDEOS_CACHE_TTL = 10 * 60
IDEAS_CACHE_TTL = 5 * 60


def invalidate_ideas_cache() -> None:
    with _cache_lock:
        _ideas_cache["data"] = None
        _ideas_cache["ts"] = 0.0


def invalidate_channel_cache(channel_id: str | None = None) -> None:
    with _cache_lock:
        if channel_id:
            _videos_cache.pop(channel_id, None)
        else:
            _videos_cache.clear()
        _ideas_cache["data"] = None
        _ideas_cache["ts"] = 0.0


def _fetch_videos_fallback(channel_id: str, is_mine: bool = False) -> list[dict[str, Any]]:
    """If the Supabase videos table is missing or empty, pull videos straight from YouTube and cache in memory."""
    global _last_fallback_sync
    import os
    if not os.getenv("YOUTUBE_API_KEY") or os.getenv("PYTEST_CURRENT_TEST"):
        return []
    try:
        from datetime import datetime, timezone
        import youtube_client as yt
        max_v = 200 if is_mine else 100
        vids = yt.fetch_videos(channel_id, max_videos=max_v)
        if vids:
            _last_fallback_sync = datetime.now(timezone.utc).isoformat()
            db.upsert_videos(channel_id, vids)
        return vids
    except Exception as exc:
        print(f"[shared] YouTube fallback failed for {channel_id}: {exc}")
        return []


def get_channel_videos_cached(channel_id: str) -> list[dict[str, Any]]:
    now = time.time()
    with _cache_lock:
        en = _videos_cache.get(channel_id)
        if en and en["data"] and (now - en["ts"] < VIDEOS_CACHE_TTL):
            return en["data"]
    vids = db.load_videos(channel_id=channel_id, limit=1000)
    if not vids:
        channels = db.load_channels()
        ch = next((c for c in channels if c["id"] == channel_id), None)
        vids = _fetch_videos_fallback(channel_id, is_mine=bool((ch or {}).get("is_mine")))
    with _cache_lock:
        _videos_cache[channel_id] = {"data": vids, "ts": now}
    return vids


def set_channel_videos_cache(channel_id: str, videos: list[dict[str, Any]]) -> None:
    with _cache_lock:
        _videos_cache[channel_id] = {"data": videos, "ts": time.time()}
        _ideas_cache["data"] = None
        _ideas_cache["ts"] = 0.0


def get_videos_map(channels: list[dict[str, Any]]) -> dict[str, list[dict[str, Any]]]:
    """Load videos for all tracked channels cleanly, falling back to YouTube API if DB videos table is absent/empty."""
    now = time.time()
    missing = False
    with _cache_lock:
        for ch in channels:
            cid = ch["id"]
            en = _videos_cache.get(cid)
            if not en or not en["data"] or (now - en["ts"] >= VIDEOS_CACHE_TTL):
                missing = True
                break
    if missing and channels:
        all_vids = db.load_videos(limit=15000)
        grouped: dict[str, list[dict[str, Any]]] = {ch["id"]: [] for ch in channels}
        for v in all_vids:
            cid = v.get("channel_id")
            if cid in grouped:
                grouped[cid].append(v)
        # Fallback to YouTube API for any channel with 0 DB videos (e.g. migration not run yet)
        for ch in channels:
            cid = ch["id"]
            if not grouped.get(cid):
                with _cache_lock:
                    en = _videos_cache.get(cid)
                    if en and en["data"] and (now - en["ts"] < 60 * 60):
                        grouped[cid] = en["data"]
                        continue
                fetched = _fetch_videos_fallback(cid, is_mine=bool(ch.get("is_mine")))
                if fetched:
                    grouped[cid] = fetched
        with _cache_lock:
            for cid, vids in grouped.items():
                _videos_cache[cid] = {"data": vids, "ts": now}
        return grouped

    with _cache_lock:
        return {ch["id"]: list((_videos_cache.get(ch["id"]) or {}).get("data") or []) for ch in channels}


def get_ideas_payload(force: bool = False) -> dict[str, Any]:
    now = time.time()
    if not force:
        with _cache_lock:
            if _ideas_cache["data"] is not None and (now - _ideas_cache["ts"] < IDEAS_CACHE_TTL):
                return _ideas_cache["data"]

    channels = db.load_channels()
    videos_map = get_videos_map(channels)
    dismissed = db.list_dismissed_ideas()
    settings = db.load_app_settings()
    ignored_words = settings.get("ignored_words") if isinstance(settings.get("ignored_words"), list) else []

    payload = ideas.build_ideas_payload(
        channels=channels,
        videos_by_channel=videos_map,
        dismissed_ids=dismissed,
        ignored_words=ignored_words,
    )
    payload["last_updated"] = db.load_last_video_sync() or _last_fallback_sync
    payload["channels"] = channels
    with _cache_lock:
        _ideas_cache["data"] = payload
        _ideas_cache["ts"] = now
    return payload
