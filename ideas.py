"""
ideas.py — The ONE intelligence brain for YT Tracker (v5).

Every screen (Home, Ideas, Idea Page, Make a Video) reads from this module so
every number and label always agrees.

Core rules (plain English):
  1. Usual views = median views of a channel's last 30 LONG videos older than 7 days.
  2. Hit = a video with at least 2x its own channel's usual views (or an early
     3-6 day breakout already clearing 2x usual views). We also compute an
     age-adjusted outlier multiplier (views / age^0.40) and live 7-day snapshot
     velocity so fresh breakouts outrank dusty 3-year-old uploads.
  3. Group similar hits from OTHER channels using:
       - Semantic embeddings (Gemini Embedding 2, cosine similarity) when available,
       - Upgraded lexical clustering (titles + tags + descriptions + 2-3 word phrases)
         when running without Gemini.
  4. Kill survivorship bias: count BOTH hits and total attempts per topic to
     compute an honest Win Rate + Bayesian smoothed win rate, and collect
     lower-performing videos on the same topic for contrast.
  5. Your own channel is NEVER counted as proof for competitor ideas.
     Your own hits become separate "Your hit, do it again" ideas.
  6. "Have you made it?" checks your whole catalog (semantically + title/tags)
     and reports one of 3 honest states: made | not_found | unknown.
  7. Labels are strictly earned, never fallbacks, and can stack (e.g. Gap + Rising):
       - gap: 2+ other channels had a hit AND you have 0 videos on it (catalog known)
       - popular: hits on 3+ other channels over the last 6 months (180 days)
       - rising: higher hit pace in the last 30 days than in days 30-90 (normalized),
                 or an active 7-day snapshot velocity spike
       - repeat: one of your own long videos got 2x your usual views
"""

from __future__ import annotations

import hashlib
import math
import re
import statistics
from collections import Counter, defaultdict
from datetime import datetime, timezone
from operator import mul
from typing import Any

TOO_NEW_DAYS = 7
EARLY_BREAKOUT_MIN_DAYS = 2.0
HIT_MULTIPLIER = 2.0
AGE_DECAY_ALPHA = 0.40
BASELINE_WINDOW = 30
FULL_CATALOG_THRESHOLD = 40  # minimum loaded videos (or total channel count) to trust "not_found"

# Mean-centered cosine similarity thresholds (anisotropy-removed for same-niche channels!)
# Raw cosine between two random videos in the same niche is ~0.75; after subtracting the
# niche mean vector, unrelated videos center around ~0.0-0.2 and true sub-topic matches sit at 0.44+.
SEMANTIC_CLUSTER_THRESHOLD = 0.46
SEMANTIC_ATTEMPT_THRESHOLD = 0.44
SEMANTIC_COVERAGE_THRESHOLD = 0.50
# Raw cosine fallback thresholds when fewer than 8 total embeddings exist (e.g. tiny synthetic datasets)
RAW_SEMANTIC_CLUSTER_THRESHOLD = 0.72
RAW_SEMANTIC_ATTEMPT_THRESHOLD = 0.67
RAW_SEMANTIC_COVERAGE_THRESHOLD = 0.70

# Ultra-broad software/niche-only labels that should NOT collapse distinct video ideas
BROAD_TOPIC_MODIFIERS = {
    "modeling", "modelling", "design", "tutorial", "tutorials", "training", "course",
    "basics", "basic", "beginner", "beginners", "cad", "3d", "2d", "practice", "exercise",
    "guide", "tips", "tricks", "drawing", "drawings", "skills", "software", "pro",
}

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


# ── Time & Formatting Helpers ────────────────────────────────────────────────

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


def _fmt_duration_short(secs: int | float | None) -> str:
    if not secs or secs <= 0:
        return ""
    s = int(round(secs))
    if s < 60:
        return f"{s}s"
    m = s // 60
    rem = s % 60
    if m >= 60:
        h = m // 60
        m = m % 60
        return f"{h}h {m}m"
    return f"{m}m" if rem < 20 else f"{m}:{rem:02d}"


# ── Vector Math (Pure Python, Zero External Dependencies) ────────────────────

def _vec_norm(v: list[float]) -> float:
    return math.sqrt(sum(map(mul, v, v)))


def cosine_similarity(a: list[float] | None, b: list[float] | None) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    na = math.sqrt(sum(map(mul, a, a)))
    nb = math.sqrt(sum(map(mul, b, b)))
    if na <= 1e-12 or nb <= 1e-12:
        return 0.0
    return sum(map(mul, a, b)) / (na * nb)


def _unit_dot(a: list[float], b: list[float]) -> float:
    """Fast C-accelerated dot product for pre-normalized unit vectors."""
    if len(a) != len(b):
        return 0.0
    return sum(map(mul, a, b))


def _mean_vector(vecs: list[list[float]]) -> list[float] | None:
    valid = [v for v in vecs if v]
    if not valid:
        return None
    dim = len(valid[0])
    aligned = [v for v in valid if len(v) == dim]
    if not aligned:
        return None
    if len(aligned) == 1:
        v0 = aligned[0]
        norm = math.sqrt(sum(map(mul, v0, v0)))
        return [x / norm for x in v0] if norm > 1e-12 else list(v0)
    inv_n = 1.0 / float(len(aligned))
    centroid = [sum(col) * inv_n for col in zip(*aligned)]
    norm = math.sqrt(sum(map(mul, centroid, centroid)))
    if norm > 1e-12:
        inv_norm = 1.0 / norm
        centroid = [x * inv_norm for x in centroid]
    return centroid


def _center_and_normalize(vec: list[float] | None, mean_vec: list[float] | None) -> list[float] | None:
    if not vec:
        return None
    if not mean_vec or len(vec) != len(mean_vec):
        norm = math.sqrt(sum(map(mul, vec, vec)))
        if norm <= 1e-12:
            return None
        inv_norm = 1.0 / norm
        return [x * inv_norm for x in vec]
    centered = [a - b for a, b in zip(vec, mean_vec)]
    norm = math.sqrt(sum(map(mul, centered, centered)))
    if norm <= 1e-12:
        return None
    inv_norm = 1.0 / norm
    return [x * inv_norm for x in centered]


