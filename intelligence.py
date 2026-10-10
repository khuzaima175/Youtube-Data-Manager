"""Deterministic, side-effect-free creator research and editorial checks.

Catalog comparisons describe observations, never predicted CTR or audience activity.
All consumers share this contract, including persisted topic recalculation.
"""
from collections import Counter, defaultdict
from datetime import datetime, timezone, timedelta
import hashlib
import math
import re
import statistics

FORMULA_VERSION = "catalog-rpi-v1-k15"
STOPWORDS = set("how what why does do works work the a an to of in on for with and or using use used that this you your my we it is are was were be been full complete explained explaining exploring beginner tutorial guide vs versus part ep episode series video watch new best top first last make made making build built building get got just even can could would should will from but not no yes all more most less one two three four five six seven eight nine ten i me he she they them us our his her its inside here now then when which who every where about into over after before much many some other back also only very well still down up out".split())


def number(value):
    try:
        result = float(value)
        return result if math.isfinite(result) and result >= 0 else None
    except (ValueError, TypeError, OverflowError):
        return None


def timestamp(value):
    try:
        result = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        return result.replace(tzinfo=timezone.utc) if result.tzinfo is None else result.astimezone(timezone.utc)
    except (TypeError, ValueError):
        return None


def iso(value):
    return value.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def normalize_video(row, channel_id=None):
    vid = str(row.get("video_id") or row.get("id") or "").strip()
    cid = str(row.get("channel_id") or row.get("_chId") or channel_id or "").strip()
    published = timestamp(row.get("published_at") or row.get("date"))
    views = number(row.get("view_count", row.get("views_raw", row.get("views"))))
    if not vid or not cid or not published:
        return None
    short = row.get("is_short")
    if not isinstance(short, bool):
        duration = number(row.get("duration_secs", row.get("duration_seconds")))
        short = False if duration is not None and duration > 180 else None
    return {
        "video_id": vid, "channel_id": cid, "title": str(row.get("title") or "")[:500],
        "published_at": iso(published), "view_count": int(views) if views is not None else None,
        "is_short": short, "url": f"https://www.youtube.com/watch?v={vid}",
        "thumbnail": str(row.get("thumbnail_url") or row.get("thumb") or ""),
        "observed_at": row.get("observed_at") or row.get("last_synced_at") or row.get("updated_at"),
    }


def topic_tokens(title, aliases=None, custom_stopwords=None):
    stop = STOPWORDS | set(str(w).lower() for w in (custom_stopwords or []))
    aliases = {str(k).lower(): str(v).lower().strip() for k, v in (aliases or {}).items()}
    words = [w for w in re.findall(r"[^\W_]+(?:[+#]+)?", title.lower()) if len(w) > 2 and w not in stop and not w.isdigit()]
    words = [aliases.get(w, w) for w in words]
    tokens = set(words)
    tokens.update(f"{a} {b}" for a, b in zip(words, words[1:]) if a != b)
    return {aliases.get(t, t) for t in tokens if t}


def opportunity_metrics(raw_rpi, sample_size, recent_supply_14d, k_param=15.0):
    raw = number(raw_rpi)
    n = max(0, int(sample_size))
    supply = max(0, int(recent_supply_14d))
    k = number(k_param)
    if raw is None or k is None or k <= 0:
        raise ValueError("Opportunity inputs must be finite and credibility prior positive")
    weight = n / (n + k)
    adjusted = weight * raw + (1 - weight)
    quadrant = "blue_ocean" if adjusted >= 1.25 and supply < 2 else "red_ocean" if adjusted >= 1.25 else "saturated" if supply >= 2 else "watch"
    return {"raw_rpi": round(raw, 4), "sample_size": n, "k_param": k,
            "credibility_weight": round(weight, 4), "shrunken_rpi": round(adjusted, 4),
            "recent_supply_14d": supply, "blue_ocean_score": round(adjusted / (1 + supply), 4),
            "quadrant": quadrant, "age_decay_applied": False, "formula_version": FORMULA_VERSION}


