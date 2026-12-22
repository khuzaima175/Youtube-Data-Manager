"""
ideas.py — The ONE brain for YT Tracker.

Every screen (Home, Ideas, Idea Page, Make a Video) reads from this module so
every number and label always agrees.

Core rules (plain English):
  1. Usual views = median views of a channel's last 30 LONG videos older than 7 days.
  2. Hit = a video with at least 2x its own channel's usual views.
  3. Group similar hits from OTHER channels using 2-3 word phrases (Option A),
     with all tracked channel names and filler words removed.
  4. Your own channel is NEVER counted as proof for competitor ideas.
     Your own hits become separate "Your hit, do it again" ideas.
  5. "Have you made it?" checks your whole catalog and reports one of 3 honest states:
     - made ("You made N videos on this")
     - not_found ("Not found in your X videos")
     - unknown ("Not sure — full video list not loaded yet")
  6. Labels are strictly earned, never fallbacks:
     - gap: 2+ other channels had a hit AND you have 0 videos on it (when catalog is known)
     - popular: hits on 3+ other channels over the last 6 months (180 days)
     - rising: more hits in the last 30 days than in the 60 days before (days 30-90)
     - repeat: one of your own long videos got 2x your usual views
  7. Proof strength:
     - strong: 3+ hits from 2+ channels
     - some: 2 hits, or 3+ hits from 1 channel
     - weak: 1 hit (hidden by default)
"""

from __future__ import annotations

import hashlib
import math
import re
import statistics
from collections import Counter, defaultdict
from datetime import datetime, timezone
from typing import Any

TOO_NEW_DAYS = 7
HIT_MULTIPLIER = 2.0
BASELINE_WINDOW = 30
FULL_CATALOG_THRESHOLD = 40  # minimum loaded videos (or total channel count) to trust "not_found"

STOPWORDS = {
    "a", "an", "and", "are", "as", "at", "be", "been", "best", "but", "by", "can",
    "complete", "day", "did", "do", "does", "done", "easy", "episode", "ep", "ever",
    "every", "explained", "fast", "few", "first", "for", "free", "from", "full",
    "get", "getting", "good", "great", "guide", "had", "has", "have", "here", "his",
    "her", "how", "i", "if", "in", "into", "is", "it", "its", "just", "know", "learn",
    "like", "live", "make", "making", "me", "min", "mins", "minute", "minutes", "more",
    "most", "my", "need", "never", "new", "no", "not", "now", "of", "on", "one", "only",
    "or", "our", "out", "over", "part", "people", "pro", "quick", "real", "right",
    "sec", "second", "seconds", "see", "short", "shorts", "show", "simple", "so", "some",
    "start", "step", "stop", "than", "that", "the", "their", "them", "then", "there",
    "these", "they", "thing", "things", "this", "time", "tip", "tips", "to", "top",
    "trick", "tricks", "true", "tutorial", "tutorials", "ultimate", "up", "us", "use",
    "using", "very", "video", "videos", "vs", "want", "was", "watch", "way", "ways",
    "we", "were", "what", "when", "where", "which", "who", "why", "will", "with",
    "without", "work", "works", "wrong", "year", "years", "you", "your", "youtube",
    "beginner", "beginners", "course", "crash", "basics", "basic", "intro",
    "introduction", "advanced", "masterclass", "master", "everything", "minutes",
    "hours", "hour", "week", "month", "today", "actually", "really", "finally",
    "official", "series", "class", "lesson", "chapter", "ft", "feat", "vol",
}

GENERIC_SINGLE_WORDS = {
    "design", "drawing", "model", "modeling", "modelling", "project", "practice",
    "exercise", "test", "review", "update", "setup", "build", "create", "fix",
    "problem", "mistake", "mistakes", "tool", "tools", "feature", "features",
    "software", "app", "system", "code", "coding", "plan", "idea", "ideas",
    "part", "parts", "file", "files", "view", "views", "help", "demo", "example",
    "examples", "workflow", "process", "method", "methods", "challenge", "story",
    "version", "overview", "series", "session", "walkthrough", "conversion",
}

