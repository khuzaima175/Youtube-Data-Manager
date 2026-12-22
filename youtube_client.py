"""
youtube_client.py — All YouTube Data API v3 calls and quota tracking.
"""

from __future__ import annotations

import json
import os
import re
import threading
import time
import urllib.parse
import urllib.request
from typing import Any

from googleapiclient.discovery import build

import db

MAX_CHANNELS = 20
_local = threading.local()

# Simple in-memory caches
_suggest_cache: dict[str, dict[str, Any]] = {}
SUGGEST_CACHE_TTL = 5 * 60
_autocomplete_cache: dict[str, dict[str, Any]] = {}
AUTOCOMPLETE_CACHE_TTL = 12 * 60 * 60


def get_yt():
    """Build or return a thread-local cached YouTube Data API v3 client."""
    api_key = os.getenv("YOUTUBE_API_KEY", "").strip()
    if not api_key:
        raise ValueError("YOUTUBE_API_KEY is not set.")
    if not hasattr(_local, "yt") or getattr(_local, "yt_key", None) != api_key:
        _local.yt = build("youtube", "v3", developerKey=api_key)
        _local.yt_key = api_key
    return _local.yt


def fmt(n: Any) -> str:
    try:
        val = int(n)
        if val >= 1_000_000_000:
            return f"{val / 1e9:.2f}B"
        if val >= 1_000_000:
            return f"{val / 1e6:.2f}M"
        if val >= 1_000:
            return f"{val / 1e3:.1f}K"
        return str(val)
    except Exception:
        return "0"


def best_thumb(thumbnails: dict[str, Any]) -> str:
    for size in ("maxres", "standard", "high", "medium", "default"):
        url = (thumbnails.get(size) or {}).get("url", "")
        if url:
            return url
    return ""


def best_thumb_info(thumbnails: dict[str, Any]) -> tuple[str, int, int]:
    for size in ("maxres", "standard", "high", "medium", "default"):
        t = thumbnails.get(size)
        if t and t.get("url"):
            return t["url"], int(t.get("width") or 0), int(t.get("height") or 0)
    return "", 0, 0


def parse_duration(s: str) -> int:
    m = re.match(r"PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?", s or "")
    if not m:
        return 0
    h, mn, sec = (int(x or 0) for x in m.groups())
    return h * 3600 + mn * 60 + sec


def fmt_duration(secs: int) -> str:
    if not secs:
        return ""
    h = secs // 3600
    m = (secs % 3600) // 60
    s = secs % 60
    if h:
        return f"{h}:{m:02d}:{s:02d}"
    return f"{m}:{s:02d}"


def classify_is_short(
    duration_seconds: int,
    thumb_width: int = 0,
    thumb_height: int = 0,
    title: str = "",
) -> bool:
    if not duration_seconds or duration_seconds <= 0 or duration_seconds > 183:
        return False
    if thumb_width and thumb_height and thumb_height > thumb_width:
        return True
    if duration_seconds <= 62:
        return True
    t = (title or "").lower()
    return "#shorts" in t or "#short" in t


def _extract_handle_or_id(query: str) -> tuple[str | None, str | None]:
    """Extract a YouTube channel ID or handle from pasted links or text."""
    q = (query or "").strip()
    m_id = re.search(r"(UC[a-zA-Z0-9_-]{22})", q)
    if m_id:
        return m_id.group(1), None
    m_handle = re.search(r"youtube\.com/@([a-zA-Z0-9_.\-]+)", q, re.I)
    if m_handle:
        return None, m_handle.group(1)
    if q.startswith("@"):
        return None, q[1:].strip()
    return None, None


