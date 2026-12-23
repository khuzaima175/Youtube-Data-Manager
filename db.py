"""
db.py — All Supabase database reads and writes for YT Tracker.

Tables used:
  - channels (with is_mine flag, backward-compatible with is_primary)
  - videos
  - snapshots (channel daily stats)
  - video_snapshots (daily view counts for videos under 60 days old)
  - plan_items (My Plan cards)
  - dismissed_ideas ("Not interested" ideas)
  - app_settings (replaces settings.json on disk)
  - quota_ledger (YouTube API daily unit counter)
"""

from __future__ import annotations

import json
import os
import threading
import time
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from supabase import Client, create_client

_local = threading.local()

# Short-TTL thread-safe read cache for small/frequently-read Supabase tables.
_read_cache_lock = threading.Lock()
_read_cache: dict[str, tuple[float, Any]] = {}
READ_CACHE_TTL = 5 * 60
PLAN_CACHE_TTL = 2 * 60
QUOTA_CACHE_TTL = 60

# Explicit column list excluding the heavy 768-dim `embedding` vector for non-clustering reads.
_VIDEO_SLIM_COLS = (
    "video_id,channel_id,title,published_at,duration_seconds,views,likes,comments,"
    "thumbnail_url,thumbnail_width,thumbnail_height,is_short,last_synced_at,"
    "description,tags,category_id,ai_topic,ai_angle,ai_audience,ai_hook"
)


def _cache_disabled() -> bool:
    return bool(os.getenv("PYTEST_CURRENT_TEST"))


def _cache_get(key: str, ttl: float = READ_CACHE_TTL) -> tuple[bool, Any]:
    if _cache_disabled():
        return False, None
    now = time.time()
    with _read_cache_lock:
        entry = _read_cache.get(key)
        if entry and (now - entry[0] < ttl):
            return True, entry[1]
    return False, None


def _cache_set(key: str, value: Any) -> None:
    if _cache_disabled():
        return
    with _read_cache_lock:
        _read_cache[key] = (time.time(), value)


def invalidate_read_cache(*prefixes: str) -> None:
    """Clear all cached DB reads or only keys matching any prefix."""
    with _read_cache_lock:
        if not prefixes:
            _read_cache.clear()
            return
        for k in list(_read_cache.keys()):
            if any(k == p or k.startswith(p) for p in prefixes):
                _read_cache.pop(k, None)

# In-memory fallback only if Supabase tables have not been created yet.
_mem_settings: dict[str, Any] = {}
_mem_plan: dict[str, dict[str, Any]] = {}
_mem_dismissed: dict[str, dict[str, Any]] = {}
_mem_quota: dict[str, int] = {}
_mem_lock = threading.Lock()

# Local disk fallback cache for v5 intelligence fields (embeddings, AI tags,
# descriptions/tags, deep analyses, autocomplete) before migration_v5_intelligence.sql is run.
_CACHE_DIR = Path(__file__).resolve().parent / ".cache"
_INTEL_CACHE_PATH = _CACHE_DIR / "intelligence_cache.json"
_intel_cache_lock = threading.Lock()
_intel_cache_mem: dict[str, Any] | None = None

DEFAULT_APP_SETTINGS: dict[str, Any] = {
    "gemini_api_key": "",
    "gemini_model": "gemini-3.5-flash-lite",
    "ignored_words": [],
    "setup_done": False,
}


def _load_local_intel_cache() -> dict[str, Any]:
    global _intel_cache_mem
    with _intel_cache_lock:
        if _intel_cache_mem is not None:
            return _intel_cache_mem
        base = {
            "video_meta": {},
            "embeddings": {},
            "ai_tags": {},
            "idea_analyses": {},
            "search_demand": {},
        }
        try:
            if _INTEL_CACHE_PATH.exists():
                loaded = json.loads(_INTEL_CACHE_PATH.read_text(encoding="utf-8"))
                if isinstance(loaded, dict):
                    for k in base:
                        if isinstance(loaded.get(k), dict):
                            base[k] = loaded[k]
        except Exception:
            pass
        _intel_cache_mem = base
        return _intel_cache_mem


def _save_local_intel_cache() -> None:
    with _intel_cache_lock:
        if _intel_cache_mem is None:
            return
        try:
            _CACHE_DIR.mkdir(parents=True, exist_ok=True)
            tmp = _INTEL_CACHE_PATH.with_suffix(".tmp")
            tmp.write_text(json.dumps(_intel_cache_mem), encoding="utf-8")
            tmp.replace(_INTEL_CACHE_PATH)
        except Exception:
            pass