VALUE_WORDS = {
    "beginner", "beginners", "guide", "tutorial", "mistakes", "mistake", "fix",
    "how", "why", "vs", "compare", "comparison", "tips", "tricks", "fast",
    "easy", "simple", "step", "challenge", "test", "tested", "avoid", "save",
    "explained", "without", "full", "complete", "review", "truth", "common",
    "top", "best", "worst", "first", "minutes", "min", "seconds", "part",
}


def _parse_iso_dt(value: str | None) -> datetime | None:
    if not value:
        return None
    s = str(value).strip()
    if not s:
        return None
    if s.endswith("Z"):
        s = s[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(s)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except ValueError:
        try:
            dt = datetime.strptime(s[:10], "%Y-%m-%d").replace(tzinfo=timezone.utc)
            return dt
        except ValueError:
            return None


def days_since(published_at: str | None, now: datetime | None = None) -> float | None:
    dt = _parse_iso_dt(published_at)
    if not dt:
        return None
    ref = now or datetime.now(timezone.utc)
    return max(0.0, (ref - dt).total_seconds() / 86400.0)


def _tokenize_raw(text: str) -> list[str]:
    clean = re.sub(r"[|#\[\]\(\)\{\}:;,.!?\-–—/\\'\"]+", " ", (text or "").lower())
    return [tok for tok in clean.split() if len(tok) >= 2 and not tok.isdigit()]


def build_channel_name_tokens(channels: list[dict[str, Any]], extra_ignored: list[str] | None = None) -> set[str]:
    """Build a set of channel-name words and custom ignored words to strip from ideas."""
    ignored: set[str] = set()
    for w in (extra_ignored or []):
        for tok in _tokenize_raw(str(w)):
            ignored.add(tok)
    for ch in channels:
        for field in (ch.get("name") or "", ch.get("handle") or ""):
            for tok in _tokenize_raw(field.lstrip("@")):
                if len(tok) >= 3:
                    ignored.add(tok)
        # Also remove compact joined form e.g. "cadable"
        compact = re.sub(r"[^a-z0-9]", "", (ch.get("name") or "").lower())
        if len(compact) >= 4:
            ignored.add(compact)
    return ignored


def clean_tokens(title: str, ignored_words: set[str]) -> list[str]:
    toks = _tokenize_raw(title)
    out = []
    for t in toks:
        if t in STOPWORDS or t in ignored_words:
            continue
        if len(t) <= 2 and t not in ("2d", "3d", "ai", "ui", "ux", "pc", "js", "vr", "ar", "cad", "cnc", "pcb"):
            continue
        out.append(t)
    return out


def extract_phrases(title: str, ignored_words: set[str]) -> list[str]:
    """Extract clean 2-3 word phrases from a video title."""
    toks = clean_tokens(title, ignored_words)
    phrases: list[str] = []
    # Deduplicate adjacent repeats
    deduped = [t for i, t in enumerate(toks) if i == 0 or t != toks[i - 1]]
    for n in (2, 3):
        for i in range(len(deduped) - n + 1):
            window = deduped[i:i + n]
            if len(set(window)) < n:
                continue
            phrases.append(" ".join(window))
    return phrases


def _title_has_phrase(title_tokens: set[str], title_text: str, phrase: str) -> bool:
    p_toks = phrase.split()
    if not p_toks:
        return False
    if len(p_toks) == 1:
        return p_toks[0] in title_tokens
    # Check phrase words all present in title (allows "sheet metal" to match "sheet-metal" or reordered words)
    if phrase in title_text:
        return True
    return all(t in title_tokens for t in p_toks)


def _idea_id(prefix: str, key: str) -> str:
    digest = hashlib.sha1(f"{prefix}:{key}".encode("utf-8")).hexdigest()[:10]
    return f"{prefix}_{digest}"


def compute_usual_views(
    videos: list[dict[str, Any]],
    now: datetime | None = None,
) -> tuple[int | None, int]:
    """
    Usual views = median of the channel's last 30 LONG videos older than 7 days.
    Returns (median_views_or_None, sample_size).
    """
    ref = now or datetime.now(timezone.utc)
    eligible = []
    for v in videos:
        if v.get("is_short"):
            continue
        age = days_since(v.get("published_at") or v.get("date"), ref)
        if age is None or age < TOO_NEW_DAYS:
            continue
        views = int(v.get("view_count") if v.get("view_count") is not None else (v.get("views_raw") or 0))
        eligible.append((v.get("published_at") or v.get("date") or "", views))
    eligible.sort(key=lambda x: x[0], reverse=True)
    window = eligible[:BASELINE_WINDOW]
    if not window:
        return None, 0
    return int(round(statistics.median(v for _, v in window))), len(window)


def annotate_videos_with_baseline(
    videos: list[dict[str, Any]],
    usual_views: int | None,
    channel_name: str = "",
    now: datetime | None = None,
) -> list[dict[str, Any]]:
    """Attach age, too_new, multiplier, and is_hit fields honestly."""
    ref = now or datetime.now(timezone.utc)
    out = []
    for v in videos:
        age = days_since(v.get("published_at") or v.get("date"), ref)
        too_new = age is None or age < TOO_NEW_DAYS
        views = int(v.get("view_count") if v.get("view_count") is not None else (v.get("views_raw") or 0))
        mult = None
        is_hit = False
        if not too_new and not v.get("is_short") and usual_views and usual_views > 0:
            mult = round(views / usual_views, 2)
            is_hit = mult >= HIT_MULTIPLIER
        out.append({
            **v,
            "channel_name": channel_name or v.get("channel_name", ""),
            "age_days": round(age, 1) if age is not None else None,
            "too_new": too_new,
            "usual_views": usual_views,
            "multiplier": mult,
            "is_hit": is_hit,
            "views_per_day": int(round(views / max(1.0, age))) if age is not None else None,
        })
    return out


def _detect_video_style(titles: list[str]) -> str:
    joined = " ".join(titles).lower()
    if re.search(r"\b(mistake|mistakes|wrong|avoid|stop|never)\b", joined):
        return "Common mistakes"
    if re.search(r"\b(vs|versus|compare|comparison|difference)\b", joined):
        return "This vs that"
    if re.search(r"\b(part\s*2|part\s*ii|follow[\s-]*up|update)\b", joined):
        return "Part 2"
    if re.search(r"\b(challenge|i tried|i built|i tested|24 hours|30 days)\b", joined):
        return "Challenge"
    return "Beginner guide"


def _nice_idea_name(phrase: str, style: str, titles: list[str]) -> str:
    words = phrase.split()
    cased = " ".join(
        w.upper() if w in ("2d", "3d", "ai", "ui", "ux", "cad", "cnc", "pcb", "sql", "api", "css", "pdf")
        else w.capitalize()
        for w in words
    )
    # Append natural context only if phrase is short and titles consistently carry it
    joined = " ".join(titles).lower()
    if len(words) == 2:
        if "beginner" in joined and "beginner" not in phrase:
            return f"{cased} for beginners"
        if style == "Common mistakes" and "mistake" not in phrase:
            return f"{cased} common mistakes"
        if style == "This vs that" and "vs" not in phrase:
            return f"{cased} comparison"
    return cased


def _build_title_ideas(idea_name: str, proof_titles: list[str], is_repeat: bool = False) -> list[str]:
    clean = re.sub(r"\s+", " ", idea_name).strip()
    if is_repeat:
        short = re.sub(r"^Part 2:\s*", "", clean, flags=re.I).strip()
        short = short[:42].rsplit(" ", 1)[0] if len(short) > 45 else short
        return [
            f"Part 2: {short} (Next Step)",
            f"{short}: What People Asked After My Last Video",
            f"3 More {short} Examples to Practice",
        ]
    # Base plain title suggestions on the clean idea phrase, never keyword-mashing random words
    base = re.sub(r"\s+for beginners$", "", clean, flags=re.I)
    base = re.sub(r"\s+common mistakes$", "", base, flags=re.I)
    base = re.sub(r"\s+comparison$", "", base, flags=re.I).strip()
    suggestions = [
        f"{base} for Beginners (Step-by-Step)",
        f"5 Common {base} Mistakes (And How to Fix Them)",
        f"How to Do {base} Without Getting Stuck",
    ]
    if proof_titles:
        # Offer a simple "full guide" or "practice" variation only if relevant
        if any(re.search(r"\b(practice|exercise|example)\b", t, re.I) for t in proof_titles):
            suggestions.append(f"{base} Practice Walkthrough for Beginners")
        else:
            suggestions.append(f"{base} Explained Simply")
    return list(dict.fromkeys(s for s in suggestions if len(s) <= 72))[:4]


def _coverage_check(
    phrase: str,
    my_channel: dict[str, Any] | None,
    my_videos: list[dict[str, Any]],
) -> dict[str, Any]:
    if not my_channel:
        return {"status": "unknown", "count": 0, "total_checked": 0, "matches": []}

    expected_total = int(my_channel.get("total_videos_raw") or my_channel.get("video_count") or 0)
    loaded = len(my_videos)
    # Honest unknown state if we haven't loaded enough of their catalog yet
    catalog_ready = loaded > 0 and (loaded >= FULL_CATALOG_THRESHOLD or (expected_total > 0 and loaded >= min(expected_total, 450) * 0.6))

    matches = []
    for v in my_videos:
        t_text = re.sub(r"[^a-z0-9\s]+", " ", (v.get("title") or "").lower())
        t_tokens = set(t_text.split())
        if _title_has_phrase(t_tokens, t_text, phrase):
            matches.append({
                "id": v.get("id", ""),
                "title": v.get("title", ""),
                "url": v.get("url", ""),
                "thumb": v.get("thumb", ""),
                "date": v.get("date", ""),
                "views": int(v.get("view_count") or v.get("views_raw") or 0),
                "is_short": bool(v.get("is_short")),
            })
    matches.sort(key=lambda x: x["views"], reverse=True)

    if matches:
        return {
            "status": "made",
            "count": len(matches),
            "total_checked": loaded,
            "matches": matches[:5],
        }
    if not catalog_ready:
        return {
            "status": "unknown",
            "count": 0,
            "total_checked": loaded,
            "matches": [],
        }
    return {
        "status": "not_found",
        "count": 0,
        "total_checked": loaded,
        "matches": [],
    }


def _proof_strength(hit_count: int, channel_count: int) -> str:
    if hit_count >= 3 and channel_count >= 2:
        return "strong"
    if hit_count >= 2:
        return "some"
    return "weak"


def _label_priority(label: str | None) -> int:
    return {"gap": 0, "repeat": 1, "rising": 2, "popular": 3}.get(label or "", 4)


def _strength_priority(strength: str) -> int:
    return {"strong": 0, "some": 1, "weak": 2}.get(strength, 3)


def build_ideas_payload(
    channels: list[dict[str, Any]],
    videos_by_channel: dict[str, list[dict[str, Any]]],
    dismissed_ids: set[str] | None = None,
    ignored_words: list[str] | None = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    """
    Build the single source of truth for Ideas, Idea Page, and Home.
    """
    ref = now or datetime.now(timezone.utc)
    dismissed = dismissed_ids or set()
    my_channel = next((c for c in channels if c.get("is_mine") or c.get("is_primary")), None)
    my_id = my_channel["id"] if my_channel else None
    other_channels = [c for c in channels if c["id"] != my_id]

    channel_map = {c["id"]: c for c in channels}
    ignored_tokens = build_channel_name_tokens(channels, ignored_words)

    # Compute usual views & annotated videos per channel
    usual_by_ch: dict[str, int | None] = {}
    sample_by_ch: dict[str, int] = {}
    annotated_by_ch: dict[str, list[dict[str, Any]]] = {}
    for ch in channels:
        cid = ch["id"]
        vids = videos_by_channel.get(cid, [])
        usual, sample_n = compute_usual_views(vids, ref)
        usual_by_ch[cid] = usual
        sample_by_ch[cid] = sample_n
        annotated_by_ch[cid] = annotate_videos_with_baseline(vids, usual, ch.get("name", ""), ref)

    my_videos = annotated_by_ch.get(my_id, []) if my_id else []
    my_usual = usual_by_ch.get(my_id) if my_id else None

    # 1. Gather hits from OTHER channels only
    other_hits: list[dict[str, Any]] = []
    for ch in other_channels:
        for v in annotated_by_ch.get(ch["id"], []):
            if v.get("is_hit"):
                other_hits.append(v)

    # 2. Group similar hits by 2-3 word phrase (Option A)
    phrase_hits: dict[str, dict[str, dict[str, Any]]] = defaultdict(dict)
    for hit in other_hits:
        phrases = set(extract_phrases(hit.get("title", ""), ignored_tokens))
        for p in phrases:
            # Skip phrases composed exclusively of ultra-generic words
            p_words = p.split()
            if all(w in GENERIC_SINGLE_WORDS for w in p_words):
                continue
            phrase_hits[p][hit["id"]] = hit

    # Also find strong single-topic terms only when 2+ channels have hits on it and it didn't make a phrase
    # (kept strict so we don't emit junk like "Autocad" or "Pump" as ideas)
    candidate_clusters = []
    for phrase, hit_dict in phrase_hits.items():
        hits_list = list(hit_dict.values())
        ch_ids = {h["channel_id"] for h in hits_list}
        hit_n = len(hits_list)
        ch_n = len(ch_ids)
        score = ch_n * 3 + hit_n + (0.5 if len(phrase.split()) == 3 else 0.0)
        candidate_clusters.append((phrase, hits_list, ch_ids, score))

    # Sort best clusters first, then deduplicate heavily overlapping clusters (same exact hit set)
    candidate_clusters.sort(key=lambda x: (-x[3], -len(x[0]), x[0]))

    ideas: list[dict[str, Any]] = []
    used_hit_sets: list[set[str]] = []

    for phrase, hits_list, ch_ids, _ in candidate_clusters:
        hit_ids = {h["id"] for h in hits_list}
        # Skip strict subsets / identical hit sets already represented by a stronger phrase
        skip = False
        for prev in used_hit_sets:
            overlap = len(hit_ids & prev)
            if overlap == len(hit_ids) and len(hit_ids) <= len(prev):
                skip = True
                break
            if len(hit_ids) >= 2 and overlap / max(1, len(hit_ids | prev)) >= 0.75:
                skip = True
                break
        if skip:
            continue
        used_hit_sets.append(hit_ids)

        hits_sorted = sorted(hits_list, key=lambda h: float(h.get("multiplier") or 0), reverse=True)
        hit_n = len(hits_sorted)
        ch_n = len(ch_ids)
        strength = _proof_strength(hit_n, ch_n)
        coverage = _coverage_check(phrase, my_channel, my_videos)

        # Honest recent vs previous counts for "Getting popular"
        hits_last_30 = sum(1 for h in hits_sorted if h.get("age_days") is not None and h["age_days"] <= 30)
        hits_prev_60 = sum(1 for h in hits_sorted if h.get("age_days") is not None and 30 < h["age_days"] <= 90)
        hits_last_180_channels = {
            h["channel_id"] for h in hits_sorted if h.get("age_days") is not None and h["age_days"] <= 180
        }

        label: str | None = None
        if ch_n >= 2 and coverage["status"] == "not_found":
            label = "gap"
        elif len(hits_last_180_channels) >= 3:
            label = "popular"
        elif hits_last_30 > 0 and hits_last_30 > hits_prev_60:
            label = "rising"

        mults = [float(h.get("multiplier") or 0) for h in hits_sorted if h.get("multiplier")]
        min_mult = round(min(mults), 1) if mults else 0.0
        max_mult = round(max(mults), 1) if mults else 0.0
        median_views = int(round(statistics.median(int(h.get("view_count") or 0) for h in hits_sorted)))
        style = _detect_video_style([h.get("title", "") for h in hits_sorted])
        name = _nice_idea_name(phrase, style, [h.get("title", "") for h in hits_sorted])

        if ch_n == 1:
            reason = f"{hit_n} hit{'s' if hit_n != 1 else ''} on 1 channel got {min_mult:g}× to {max_mult:g}× usual views."
            if min_mult == max_mult:
                reason = f"{hit_n} hit{'s' if hit_n != 1 else ''} on 1 channel got {max_mult:g}× usual views."
        else:
            range_txt = f"{max_mult:g}×" if min_mult == max_mult else f"{min_mult:g}× to {max_mult:g}×"
            reason = f"{hit_n} hits on {ch_n} channels got {range_txt} their usual views."

        if coverage["status"] == "made":
            reason += f" You already made {coverage['count']}."
        elif coverage["status"] == "not_found":
            reason += " Not found in your videos."

        idea_id = _idea_id("idea", phrase)
        proof_videos = [
            {
                "id": h["id"],
                "title": h["title"],
                "url": h["url"],
                "thumb": h["thumb"],
                "channel_id": h["channel_id"],
                "channel_name": h.get("channel_name") or channel_map.get(h["channel_id"], {}).get("name", ""),
                "views": int(h.get("view_count") or 0),
                "usual_views": h.get("usual_views"),
                "multiplier": round(float(h.get("multiplier") or 0), 1),
                "date": h.get("date", ""),
                "age_days": h.get("age_days"),
            }
            for h in hits_sorted[:8]
        ]

        ideas.append({
            "id": idea_id,
            "phrase": phrase,
            "name": name,
            "label": label,  # 'gap' | 'popular' | 'rising' | None
            "label_text": {
                "gap": "Gap",
                "popular": "Always popular",
                "rising": "Getting popular",
            }.get(label or "", "Worth checking"),
            "proof_strength": strength,  # 'strong' | 'some' | 'weak'
            "video_style": style,
            "hit_count": hit_n,
            "channel_count": ch_n,
            "min_multiplier": min_mult,
            "max_multiplier": max_mult,
            "median_views": median_views,
            "hits_last_30_days": hits_last_30,
            "hits_prev_60_days": hits_prev_60,
            "reason": reason,
            "coverage": coverage,
            "proof_videos": proof_videos,
            "title_ideas": _build_title_ideas(name, [p["title"] for p in proof_videos], is_repeat=False),
            "is_repeat": False,
            "dismissed": idea_id in dismissed,
        })

    # 3. Add "Your hit, do it again" from YOUR own hits (never mixed into competitor proof)
    if my_channel and my_usual:
        my_hits = [v for v in my_videos if v.get("is_hit")]
        my_hits.sort(key=lambda v: float(v.get("multiplier") or 0), reverse=True)
        for h in my_hits[:8]:
            iid = _idea_id("repeat", h["id"])
            mult = round(float(h.get("multiplier") or 0), 1)
            raw_title = re.sub(r"\s+", " ", h["title"]).strip()
            # Keep the first clean clause if a long title has a trailing pipe section that would get chopped
            if len(raw_title) > 55 and " | " in raw_title:
                first_clause = raw_title.split(" | ", 1)[0].strip()
                if len(first_clause) >= 12:
                    raw_title = first_clause
            short_title = raw_title[:52].rsplit(" ", 1)[0] if len(raw_title) > 55 else raw_title
            short_title = re.sub(r"[\s|:\-–—]+(in|on|at|to|of|for|with|and|or|by|from|the|a|an)$", "", short_title, flags=re.I)
            short_title = short_title.rstrip(" |:-–—")
            name = f"Part 2: {short_title}"
            ideas.append({
                "id": iid,
                "phrase": re.sub(r"[^a-z0-9\s]+", " ", h["title"].lower()).strip()[:60],
                "name": name,
                "label": "repeat",
                "label_text": "Your hit, do it again",
                "proof_strength": "strong" if mult >= 3.0 else "some",
                "video_style": "Part 2",
                "hit_count": 1,
                "channel_count": 0,  # own channel is never counted as competitor creator
                "min_multiplier": mult,
                "max_multiplier": mult,
                "median_views": int(h.get("view_count") or 0),
                "hits_last_30_days": 1 if (h.get("age_days") is not None and h["age_days"] <= 30) else 0,
                "hits_prev_60_days": 0,
                "reason": f"Your video got {mult:g}× your usual views. Make a part 2 or follow-up.",
                "coverage": {
                    "status": "made",
                    "count": 1,
                    "total_checked": len(my_videos),
                    "matches": [{
                        "id": h["id"],
                        "title": h["title"],
                        "url": h["url"],
                        "thumb": h["thumb"],
                        "date": h["date"],
                        "views": int(h.get("view_count") or 0),
                        "is_short": False,
                    }],
                },
                "proof_videos": [{
                    "id": h["id"],
                    "title": h["title"],
                    "url": h["url"],
                    "thumb": h["thumb"],
                    "channel_id": my_id,
                    "channel_name": my_channel.get("name", "Your channel"),
                    "views": int(h.get("view_count") or 0),
                    "usual_views": my_usual,
                    "multiplier": mult,
                    "date": h.get("date", ""),
                    "age_days": h.get("age_days"),
                    "is_own": True,
                }],
                "title_ideas": _build_title_ideas(name, [h["title"]], is_repeat=True),
                "is_repeat": True,
                "dismissed": iid in dismissed,
            })

    # Sort: Gaps first, Your hits second, Getting popular third, Always popular fourth, then by proof strength
    ideas.sort(key=lambda x: (
        _label_priority(x["label"]),
        _strength_priority(x["proof_strength"]),
        -x["channel_count"],
        -x["hit_count"],
        -x["max_multiplier"],
    ))

    # 4. Recent hits from channels you follow (last 7-30 days, max 3 shown on Home)
    recent_other_hits = [
        {
            "id": h["id"],
            "title": h["title"],
            "url": h["url"],
            "thumb": h["thumb"],
            "channel_id": h["channel_id"],
            "channel_name": h.get("channel_name", ""),
            "views": int(h.get("view_count") or 0),
            "usual_views": h.get("usual_views"),
            "multiplier": round(float(h.get("multiplier") or 0), 1),
            "date": h.get("date", ""),
            "age_days": h.get("age_days"),
        }
        for h in other_hits
        if h.get("age_days") is not None and h["age_days"] <= 30
    ]
    recent_other_hits.sort(key=lambda h: (h.get("age_days") if h.get("age_days") is not None else 999, -h["multiplier"]))
    hits_7d = [h for h in recent_other_hits if h.get("age_days") is not None and h["age_days"] <= 14][:3]

    # Your last 10 long videos for Home chart
    my_last_10 = [
        {
            "id": v["id"],
            "title": v["title"],
            "url": v["url"],
            "thumb": v["thumb"],
            "date": v["date"],
            "views": int(v.get("view_count") or 0),
            "usual_views": my_usual,
            "multiplier": v.get("multiplier"),
            "too_new": v.get("too_new"),
            "age_days": v.get("age_days"),
            "is_hit": v.get("is_hit"),
        }
        for v in my_videos
        if not v.get("is_short")
    ][:10]

    # Channel summaries for Channels table
    channel_summaries: dict[str, dict[str, Any]] = {}
    for ch in channels:
        cid = ch["id"]
        vids = annotated_by_ch.get(cid, [])
        ch_hits = sorted([v for v in vids if v.get("is_hit")], key=lambda x: x.get("date") or "", reverse=True)
        latest_upload = max((v.get("published_at") or v.get("date") or "" for v in vids), default="")
        channel_summaries[cid] = {
            "usual_views": usual_by_ch.get(cid),
            "usual_sample_size": sample_by_ch.get(cid, 0),
            "loaded_videos": len(vids),
            "latest_upload": latest_upload[:10] if latest_upload else "",
            "latest_hit": (
                {
                    "id": ch_hits[0]["id"],
                    "title": ch_hits[0]["title"],
                    "url": ch_hits[0]["url"],
                    "multiplier": round(float(ch_hits[0].get("multiplier") or 0), 1),
                    "date": ch_hits[0].get("date", ""),
                    "views": int(ch_hits[0].get("view_count") or 0),
                }
                if ch_hits else None
            ),
        }

    return {
        "my_channel_id": my_id,
        "my_usual_views": my_usual,
        "my_loaded_videos": len(my_videos),
        "ideas": ideas,
        "recent_hits": hits_7d or recent_other_hits[:3],
        "recent_hits_window": "14 days" if hits_7d else "30 days",
        "my_last_10": my_last_10,
        "channel_summaries": channel_summaries,
        "counts": {
            "total": sum(1 for i in ideas if not i["dismissed"]),
            "gap": sum(1 for i in ideas if not i["dismissed"] and i["label"] == "gap"),
            "repeat": sum(1 for i in ideas if not i["dismissed"] and i["label"] == "repeat"),
            "popular": sum(1 for i in ideas if not i["dismissed"] and i["label"] == "popular"),
            "rising": sum(1 for i in ideas if not i["dismissed"] and i["label"] == "rising"),
            "weak": sum(1 for i in ideas if not i["dismissed"] and i["proof_strength"] == "weak"),
            "dismissed": sum(1 for i in ideas if i["dismissed"]),
        },
    }


def check_title(
    title: str,
    topic: str = "",
    own_videos: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """
    Honest checklist for a YouTube title (NO fake 0-100 score).
    """
    t = (title or "").strip()
    length = len(t)
    words = [w for w in re.findall(r"[A-Za-z0-9]+", t)]

    # 1. Fits on a phone screen (~50-60 chars)
    if length == 0:
        len_status, len_msg = "warn", "Type a title to check."
    elif length <= 60:
        len_status, len_msg = "pass", f"{length} characters — fits well on a phone."
    else:
        len_status, len_msg = "warn", f"{length} characters — may get cut off after 50–60 on a phone."

    # 2. Main topic word in the first half
    topic_words = [w for w in clean_tokens(topic, set()) if len(w) >= 3]
    if not topic_words:
        topic_status, topic_msg = "info", "Add a topic word so viewers know what the video is about right away."
    else:
        t_lower = t.lower()
        found_word = None
        found_pos = -1
        for w in topic_words:
            idx = t_lower.find(w)
            if idx != -1 and (found_pos == -1 or idx < found_pos):
                found_word = w
                found_pos = idx
        half = max(25, math.ceil(length / 2))
        if found_pos == -1:
            topic_status, topic_msg = "warn", f'"{topic_words[0]}" is not in your title yet.'
        elif found_pos <= half:
            topic_status, topic_msg = "pass", f'"{found_word}" is near the start.'
        else:
            topic_status, topic_msg = "warn", f'"{found_word}" is in the second half — try moving it earlier.'

    # 3. Not too similar to one of your old titles
    similar = []
    if t and own_videos:
        t_set = set(clean_tokens(t, set()))
        for v in own_videos:
            vt = v.get("title") or ""
            v_set = set(clean_tokens(vt, set()))
            if not t_set or not v_set:
                continue
            overlap = len(t_set & v_set) / max(1, len(t_set | v_set))
            if overlap >= 0.55:
                similar.append({
                    "id": v.get("id", ""),
                    "title": vt,
                    "url": v.get("url", ""),
                    "date": v.get("date", ""),
                    "overlap": round(overlap, 2),
                })
    similar.sort(key=lambda x: x["overlap"], reverse=True)
    if similar:
        sim_status = "warn"
        sim_msg = f'Looks similar to your video "{similar[0]["title"]}".'
    else:
        sim_status = "pass" if t else "info"
        sim_msg = "Looks different from your past uploads." if own_videos else "No past uploads checked yet."

    # 4. Says what the viewer gets
    matched_value = [w for w in words if w.lower() in VALUE_WORDS]
    has_num = bool(re.search(r"\b\d+\b", t))
    if matched_value or has_num:
        val_hint = matched_value[0] if matched_value else "a number"
        val_status, val_msg = "pass", f'Clear viewer promise (uses "{val_hint}").'
    else:
        val_status, val_msg = "warn", 'Try adding what the viewer gets (e.g. "for beginners", "common mistakes", or a number).'

    # 5. No ALL CAPS or too many symbols
    caps_words = [w for w in words if len(w) >= 4 and w.isupper() and w not in ("HTML", "JSON", "WIFI", "LEGO", "NASA", "HVAC", "DSLR", "MIDI")]
    symbols = len(re.findall(r"[!?\*#@$%^&~]", t))
    if caps_words or symbols > 2:
        tone_status = "warn"
        parts = []
        if caps_words:
            parts.append("ALL CAPS")
        if symbols > 2:
            parts.append(f"{symbols} symbols")
        tone_msg = f"Has {', '.join(parts)} — calmer titles usually feel more trustworthy."
    else:
        tone_status, tone_msg = "pass", "No ALL CAPS shouting or extra symbols."

    return {
        "title": t,
        "length": length,
        "visible_title": t[:52],
        "truncated_title": t[52:] if length > 52 else "",
        "has_truncation": length > 52,
        "checks": [
            {"id": "length", "label": "Fits on a phone screen", "status": len_status, "message": len_msg},
            {"id": "topic_position", "label": "Main topic near the start", "status": topic_status, "message": topic_msg},
            {"id": "not_duplicate", "label": "Different from your old titles", "status": sim_status, "message": sim_msg, "matches": similar[:3]},
            {"id": "viewer_value", "label": "Says what the viewer gets", "status": val_status, "message": val_msg},
            {"id": "clean_tone", "label": "No ALL CAPS or too many symbols", "status": tone_status, "message": tone_msg},
        ],
    }