def channel_baselines(videos, now=None, format_filter="longform"):
    now = now or datetime.now(timezone.utc)
    grouped = defaultdict(list)
    for v in videos:
        pub = timestamp(v.get("published_at"))
        matching_format = v.get("is_short") is (format_filter == "shorts")
        if matching_format and v.get("view_count") is not None and pub and now - timedelta(days=90) <= pub <= now:
            grouped[v["channel_id"]].append(v["view_count"])
    return {cid: {"median": statistics.median(values) if len(values) >= 5 else None,
                  "count": len(values), "type": f"90-day {format_filter} catalog median", "unit": "cumulative views"}
            for cid, values in grouped.items()}


def analyze_topics(channels, rows, *, now=None, days=90, format_filter="longform", coverage=None, aliases=None, stopwords=None):
    now = now or datetime.now(timezone.utc)
    days = max(14, min(365, int(days)))
    primary = next((c for c in channels if c.get("is_primary")), None)
    primary_id = primary["id"] if primary else None
    channel_map = {c["id"]: c for c in channels}
    normalized = {}
    for row in rows:
        v = normalize_video(row)
        if v and v["channel_id"] in channel_map and timestamp(v["published_at"]) <= now:
            normalized[v["video_id"]] = v
    catalog = list(normalized.values())
    baselines = channel_baselines(catalog, now, format_filter) if format_filter != "all" else {}
    cutoff = now - timedelta(days=days)
    videos = [v for v in catalog if timestamp(v["published_at"]) >= cutoff and
              (format_filter == "all" or (v["is_short"] is False if format_filter == "longform" else v["is_short"] is True))]
    groups = defaultdict(list)
    for v in videos:
        for token in sorted(topic_tokens(v["title"], aliases, stopwords)):
            groups[token].append(v)
    # Prefer a readable phrase when it accounts for the same observations as its word.
    memberships = {t: frozenset(v["video_id"] for v in group) for t, group in groups.items()}
    redundant = set()
    for t, members in memberships.items():
        if " " not in t:
            phrases = [p for p in memberships if " " in p and t in p.split() and len(memberships[p]) >= 2 and memberships[p] == members]
            if phrases:
                redundant.add(t)
    cover = coverage or {}
    results = []
    for topic, group in groups.items():
        if topic in redundant:
            continue
        rivals = [v for v in group if v["channel_id"] != primary_id]
        own = [v for v in group if v["channel_id"] == primary_id]
        if len(rivals) < 2:
            continue
        ratios = []
        for v in rivals:
            base = baselines.get(v["channel_id"], {}).get("median")
            if base and v["view_count"] is not None:
                ratios.append(v["view_count"] / base)
        recent = sum(timestamp(v["published_at"]) >= now - timedelta(days=14) for v in rivals)
        metrics = opportunity_metrics(statistics.mean(ratios), len(ratios), recent) if ratios else None
        channel_ids = sorted({v["channel_id"] for v in rivals})
        channel_count = len(channel_ids)
        history = cover.get(primary_id, {}) if primary_id else {}
        own_catalog_count = sum(v["channel_id"] == primary_id for v in videos) if primary_id else 0
        coverage_status = "covered" if own else "not_found" if primary_id and own_catalog_count else "unknown"
        complete = bool(history.get("complete")) and format_filter != "all"
        quality = "Repeated evidence" if len(ratios) >= 15 and channel_count >= 3 else "Moderate evidence" if len(ratios) >= 6 and channel_count >= 2 else "Limited evidence"
        warnings = ["Cumulative views are affected by upload age; this is not a forecast."]
        if channel_count == 1:
            warnings.append("All examples come from one channel.")
        if not ratios:
            warnings.append("Too few comparable uploads to establish a channel baseline.")
        if primary_id and not complete:
            warnings.append("Your analyzed catalog is partial; absence does not prove you have never covered a topic.")
        adjusted = metrics["shrunken_rpi"] if metrics else None
        eligible = bool(metrics and len(ratios) >= 3 and channel_count >= 2 and adjusted >= 1.25)
        recommendation_type = "new" if eligible and coverage_status == "not_found" else "proven" if eligible else "watch"
        label = {"new": "Explore a new topic", "proven": "Proven in this sample", "watch": "Watch this topic"}[recommendation_type]
        reason = f"{len(rivals)} videos across {channel_count} tracked channels cover this topic."
        if eligible:
            reason += f" Their adjusted catalog comparison is {adjusted:.1f}× typical uploads."
        else:
            reason += " Gather more evidence before making this your next video."
        measured_views = [v["view_count"] for v in rivals if v["view_count"] is not None]
        examples = sorted(rivals, key=lambda v: v["view_count"] if v["view_count"] is not None else -1, reverse=True)[:8]
        examples = [{**v, "channel_name": channel_map[v["channel_id"]].get("name", "Channel"),
                     "performance_ratio": round(v["view_count"] / baselines[v["channel_id"]]["median"], 2) if v["view_count"] is not None and baselines.get(v["channel_id"], {}).get("median") else None} for v in examples]
        results.append({"topic_id": hashlib.sha256(topic.encode()).hexdigest()[:16], "topic": topic,
                        "topic_label": topic.title(), "grouping_mode": "keyword", "formula_version": FORMULA_VERSION,
                        "competitor_video_count": len(rivals), "competitor_channel_count": channel_count,
                        "recent_supply": recent, "creator_coverage": {"status": coverage_status, "count": len(own),
                        "analyzed_count": own_catalog_count, "analyzed_from": iso(cutoff), "complete": complete},
                        "performance": {"value": adjusted, "unit": "times typical cumulative views", "baseline_type": "90-day catalog median", "checkpoint": None, "sample_count": len(ratios)},
                        "evidence_quality": {"label": quality, "reasons": warnings}, "eligible": eligible,
                        "recommendation_type": recommendation_type, "label": label, "reason": reason,
                        "rank_value": metrics["blue_ocean_score"] if metrics else 0,
                        "metrics": metrics, "average_views": round(statistics.mean(measured_views)) if measured_views else None,
                        "channel_ids": channel_ids, "supporting_videos": examples, "analyzed_at": iso(now)})
    results.sort(key=lambda t: (t["eligible"], t["rank_value"], t["competitor_channel_count"], t["competitor_video_count"]), reverse=True)
    # Equivalent memberships can still occur for synonymous phrases; keep one result.
    seen = set()
    unique = []
    for t in results:
        key = memberships[t["topic"]]
        if key not in seen:
            seen.add(key)
            unique.append(t)
    revision_source = repr(sorted((v["video_id"], v["view_count"], v["published_at"]) for v in videos)) + repr((primary_id, days, format_filter, aliases, stopwords, coverage))
    revision = hashlib.sha256(revision_source.encode()).hexdigest()[:20]
    return {"success": True, "topics": unique[:200], "primary_channel_id": primary_id,
            "baselines": baselines, "formula_version": FORMULA_VERSION, "grouping_mode": "keyword",
            "data_revision": revision, "analyzed_at": iso(now), "days": days, "format": format_filter,
            "catalog": {"video_count": len(videos), "channel_count": len({v["channel_id"] for v in videos}),
                        "unknown_format_count": sum(v["is_short"] is None for v in catalog),
                        "scope": "tracked catalog sample", "coverage": cover}}