def get_sb() -> Client:
    """Return a thread-local cached Supabase client."""
    url = os.getenv("SUPABASE_URL", "")
    key = os.getenv("SUPABASE_SERVICE_KEY", "")
    if not url or not key:
        raise ValueError("SUPABASE_URL and SUPABASE_SERVICE_KEY must be set.")
    cached_url = getattr(_local, "sb_url", None)
    if not hasattr(_local, "sb") or cached_url != url:
        _local.sb = create_client(url, key)
        _local.sb_url = url
    return _local.sb


def is_db_configured() -> bool:
    return bool(os.getenv("SUPABASE_URL") and os.getenv("SUPABASE_SERVICE_KEY"))


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _normalize_channel(row: dict[str, Any]) -> dict[str, Any]:
    out = dict(row)
    mine = bool(out.get("is_mine")) if "is_mine" in out and out.get("is_mine") is not None else bool(out.get("is_primary"))
    out["is_mine"] = mine
    out["is_primary"] = mine
    return out


# ── Channels ──────────────────────────────────────────────────────────────────

def load_channels() -> list[dict[str, Any]]:
    hit, cached = _cache_get("channels")
    if hit:
        return [dict(c) for c in cached]
    try:
        sb = get_sb()
        r = sb.table("channels").select("*").order("added_at").execute()
        out = [_normalize_channel(row) for row in (r.data or [])]
        _cache_set("channels", out)
        return [dict(c) for c in out]
    except Exception as exc:
        print(f"[db] load_channels failed: {exc}")
        return []


def add_channel(channel: dict[str, Any]) -> dict[str, Any]:
    payload = dict(channel)
    mine = bool(payload.get("is_mine") or payload.get("is_primary"))
    payload["is_primary"] = mine
    payload["is_mine"] = mine
    sb = get_sb()
    try:
        sb.table("channels").insert(payload).execute()
    except Exception as exc:
        # Backward-compat if is_mine column migration hasn't run yet
        if "is_mine" in str(exc):
            payload.pop("is_mine", None)
            sb.table("channels").insert(payload).execute()
        else:
            raise
    invalidate_read_cache("channels")
    return _normalize_channel({**payload, "is_mine": mine})


def update_channel(channel_id: str, fields: dict[str, Any]) -> None:
    payload = dict(fields)
    if "is_mine" in payload:
        payload["is_primary"] = bool(payload["is_mine"])
    sb = get_sb()
    try:
        sb.table("channels").update(payload).eq("id", channel_id).execute()
    except Exception as exc:
        if "is_mine" in str(exc):
            payload.pop("is_mine", None)
            sb.table("channels").update(payload).eq("id", channel_id).execute()
        else:
            raise
    invalidate_read_cache("channels")


def set_mine_channel(channel_id: str) -> list[dict[str, Any]]:
    """Mark one channel as yours and clear the flag on all others."""
    channels = load_channels()
    target_exists = any(c["id"] == channel_id for c in channels)
    if not target_exists:
        return channels
    for ch in channels:
        is_target = ch["id"] == channel_id
        if bool(ch.get("is_mine")) != is_target or bool(ch.get("is_primary")) != is_target:
            update_channel(ch["id"], {"is_mine": is_target, "is_primary": is_target})
            ch["is_mine"] = is_target
            ch["is_primary"] = is_target
    invalidate_read_cache("channels")
    return channels


def delete_channel(channel_id: str) -> None:
    sb = get_sb()
    sb.table("channels").delete().eq("id", channel_id).execute()
    invalidate_read_cache("channels", "snapshots:", "video_snapshots:")


# ── Videos ────────────────────────────────────────────────────────────────────