def fetch_full_channel(query: str | None = None, channel_id: str | None = None) -> tuple[dict[str, Any] | None, str | None]:
    youtube = get_yt()
    if not channel_id and query:
        extracted_id, handle = _extract_handle_or_id(query)
        if extracted_id:
            channel_id = extracted_id
        elif handle:
            db.record_quota_spend(1)
            r = youtube.channels().list(part="id", forHandle=handle).execute()
            items = r.get("items") or []
            if items:
                channel_id = items[0]["id"]
        if not channel_id:
            q_clean = query.strip().lstrip("@")
            db.record_quota_spend(1)
            r = youtube.channels().list(part="id", forHandle=q_clean).execute()
            items = r.get("items") or []
            if items:
                channel_id = items[0]["id"]
        if not channel_id:
            db.record_quota_spend(100)
            sr = youtube.search().list(part="snippet", q=query.strip(), type="channel", maxResults=1).execute()
            items = sr.get("items") or []
            if not items:
                return None, "Channel not found"
            channel_id = items[0]["id"]["channelId"]

    if not channel_id:
        return None, "Channel ID or link required"

    db.record_quota_spend(1)
    cr = youtube.channels().list(
        part="snippet,statistics,contentDetails",
        id=channel_id,
    ).execute()
    if not cr.get("items"):
        return None, "Channel not found"

    ch = cr["items"][0]
    snap = ch["snippet"]
    stats = ch["statistics"]
    content = ch["contentDetails"]

    subs = int(stats.get("subscriberCount", 0))
    views = int(stats.get("viewCount", 0))
    vids = int(stats.get("videoCount", 0))
    avg = views // max(vids, 1)

    uploads_pid = content["relatedPlaylists"]["uploads"]
    db.record_quota_spend(1)
    pl = youtube.playlistItems().list(part="snippet", playlistId=uploads_pid, maxResults=1).execute()
    video: dict[str, Any] = {}
    if pl.get("items"):
        ls = pl["items"][0]["snippet"]
        vid_id = ls["resourceId"]["videoId"]
        db.record_quota_spend(1)
        vr = youtube.videos().list(part="snippet,statistics,contentDetails", id=vid_id).execute()
        v_item = vr["items"][0] if vr.get("items") else {}
        vs = v_item.get("statistics", {})
        cd = v_item.get("contentDetails", {})
        v_sn = v_item.get("snippet", {})
        dur = parse_duration(cd.get("duration", ""))
        thumb_url, tw, th = best_thumb_info(ls.get("thumbnails", {}))
        raw_desc = (v_sn.get("description") or ls.get("description") or "").strip()
        raw_tags = [str(t).strip() for t in (v_sn.get("tags") or []) if str(t).strip()][:15]
        video = {
            "id": vid_id,
            "title": ls.get("title", ""),
            "description": raw_desc[:600],
            "tags": raw_tags,
            "category_id": str(v_sn.get("categoryId") or ""),
            "date": ls.get("publishedAt", "")[:10],
            "published_at": ls.get("publishedAt", ""),
            "url": f"https://www.youtube.com/watch?v={vid_id}",
            "thumb": thumb_url,
            "thumbnail_width": tw,
            "thumbnail_height": th,
            "views": fmt(vs.get("viewCount", 0)),
            "views_raw": int(vs.get("viewCount", 0)),
            "view_count": int(vs.get("viewCount", 0)),
            "likes": fmt(vs.get("likeCount", 0)),
            "like_count": int(vs.get("likeCount", 0)),
            "comments": fmt(vs.get("commentCount", 0)),
            "comment_count": int(vs.get("commentCount", 0)),
            "duration_secs": dur,
            "duration": fmt_duration(dur),
            "is_short": classify_is_short(dur, tw, th, title=ls.get("title", "")),
        }

    return {
        "id": channel_id,
        "name": snap.get("title", ""),
        "handle": snap.get("customUrl", ""),
        "country": snap.get("country", ""),
        "created": snap.get("publishedAt", "")[:10],
        "description": (snap.get("description", "") or "")[:300],
        "logo_url": best_thumb(snap.get("thumbnails", {})),
        "subscribers": fmt(subs),
        "subscribers_raw": subs,
        "subscriber_count": subs,
        "total_views": fmt(views),
        "total_views_raw": views,
        "total_videos": fmt(vids),
        "total_videos_raw": vids,
        "video_count": vids,
        "avg_views": fmt(avg),
        "avg_views_raw": avg,
        "video": video,
        "is_primary": False,
        "is_mine": False,
    }, None


