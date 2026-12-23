"""
routes/shared.py — Small shared helpers and in-memory cache for routes.
"""

from __future__ import annotations

import os
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Any

import ai
import db
import ideas

_cache_lock = threading.Lock()
_ideas_build_lock = threading.Lock()
_videos_cache: dict[str, dict[str, Any]] = {}
_ideas_cache: dict[str, Any] = {"data": None, "ts": 0.0}
_last_fallback_sync: str | None = None
_enrich_running = False
_enrich_last_ts = 0.0
_warmup_started = False
VIDEOS_CACHE_TTL = 10 * 60
IDEAS_CACHE_TTL = 5 * 60
ENRICH_COOLDOWN_SECS = 180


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
    db.invalidate_read_cache()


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


def get_channel_videos_cached(
    channel_id: str,
    include_embeddings: bool = False,
) -> list[dict[str, Any]]:
    now = time.time()
    with _cache_lock:
        en = _videos_cache.get(channel_id)
        if en and en["data"] and (now - en["ts"] < VIDEOS_CACHE_TTL):
            if not include_embeddings or en.get("has_embeddings", True):
                return en["data"]
    vids = db.load_videos(channel_id=channel_id, limit=1000, include_embeddings=include_embeddings)
    if not vids:
        channels = db.load_channels()
        ch = next((c for c in channels if c["id"] == channel_id), None)
        vids = _fetch_videos_fallback(channel_id, is_mine=bool((ch or {}).get("is_mine")))
    with _cache_lock:
        # Never overwrite a full-embedding cache entry with a slim read
        existing = _videos_cache.get(channel_id)
        if existing and existing.get("has_embeddings") and not include_embeddings and (now - existing["ts"] < VIDEOS_CACHE_TTL):
            return existing["data"]
        _videos_cache[channel_id] = {
            "data": vids,
            "ts": now,
            "has_embeddings": include_embeddings,
        }
    return vids


def set_channel_videos_cache(channel_id: str, videos: list[dict[str, Any]]) -> None:
    with _cache_lock:
        _videos_cache[channel_id] = {"data": videos, "ts": time.time(), "has_embeddings": False}
        _ideas_cache["data"] = None
        _ideas_cache["ts"] = 0.0


def _has_fresh_full_videos_cache(channels: list[dict[str, Any]] | None = None) -> bool:
    now = time.time()
    with _cache_lock:
        if channels is None:
            if not _videos_cache:
                return False
            return all(
                en.get("data") and en.get("has_embeddings", True) and (now - en["ts"] < VIDEOS_CACHE_TTL)
                for en in _videos_cache.values()
            )
        for ch in channels:
            en = _videos_cache.get(ch["id"])
            if not en or not en["data"] or not en.get("has_embeddings", True) or (now - en["ts"] >= VIDEOS_CACHE_TTL):
                return False
        return True


def get_videos_map(
    channels: list[dict[str, Any]],
    preloaded_all_videos: list[dict[str, Any]] | None = None,
) -> dict[str, list[dict[str, Any]]]:
    """Load videos for all tracked channels cleanly, falling back to YouTube API if DB videos table is absent/empty."""
    now = time.time()
    missing = not _has_fresh_full_videos_cache(channels)
    if (missing or preloaded_all_videos is not None) and channels:
        all_vids = preloaded_all_videos if preloaded_all_videos is not None else db.load_videos(limit=15000, include_embeddings=True)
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
                _videos_cache[cid] = {"data": vids, "ts": now, "has_embeddings": True}
        return grouped

    with _cache_lock:
        return {ch["id"]: list((_videos_cache.get(ch["id"]) or {}).get("data") or []) for ch in channels}


def enrich_videos_with_ai(
    channels: list[dict[str, Any]] | None = None,
    videos_map: dict[str, list[dict[str, Any]]] | None = None,
    max_embed: int = 128,
    max_tag: int = 40,
) -> dict[str, Any]:
    """
    Synchronously compute missing Gemini Embedding 2 vectors and batched
    Gemini 3.5 Flash-Lite topic/angle tags, then invalidate ideas cache.
    Safe no-op when no Gemini API key is configured.
    """
    if not ai.status_payload().get("configured"):
        return {"embedded": 0, "tagged": 0, "configured": False}

    chs = channels if channels is not None else db.load_channels()
    vmap = videos_map if videos_map is not None else get_videos_map(chs)
    if not chs:
        return {"embedded": 0, "tagged": 0, "configured": True}

    # Identify hits first so hits + own videos get embedded with top priority
    hit_vids: list[dict[str, Any]] = []
    all_vids: list[dict[str, Any]] = []
    my_ch = next((c for c in chs if c.get("is_mine") or c.get("is_primary")), None)
    my_id = my_ch["id"] if my_ch else None

    for ch in chs:
        cid = ch["id"]
        vids = vmap.get(cid, [])
        usual, _ = ideas.compute_usual_views(vids)
        annotated = ideas.annotate_videos_with_baseline(vids, usual, ch.get("name", ""))
        by_id = {str(v.get("id")): v for v in vids}
        for av in annotated:
            vid = str(av.get("id") or "")
            raw = by_id.get(vid)
            if not raw:
                continue
            if av.get("is_hit"):
                raw["is_hit"] = True
                raw["age_adjusted_multiplier"] = av.get("age_adjusted_multiplier")
                raw["multiplier"] = av.get("multiplier")
                if cid != my_id:
                    hit_vids.append(raw)
            all_vids.append(raw)

    hit_ids = {str(v["id"]) for v in hit_vids if v.get("id")}
    # Embed competitor hits + own videos + recent competitor videos
    my_vids = [v for v in vmap.get(my_id, [])] if my_id else []
    prioritized = hit_vids + my_vids + [v for v in all_vids if str(v.get("id")) not in hit_ids]
    seen: set[str] = set()
    deduped = []
    for v in prioritized:
        vid = str(v.get("id") or "")
        if vid and vid not in seen:
            seen.add(vid)
            deduped.append(v)

    embedded = ai.ensure_video_embeddings(deduped, max_to_embed=max_embed, multimodal_hit_ids=hit_ids)
    tagged = ai.ensure_hit_video_tags(hit_vids, max_to_tag=max_tag)
    if embedded or tagged:
        invalidate_ideas_cache()
    return {"embedded": embedded, "tagged": tagged, "configured": True}