def upsert_videos(channel_id: str, videos: list[dict[str, Any]]) -> int:
    """Persist video rows to Supabase videos table in batches of 100 (backward-compatible with pre-v5 schema)."""
    if not videos:
        return 0
    now_iso = _now_iso()
    rich_rows = []
    core_rows = []
    cache = _load_local_intel_cache()
    meta_dirty = False
    for v in videos:
        vid_id = v.get("id") or v.get("video_id")
        if not vid_id:
            continue
        pub = v.get("published_at") or v.get("date") or ""
        if pub and len(pub) == 10:
            pub = f"{pub}T00:00:00Z"
        if not pub:
            continue
        desc = str(v.get("description") or "")[:600]
        tags = v.get("tags") if isinstance(v.get("tags"), list) else []
        cat_id = str(v.get("category_id") or "")
        core = {
            "video_id": str(vid_id),
            "channel_id": channel_id,
            "title": str(v.get("title") or ""),
            "published_at": pub,
            "duration_seconds": int(v.get("duration_secs") or v.get("duration_seconds") or 0),
            "views": int(v.get("view_count") if v.get("view_count") is not None else (v.get("views_raw") or 0)),
            "likes": int(v.get("like_count") or 0),
            "comments": int(v.get("comment_count") or 0),
            "thumbnail_url": str(v.get("thumb") or v.get("thumbnail_url") or ""),
            "thumbnail_width": int(v.get("thumbnail_width") or 0),
            "thumbnail_height": int(v.get("thumbnail_height") or 0),
            "is_short": bool(v.get("is_short", False)),
            "last_synced_at": now_iso,
        }
        core_rows.append(core)
        rich_rows.append({
            **core,
            "description": desc,
            "tags": tags[:15],
            "category_id": cat_id,
        })
        if desc or tags or cat_id:
            cache["video_meta"][str(vid_id)] = {
                "description": desc,
                "tags": tags[:15],
                "category_id": cat_id,
            }
            meta_dirty = True
    if meta_dirty:
        _save_local_intel_cache()
    if not core_rows:
        return 0
    try:
        sb = get_sb()
        use_rich = True
        for i in range(0, len(core_rows), 100):
            batch = rich_rows[i:i + 100] if use_rich else core_rows[i:i + 100]
            try:
                sb.table("videos").upsert(batch, on_conflict="video_id").execute()
            except Exception as exc:
                if use_rich and ("description" in str(exc) or "tags" in str(exc) or "category_id" in str(exc) or "PGRST204" in str(exc)):
                    use_rich = False
                    sb.table("videos").upsert(core_rows[i:i + 100], on_conflict="video_id").execute()
                else:
                    raise
        invalidate_read_cache("last_video_sync")
        return len(core_rows)
    except Exception as exc:
        print(f"[db] upsert_videos failed for {channel_id}: {exc}")
        return 0


def load_videos(
    channel_id: str | None = None,
    limit: int = 10000,
    include_embeddings: bool = True,
) -> list[dict[str, Any]]:
    """Load persisted videos from Supabase, normalized for ideas.py and API output."""
    try:
        sb = get_sb()
        all_rows: list[dict[str, Any]] = []
        page_size = 1000
        offset = 0
        select_cols = "*" if include_embeddings else _VIDEO_SLIM_COLS
        while len(all_rows) < limit:
            q = sb.table("videos").select(select_cols).order("published_at", desc=True)
            if channel_id:
                q = q.eq("channel_id", channel_id)
            try:
                r = q.range(offset, offset + page_size - 1).execute()
            except Exception as col_exc:
                # Backward-compat if pre-v5 schema is missing newer columns
                if select_cols != "*" and ("PGRST" in str(col_exc) or "column" in str(col_exc).lower()):
                    select_cols = "*"
                    q = sb.table("videos").select("*").order("published_at", desc=True)
                    if channel_id:
                        q = q.eq("channel_id", channel_id)
                    r = q.range(offset, offset + page_size - 1).execute()
                else:
                    raise
            batch = r.data or []
            if not batch:
                break
            all_rows.extend(batch)
            if len(batch) < page_size:
                break
            offset += page_size
        intel_cache = _load_local_intel_cache()
        return [
            _normalize_video(row, intel_cache=intel_cache, include_embeddings=include_embeddings)
            for row in all_rows[:limit]
        ]
    except Exception as exc:
        print(f"[db] load_videos failed: {exc}")
        return []


def _parse_embedding(val: Any) -> list[float] | None:
    if isinstance(val, list) and val and isinstance(val[0], (int, float)):
        return [float(x) for x in val]
    if isinstance(val, str) and val.startswith("["):
        try:
            parsed = json.loads(val)
            if isinstance(parsed, list) and parsed:
                return [float(x) for x in parsed]
        except Exception:
            return None
    return None