def review_title(title, topic=""):
    title = str(title or "").strip()[:500]
    words = re.findall(r"[^\W_]+", title)
    checks = []
    checks.append({"key": "length", "label": "Length", "status": "pass" if 0 < len(title) <= 70 else "review",
                   "message": "Preview the title at different widths." if title else "Write a title before saving."})
    repeated = [w for w, count in Counter(w.lower() for w in words).items() if count >= 3 and w not in STOPWORDS]
    checks.append({"key": "readability", "label": "Readability", "status": "review" if repeated or len(words) > 15 else "pass",
                   "message": "Remove repeated words or simplify the wording." if repeated or len(words) > 15 else "Read it aloud to check that the promise is clear."})
    if topic:
        relevant = bool(topic_tokens(topic) & topic_tokens(title))
        checks.append({"key": "relevance", "label": "Topic connection", "status": "pass" if relevant else "review",
                       "message": "Related topic words are present." if relevant else "Make the connection to your topic clearer."})
    points = (25 if 0 < len(title) <= 70 else 0) + (25 if not repeated and len(words) <= 15 and words else 0)
    if topic:
        points += 50 if topic_tokens(topic) & topic_tokens(title) else 0
    return {"success": bool(title), "title": title, "length": len(title), "word_count": len(words),
            "checks": checks, "score": points, "score_kind": "editorial heuristic", "predicted_ctr": None,
            "preview_is_approximate": True, "visible_title": title[:50], "truncated_title": title[50:],
            "has_truncation": len(title) > 50, "is_hook_before_fold": None}