def _compute_niche_mean_vector(all_videos: list[dict[str, Any]]) -> list[float] | None:
    """
    Compute the domain/niche average embedding across all embedded videos (>= 8).
    Subtracting this shared niche vector removes anisotropy so cosine similarity
    separates SPECIFIC video sub-topics instead of lumping an entire niche together.
    """
    vecs = [v["embedding"] for v in all_videos if v.get("embedding")]
    if len(vecs) < 8:
        return None
    dim = len(vecs[0])
    aligned = [v for v in vecs if len(v) == dim]
    if len(aligned) < 8:
        return None
    inv_n = 1.0 / float(len(aligned))
    return [sum(col) * inv_n for col in zip(*aligned)]


def _is_too_broad_topic(topic: str) -> bool:
    """Detect lazy umbrella labels like 'SolidWorks', 'AutoCAD', 'SolidWorks Modeling', or 'SolidWorks CAD Design'."""
    toks = _tokenize_raw(topic)
    if not toks or len(toks) == 1:
        return True
    non_generic = [t for t in toks if t not in BROAD_TOPIC_MODIFIERS and t not in STOPWORDS]
    return len(non_generic) <= 1


# ── Text & Phrase Extraction ─────────────────────────────────────────────────

def _tokenize_raw(text: str) -> list[str]:
    clean = re.sub(r"[|#\[\]\(\)\{\}:;,.!?\-–—/\\'\"]+", " ", (text or "").lower())
    return [tok for tok in clean.split() if len(tok) >= 2 and not tok.isdigit()]


def _light_stem(word: str) -> str:
    if len(word) <= 4:
        return word
    if word.endswith("ies") and len(word) > 5:
        return word[:-3] + "y"
    if word.endswith("ing") and len(word) > 6:
        return word[:-3]
    if word.endswith("ed") and len(word) > 5:
        return word[:-2]
    if word.endswith("es") and len(word) > 5:
        return word[:-2]
    if word.endswith("s") and not word.endswith("ss") and len(word) > 4:
        return word[:-1]
    return word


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
        if len(t) <= 2 and t not in ("2d", "3d", "4k", "8k", "ai", "ml", "ui", "ux", "uv", "pc", "js", "vr", "ar", "os", "db", "cad", "cnc", "pcb"):
            continue
        out.append(t)
    return out


def extract_phrases(title: str, ignored_words: set[str]) -> list[str]:
    """Extract clean 2-3 word phrases from a video title."""
    toks = clean_tokens(title, ignored_words)
    phrases: list[str] = []
    deduped = [t for i, t in enumerate(toks) if i == 0 or t != toks[i - 1]]
    for n in (2, 3):
        for i in range(len(deduped) - n + 1):
            window = deduped[i:i + n]
            if len(set(window)) < n:
                continue
            phrases.append(" ".join(window))
    return phrases


def _video_searchable_text(v: dict[str, Any]) -> str:
    parts = [str(v.get("title") or "")]
    tags = v.get("tags") if isinstance(v.get("tags"), list) else []
    if tags:
        parts.append(" ".join(str(t) for t in tags[:10]))
    return " ".join(parts)


def _get_search_fields(v: dict[str, Any]) -> tuple[str, set[str], set[str]]:
    """Lazily compute and cache cleaned searchable text, tokens, and stemmed tokens on a video dict."""
    cached = v.get("_sfields")
    if cached is not None:
        return cached
    searchable = _video_searchable_text(v)
    t_text = re.sub(r"[^a-z0-9\s]+", " ", searchable.lower())
    t_tokens = set(t_text.split())
    t_stemmed = {_light_stem(t) for t in t_tokens}
    fields = (t_text, t_tokens, t_stemmed)
    v["_sfields"] = fields
    return fields


def _title_has_phrase(
    title_tokens: set[str],
    title_text: str,
    phrase: str,
    stemmed_title: set[str] | None = None,
) -> bool:
    p_toks = phrase.split()
    if not p_toks:
        return False
    if len(p_toks) == 1:
        if p_toks[0] in title_tokens:
            return True
        st = stemmed_title if stemmed_title is not None else {_light_stem(t) for t in title_tokens}
        return _light_stem(p_toks[0]) in st
    if phrase in title_text:
        return True
    if all(t in title_tokens for t in p_toks):
        return True
    st = stemmed_title if stemmed_title is not None else {_light_stem(t) for t in title_tokens}
    return all(_light_stem(t) in st for t in p_toks)


def _idea_id(prefix: str, key: str) -> str:
    digest = hashlib.sha1(f"{prefix}:{key}".encode("utf-8")).hexdigest()[:10]
    return f"{prefix}_{digest}"


# ── Baseline, Age-Adjusted Lift, & Velocity Math ─────────────────────────────

def _age_adjusted_rate(views: int, age_days: float) -> float:
    """Sub-linear age normalization so old evergreen videos don't artificially dominate fresh breakouts."""
    return float(views) / (max(1.0, float(age_days)) ** AGE_DECAY_ALPHA)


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


def _compute_usual_age_rate(
    videos: list[dict[str, Any]],
    now: datetime | None = None,
) -> float | None:
    ref = now or datetime.now(timezone.utc)
    eligible = []
    for v in videos:
        if v.get("is_short"):
            continue
        age = days_since(v.get("published_at") or v.get("date"), ref)
        if age is None or age < TOO_NEW_DAYS:
            continue
        views = int(v.get("view_count") if v.get("view_count") is not None else (v.get("views_raw") or 0))
        eligible.append((v.get("published_at") or v.get("date") or "", _age_adjusted_rate(views, age)))
    eligible.sort(key=lambda x: x[0], reverse=True)
    window = eligible[:BASELINE_WINDOW]
    if not window:
        return None
    med = statistics.median(r for _, r in window)
    return float(med) if med > 0 else None


def _compute_snapshot_velocity(
    vid_id: str,
    snapshots_by_vid: dict[str, list[dict[str, Any]]] | None,
) -> tuple[int | None, int | None]:
    """
    Compute (views_gained_7d, velocity_per_day) from daily video_snapshots.
    Returns (None, None) when fewer than 2 snapshots exist.
    """
    if not snapshots_by_vid or not vid_id:
        return None, None
    snaps = snapshots_by_vid.get(vid_id)
    if not snaps or len(snaps) < 2:
        return None, None
    ordered = sorted(snaps, key=lambda s: str(s.get("date") or ""))
    latest = ordered[-1]
    latest_dt = _parse_iso_dt(latest.get("date"))
    if not latest_dt:
        return None, None

    # Pick snapshot closest to 7 days prior (or earliest available within 14 days)
    anchor = None
    for s in ordered[:-1]:
        dt = _parse_iso_dt(s.get("date"))
        if not dt:
            continue
        span = (latest_dt - dt).total_seconds() / 86400.0
        if 1.0 <= span <= 14.0:
            if anchor is None or abs(span - 7.0) < abs(anchor[0] - 7.0):
                anchor = (span, int(s.get("views") or 0))
    if not anchor:
        return None, None
    span_days, old_views = anchor
    delta = max(0, int(latest.get("views") or 0) - old_views)
    per_day = int(round(delta / max(1.0, span_days)))
    gained_7d = int(round(per_day * 7.0))
    return gained_7d, per_day