def _normalize_video(
    row: dict[str, Any],
    intel_cache: dict[str, Any] | None = None,
    include_embeddings: bool = True,
) -> dict[str, Any]:
    vid_id = str(row.get("video_id") or row.get("id") or "")
    views = int(row.get("views") if row.get("views") is not None else (row.get("view_count") or row.get("views_raw") or 0))
    dur_s = int(row.get("duration_seconds") if row.get("duration_seconds") is not None else (row.get("duration_secs") or 0))
    pub = str(row.get("published_at") or row.get("date") or "")
    thumb = str(row.get("thumbnail_url") or row.get("thumb") or f"https://i.ytimg.com/vi/{vid_id}/hqdefault.jpg")

    cache = intel_cache if intel_cache is not None else _load_local_intel_cache()
    c_meta = cache["video_meta"].get(vid_id) or {}
    c_tag = cache["ai_tags"].get(vid_id) or {}
    c_emb = cache["embeddings"].get(vid_id) if include_embeddings else None

    raw_tags = row.get("tags")
    if isinstance(raw_tags, str):
        try:
            raw_tags = json.loads(raw_tags)
        except Exception:
            raw_tags = []
    tags = raw_tags if isinstance(raw_tags, list) and raw_tags else (c_meta.get("tags") or [])
    desc = str(row.get("description") or c_meta.get("description") or "")
    cat_id = str(row.get("category_id") or c_meta.get("category_id") or "")
    emb = (_parse_embedding(row.get("embedding")) or _parse_embedding(c_emb)) if include_embeddings else None

    return {
        "id": vid_id,
        "channel_id": row.get("channel_id", ""),
        "title": row.get("title", ""),
        "description": desc,
        "tags": tags,
        "category_id": cat_id,
        "published_at": pub,
        "date": pub[:10] if pub else "",
        "url": f"https://www.youtube.com/watch?v={vid_id}" if vid_id else "",
        "thumb": thumb,
        "thumbnail_width": int(row.get("thumbnail_width") or 0),
        "thumbnail_height": int(row.get("thumbnail_height") or 0),
        "duration_secs": dur_s,
        "view_count": views,
        "views_raw": views,
        "like_count": int(row.get("likes") or row.get("like_count") or 0),
        "comment_count": int(row.get("comments") or row.get("comment_count") or 0),
        "is_short": bool(row.get("is_short", False)),
        "last_synced_at": row.get("last_synced_at") or "",
        "embedding": emb,
        "ai_topic": row.get("ai_topic") or c_tag.get("ai_topic") or None,
        "ai_angle": row.get("ai_angle") or c_tag.get("ai_angle") or None,
        "ai_audience": row.get("ai_audience") or c_tag.get("ai_audience") or None,
        "ai_hook": row.get("ai_hook") or c_tag.get("ai_hook") or None,
    }


def load_last_video_sync() -> str | None:
    """Return ISO timestamp of the newest last_synced_at across channels/videos."""
    hit, cached = _cache_get("last_video_sync")
    if hit:
        return cached
    try:
        sb = get_sb()
        r = sb.table("videos").select("last_synced_at").order("last_synced_at", desc=True).limit(1).execute()
        if r.data and r.data[0].get("last_synced_at"):
            ts = r.data[0]["last_synced_at"]
            _cache_set("last_video_sync", ts)
            return ts
    except Exception:
        pass
    return None


# ── Channel & Video Snapshots ─────────────────────────────────────────────────

def load_snapshots(channel_id: str | None = None) -> dict[str, list[dict[str, Any]]]:
    cache_key = f"snapshots:{channel_id or '*'}"
    hit, cached = _cache_get(cache_key)
    if hit:
        return {k: list(v) for k, v in cached.items()}
    if channel_id:
        all_hit, all_cached = _cache_get("snapshots:*")
        if all_hit:
            return {channel_id: list(all_cached.get(channel_id, []))}
    try:
        sb = get_sb()
        q = sb.table("snapshots").select("channel_id,date,subscribers,views").order("date")
        if channel_id:
            q = q.eq("channel_id", channel_id)
        r = q.execute()
        result: dict[str, list[dict[str, Any]]] = {}
        for row in (r.data or []):
            cid = row["channel_id"]
            result.setdefault(cid, []).append({
                "date": row["date"],
                "subscribers": row["subscribers"],
                "views": row["views"],
            })
        _cache_set(cache_key, result)
        return {k: list(v) for k, v in result.items()}
    except Exception as exc:
        print(f"[db] load_snapshots failed: {exc}")
        return {}


def save_channel_snapshot(channel_id: str, subscribers: int, total_views: int) -> None:
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    try:
        sb = get_sb()
        sb.table("snapshots").upsert({
            "channel_id": channel_id,
            "date": today,
            "subscribers": int(subscribers),
            "views": int(total_views),
        }, on_conflict="channel_id,date").execute()
        invalidate_read_cache("snapshots:")
    except Exception as exc:
        print(f"[db] save_channel_snapshot failed: {exc}")