def search_channel_suggestions(query: str, max_results: int = 6) -> list[dict[str, Any]]:
    q = (query or "").strip()
    if len(q) < 2:
        return []
    key = q.lower()
    cached = _suggest_cache.get(key)
    if cached and (time.time() - cached["ts"] < SUGGEST_CACHE_TTL):
        return cached["data"]

    youtube = get_yt()
    db.record_quota_spend(100)
    sr = youtube.search().list(part="snippet", q=q, type="channel", maxResults=max_results).execute()
    cids = [it["id"]["channelId"] for it in sr.get("items", []) if it.get("id", {}).get("channelId")]
    if not cids:
        return []

    db.record_quota_spend(1)
    cr = youtube.channels().list(part="snippet,statistics", id=",".join(cids)).execute()
    results = []
    for ch in cr.get("items", []):
        snap = ch.get("snippet", {})
        stats = ch.get("statistics", {})
        subs = int(stats.get("subscriberCount", 0))
        vids = int(stats.get("videoCount", 0))
        results.append({
            "id": ch["id"],
            "name": snap.get("title", ""),
            "handle": snap.get("customUrl", ""),
            "logo_url": best_thumb(snap.get("thumbnails", {})),
            "subscribers": fmt(subs),
            "subscribers_raw": subs,
            "total_videos_raw": vids,
            "description": (snap.get("description", "") or "")[:140],
        })
    results.sort(key=lambda x: x["subscribers_raw"], reverse=True)
    _suggest_cache[key] = {"data": results, "ts": time.time()}
    return results


def fetch_videos(channel_id: str, max_videos: int = 500) -> list[dict[str, Any]]:
    """Fetch up to max_videos for a channel using uploads playlist (2 units per 50 videos)."""
    youtube = get_yt()
    db.record_quota_spend(1)
    cr = youtube.channels().list(part="contentDetails", id=channel_id).execute()
    if not cr.get("items"):
        return []
    uploads_pid = cr["items"][0]["contentDetails"]["relatedPlaylists"]["uploads"]

    all_items: list[dict[str, Any]] = []
    page_token = None
    while len(all_items) < max_videos:
        kwargs: dict[str, Any] = {
            "part": "snippet",
            "playlistId": uploads_pid,
            "maxResults": min(50, max_videos - len(all_items)),
        }
        if page_token:
            kwargs["pageToken"] = page_token
        db.record_quota_spend(1)
        pl = youtube.playlistItems().list(**kwargs).execute()
        all_items.extend(pl.get("items", []))
        page_token = pl.get("nextPageToken")
        if not page_token:
            break

    all_items = all_items[:max_videos]
    if not all_items:
        return []

    return _hydrate_playlist_items(youtube, channel_id, all_items)