def annotate_videos_with_baseline(
    videos: list[dict[str, Any]],
    usual_views: int | None,
    channel_name: str = "",
    now: datetime | None = None,
    video_snapshots: dict[str, list[dict[str, Any]]] | None = None,
) -> list[dict[str, Any]]:
    """Attach age, multiplier, age-adjusted lift, engagement rates, velocity, and hit flag honestly."""
    ref = now or datetime.now(timezone.utc)
    usual_age_rate = _compute_usual_age_rate(videos, ref)

    # Compute typical 7d snapshot velocity for the channel if snapshot history exists
    ch_vel_samples = []
    if video_snapshots:
        for v in videos:
            if v.get("is_short"):
                continue
            g7, _ = _compute_snapshot_velocity(str(v.get("id") or ""), video_snapshots)
            if g7 is not None and g7 > 0:
                ch_vel_samples.append(g7)
    usual_vel_7d = int(round(statistics.median(ch_vel_samples))) if len(ch_vel_samples) >= 3 else None

    out = []
    for v in videos:
        age = days_since(v.get("published_at") or v.get("date"), ref)
        too_new = age is None or age < TOO_NEW_DAYS
        views = int(v.get("view_count") if v.get("view_count") is not None else (v.get("views_raw") or 0))
        likes = int(v.get("like_count") or 0)
        comments = int(v.get("comment_count") or 0)
        dur_s = int(v.get("duration_secs") or v.get("duration_seconds") or 0)

        gained_7d, vel_per_day = _compute_snapshot_velocity(str(v.get("id") or ""), video_snapshots)
        velocity_mult = (
            round(gained_7d / usual_vel_7d, 2)
            if (gained_7d is not None and usual_vel_7d and usual_vel_7d > 0)
            else None
        )
        has_velocity_spike = bool(velocity_mult is not None and velocity_mult >= 2.0 and (gained_7d or 0) >= 500)

        mult = None
        age_adj_mult = None
        is_hit = False
        is_early_breakout = False

        if not v.get("is_short") and usual_views and usual_views > 0 and age is not None:
            raw_mult = round(views / usual_views, 2)
            if not too_new:
                mult = raw_mult
                if usual_age_rate and usual_age_rate > 0:
                    age_adj_mult = round(_age_adjusted_rate(views, age) / usual_age_rate, 2)
                else:
                    age_adj_mult = mult
                is_hit = mult >= HIT_MULTIPLIER
            elif age >= EARLY_BREAKOUT_MIN_DAYS and raw_mult >= HIT_MULTIPLIER:
                # Early breakout: already beat 2x usual views in under 7 days!
                mult = raw_mult
                if usual_age_rate and usual_age_rate > 0:
                    age_adj_mult = round(_age_adjusted_rate(views, age) / usual_age_rate, 2)
                else:
                    age_adj_mult = mult
                is_hit = True
                is_early_breakout = True

        like_rate = round((likes / views) * 100.0, 2) if views > 0 and likes > 0 else 0.0
        comment_rate = round((comments / views) * 100.0, 2) if views > 0 and comments > 0 else 0.0

        out.append({
            **v,
            "channel_name": channel_name or v.get("channel_name", ""),
            "age_days": round(age, 1) if age is not None else None,
            "too_new": too_new,
            "usual_views": usual_views,
            "multiplier": mult,
            "age_adjusted_multiplier": age_adj_mult,
            "is_hit": is_hit,
            "is_early_breakout": is_early_breakout,
            "views_per_day": int(round(views / max(1.0, age))) if age is not None else None,
            "views_gained_7d": gained_7d,
            "velocity_per_day": vel_per_day,
            "velocity_multiplier": velocity_mult,
            "has_velocity_spike": has_velocity_spike,
            "like_rate_pct": like_rate,
            "comment_rate_pct": comment_rate,
            "duration_secs": dur_s,
            "duration": v.get("duration") or _fmt_duration_short(dur_s),
        })
    return out


# ── Angle & Naming Helpers ───────────────────────────────────────────────────

def _detect_video_style(titles: list[str]) -> str:
    joined = " ".join(titles).lower()
    if re.search(r"\b(mistake|mistakes|wrong|avoid|stop|never|ruining|fix)\b", joined):
        return "Common mistakes"
    if re.search(r"\b(vs|versus|compare|comparison|difference|better than)\b", joined):
        return "This vs that"
    if re.search(r"\b(part\s*2|part\s*ii|follow[\s-]*up|update)\b", joined):
        return "Part 2"
    if re.search(r"\b(challenge|i tried|i built|i tested|24 hours|30 days|7 days)\b", joined):
        return "Challenge"
    if re.search(r"\b(myth|lie|truth|actually|nobody tells|secret)\b", joined):
        return "Myth-busting"
    if re.search(r"\b(cost|price|budget|cheap|worth it|minutes|fast|speed)\b", joined):
        return "Time/cost breakdown"
    return "Beginner guide"


def _nice_idea_name(phrase: str, style: str, titles: list[str]) -> str:
    words = phrase.split()
    cased = " ".join(
        w.upper() if w in ("2d", "3d", "ai", "ui", "ux", "cad", "cnc", "pcb", "sql", "api", "css", "pdf")
        else w.capitalize()
        for w in words
    )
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
    base = re.sub(r"\s+for beginners$", "", clean, flags=re.I)
    base = re.sub(r"\s+common mistakes$", "", base, flags=re.I)
    base = re.sub(r"\s+comparison$", "", base, flags=re.I).strip()
    suggestions = [
        f"{base} for Beginners (Step-by-Step)",
        f"5 Common {base} Mistakes (And How to Fix Them)",
        f"How to Do {base} Without Getting Stuck",
    ]
    if proof_titles:
        if any(re.search(r"\b(practice|exercise|example)\b", t, re.I) for t in proof_titles):
            suggestions.append(f"{base} Practice Walkthrough for Beginners")
        else:
            suggestions.append(f"{base} Explained Simply")
    return list(dict.fromkeys(s for s in suggestions if len(s) <= 72))[:4]