def save_video_snapshots(rows: list[dict[str, Any]]) -> int:
    """Save daily view counts for videos under 60 days old."""
    if not rows:
        return 0
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    payload = [
        {
            "video_id": str(r["video_id"]),
            "channel_id": str(r["channel_id"]),
            "snapshot_date": r.get("snapshot_date") or today,
            "views": int(r.get("views") or 0),
        }
        for r in rows
        if r.get("video_id") and r.get("channel_id")
    ]
    if not payload:
        return 0
    try:
        sb = get_sb()
        for i in range(0, len(payload), 100):
            sb.table("video_snapshots").upsert(
                payload[i:i + 100],
                on_conflict="video_id,snapshot_date",
            ).execute()
        invalidate_read_cache("video_snapshots:")
        return len(payload)
    except Exception as exc:
        print(f"[db] save_video_snapshots skipped/failed: {exc}")
        return 0


def load_video_snapshots(days: int = 35, channel_id: str | None = None) -> dict[str, list[dict[str, Any]]]:
    """Load recent daily view snapshots grouped by video_id, ordered oldest -> newest."""
    cache_key = f"video_snapshots:{days}:{channel_id or '*'}"
    hit, cached = _cache_get(cache_key)
    if hit:
        return {k: list(v) for k, v in cached.items()}
    if channel_id:
        all_hit, all_cached = _cache_get(f"video_snapshots:{days}:*")
        if all_hit:
            return {k: list(v) for k, v in all_cached.items()}
    cutoff = (datetime.now(timezone.utc) - timedelta(days=days)).strftime("%Y-%m-%d")
    out: dict[str, list[dict[str, Any]]] = {}
    try:
        sb = get_sb()
        offset = 0
        page_size = 1000
        while offset < 10000:
            q = (
                sb.table("video_snapshots")
                .select("video_id,snapshot_date,views")
                .gte("snapshot_date", cutoff)
                .order("snapshot_date")
            )
            if channel_id:
                q = q.eq("channel_id", channel_id)
            r = q.range(offset, offset + page_size - 1).execute()
            batch = r.data or []
            if not batch:
                break
            for row in batch:
                vid = str(row.get("video_id") or "")
                if not vid:
                    continue
                out.setdefault(vid, []).append({
                    "date": str(row.get("snapshot_date") or ""),
                    "views": int(row.get("views") or 0),
                })
            if len(batch) < page_size:
                break
            offset += page_size
        _cache_set(cache_key, out)
    except Exception as exc:
        print(f"[db] load_video_snapshots skipped/failed: {exc}")
    return {k: list(v) for k, v in out.items()}


# ── v5 Intelligence Persistence (Embeddings, AI Tags, Deep Analyses, Demand) ──

def save_video_embeddings(embeddings_by_vid: dict[str, list[float]]) -> int:
    """Persist 768-dim Gemini Embedding 2 vectors to Supabase (and local cache fallback)."""
    if not embeddings_by_vid:
        return 0
    cache = _load_local_intel_cache()
    for vid, vec in embeddings_by_vid.items():
        if vid and vec:
            cache["embeddings"][str(vid)] = [round(float(x), 6) for x in vec]
    _save_local_intel_cache()

    saved_db = 0
    try:
        sb = get_sb()
        for vid, vec in embeddings_by_vid.items():
            if not vid or not vec:
                continue
            vec_str = "[" + ",".join(f"{float(x):.6f}" for x in vec) + "]"
            sb.table("videos").update({"embedding": vec_str}).eq("video_id", str(vid)).execute()
            saved_db += 1
    except Exception as exc:
        if "embedding" not in str(exc) and "PGRST204" not in str(exc):
            print(f"[db] save_video_embeddings partial/fallback: {exc}")
    return saved_db or len(embeddings_by_vid)