def _hydrate_playlist_items(youtube, channel_id: str, items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    result: list[dict[str, Any]] = []
    for start in range(0, len(items), 50):
        batch = items[start:start + 50]
        ids = [i["snippet"]["resourceId"]["videoId"] for i in batch if i.get("snippet", {}).get("resourceId", {}).get("videoId")]
        if not ids:
            continue
        db.record_quota_spend(1)
        vr = youtube.videos().list(part="snippet,statistics,contentDetails", id=",".join(ids)).execute()
        sm_st = {v["id"]: v.get("statistics", {}) for v in vr.get("items", [])}
        sm_cd = {v["id"]: v.get("contentDetails", {}) for v in vr.get("items", [])}
        sm_sn = {v["id"]: v.get("snippet", {}) for v in vr.get("items", [])}

        for item in batch:
            sn = item["snippet"]
            vid_id = sn.get("resourceId", {}).get("videoId")
            if not vid_id:
                continue
            vs = sm_st.get(vid_id, {})
            cd = sm_cd.get(vid_id, {})
            v_sn = sm_sn.get(vid_id, {})
            dur_s = parse_duration(cd.get("duration", ""))
            thumb_url, tw, th = best_thumb_info(sn.get("thumbnails", {}))
            views = int(vs.get("viewCount", 0))
            title = sn.get("title", "")
            raw_desc = (v_sn.get("description") or sn.get("description") or "").strip()
            raw_tags = [str(t).strip() for t in (v_sn.get("tags") or []) if str(t).strip()][:15]
            result.append({
                "id": vid_id,
                "channel_id": channel_id,
                "title": title,
                "description": raw_desc[:600],
                "tags": raw_tags,
                "category_id": str(v_sn.get("categoryId") or ""),
                "date": sn.get("publishedAt", "")[:10],
                "published_at": sn.get("publishedAt", ""),
                "url": f"https://www.youtube.com/watch?v={vid_id}",
                "thumb": thumb_url,
                "thumbnail_width": tw,
                "thumbnail_height": th,
                "views": fmt(views),
                "views_raw": views,
                "view_count": views,
                "likes": fmt(vs.get("likeCount", 0)),
                "like_count": int(vs.get("likeCount", 0)),
                "comments": fmt(vs.get("commentCount", 0)),
                "comment_count": int(vs.get("commentCount", 0)),
                "is_short": classify_is_short(dur_s, tw, th, title=title),
                "duration_secs": dur_s,
                "duration": fmt_duration(dur_s),
            })
    return result


def batch_fetch_video_stats(video_ids: list[str]) -> dict[str, int]:
    """Fetch current view counts in batches of 50 videos (1 quota unit per batch)."""
    if not video_ids:
        return {}
    youtube = get_yt()
    out: dict[str, int] = {}
    unique_ids = list(dict.fromkeys(v for v in video_ids if v))
    for start in range(0, len(unique_ids), 50):
        batch = unique_ids[start:start + 50]
        db.record_quota_spend(1)
        vr = youtube.videos().list(part="statistics", id=",".join(batch)).execute()
        for item in vr.get("items", []):
            vid_id = item.get("id")
            if vid_id:
                out[vid_id] = int(item.get("statistics", {}).get("viewCount", 0))
    return out


def fetch_video_comments(video_id: str, max_comments: int = 30) -> list[dict[str, Any]]:
    """
    Fetch top relevant comments for a single video (only 1 YouTube quota unit).
    Gracefully returns [] if comments are disabled or unavailable.
    """
    vid = (video_id or "").strip()
    if not vid:
        return []
    try:
        youtube = get_yt()
        db.record_quota_spend(1)
        resp = youtube.commentThreads().list(
            part="snippet",
            videoId=vid,
            order="relevance",
            maxResults=max(5, min(50, int(max_comments))),
            textFormat="plainText",
        ).execute()
        comments: list[dict[str, Any]] = []
        for item in resp.get("items", []):
            top = (item.get("snippet") or {}).get("topLevelComment") or {}
            sn = top.get("snippet") or {}
            text = re.sub(r"\s+", " ", (sn.get("textDisplay") or sn.get("textOriginal") or "")).strip()
            if not text or len(text) < 4:
                continue
            comments.append({
                "text": text[:360],
                "likes": int(sn.get("likeCount") or 0),
                "replies": int((item.get("snippet") or {}).get("totalReplyCount") or 0),
                "author": str(sn.get("authorDisplayName") or ""),
                "published_at": str(sn.get("publishedAt") or "")[:10],
            })
        return comments
    except Exception as exc:
        print(f"[yt] fetch_video_comments skipped for {vid}: {exc}")
        return []


def fetch_youtube_autocomplete(query: str, max_suggestions: int = 10) -> dict[str, Any]:
    """
    Query live YouTube search autocomplete (free, 0 YouTube Data API quota).
    Returns suggestions viewers are actively typing right now + a plain demand signal.
    """
    q = re.sub(r"\s+", " ", (query or "").strip())
    if len(q) < 2:
        return {"query": q, "suggestions": [], "demand_level": "unknown", "source": "none"}

    key = q.lower()
    now = time.time()
    cached = _autocomplete_cache.get(key)
    if cached and (now - cached["ts"] < AUTOCOMPLETE_CACHE_TTL):
        return cached["data"]

    # Check persistent DB/local cache first
    db_cached = db.get_search_demand_cached(key)
    if db_cached is not None:
        _autocomplete_cache[key] = {"data": db_cached, "ts": now}
        return db_cached

    suggestions: list[str] = []
    try:
        encoded = urllib.parse.quote(q)
        url = f"https://suggestqueries-clients6.youtube.com/complete/search?client=youtube&ds=yt&q={encoded}"
        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
                "Accept-Language": "en-US,en;q=0.9",
            },
        )
        with urllib.request.urlopen(req, timeout=5) as resp:
            raw = resp.read().decode("utf-8", errors="ignore")
        # Response is JSONP: window.google.ac.h([query, [[suggestion, 0, ...], ...], ...])
        m = re.search(r"\[.*\]", raw, re.DOTALL)
        if m:
            parsed = json.loads(m.group(0))
            if isinstance(parsed, list) and len(parsed) >= 2 and isinstance(parsed[1], list):
                for entry in parsed[1]:
                    if isinstance(entry, list) and entry and isinstance(entry[0], str):
                        s = entry[0].strip()
                        if s and s not in suggestions:
                            suggestions.append(s)
                    elif isinstance(entry, str) and entry.strip():
                        s = entry.strip()
                        if s not in suggestions:
                            suggestions.append(s)
    except Exception as exc:
        print(f"[yt] autocomplete lookup failed for {q!r}: {exc}")
        return {"query": q, "suggestions": [], "demand_level": "unknown", "source": "error"}

    suggestions = suggestions[:max_suggestions]
    q_words = set(re.findall(r"[a-z0-9]+", key))
    relevant = [
        s for s in suggestions
        if len(q_words & set(re.findall(r"[a-z0-9]+", s.lower()))) >= max(1, min(2, len(q_words)))
    ]
    if len(relevant) >= 7:
        level = "high"
    elif len(relevant) >= 3:
        level = "medium"
    elif len(relevant) >= 1:
        level = "low"
    else:
        level = "niche"

    payload = {
        "query": q,
        "suggestions": suggestions,
        "relevant_count": len(relevant),
        "demand_level": level,
        "source": "youtube_autocomplete",
    }
    _autocomplete_cache[key] = {"data": payload, "ts": now}
    db.save_search_demand_cached(key, payload)
    return payload


def fetch_video_transcript_snippet(video_id: str, max_chars: int = 2400) -> str:
    """
    Optional free transcript snippet using youtube-transcript-api if installed.
    Never fails the app if the library isn't installed or captions are disabled.
    """
    vid = (video_id or "").strip()
    if not vid:
        return ""
    try:
        from youtube_transcript_api import YouTubeTranscriptApi  # type: ignore
        api_obj = YouTubeTranscriptApi()
        if hasattr(api_obj, "fetch"):
            fetched = api_obj.fetch(vid, languages=["en", "en-US", "en-GB"])
            text = " ".join(getattr(seg, "text", "") or (seg.get("text", "") if isinstance(seg, dict) else "") for seg in fetched)
        else:
            fetched = YouTubeTranscriptApi.get_transcript(vid, languages=["en", "en-US", "en-GB"])
            text = " ".join(seg.get("text", "") for seg in fetched)
        text = re.sub(r"\s+", " ", text).strip()
        return text[:max_chars]
    except Exception:
        return ""