# ── Coverage Check (Semantic + Lexical Title/Tags) ───────────────────────────

def _coverage_check(
    phrase: str,
    my_channel: dict[str, Any] | None,
    my_videos: list[dict[str, Any]],
    cluster_centroid: list[float] | None = None,
    coverage_threshold: float = SEMANTIC_COVERAGE_THRESHOLD,
) -> dict[str, Any]:
    if not my_channel:
        return {"status": "unknown", "count": 0, "total_checked": 0, "matches": [], "match_mode": "lexical"}

    expected_total = int(my_channel.get("total_videos_raw") or my_channel.get("video_count") or 0)
    loaded = len(my_videos)
    catalog_ready = loaded > 0 and (
        loaded >= FULL_CATALOG_THRESHOLD
        or (expected_total > 0 and loaded >= min(expected_total, 450) * 0.6)
    )

    used_semantic = False
    matches = []
    phrase_is_specific = not _is_too_broad_topic(phrase)
    for v in my_videos:
        lex_hit = False
        if phrase_is_specific:
            t_text, t_tokens, t_stemmed = _get_search_fields(v)
            lex_hit = _title_has_phrase(t_tokens, t_text, phrase, stemmed_title=t_stemmed)

        sem_sim = 0.0
        v_cvec = v.get("_cvec")
        if cluster_centroid and v_cvec:
            used_semantic = True
            sem_sim = _unit_dot(cluster_centroid, v_cvec)
        elif cluster_centroid and v.get("embedding"):
            used_semantic = True
            sem_sim = cosine_similarity(cluster_centroid, v["embedding"])

        if lex_hit or sem_sim >= coverage_threshold:
            matches.append({
                "id": v.get("id", ""),
                "title": v.get("title", ""),
                "url": v.get("url", ""),
                "thumb": v.get("thumb", ""),
                "date": v.get("date", ""),
                "views": int(v.get("view_count") or v.get("views_raw") or 0),
                "is_short": bool(v.get("is_short")),
                "similarity_pct": int(round(max(0.0, sem_sim) * 100)) if sem_sim > 0 else None,
                "matched_by": "semantic" if (sem_sim >= coverage_threshold and not lex_hit) else "keyword",
            })

    matches.sort(key=lambda x: ((x.get("similarity_pct") or 0), x["views"]), reverse=True)

    mode = "semantic" if used_semantic else "lexical"
    if matches:
        return {
            "status": "made",
            "count": len(matches),
            "total_checked": loaded,
            "matches": matches[:5],
            "match_mode": mode,
        }
    if not catalog_ready:
        return {
            "status": "unknown",
            "count": 0,
            "total_checked": loaded,
            "matches": [],
            "match_mode": mode,
        }
    return {
        "status": "not_found",
        "count": 0,
        "total_checked": loaded,
        "matches": [],
        "match_mode": mode,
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


# ── Dual-Mode Hit Clustering (Semantic Vectors + Upgraded Lexical) ───────────

def _pick_cluster_phrase(hits_list: list[dict[str, Any]], ignored_tokens: set[str]) -> tuple[str, str | None]:
    """Choose the cleanest SPECIFIC canonical phrase (ignoring lazy software-only labels)."""
    specific_ai = [
        h for h in hits_list
        if h.get("ai_topic") and not _is_too_broad_topic(str(h["ai_topic"]))
    ]
    if specific_ai:
        weights: dict[str, float] = defaultdict(float)
        display_map: dict[str, str] = {}
        for h in specific_ai:
            t = str(h["ai_topic"]).strip()
            k = t.lower()
            weights[k] += float(h.get("age_adjusted_multiplier") or h.get("multiplier") or 1.0)
            display_map.setdefault(k, t)
        best_k = max(weights.items(), key=lambda kv: kv[1])[0]
        clean_phrase = re.sub(r"[^a-z0-9\s]+", " ", best_k).strip()
        clean_phrase = re.sub(r"\s+", " ", clean_phrase)
        return clean_phrase or best_k, display_map[best_k]

    phrase_counts: Counter[str] = Counter()
    for h in hits_list:
        for p in set(extract_phrases(h.get("title", ""), ignored_tokens)):
            if all(w in GENERIC_SINGLE_WORDS for w in p.split()) or _is_too_broad_topic(p):
                continue
            phrase_counts[p] += 1
    if phrase_counts:
        best_p = sorted(phrase_counts.items(), key=lambda kv: (-kv[1], -len(kv[0].split()), kv[0]))[0][0]
        return best_p, None

    top_title = hits_list[0].get("title", "")
    toks = clean_tokens(top_title, ignored_tokens)
    phrase = " ".join(toks[:3]) if toks else re.sub(r"[^a-z0-9\s]+", " ", top_title.lower()).strip()[:40]
    return phrase or "topic", None


def _build_semantic_clusters(
    other_hits: list[dict[str, Any]],
    ignored_tokens: set[str],
    cluster_threshold: float = SEMANTIC_CLUSTER_THRESHOLD,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """
    Cluster hits that carry 768-dim Gemini Embedding 2 vectors via mean-centered
    cosine similarity (removing shared niche cone so specific sub-topics stay sharp).
    """
    embedded_hits = [h for h in other_hits if h.get("_cvec") or h.get("embedding")]
    leftover = [h for h in other_hits if not (h.get("_cvec") or h.get("embedding"))]
    if len(embedded_hits) < 2:
        return [], other_hits

    embedded_hits.sort(
        key=lambda h: (float(h.get("age_adjusted_multiplier") or h.get("multiplier") or 0), int(h.get("view_count") or 0)),
        reverse=True,
    )

    clusters: list[dict[str, Any]] = []
    for h in embedded_hits:
        vec = h.get("_cvec")
        is_unit = vec is not None
        if not is_unit:
            vec = _center_and_normalize(h["embedding"], None) or h["embedding"]
            is_unit = True
        h_ai = str(h.get("ai_topic") or "").strip()
        h_ai_specific = h_ai.lower() if (h_ai and not _is_too_broad_topic(h_ai)) else None

        best_idx = -1
        best_sim = 0.0
        for idx, cl in enumerate(clusters):
            sim = _unit_dot(vec, cl["centroid"])
            if h_ai_specific and cl.get("ai_topic_key") and h_ai_specific == cl["ai_topic_key"]:
                sim = max(sim, cluster_threshold + 0.05)
            if sim >= cluster_threshold and sim > best_sim:
                best_sim = sim
                best_idx = idx
        if best_idx >= 0:
            cl = clusters[best_idx]
            cl["hits"].append(h)
            cl["centroid"] = _mean_vector([x.get("_cvec") or x["embedding"] for x in cl["hits"]]) or cl["centroid"]
        else:
            clusters.append({
                "hits": [h],
                "centroid": vec,
                "ai_topic_key": h_ai_specific,
            })

    out: list[dict[str, Any]] = []
    for cl in clusters:
        hits_list = cl["hits"]
        phrase, ai_display = _pick_cluster_phrase(hits_list, ignored_tokens)
        out.append({
            "phrase": phrase,
            "ai_display_name": ai_display,
            "hits": hits_list,
            "centroid": cl["centroid"],
            "mode": "semantic",
        })
    return out, leftover


def _build_lexical_clusters(
    hits: list[dict[str, Any]],
    ignored_tokens: set[str],
) -> list[dict[str, Any]]:
    """Upgraded lexical clustering using 2-3 word title phrases + video tags."""
    if not hits:
        return []
    phrase_hits: dict[str, dict[str, dict[str, Any]]] = defaultdict(dict)
    for hit in hits:
        phrases = set(extract_phrases(hit.get("title", ""), ignored_tokens))
        # Also harvest clean 2-3 word YouTube tags (free metadata!) when present
        for tag in (hit.get("tags") or [])[:8]:
            for tp in extract_phrases(str(tag), ignored_tokens):
                phrases.add(tp)
        for p in phrases:
            p_words = p.split()
            if all(w in GENERIC_SINGLE_WORDS for w in p_words):
                continue
            phrase_hits[p][hit["id"]] = hit

    candidate_clusters = []
    for phrase, hit_dict in phrase_hits.items():
        hits_list = list(hit_dict.values())
        ch_ids = {h["channel_id"] for h in hits_list}
        hit_n = len(hits_list)
        ch_n = len(ch_ids)
        score = ch_n * 3 + hit_n + (0.5 if len(phrase.split()) == 3 else 0.0)
        candidate_clusters.append((phrase, hits_list, ch_ids, score))

    candidate_clusters.sort(key=lambda x: (-x[3], -len(x[0]), x[0]))

    out: list[dict[str, Any]] = []
    used_hit_sets: list[set[str]] = []
    for phrase, hits_list, _, _ in candidate_clusters:
        hit_ids = {h["id"] for h in hits_list}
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
        _, ai_display = _pick_cluster_phrase(hits_list, ignored_tokens)
        out.append({
            "phrase": phrase,
            "ai_display_name": ai_display,
            "hits": hits_list,
            "centroid": _mean_vector([h["embedding"] for h in hits_list if h.get("embedding")]),
            "mode": "lexical",
        })
    return out


# ── Attempt Counting, Win Rate, Sweet-Spot Duration & Angle Stats ────────────

def _measure_topic_attempts_and_flops(
    phrase: str,
    centroid: list[float] | None,
    hit_ids: set[str],
    all_other_long_videos: list[dict[str, Any]],
    attempt_threshold: float = SEMANTIC_ATTEMPT_THRESHOLD,
) -> tuple[int, list[dict[str, Any]]]:
    """
    Scan ALL eligible competitor long videos (hits + misses) to compute true
    total attempts on this topic and capture up to 4 lower-performing contrast videos.
    """
    matched_non_hits: list[dict[str, Any]] = []
    attempt_ids = set(hit_ids)
    phrase_is_specific = not _is_too_broad_topic(phrase)

    for v in all_other_long_videos:
        vid = str(v.get("id") or "")
        if not vid or vid in attempt_ids:
            continue
        is_match = False
        if centroid:
            v_cvec = v.get("_cvec")
            if v_cvec:
                if _unit_dot(centroid, v_cvec) >= attempt_threshold:
                    is_match = True
            elif v.get("embedding"):
                if cosine_similarity(centroid, v["embedding"]) >= attempt_threshold:
                    is_match = True
        if not is_match and phrase_is_specific:
            t_text, t_tokens, t_stemmed = _get_search_fields(v)
            if _title_has_phrase(t_tokens, t_text, phrase, stemmed_title=t_stemmed):
                is_match = True
        if is_match:
            attempt_ids.add(vid)
            if not v.get("is_hit"):
                matched_non_hits.append(v)

    matched_non_hits.sort(key=lambda x: float(x.get("multiplier") or 1.0))
    return len(attempt_ids), matched_non_hits


def _compute_angle_breakdown(hits_sorted: list[dict[str, Any]]) -> tuple[str, list[dict[str, Any]]]:
    by_angle: dict[str, list[float]] = defaultdict(list)
    for h in hits_sorted:
        angle = str(h.get("ai_angle") or "").strip() or _detect_video_style([h.get("title", "")])
        by_angle[angle].append(float(h.get("age_adjusted_multiplier") or h.get("multiplier") or 1.0))
    stats = [
        {
            "angle": angle,
            "hits": len(vals),
            "avg_multiplier": round(sum(vals) / len(vals), 1),
        }
        for angle, vals in by_angle.items()
    ]
    stats.sort(key=lambda x: (-x["hits"], -x["avg_multiplier"]))
    winning = stats[0]["angle"] if stats else _detect_video_style([h.get("title", "") for h in hits_sorted])
    return winning, stats[:4]


def _compute_sweet_spot_duration(
    hits_sorted: list[dict[str, Any]],
    non_hits: list[dict[str, Any]],
) -> tuple[int | None, str]:
    hit_durs = [int(h.get("duration_secs") or 0) for h in hits_sorted if int(h.get("duration_secs") or 0) >= 60]
    if not hit_durs:
        return None, ""
    med_hit = int(round(statistics.median(hit_durs)))
    non_durs = [int(v.get("duration_secs") or 0) for v in non_hits if int(v.get("duration_secs") or 0) >= 60]
    if len(non_durs) >= 2:
        med_non = int(round(statistics.median(non_durs)))
        if abs(med_hit - med_non) >= 120:
            return med_hit, f"Hits avg {_fmt_duration_short(med_hit)} (others avg {_fmt_duration_short(med_non)})"
    return med_hit, f"Hits avg {_fmt_duration_short(med_hit)}"


# ── Main Single-Source-of-Truth Builder ──────────────────────────────────────

def build_ideas_payload(
    channels: list[dict[str, Any]],
    videos_by_channel: dict[str, list[dict[str, Any]]],
    dismissed_ids: set[str] | None = None,
    ignored_words: list[str] | None = None,
    now: datetime | None = None,
    video_snapshots: dict[str, list[dict[str, Any]]] | None = None,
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
        annotated_by_ch[cid] = annotate_videos_with_baseline(
            vids, usual, ch.get("name", ""), ref, video_snapshots=video_snapshots
        )

    my_videos = annotated_by_ch.get(my_id, []) if my_id else []
    my_usual = usual_by_ch.get(my_id) if my_id else None

    # Compute niche mean embedding across all embedded videos to remove domain anisotropy
    all_annotated = [v for vs in annotated_by_ch.values() for v in vs]
    niche_mean = _compute_niche_mean_vector(all_annotated)
    if niche_mean is not None:
        cluster_thresh = SEMANTIC_CLUSTER_THRESHOLD
        attempt_thresh = SEMANTIC_ATTEMPT_THRESHOLD
        coverage_thresh = SEMANTIC_COVERAGE_THRESHOLD
        for v in all_annotated:
            if v.get("embedding"):
                v["_cvec"] = _center_and_normalize(v["embedding"], niche_mean)
    else:
        cluster_thresh = RAW_SEMANTIC_CLUSTER_THRESHOLD
        attempt_thresh = RAW_SEMANTIC_ATTEMPT_THRESHOLD
        coverage_thresh = RAW_SEMANTIC_COVERAGE_THRESHOLD
        for v in all_annotated:
            if v.get("embedding"):
                v["_cvec"] = _center_and_normalize(v["embedding"], None)

    # 1. Gather hits & eligible long videos from OTHER channels only
    other_hits: list[dict[str, Any]] = []
    other_eligible_long: list[dict[str, Any]] = []
    for ch in other_channels:
        for v in annotated_by_ch.get(ch["id"], []):
            if not v.get("is_short") and (not v.get("too_new") or v.get("is_early_breakout")):
                other_eligible_long.append(v)
            if v.get("is_hit"):
                other_hits.append(v)

    # 2. Cluster hits: semantic first (mean-centered when embeddings exist), lexical for remaining
    sem_clusters, leftover_hits = _build_semantic_clusters(other_hits, ignored_tokens, cluster_threshold=cluster_thresh)
    lex_clusters = _build_lexical_clusters(leftover_hits, ignored_tokens)
    all_clusters = sem_clusters + lex_clusters
    engine_mode = "semantic" if sem_clusters else "lexical"

    ideas: list[dict[str, Any]] = []
    seen_idea_ids: set[str] = set()
    for cl in all_clusters:
        phrase = cl["phrase"]
        hits_list = cl["hits"]
        centroid = cl.get("centroid")
        ai_display = cl.get("ai_display_name")

        hits_sorted = sorted(
            hits_list,
            key=lambda h: (float(h.get("age_adjusted_multiplier") or h.get("multiplier") or 0), float(h.get("multiplier") or 0)),
            reverse=True,
        )
        ch_ids = {h["channel_id"] for h in hits_sorted}
        hit_n = len(hits_sorted)
        ch_n = len(ch_ids)
        strength = _proof_strength(hit_n, ch_n)
        coverage = _coverage_check(
            phrase,
            my_channel,
            my_videos,
            cluster_centroid=centroid,
            coverage_threshold=coverage_thresh,
        )

        # True attempts & Bayesian win rate (kills survivorship bias)
        hit_ids = {str(h["id"]) for h in hits_sorted}
        attempt_n, non_hits = _measure_topic_attempts_and_flops(
            phrase, centroid, hit_ids, other_eligible_long, attempt_threshold=attempt_thresh
        )
        win_rate_pct = int(round((hit_n / max(1, attempt_n)) * 100))
        smoothed_win_rate = round((hit_n + 1.0) / (attempt_n + 4.0), 3)
        if attempt_n < 3:
            sat_label = "Early"
        elif win_rate_pct >= 55:
            sat_label = "High win rate"
        elif win_rate_pct >= 25:
            sat_label = "Balanced"
        else:
            sat_label = "Crowded"

        # Honest recent vs previous pace (supports both 30d spikes and 90d momentum for tutorial channels)
        hits_last_30 = sum(1 for h in hits_sorted if h.get("age_days") is not None and h["age_days"] <= 30)
        hits_prev_60 = sum(1 for h in hits_sorted if h.get("age_days") is not None and 30 < h["age_days"] <= 90)
        hits_last_90 = sum(1 for h in hits_sorted if h.get("age_days") is not None and h["age_days"] <= 90)
        hits_prev_90 = sum(1 for h in hits_sorted if h.get("age_days") is not None and 90 < h["age_days"] <= 180)
        hits_last_180_channels = {
            h["channel_id"] for h in hits_sorted if h.get("age_days") is not None and h["age_days"] <= 180
        }
        hit_ages = [float(h["age_days"]) for h in hits_sorted if h.get("age_days") is not None]
        hit_span_days = (max(hit_ages) - min(hit_ages)) if len(hit_ages) >= 2 else 0.0
        has_velocity_spike = any(h.get("has_velocity_spike") or h.get("is_early_breakout") for h in hits_sorted)
        max_vel_7d = max((int(h.get("views_gained_7d") or 0) for h in hits_sorted), default=0)

        # Earned multi-labels (strict, never fallbacks — and can stack e.g. Gap + Rising!)
        earned_labels: list[str] = []
        # Gap: 2+ competitor channels OR 3+ proven hits on a competitor channel, AND 0 videos on your channel
        if (ch_n >= 2 or hit_n >= 3) and coverage["status"] == "not_found":
            earned_labels.append("gap")
        # Rising: active hit in last 30d matching/beating prior pace, velocity spike, OR strong 90d momentum
        if (
            (hits_last_30 > 0 and hits_last_30 >= (hits_prev_60 / 2.0))
            or has_velocity_spike
            or (hits_last_90 >= 2 and hits_last_90 > hits_prev_90)
            or (hits_last_90 >= 3 and hits_last_90 >= hits_prev_90 * 0.75)
        ):
            earned_labels.append("rising")
        # Always popular (Evergreen): 3+ channels in 180d OR 3+ hits spanning > 180 days (proven evergreen longevity)
        if len(hits_last_180_channels) >= 3 or (hit_n >= 3 and hit_span_days >= 180):
            earned_labels.append("popular")

        # Primary label preserves exact compatibility with existing filter pills & priority
        label: str | None = None
        if "gap" in earned_labels:
            label = "gap"
        elif "rising" in earned_labels:
            label = "rising"
        elif "popular" in earned_labels:
            label = "popular"

        mults = [float(h.get("multiplier") or 0) for h in hits_sorted if h.get("multiplier")]
        age_mults = [float(h.get("age_adjusted_multiplier") or h.get("multiplier") or 0) for h in hits_sorted if h.get("multiplier")]
        min_mult = round(min(mults), 1) if mults else 0.0
        max_mult = round(max(mults), 1) if mults else 0.0
        med_age_mult = round(statistics.median(age_mults), 1) if age_mults else 0.0
        median_views = int(round(statistics.median(int(h.get("view_count") or 0) for h in hits_sorted)))

        like_rates = [float(h.get("like_rate_pct") or 0) for h in hits_sorted if float(h.get("like_rate_pct") or 0) > 0]
        avg_like_rate = round(sum(like_rates) / len(like_rates), 2) if like_rates else None

        winning_angle, angle_stats = _compute_angle_breakdown(hits_sorted)
        sweet_dur_secs, sweet_dur_label = _compute_sweet_spot_duration(hits_sorted, non_hits)

        style = winning_angle or _detect_video_style([h.get("title", "") for h in hits_sorted])
        name = ai_display if ai_display else _nice_idea_name(phrase, style, [h.get("title", "") for h in hits_sorted])

        if ch_n == 1:
            range_txt = f"{max_mult:g}×" if min_mult == max_mult else f"{min_mult:g}× to {max_mult:g}×"
            reason = f"{hit_n} hit{'s' if hit_n != 1 else ''} on 1 channel got {range_txt} usual views"
        else:
            range_txt = f"{max_mult:g}×" if min_mult == max_mult else f"{min_mult:g}× to {max_mult:g}×"
            reason = f"{hit_n} hits on {ch_n} channels got {range_txt} their usual views"

        if attempt_n > hit_n:
            reason += f" ({win_rate_pct}% win rate across {attempt_n} uploads)."
        else:
            reason += "."

        if coverage["status"] == "made":
            reason += f" You already made {coverage['count']}."
        elif coverage["status"] == "not_found":
            reason += " Not found in your videos."

        idea_id = _idea_id("idea", phrase)
        if idea_id in seen_idea_ids:
            idea_id = _idea_id("idea", f"{phrase}:{hits_sorted[0]['id']}")
        seen_idea_ids.add(idea_id)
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
                "age_adjusted_multiplier": round(float(h.get("age_adjusted_multiplier") or h.get("multiplier") or 0), 1),
                "views_gained_7d": h.get("views_gained_7d"),
                "is_early_breakout": bool(h.get("is_early_breakout")),
                "like_rate_pct": h.get("like_rate_pct") or 0.0,
                "comment_count": int(h.get("comment_count") or 0),
                "duration_secs": int(h.get("duration_secs") or 0),
                "duration": h.get("duration") or "",
                "ai_angle": h.get("ai_angle"),
                "ai_hook": h.get("ai_hook"),
                "date": h.get("date", ""),
                "age_days": h.get("age_days"),
            }
            for h in hits_sorted[:8]
        ]

        flop_videos = [
            {
                "id": f["id"],
                "title": f["title"],
                "url": f["url"],
                "thumb": f["thumb"],
                "channel_id": f["channel_id"],
                "channel_name": f.get("channel_name") or channel_map.get(f["channel_id"], {}).get("name", ""),
                "views": int(f.get("view_count") or 0),
                "usual_views": f.get("usual_views"),
                "multiplier": round(float(f.get("multiplier") or 0), 1),
                "duration": f.get("duration") or "",
                "date": f.get("date", ""),
            }
            for f in non_hits[:4]
        ]

        # Transparent composite priority for sorting within the same label + strength tier
        momentum_bonus = 1.5 if "rising" in earned_labels else 0.0
        breakout_bonus = 1.0 if has_velocity_spike else 0.0
        priority_rank = round(
            (ch_n * 2.5)
            + (smoothed_win_rate * 6.0)
            + min(med_age_mult, 8.0) * 0.8
            + momentum_bonus
            + breakout_bonus,
            2,
        )

        ideas.append({
            "id": idea_id,
            "phrase": phrase,
            "name": name,
            "label": label,  # primary label: 'gap' | 'popular' | 'rising' | None
            "labels": earned_labels,  # stacked labels e.g. ['gap', 'rising']
            "label_text": {
                "gap": "Gap",
                "popular": "Always popular",
                "rising": "Getting popular",
            }.get(label or "", "Worth checking"),
            "proof_strength": strength,
            "clustering_mode": cl.get("mode", "lexical"),
            "video_style": style,
            "winning_angle": winning_angle,
            "angle_stats": angle_stats,
            "hit_count": hit_n,
            "attempt_count": attempt_n,
            "win_rate_pct": win_rate_pct,
            "smoothed_win_rate": smoothed_win_rate,
            "saturation_label": sat_label,
            "channel_count": ch_n,
            "min_multiplier": min_mult,
            "max_multiplier": max_mult,
            "age_adjusted_lift": med_age_mult,
            "median_views": median_views,
            "avg_like_rate_pct": avg_like_rate,
            "sweet_spot_duration_secs": sweet_dur_secs,
            "sweet_spot_duration_label": sweet_dur_label,
            "hits_last_30_days": hits_last_30,
            "hits_prev_60_days": hits_prev_60,
            "has_velocity_spike": has_velocity_spike,
            "max_views_gained_7d": max_vel_7d if max_vel_7d > 0 else None,
            "priority_rank": priority_rank,
            "reason": reason,
            "coverage": coverage,
            "proof_videos": proof_videos,
            "flop_videos": flop_videos,
            "title_ideas": _build_title_ideas(name, [p["title"] for p in proof_videos], is_repeat=False),
            "is_repeat": False,
            "dismissed": idea_id in dismissed,
        })

    # 3. Add "Your hit, do it again" from YOUR own hits (never mixed into competitor proof)
    if my_channel and my_usual:
        my_hits = [v for v in my_videos if v.get("is_hit")]
        my_hits.sort(
            key=lambda v: float(v.get("age_adjusted_multiplier") or v.get("multiplier") or 0),
            reverse=True,
        )
        for h in my_hits[:8]:
            iid = _idea_id("repeat", h["id"])
            mult = round(float(h.get("multiplier") or 0), 1)
            age_mult = round(float(h.get("age_adjusted_multiplier") or mult), 1)
            raw_title = re.sub(r"\s+", " ", h["title"]).strip()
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
                "labels": ["repeat"],
                "label_text": "Your hit, do it again",
                "proof_strength": "strong" if mult >= 3.0 else "some",
                "clustering_mode": "own_hit",
                "video_style": "Part 2",
                "winning_angle": "Part 2",
                "angle_stats": [],
                "hit_count": 1,
                "attempt_count": 1,
                "win_rate_pct": 100,
                "smoothed_win_rate": 0.4,
                "saturation_label": "Your hit",
                "channel_count": 0,
                "min_multiplier": mult,
                "max_multiplier": mult,
                "age_adjusted_lift": age_mult,
                "median_views": int(h.get("view_count") or 0),
                "avg_like_rate_pct": h.get("like_rate_pct") or None,
                "sweet_spot_duration_secs": int(h.get("duration_secs") or 0) or None,
                "sweet_spot_duration_label": f"Original was {h.get('duration')}" if h.get("duration") else "",
                "hits_last_30_days": 1 if (h.get("age_days") is not None and h["age_days"] <= 30) else 0,
                "hits_prev_60_days": 0,
                "has_velocity_spike": bool(h.get("has_velocity_spike") or h.get("is_early_breakout")),
                "max_views_gained_7d": h.get("views_gained_7d"),
                "priority_rank": round(age_mult * 1.5, 2),
                "reason": f"Your video got {mult:g}× your usual views. Make a part 2 or follow-up.",
                "coverage": {
                    "status": "made",
                    "count": 1,
                    "total_checked": len(my_videos),
                    "match_mode": "own",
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
                    "age_adjusted_multiplier": age_mult,
                    "views_gained_7d": h.get("views_gained_7d"),
                    "duration": h.get("duration") or "",
                    "like_rate_pct": h.get("like_rate_pct") or 0.0,
                    "date": h.get("date", ""),
                    "age_days": h.get("age_days"),
                    "is_own": True,
                }],
                "flop_videos": [],
                "title_ideas": _build_title_ideas(name, [h["title"]], is_repeat=True),
                "is_repeat": True,
                "dismissed": iid in dismissed,
            })

    # Sort: Gaps first (rising gaps highest!), Your hits second, Rising third, Popular fourth, then composite priority
    ideas.sort(key=lambda x: (
        _label_priority(x["label"]),
        0 if ("gap" in (x.get("labels") or []) and "rising" in (x.get("labels") or [])) else 1,
        _strength_priority(x["proof_strength"]),
        -float(x.get("priority_rank") or 0),
        -x["channel_count"],
        -x["hit_count"],
        -x["max_multiplier"],
    ))

    # 4. Recent hits from channels you follow (last 14-30 days, max 3 shown on Home)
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
            "age_adjusted_multiplier": round(float(h.get("age_adjusted_multiplier") or h.get("multiplier") or 0), 1),
            "views_gained_7d": h.get("views_gained_7d"),
            "is_early_breakout": bool(h.get("is_early_breakout")),
            "date": h.get("date", ""),
            "age_days": h.get("age_days"),
        }
        for h in other_hits
        if h.get("age_days") is not None and h["age_days"] <= 30
    ]
    recent_other_hits.sort(
        key=lambda h: (0 if h.get("is_early_breakout") else 1, h.get("age_days") if h.get("age_days") is not None else 999, -h["multiplier"])
    )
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

    # Channel summaries for Channels table & fast comparison
    channel_summaries: dict[str, dict[str, Any]] = {}
    for ch in channels:
        cid = ch["id"]
        vids = annotated_by_ch.get(cid, [])
        ch_hits = sorted([v for v in vids if v.get("is_hit")], key=lambda x: x.get("date") or "", reverse=True)
        long_eligible = [v for v in vids if not v.get("is_short") and (not v.get("too_new") or v.get("is_early_breakout"))]
        hit_rate = int(round((len(ch_hits) / len(long_eligible)) * 100)) if long_eligible else None
        subs_raw = int(ch.get("subscribers_raw") or ch.get("subscriber_count") or 0)
        usual_v = usual_by_ch.get(cid)
        views_per_sub_pct = round((usual_v / subs_raw) * 100.0, 1) if (usual_v and subs_raw > 0) else None
        best_vel = max((int(v.get("views_per_day") or 0) for v in vids), default=0) or None

        # Quick uploads/month from last 20 long videos
        ch_dates = sorted(
            [dt for v in vids if not v.get("is_short") for dt in [_parse_iso_dt(v.get("published_at") or v.get("date"))] if dt],
            reverse=True,
        )
        up_per_mo = None
        if len(ch_dates) >= 2:
            span = max(14.0, (ch_dates[0] - ch_dates[min(len(ch_dates) - 1, 19)]).total_seconds() / 86400.0)
            up_per_mo = round((min(len(ch_dates), 20) / span) * 30.0, 1)

        latest_upload = max((v.get("published_at") or v.get("date") or "" for v in vids), default="")
        channel_summaries[cid] = {
            "usual_views": usual_v,
            "usual_sample_size": sample_by_ch.get(cid, 0),
            "loaded_videos": len(vids),
            "hit_count": len(ch_hits),
            "hit_rate_pct": hit_rate,
            "views_per_sub_pct": views_per_sub_pct,
            "best_velocity": best_vel,
            "uploads_per_month": up_per_mo,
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
        "engine_mode": engine_mode,
        "ideas": ideas,
        "recent_hits": hits_7d or recent_other_hits[:3],
        "recent_hits_window": "14 days" if hits_7d else "30 days",
        "my_last_10": my_last_10,
        "channel_summaries": channel_summaries,
        "counts": {
            "total": sum(1 for i in ideas if not i["dismissed"]),
            "gap": sum(1 for i in ideas if not i["dismissed"] and "gap" in (i.get("labels") or [])),
            "repeat": sum(1 for i in ideas if not i["dismissed"] and i["label"] == "repeat"),
            "popular": sum(1 for i in ideas if not i["dismissed"] and "popular" in (i.get("labels") or [])),
            "rising": sum(1 for i in ideas if not i["dismissed"] and "rising" in (i.get("labels") or [])),
            "weak": sum(1 for i in ideas if not i["dismissed"] and i["proof_strength"] == "weak"),
            "dismissed": sum(1 for i in ideas if i["dismissed"]),
        },
    }


# ── Honest Title Checklist (NO fake 0-100 score) ─────────────────────────────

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