def save_video_ai_tags(tags_by_vid: dict[str, dict[str, Any]]) -> int:
    """Persist batched Gemini topic/angle/audience/hook tags per hit video."""
    if not tags_by_vid:
        return 0
    now_iso = _now_iso()
    cache = _load_local_intel_cache()
    for vid, info in tags_by_vid.items():
        if not vid or not isinstance(info, dict):
            continue
        cache["ai_tags"][str(vid)] = {
            "ai_topic": str(info.get("ai_topic") or "").strip(),
            "ai_angle": str(info.get("ai_angle") or "").strip(),
            "ai_audience": str(info.get("ai_audience") or "").strip(),
            "ai_hook": str(info.get("ai_hook") or "").strip(),
            "ai_tagged_at": now_iso,
        }
    _save_local_intel_cache()

    saved_db = 0
    try:
        sb = get_sb()
        for vid, info in tags_by_vid.items():
            if not vid or not isinstance(info, dict):
                continue
            sb.table("videos").update({
                "ai_topic": str(info.get("ai_topic") or "").strip() or None,
                "ai_angle": str(info.get("ai_angle") or "").strip() or None,
                "ai_audience": str(info.get("ai_audience") or "").strip() or None,
                "ai_hook": str(info.get("ai_hook") or "").strip() or None,
                "ai_tagged_at": now_iso,
            }).eq("video_id", str(vid)).execute()
            saved_db += 1
    except Exception as exc:
        if "ai_topic" not in str(exc) and "PGRST204" not in str(exc):
            print(f"[db] save_video_ai_tags partial/fallback: {exc}")
    return saved_db or len(tags_by_vid)


def get_idea_analysis(idea_id: str) -> dict[str, Any] | None:
    """Load cached deep teardown for an idea from Supabase or local cache."""
    iid = str(idea_id or "").strip()
    if not iid:
        return None
    try:
        sb = get_sb()
        r = sb.table("idea_analyses").select("*").eq("idea_id", iid).limit(1).execute()
        if r.data and isinstance(r.data[0].get("analysis"), dict):
            return {
                **r.data[0]["analysis"],
                "cached_at": r.data[0].get("updated_at") or r.data[0].get("created_at"),
                "model": r.data[0].get("model") or r.data[0]["analysis"].get("model", ""),
            }
    except Exception:
        pass
    cache = _load_local_intel_cache()
    local_entry = cache["idea_analyses"].get(iid)
    return dict(local_entry) if isinstance(local_entry, dict) else None


def save_idea_analysis(idea_id: str, idea_name: str, analysis: dict[str, Any], model: str = "") -> str:
    """Save deep idea teardown to Supabase (and local cache fallback)."""
    iid = str(idea_id or "").strip()
    if not iid:
        return "none"
    now_iso = _now_iso()
    enriched = {**analysis, "cached_at": now_iso, "model": model or analysis.get("model", "")}
    cache = _load_local_intel_cache()
    cache["idea_analyses"][iid] = enriched
    _save_local_intel_cache()

    try:
        sb = get_sb()
        sb.table("idea_analyses").upsert({
            "idea_id": iid,
            "idea_name": str(idea_name or ""),
            "analysis": enriched,
            "model": str(model or analysis.get("model", "")),
            "updated_at": now_iso,
        }, on_conflict="idea_id").execute()
        return "db"
    except Exception:
        return "cache"


def get_search_demand_cached(query_key: str, max_age_hours: int = 24) -> dict[str, Any] | None:
    q = (query_key or "").strip().lower()
    if not q:
        return None
    cutoff = datetime.now(timezone.utc) - timedelta(hours=max_age_hours)
    try:
        sb = get_sb()
        r = sb.table("search_demand_cache").select("*").eq("query", q).limit(1).execute()
        if r.data:
            row = r.data[0]
            ts = str(row.get("updated_at") or "").replace("Z", "+00:00")
            if ts and datetime.fromisoformat(ts) >= cutoff:
                sugg = row.get("suggestions")
                if isinstance(sugg, dict):
                    return sugg
    except Exception:
        pass
    cache = _load_local_intel_cache()
    entry = cache["search_demand"].get(q)
    if isinstance(entry, dict) and entry.get("updated_at"):
        try:
            dt = datetime.fromisoformat(str(entry["updated_at"]).replace("Z", "+00:00"))
            if dt >= cutoff:
                return entry.get("data")
        except Exception:
            pass
    return None


def save_search_demand_cached(query_key: str, data: dict[str, Any]) -> None:
    q = (query_key or "").strip().lower()
    if not q:
        return
    now_iso = _now_iso()
    cache = _load_local_intel_cache()
    cache["search_demand"][q] = {"data": data, "updated_at": now_iso}
    _save_local_intel_cache()
    try:
        sb = get_sb()
        sb.table("search_demand_cache").upsert({
            "query": q,
            "suggestions": data,
            "updated_at": now_iso,
        }, on_conflict="query").execute()
    except Exception:
        pass