def _maybe_trigger_bg_enrich(channels: list[dict[str, Any]], videos_map: dict[str, list[dict[str, Any]]]) -> None:
    """Kick off a non-blocking background AI enrichment pass if untagged hits or unembedded videos exist."""
    global _enrich_running, _enrich_last_ts
    if os.getenv("PYTEST_CURRENT_TEST"):
        return
    if not ai.status_payload().get("configured"):
        return
    now = time.time()
    with _cache_lock:
        if _enrich_running or (now - _enrich_last_ts < ENRICH_COOLDOWN_SECS):
            return
        has_missing = any(
            not v.get("embedding")
            for vids in videos_map.values()
            for v in vids[:40]
            if not v.get("is_short")
        )
        if not has_missing:
            return
        _enrich_running = True
        _enrich_last_ts = now

    def _worker():
        global _enrich_running
        try:
            enrich_videos_with_ai(channels=channels, videos_map=videos_map, max_embed=96, max_tag=30)
        except Exception as exc:
            print(f"[shared] background AI enrich skipped: {exc}")
        finally:
            with _cache_lock:
                _enrich_running = False

    threading.Thread(target=_worker, daemon=True).start()


def get_ideas_payload(force: bool = False) -> dict[str, Any]:
    now = time.time()
    if not force:
        with _cache_lock:
            if _ideas_cache["data"] is not None and (now - _ideas_cache["ts"] < IDEAS_CACHE_TTL):
                return _ideas_cache["data"]

    # Single-flight lock so concurrent cold requests share one DB load instead of stamping Supabase.
    with _ideas_build_lock:
        now = time.time()
        if not force:
            with _cache_lock:
                if _ideas_cache["data"] is not None and (now - _ideas_cache["ts"] < IDEAS_CACHE_TTL):
                    return _ideas_cache["data"]

        in_pytest = bool(os.getenv("PYTEST_CURRENT_TEST"))
        preloaded_vids: list[dict[str, Any]] | None = None

        if in_pytest:
            channels = db.load_channels()
            videos_map = get_videos_map(channels)
            dismissed = db.list_dismissed_ideas()
            settings = db.load_app_settings()
            snapshots: dict[str, list[dict[str, Any]]] = {}
        else:
            need_videos = force or not _has_fresh_full_videos_cache()
            with ThreadPoolExecutor(max_workers=5) as pool:
                f_channels = pool.submit(db.load_channels)
                f_dismissed = pool.submit(db.list_dismissed_ideas)
                f_settings = pool.submit(db.load_app_settings)
                f_snaps = pool.submit(db.load_video_snapshots, 35)
                f_vids = pool.submit(db.load_videos, None, 15000, True) if need_videos else None

                channels = f_channels.result()
                dismissed = f_dismissed.result()
                settings = f_settings.result()
                snapshots = f_snaps.result()
                if f_vids is not None:
                    preloaded_vids = f_vids.result()
            videos_map = get_videos_map(channels, preloaded_all_videos=preloaded_vids)

        ignored_words = settings.get("ignored_words") if isinstance(settings.get("ignored_words"), list) else []

        # Derive last_updated directly from loaded videos to skip an extra Supabase round-trip.
        last_sync = None
        for vids in videos_map.values():
            for v in vids:
                ts = v.get("last_synced_at")
                if ts and (last_sync is None or ts > last_sync):
                    last_sync = ts
        if not last_sync:
            last_sync = db.load_last_video_sync() or _last_fallback_sync

        payload = ideas.build_ideas_payload(
            channels=channels,
            videos_by_channel=videos_map,
            dismissed_ids=dismissed,
            ignored_words=ignored_words,
            video_snapshots=snapshots,
        )
        payload["last_updated"] = last_sync
        payload["channels"] = channels
        with _cache_lock:
            _ideas_cache["data"] = payload
            _ideas_cache["ts"] = time.time()

    _maybe_trigger_bg_enrich(channels, videos_map)
    return payload


def start_background_warmup() -> None:
    """Warm server caches in a daemon thread right after process boot so the first visitor sees fast loads."""
    global _warmup_started
    if os.getenv("PYTEST_CURRENT_TEST") or "pytest" in sys.modules or os.getenv("DISABLE_BOOT_WARMUP") == "1":
        return
    if not db.is_db_configured():
        return
    with _cache_lock:
        if _warmup_started:
            return
        _warmup_started = True

    def _warm():
        try:
            t0 = time.time()
            with ThreadPoolExecutor(max_workers=4) as pool:
                f1 = pool.submit(get_ideas_payload)
                f2 = pool.submit(db.list_plan_items)
                f3 = pool.submit(db.get_daily_quota_spend)
                f4 = pool.submit(db.load_snapshots)
                f1.result()
                f2.result()
                f3.result()
                f4.result()
            print(f"[shared] Boot cache warm-up complete in {(time.time() - t0):.2f}s")
        except Exception as exc:
            print(f"[shared] Boot cache warm-up skipped: {exc}")

    threading.Thread(target=_warm, daemon=True, name="boot-warmup").start()