# ── App Settings (replaces settings.json on disk) ─────────────────────────────

def load_app_settings() -> dict[str, Any]:
    """Load settings from Supabase app_settings table (never from disk)."""
    hit, cached = _cache_get("app_settings")
    if hit:
        return dict(cached)
    merged = dict(DEFAULT_APP_SETTINGS)
    try:
        sb = get_sb()
        r = sb.table("app_settings").select("key,value").execute()
        for row in (r.data or []):
            k = row.get("key")
            if k:
                merged[k] = row.get("value")
        _cache_set("app_settings", merged)
        return dict(merged)
    except Exception as exc:
        print(f"[db] load_app_settings fallback: {exc}")
        with _mem_lock:
            merged.update(_mem_settings)
        return merged


def save_app_settings(updates: dict[str, Any]) -> tuple[dict[str, Any], str]:
    """Persist settings keys to app_settings table. Returns (settings, storage_mode)."""
    now_iso = _now_iso()
    rows = [
        {"key": str(k), "value": v, "updated_at": now_iso}
        for k, v in updates.items()
    ]
    storage = "db"
    try:
        sb = get_sb()
        sb.table("app_settings").upsert(rows, on_conflict="key").execute()
    except Exception as exc:
        print(f"[db] save_app_settings fallback (run migration_simplify.sql): {exc}")
        storage = "memory"
        with _mem_lock:
            _mem_settings.update(updates)
    invalidate_read_cache("app_settings")
    return load_app_settings(), storage


# ── Plan Items (My Plan — replaces localStorage My Pipeline) ──────────────────

VALID_PLAN_STAGES = ("ideas", "making", "published")


def list_plan_items() -> tuple[list[dict[str, Any]], str]:
    hit, cached = _cache_get("plan_items", ttl=PLAN_CACHE_TTL)
    if hit:
        items, storage = cached
        return [dict(x) for x in items], storage
    try:
        sb = get_sb()
        r = sb.table("plan_items").select("*").order("updated_at", desc=True).execute()
        items = r.data or []
        _cache_set("plan_items", (items, "db"))
        return [dict(x) for x in items], "db"
    except Exception as exc:
        print(f"[db] list_plan_items fallback: {exc}")
        with _mem_lock:
            items = sorted(_mem_plan.values(), key=lambda x: x.get("updated_at", ""), reverse=True)
        return items, "memory"


def create_plan_item(data: dict[str, Any]) -> tuple[dict[str, Any], str]:
    stage = str(data.get("stage") or "ideas").lower()
    if stage not in VALID_PLAN_STAGES:
        stage = "ideas"
    now_iso = _now_iso()
    item = {
        "id": str(data.get("id") or f"plan_{uuid.uuid4().hex[:12]}"),
        "idea_id": str(data.get("idea_id") or "") or None,
        "idea_name": str(data.get("idea_name") or "").strip(),
        "title": str(data.get("title") or "").strip() or "Untitled video idea",
        "stage": stage,
        "format": str(data.get("format") or "tutorial").strip().lower(),
        "outline": data.get("outline") if isinstance(data.get("outline"), dict) else {},
        "notes": str(data.get("notes") or "").strip(),
        "linked_video_id": str(data.get("linked_video_id") or "") or None,
        "linked_video_title": str(data.get("linked_video_title") or "") or None,
        "linked_video_published_at": str(data.get("linked_video_published_at") or "") or None,
        "created_at": now_iso,
        "updated_at": now_iso,
    }
    try:
        sb = get_sb()
        sb.table("plan_items").insert(item).execute()
        invalidate_read_cache("plan_items")
        return item, "db"
    except Exception as exc:
        print(f"[db] create_plan_item fallback: {exc}")
        with _mem_lock:
            _mem_plan[item["id"]] = item
        invalidate_read_cache("plan_items")
        return item, "memory"


def update_plan_item(item_id: str, updates: dict[str, Any]) -> tuple[dict[str, Any] | None, str]:
    allowed = {
        "idea_id", "idea_name", "title", "stage", "format", "outline", "notes",
        "linked_video_id", "linked_video_title", "linked_video_published_at",
    }
    patch = {k: v for k, v in updates.items() if k in allowed}
    if "stage" in patch and patch["stage"] not in VALID_PLAN_STAGES:
        patch["stage"] = "ideas"
    patch["updated_at"] = _now_iso()
    try:
        sb = get_sb()
        r = sb.table("plan_items").update(patch).eq("id", item_id).execute()
        invalidate_read_cache("plan_items")
        return (r.data[0] if r.data else None), "db"
    except Exception as exc:
        print(f"[db] update_plan_item fallback: {exc}")
        with _mem_lock:
            cur = _mem_plan.get(item_id)
            if not cur:
                return None, "memory"
            cur = {**cur, **patch}
            _mem_plan[item_id] = cur
            invalidate_read_cache("plan_items")
            return cur, "memory"


def delete_plan_item(item_id: str) -> str:
    try:
        sb = get_sb()
        sb.table("plan_items").delete().eq("id", item_id).execute()
        invalidate_read_cache("plan_items")
        return "db"
    except Exception as exc:
        print(f"[db] delete_plan_item fallback: {exc}")
        with _mem_lock:
            _mem_plan.pop(item_id, None)
        invalidate_read_cache("plan_items")
        return "memory"


# ── Dismissed Ideas ("Not interested") ────────────────────────────────────────

def list_dismissed_ideas() -> set[str]:
    hit, cached = _cache_get("dismissed_ideas")
    if hit:
        return set(cached)
    try:
        sb = get_sb()
        r = sb.table("dismissed_ideas").select("idea_id").execute()
        out = {row["idea_id"] for row in (r.data or []) if row.get("idea_id")}
        _cache_set("dismissed_ideas", out)
        return set(out)
    except Exception:
        with _mem_lock:
            return set(_mem_dismissed.keys())


def dismiss_idea(idea_id: str, idea_name: str = "") -> str:
    now_iso = _now_iso()
    row = {"idea_id": str(idea_id), "idea_name": str(idea_name), "dismissed_at": now_iso}
    try:
        sb = get_sb()
        sb.table("dismissed_ideas").upsert(row, on_conflict="idea_id").execute()
        invalidate_read_cache("dismissed_ideas")
        return "db"
    except Exception:
        with _mem_lock:
            _mem_dismissed[str(idea_id)] = row
        invalidate_read_cache("dismissed_ideas")
        return "memory"


def undismiss_idea(idea_id: str) -> str:
    try:
        sb = get_sb()
        sb.table("dismissed_ideas").delete().eq("idea_id", str(idea_id)).execute()
        invalidate_read_cache("dismissed_ideas")
        return "db"
    except Exception:
        with _mem_lock:
            _mem_dismissed.pop(str(idea_id), None)
        invalidate_read_cache("dismissed_ideas")
        return "memory"


# ── Quota Ledger ──────────────────────────────────────────────────────────────

def get_pacific_date_str() -> str:
    try:
        from zoneinfo import ZoneInfo
        return datetime.now(ZoneInfo("America/Los_Angeles")).strftime("%Y-%m-%d")
    except Exception:
        return datetime.now(timezone.utc).strftime("%Y-%m-%d")


def get_daily_quota_spend() -> int:
    pt_date = get_pacific_date_str()
    cache_key = f"quota:{pt_date}"
    hit, cached = _cache_get(cache_key, ttl=QUOTA_CACHE_TTL)
    if hit:
        return int(cached)
    try:
        sb = get_sb()
        r = sb.table("quota_ledger").select("units_spent").eq("ledger_date", pt_date).limit(1).execute()
        if r.data:
            val = int(r.data[0].get("units_spent") or 0)
            _cache_set(cache_key, val)
            return val
        _cache_set(cache_key, 0)
        return 0
    except Exception:
        pass
    with _mem_lock:
        return _mem_quota.get(pt_date, 0)


def record_quota_spend(units: int = 1) -> int:
    pt_date = get_pacific_date_str()
    with _mem_lock:
        _mem_quota[pt_date] = _mem_quota.get(pt_date, 0) + units
        mem_val = _mem_quota[pt_date]
    try:
        sb = get_sb()
        r = sb.table("quota_ledger").select("units_spent").eq("ledger_date", pt_date).limit(1).execute()
        db_val = int(r.data[0].get("units_spent") or 0) if r.data else 0
        new_val = max(mem_val, db_val + units)
        sb.table("quota_ledger").upsert({
            "ledger_date": pt_date,
            "units_spent": new_val,
            "circuit_breaker_active": new_val >= 8500,
        }, on_conflict="ledger_date").execute()
        _cache_set(f"quota:{pt_date}", new_val)
        return new_val
    except Exception:
        invalidate_read_cache("quota:")
        return mem_val
