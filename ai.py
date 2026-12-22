"""
ai.py — Resilient Free-Tier Gemini Intelligence Brain for YT Tracker.

Stack (all Free-Tier capable via Google AI Studio):
  - Embeddings: gemini-embedding-2 (768-dim MRL, natively multimodal)
  - Fast bulk worker: gemini-3.5-flash-lite (batched topic/angle extraction)
  - Deep strategist: gemini-helium (or user-selected model, with smart fallback)

If no Gemini key is configured or rate limits are reached, every function
returns an honest fallback (powered_by="template" or "data") so the app
always works cleanly and tells the truth.
"""

from __future__ import annotations

import json
import os
import re
import urllib.parse
import urllib.request
from typing import Any

import db

ALLOWED_GEMINI_MODELS = [
    {"id": "gemini-3.5-flash-lite", "label": "Gemini 3.5 Flash-Lite (Fast, default free tier)"},
    {"id": "gemini-helium", "label": "Gemini Helium (Deep strategy & creative writing)"},
    {"id": "gemini-3.8-flash", "label": "Gemini 3.8 Flash (Balanced multimodal)"},
]
_ALLOWED_IDS = {m["id"] for m in ALLOWED_GEMINI_MODELS}
FAST_MODEL = "gemini-3.5-flash-lite"
DEEP_MODEL = "gemini-helium"
EMBEDDING_MODEL = "gemini-embedding-2"
EMBEDDING_FALLBACK_MODEL = "gemini-embedding-001"
EMBEDDING_DIM = 768

_FALLBACK_ORDER = {
    "gemini-helium": ["gemini-helium", "gemini-3.8-flash", "gemini-3.5-flash-lite"],
    "gemini-3.8-flash": ["gemini-3.8-flash", "gemini-3.5-flash-lite"],
    "gemini-3.5-flash-lite": ["gemini-3.5-flash-lite", "gemini-3.8-flash"],
}

_THUMB_ALLOWED_HOSTS = ("i.ytimg.com", "i9.ytimg.com", "yt3.ggpht.com", "yt3.googleusercontent.com")


def mask_secret(secret: str) -> str:
    s = (secret or "").strip()
    if not s:
        return ""
    if len(s) <= 8:
        return s[:2] + "..." + s[-2:]
    return s[:4] + "..." + s[-4:]


def get_gemini_config() -> tuple[str, str, str]:
    """Return (api_key, source, model). Env var takes precedence over DB."""
    settings = db.load_app_settings()
    model = str(settings.get("gemini_model") or FAST_MODEL)
    if model not in _ALLOWED_IDS:
        model = FAST_MODEL

    env_key = os.getenv("GEMINI_API_KEY", "").strip()
    if env_key:
        return env_key, "env", model

    saved_key = str(settings.get("gemini_api_key") or "").strip()
    if saved_key:
        return saved_key, "db", model

    return "", "none", model


def status_payload() -> dict[str, Any]:
    key, source, model = get_gemini_config()
    return {
        "configured": bool(key),
        "source": source,
        "masked_key": mask_secret(key) if key else "",
        "model": model,
        "embedding_model": EMBEDDING_MODEL,
        "models": ALLOWED_GEMINI_MODELS,
    }


def _extract_json_from_text(raw: str) -> Any | None:
    text = (raw or "").strip()
    if not text:
        return None
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text, flags=re.IGNORECASE | re.DOTALL).strip()
    try:
        return json.loads(text)
    except Exception:
        pass
    match = re.search(r"(\{[\s\S]*\}|\[[\s\S]*\])", text)
    if match:
        try:
            return json.loads(match.group(1))
        except Exception:
            return None
    return None


def _fetch_thumbnail_bytes(url: str) -> tuple[bytes, str] | None:
    if not url:
        return None
    try:
        parsed = urllib.parse.urlparse(url)
        if parsed.scheme not in ("http", "https") or not any(parsed.netloc.endswith(h) for h in _THUMB_ALLOWED_HOSTS):
            return None
        req = urllib.request.Request(url, headers={"User-Agent": "YTTracker/2.0"})
        with urllib.request.urlopen(req, timeout=5) as resp:
            data = resp.read()
            if not data or len(data) > 2_000_000:
                return None
            mime = (resp.headers.get("Content-Type") or "image/jpeg").split(";")[0].strip()
            if not mime.startswith("image/"):
                mime = "image/jpeg"
            return data, mime
    except Exception:
        return None


def _call_gemini_json_with_meta(
    prompt: str,
    system_instruction: str = "",
    model: str | None = None,
    api_key: str | None = None,
    image_urls: list[tuple[str, str]] | None = None,
    allow_fallback: bool = True,
) -> tuple[Any | None, str]:
    """
    Call Gemini expecting JSON back. Uses generate_content (and interactions.create
    fallback for text-only spikes) plus automatic model cascade so Free Tier
    demand spikes never break the app.

    Returns (parsed_json_or_None, model_used_or_empty).
    """
    cfg_key, _, cfg_model = get_gemini_config()
    key = (api_key or cfg_key or "").strip()
    if not key:
        return None, ""

    primary = model if model in _ALLOWED_IDS else cfg_model
    candidates = _FALLBACK_ORDER.get(primary, [primary, FAST_MODEL]) if allow_fallback else [primary]
    # Deduplicate preserving order
    candidates = list(dict.fromkeys(candidates))

    try:
        from google import genai
        from google.genai import types
    except Exception as exc:
        print(f"[ai] google-genai import failed: {exc}")
        return None, ""

    # Prepare optional multimodal image parts once
    image_parts: list[Any] = []
    if image_urls:
        for label, url in image_urls[:6]:
            fetched = _fetch_thumbnail_bytes(url)
            if fetched:
                raw_bytes, mime = fetched
                image_parts.append(f"\n[Thumbnail: {label}]")
                image_parts.append(types.Part.from_bytes(data=raw_bytes, mime_type=mime))

    client = genai.Client(api_key=key)

    for candidate in candidates:
        # 1. Standard generate_content (supports multimodal + system_instruction + JSON mime)
        try:
            contents: Any = [prompt, *image_parts] if image_parts else prompt
            gen_cfg: dict[str, Any] = {
                "response_mime_type": "application/json",
            }
            if system_instruction:
                gen_cfg["system_instruction"] = system_instruction
            resp = client.models.generate_content(
                model=candidate,
                contents=contents,
                config=gen_cfg,
            )
            parsed = _extract_json_from_text(getattr(resp, "text", None) or "")
            if parsed is not None:
                return parsed, candidate
        except Exception as exc:
            print(f"[ai] generate_content({candidate}) failed: {str(exc)[:180]}")

        # 2. Text-only interactions.create fallback (often succeeds during generate_content 503 spikes)
        if not image_parts and hasattr(client, "interactions"):
            try:
                kwargs: dict[str, Any] = {
                    "model": candidate,
                    "input": prompt,
                    "store": False,
                }
                if system_instruction:
                    kwargs["system_instruction"] = system_instruction
                interaction = client.interactions.create(**kwargs)
                parsed = _extract_json_from_text(getattr(interaction, "output_text", None) or "")
                if parsed is not None:
                    return parsed, candidate
            except Exception as exc:
                print(f"[ai] interactions.create({candidate}) failed: {str(exc)[:180]}")

    return None, ""


def _call_gemini_json(
    prompt: str,
    system_instruction: str = "",
    model: str | None = None,
    api_key: str | None = None,
) -> Any | None:
    data, _ = _call_gemini_json_with_meta(
        prompt=prompt,
        system_instruction=system_instruction,
        model=model,
        api_key=api_key,
    )
    return data


def test_connection(api_key: str | None = None, model: str | None = None) -> tuple[bool, dict[str, Any]]:
    cfg_key, _, cfg_model = get_gemini_config()
    key = (api_key or cfg_key or "").strip()
    selected = model if model in _ALLOWED_IDS else cfg_model
    if not key:
        return False, {"success": False, "error": "Paste a Gemini API key first."}
    data, used = _call_gemini_json_with_meta(
        prompt='Reply with valid JSON only: {"ok": true}',
        model=selected,
        api_key=key,
        allow_fallback=False,
    )
    if data is not None:
        return True, {"success": True, "model": used, "message": f"Connected to {used}."}
    # Try fallback check so we give a helpful message if selected model is momentarily overloaded
    data_fb, used_fb = _call_gemini_json_with_meta(
        prompt='Reply with valid JSON only: {"ok": true}',
        model=FAST_MODEL,
        api_key=key,
        allow_fallback=False,
    )
    if data_fb is not None:
        return True, {
            "success": True,
            "model": used_fb,
            "message": f"Key is valid! ({selected} is temporarily busy, {used_fb} responded cleanly.)",
        }
    return False, {"success": False, "error": f"Could not connect to {selected}. Check your API key or try again."}


# ── Semantic Embeddings (Gemini Embedding 2, 768-dim MRL) ────────────────────

def _build_video_embed_text(v: dict[str, Any]) -> str:
    title = str(v.get("title") or "").strip()
    tags = v.get("tags") if isinstance(v.get("tags"), list) else []
    desc = re.sub(r"https?://\S+", "", str(v.get("description") or "")).strip()
    desc = re.sub(r"\s+", " ", desc)[:240]
    parts = [title]
    if tags:
        parts.append("Tags: " + ", ".join(str(t) for t in tags[:10]))
    if desc:
        parts.append("About: " + desc)
    return " | ".join(p for p in parts if p)[:1000]


def embed_texts(
    texts: list[str],
    api_key: str | None = None,
    dim: int = EMBEDDING_DIM,
) -> list[list[float]] | None:
    """Embed a batch of texts using gemini-embedding-2 (falls back to gemini-embedding-001)."""
    if not texts:
        return []
    cfg_key, _, _ = get_gemini_config()
    key = (api_key or cfg_key or "").strip()
    if not key:
        return None
    try:
        from google import genai
        client = genai.Client(api_key=key)
    except Exception:
        return None

    for emb_model in (EMBEDDING_MODEL, EMBEDDING_FALLBACK_MODEL):
        try:
            resp = client.models.embed_content(
                model=emb_model,
                contents=texts,
                config={"output_dimensionality": dim},
            )
            embs = getattr(resp, "embeddings", None) or []
            if len(embs) == len(texts):
                return [[float(x) for x in e.values] for e in embs]
        except Exception as exc:
            print(f"[ai] embed_content({emb_model}) failed: {str(exc)[:180]}")
    return None


def ensure_video_embeddings(
    videos: list[dict[str, Any]],
    max_to_embed: int = 160,
    multimodal_hit_ids: set[str] | None = None,
) -> int:
    """
    Generate and cache 768-dim Gemini Embedding 2 vectors for videos that do not
    have one yet. Mutates video dicts in-place with 'embedding' and persists via db.
    """
    cfg_key, _, _ = get_gemini_config()
    if not cfg_key:
        return 0

    missing = [v for v in videos if v.get("id") and not v.get("embedding") and v.get("title")]
    if not missing:
        return 0

    # Prioritize hit videos first, then most recent uploads
    hit_set = multimodal_hit_ids or set()
    missing.sort(key=lambda v: (0 if (v.get("is_hit") or v.get("id") in hit_set) else 1, str(v.get("published_at") or "")), reverse=False)
    # Within each priority group keep newest first
    hits_missing = [v for v in missing if v.get("is_hit") or v.get("id") in hit_set]
    others_missing = [v for v in missing if not (v.get("is_hit") or v.get("id") in hit_set)]
    others_missing.sort(key=lambda v: str(v.get("published_at") or ""), reverse=True)
    batch_targets = (hits_missing + others_missing)[:max_to_embed]

    saved_map: dict[str, list[float]] = {}
    chunk_size = 32
    for start in range(0, len(batch_targets), chunk_size):
        chunk = batch_targets[start:start + chunk_size]
        texts = [_build_video_embed_text(v) for v in chunk]
        vecs = embed_texts(texts, api_key=cfg_key, dim=EMBEDDING_DIM)
        if not vecs:
            break
        for v, vec in zip(chunk, vecs):
            v["embedding"] = vec
            saved_map[str(v["id"])] = vec

    if saved_map:
        db.save_video_embeddings(saved_map)
    return len(saved_map)


# ── Fast Batched Topic & Angle Tagging (Gemini 3.5 Flash-Lite) ───────────────

def ensure_hit_video_tags(hit_videos: list[dict[str, Any]], max_to_tag: int = 60) -> int:
    """
    Batch-tag untagged hit videos (20 per call) using gemini-3.5-flash-lite to
    extract clean canonical_topic, winning angle, target audience, and hook.
    """
    cfg_key, _, _ = get_gemini_config()
    if not cfg_key:
        return 0

    untagged = [v for v in hit_videos if v.get("id") and not v.get("ai_topic") and v.get("title")]
    if not untagged:
        return 0

    # Most impressive hits first
    untagged.sort(key=lambda v: float(v.get("age_adjusted_multiplier") or v.get("multiplier") or 0), reverse=True)
    targets = untagged[:max_to_tag]
    saved_tags: dict[str, dict[str, Any]] = {}

    for start in range(0, len(targets), 20):
        chunk = targets[start:start + 20]
        lines = []
        for idx, v in enumerate(chunk):
            tags_txt = ", ".join((v.get("tags") or [])[:6])
            desc_snip = re.sub(r"\s+", " ", str(v.get("description") or ""))[:140]
            lines.append(
                f"{idx}. id={v['id']} | title={v.get('title', '')}"
                + (f" | tags={tags_txt}" if tags_txt else "")
                + (f" | desc={desc_snip}" if desc_snip else "")
            )
        prompt = (
            "Analyze these high-performing YouTube hit videos and extract SPECIFIC video-idea metadata for each.\n"
            "Rules:\n"
            "- ai_topic: Clean SPECIFIC 2 to 4 word video concept (NEVER a bare software/tool name like 'SolidWorks', 'AutoCAD', 'SolidWorks Modeling', 'Fusion 360', or 'Blender' alone!). "
            "Include the concrete feature, object, or workflow (e.g. 'SolidWorks Sheet Metal', 'AutoCAD Laptop Guide', 'Google Earth in AutoCAD', 'SolidWorks Spring Modeling', 'Revit MEP Basics'). "
            "NO creator/channel names, NO 'for beginners', NO 'tutorial'. Use the SAME exact phrase for videos about the same specific sub-topic.\n"
            "- ai_angle: Pick ONE exact label from: "
            "[\"Beginner guide\", \"Common mistakes\", \"This vs that\", \"Challenge\", \"Deep dive\", "
            "\"Myth-busting\", \"Time/cost breakdown\", \"Project build\", \"Part 2\"]\n"
            "- ai_audience: Pick ONE from [\"Beginner\", \"Intermediate\", \"Advanced\", \"Everyone\"]\n"
            "- ai_hook: 5 to 10 words explaining what makes the angle clickable.\n\n"
            "Videos:\n" + "\n".join(lines) + "\n\n"
            'Return ONLY valid JSON: {"items": [{"id": "...", "ai_topic": "...", "ai_angle": "...", "ai_audience": "...", "ai_hook": "..."}]}'
        )
        data, _ = _call_gemini_json_with_meta(
            prompt=prompt,
            system_instruction="You classify YouTube videos into clean, consistent canonical topics and angles. Output strict JSON.",
            model=FAST_MODEL,
        )
        if not isinstance(data, dict) or not isinstance(data.get("items"), list):
            break
        by_id = {str(v["id"]): v for v in chunk}
        for item in data["items"]:
            if not isinstance(item, dict):
                continue
            vid = str(item.get("id") or "").strip()
            topic = re.sub(r"\s+", " ", str(item.get("ai_topic") or "")).strip()[:60]
            if vid not in by_id or not topic:
                continue
            tag_obj = {
                "ai_topic": topic,
                "ai_angle": str(item.get("ai_angle") or "Beginner guide").strip()[:40],
                "ai_audience": str(item.get("ai_audience") or "Everyone").strip()[:24],
                "ai_hook": str(item.get("ai_hook") or "").strip()[:120],
            }
            by_id[vid].update(tag_obj)
            saved_tags[vid] = tag_obj

    if saved_tags:
        db.save_video_ai_tags(saved_tags)
    return len(saved_tags)


# ── On-Demand Deep Idea Teardown (Comments + Thumbnails + Transcripts + Demand)

def deep_analyze_idea(
    idea: dict[str, Any],
    comments_by_video: list[dict[str, Any]],
    flop_videos: list[dict[str, Any]],
    search_demand: dict[str, Any],
    transcripts: list[dict[str, str]] | None = None,
    my_channel_name: str = "",
    preferred_model: str | None = None,
) -> dict[str, Any]:
    """
    Run a deep strategic teardown on ONE idea combining:
      1. Winning proof videos vs. average/flop videos on the same topic
      2. Real top viewer comments (unanswered questions & complaints)
      3. Multimodal thumbnail comparison (Gemini Vision)
      4. Live YouTube Autocomplete search demand
      5. Optional transcript snippets
    """
    proof_vids = idea.get("proof_videos") or []
    idea_name = str(idea.get("name") or idea.get("phrase") or "Video idea")

    # Build clean raw evidence pack (always returned even in no-AI fallback mode)
    top_comment_samples = []
    for block in comments_by_video[:3]:
        for c in (block.get("comments") or [])[:12]:
            top_comment_samples.append({
                "video_title": block.get("video_title", ""),
                "text": c.get("text", ""),
                "likes": int(c.get("likes") or 0),
                "replies": int(c.get("replies") or 0),
            })
    top_comment_samples.sort(key=lambda x: (x["likes"] + x["replies"] * 3), reverse=True)

    suggestions = (search_demand or {}).get("suggestions") or []
    win_rate = idea.get("win_rate_pct")
    sweet_dur = idea.get("sweet_spot_duration_label") or ""

    # Prepare prompt text
    proof_lines = "\n".join(
        f"- [{v.get('multiplier')}x usual | {v.get('views', 0):,} views | {v.get('duration') or '?'} | likes/views {v.get('like_rate_pct', 0)}%] "
        f"{v.get('title')} (by {v.get('channel_name')})"
        for v in proof_vids[:6]
    )
    flop_lines = "\n".join(
        f"- [{v.get('multiplier')}x usual | {v.get('views', 0):,} views | {v.get('duration') or '?'}] {v.get('title')}"
        for v in flop_videos[:4]
    )
    comment_lines = "\n".join(
        f"- ({c['likes']} likes) {c['text']}"
        for c in top_comment_samples[:30]
    )
    transcript_lines = "\n".join(
        f"- Transcript excerpt ({t.get('title', '')}): {t.get('snippet', '')[:700]}"
        for t in (transcripts or [])[:2]
        if t.get("snippet")
    )
    sugg_lines = ", ".join(suggestions[:10]) if suggestions else "(none)"

    # Gather real thumbnails for multimodal vision autopsy (up to 3 winners + 2 flops)
    thumb_inputs: list[tuple[str, str]] = []
    for idx, v in enumerate(proof_vids[:3], start=1):
        if v.get("thumb"):
            thumb_inputs.append((f"WINNER #{idx} ({v.get('multiplier')}x): {v.get('title', '')[:50]}", v["thumb"]))
    for idx, v in enumerate(flop_videos[:2], start=1):
        if v.get("thumb"):
            thumb_inputs.append((f"LOWER-PERFORMING #{idx} ({v.get('multiplier')}x): {v.get('title', '')[:50]}", v["thumb"]))

    prompt = (
        f"You are analyzing a YouTube video opportunity for creator '{my_channel_name or 'Solo Creator'}'.\n"
        f"Idea: {idea_name}\n"
        f"Win rate across tracked channels: {win_rate if win_rate is not None else 'unknown'}% "
        f"({idea.get('hit_count', 0)} hits / {idea.get('attempt_count', idea.get('hit_count', 0))} total uploads)\n"
        f"Sweet-spot hit duration: {sweet_dur or 'not enough data'}\n"
        f"Live YouTube search autocomplete right now: {sugg_lines}\n\n"
        f"WINNING HIT VIDEOS:\n{proof_lines or '(none)'}\n\n"
        f"AVERAGE / LOWER-PERFORMING VIDEOS ON THIS SAME TOPIC:\n{flop_lines or '(none)'}\n\n"
        f"TOP VIEWER COMMENTS ON THE WINNING VIDEOS:\n{comment_lines or '(no comments available)'}\n\n"
        + (f"TRANSCRIPT EXCERPTS:\n{transcript_lines}\n\n" if transcript_lines else "")
        + "I also attached thumbnails of the winning videos (and lower-performing ones if available).\n"
        "Give a sharp, honest, zero-fluff competitive teardown so this creator can make the BEST video on this topic.\n"
        "Ground every point in the real videos, comments, thumbnails, and search suggestions above. Never invent fake stats.\n"
        "Return ONLY valid JSON with this exact schema:\n"
        "{\n"
        '  "why_it_wins": "2 plain sentences explaining why viewers click and watch hits on this topic.",\n'
        '  "winning_angle": "The single sharpest angle that outperforms generic tutorials here.",\n'
        '  "unanswered_questions": ["Exact question/confusion from comments (3 to 5 items)"],\n'
        '  "competitor_blind_spots": ["Specific gap or weakness in existing hits you can beat (2 to 4 items)"],\n'
        '  "thumbnail_autopsy": {\n'
        '    "winning_pattern": "What the winning thumbnails visually have in common.",\n'
        '    "avoid_pattern": "Visual clutter or mistakes to avoid.",\n'
        '    "suggested_concept": "One concrete, filmable thumbnail scene to beat the competition.",\n'
        '    "text_on_thumbnail": "2 to 4 bold words max"\n'
        '  },\n'
        '  "unfair_edge_hooks": [\n'
        '    {"title": "35-58 char clickable honest title", "opening_hook": "Exact first 10-15 seconds spoken line"}\n'
        '  ],\n'
        '  "sweet_spot_format": "Recommended length, pacing, and audience level.",\n'
        '  "search_demand_takeaway": "1-2 sentences on how to capture live YouTube search demand shown above."\n'
        "}"
    )

    sys_inst = (
        "You are an elite YouTube strategist and packaging director. Be concrete, specific, honest, "
        "and concise. Never use generic filler advice."
    )

    # Use user's chosen model (or configured setting); if user explicitly asked for deep model, honor it
    _, _, cfg_model = get_gemini_config()
    target_model = preferred_model if preferred_model in _ALLOWED_IDS else cfg_model

    data, used_model = _call_gemini_json_with_meta(
        prompt=prompt,
        system_instruction=sys_inst,
        model=target_model,
        image_urls=thumb_inputs,
    )

    if isinstance(data, dict) and data.get("why_it_wins"):
        thumb_a = data.get("thumbnail_autopsy") if isinstance(data.get("thumbnail_autopsy"), dict) else {}
        hooks_raw = data.get("unfair_edge_hooks") if isinstance(data.get("unfair_edge_hooks"), list) else []
        hooks = [
            {
                "title": str(h.get("title") or "").strip(),
                "opening_hook": str(h.get("opening_hook") or "").strip(),
            }
            for h in hooks_raw[:4]
            if isinstance(h, dict) and h.get("title")
        ]
        return {
            "powered_by": "gemini",
            "model": used_model,
            "used_vision": bool(thumb_inputs),
            "comments_analyzed": len(top_comment_samples),
            "why_it_wins": str(data.get("why_it_wins") or "").strip(),
            "winning_angle": str(data.get("winning_angle") or idea.get("winning_angle") or idea.get("video_style") or "").strip(),
            "unanswered_questions": [str(x).strip() for x in (data.get("unanswered_questions") or []) if str(x).strip()][:5],
            "competitor_blind_spots": [str(x).strip() for x in (data.get("competitor_blind_spots") or []) if str(x).strip()][:4],
            "thumbnail_autopsy": {
                "winning_pattern": str(thumb_a.get("winning_pattern") or "").strip(),
                "avoid_pattern": str(thumb_a.get("avoid_pattern") or "").strip(),
                "suggested_concept": str(thumb_a.get("suggested_concept") or "").strip(),
                "text_on_thumbnail": str(thumb_a.get("text_on_thumbnail") or "").strip(),
            },
            "unfair_edge_hooks": hooks,
            "sweet_spot_format": str(data.get("sweet_spot_format") or sweet_dur or "").strip(),
            "search_demand_takeaway": str(data.get("search_demand_takeaway") or "").strip(),
            "search_demand": search_demand,
            "top_comments": top_comment_samples[:8],
            "flop_videos": flop_videos[:4],
        }

    # Honest data-only fallback when no Gemini key is configured or rate-limited
    question_comments = [
        c["text"] for c in top_comment_samples
        if "?" in c["text"] or re.search(r"\b(how|why|what|can you|please|help|stuck|error|issue)\b", c["text"], re.I)
    ][:5]
    return {
        "powered_by": "data",
        "model": "",
        "used_vision": False,
        "comments_analyzed": len(top_comment_samples),
        "why_it_wins": (
            f"{idea.get('hit_count', 0)} competitor videos on {idea_name} beat their channel's usual views"
            + (f" ({win_rate}% win rate across {idea.get('attempt_count')} uploads)." if win_rate is not None else ".")
            + " Add a free Gemini API key in Settings for AI comment synthesis and thumbnail vision analysis."
        ),
        "winning_angle": str(idea.get("winning_angle") or idea.get("video_style") or "Beginner guide"),
        "unanswered_questions": question_comments or ["No viewer question comments found — inspect the top proof videos directly."],
        "competitor_blind_spots": [
            "Compare the top proof videos against lower-performing uploads below to spot pacing and packaging differences.",
        ],
        "thumbnail_autopsy": {
            "winning_pattern": "Enable Gemini in Settings to run visual thumbnail comparison across winning vs. lower-performing videos.",
            "avoid_pattern": "Avoid cluttered text or more than 3–4 words on the thumbnail.",
            "suggested_concept": f"Clean close-up showing the finished {idea_name} result with strong contrast.",
            "text_on_thumbnail": "STEP BY STEP",
        },
        "unfair_edge_hooks": [],
        "sweet_spot_format": sweet_dur or "Match the typical length of the top proof videos.",
        "search_demand_takeaway": (
            f"YouTube Autocomplete returned {len(suggestions)} live searches (demand: {search_demand.get('demand_level', 'unknown')})."
            if suggestions else "No live autocomplete matches found — this topic may rely more on browse/suggested clicks than search."
        ),
        "search_demand": search_demand,
        "top_comments": top_comment_samples[:8],
        "flop_videos": flop_videos[:4],
    }


# ── Titles, Outlines & Q&A ───────────────────────────────────────────────────

def suggest_titles(
    idea_name: str,
    proof_titles: list[str],
    channel_name: str = "",
    winning_angle: str = "",
    search_suggestions: list[str] | None = None,
    unanswered_questions: list[str] | None = None,
) -> dict[str, Any]:
    """Suggest 5 plain, clickable YouTube titles grounded in real hit titles & demand."""
    refs = "\n".join(f"- {t}" for t in proof_titles[:6] if t)
    sugg = ", ".join((search_suggestions or [])[:6])
    qs = "\n".join(f"- {q}" for q in (unanswered_questions or [])[:3] if q)
    prompt = (
        f"Topic idea: {idea_name}\n"
        f"Creator channel: {channel_name or 'YouTube creator'}\n"
        + (f"Best performing angle: {winning_angle}\n" if winning_angle else "")
        + f"Real hit titles on this topic:\n{refs or '(none)'}\n"
        + (f"Live YouTube search phrases viewers type: {sugg}\n" if sugg else "")
        + (f"Real unanswered questions from viewer comments:\n{qs}\n" if qs else "")
        + "\nWrite 5 plain, natural, high-CTR YouTube titles (each 35 to 58 characters) for this creator. "
        "Do NOT include the creator's channel name. Do NOT use ALL CAPS shouting or fake clickbait. "
        "Make each title try a distinct honest angle (beginner clarity, mistakes to avoid, comparison, specific outcome, or pain-point fix).\n"
        'Return ONLY valid JSON: {"titles": ["...", "...", "...", "...", "..."]}'
    )
    sys_inst = "You write clear, honest YouTube titles a real human creator would actually upload."
    data, used_model = _call_gemini_json_with_meta(prompt, system_instruction=sys_inst)
    if isinstance(data, dict) and isinstance(data.get("titles"), list):
        titles = [str(t).strip() for t in data["titles"] if str(t).strip()][:6]
        if titles:
            return {"powered_by": "gemini", "model": used_model, "titles": titles}
    return {"powered_by": "template", "model": "", "titles": []}


def write_outline(
    title: str,
    idea_name: str,
    fmt: str = "tutorial",
    channel_name: str = "",
    proof_titles: list[str] | None = None,
    deep_context: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Write a practical video outline. Always labels gemini vs template honestly."""
    clean_fmt = fmt if fmt in ("tutorial", "story", "short") else "tutorial"
    refs = ", ".join(proof_titles[:4]) if proof_titles else "none"
    extra_ctx = ""
    if isinstance(deep_context, dict):
        uqs = deep_context.get("unanswered_questions") or []
        gaps = deep_context.get("competitor_blind_spots") or []
        if uqs:
            extra_ctx += "\nViewer questions from comments to answer inside the video:\n" + "\n".join(f"- {q}" for q in uqs[:4])
        if gaps:
            extra_ctx += "\nCompetitor blind spots to beat:\n" + "\n".join(f"- {g}" for g in gaps[:3])

    prompt = (
        f"Title: {title}\n"
        f"Idea: {idea_name}\n"
        f"Video style: {clean_fmt}\n"
        f"Channel: {channel_name or 'YouTube creator'}\n"
        f"Hit videos for reference: {refs}"
        f"{extra_ctx}\n\n"
        "Write a simple, practical video outline for a solo creator designed to outperform the reference hits. "
        "Include: opening_line (first 15 seconds spoken aloud — strong retention hook), "
        "sections (4 to 6 short steps with timestamp and concrete notes), "
        "thumbnail_idea (plain 1-sentence visual scene + 2-3 word text), description (2-3 plain sentences), and tags (5-6 tags).\n"
        "Return ONLY valid JSON:\n"
        '{"opening_line": "...", "sections": [{"time": "0:00-0:20", "heading": "...", "notes": "..."}], '
        '"thumbnail_idea": {"scene": "...", "text": "..."}, "description": "...", "tags": ["..."]}'
    )
    sys_inst = "You write plain, helpful YouTube video outlines without jargon or fluff."
    data, used_model = _call_gemini_json_with_meta(prompt, system_instruction=sys_inst)
    if isinstance(data, dict) and data.get("opening_line") and isinstance(data.get("sections"), list) and data["sections"]:
        thumb = data.get("thumbnail_idea") or {}
        return {
            "powered_by": "gemini",
            "model": used_model,
            "format": clean_fmt,
            "opening_line": str(data["opening_line"]).strip(),
            "sections": [
                {
                    "time": str(s.get("time") or ""),
                    "heading": str(s.get("heading") or "Step"),
                    "notes": str(s.get("notes") or ""),
                }
                for s in data["sections"][:6]
                if isinstance(s, dict)
            ],
            "thumbnail_idea": {
                "scene": str(thumb.get("scene") or "").strip(),
                "text": str(thumb.get("text") or "").strip(),
            },
            "description": str(data.get("description") or "").strip(),
            "tags": [str(t).strip().lower() for t in (data.get("tags") or []) if str(t).strip()][:8],
        }

    # Honest template fallback
    topic = (idea_name or title or "this topic").strip()
    if clean_fmt == "short":
        sections = [
            {"time": "0:00–0:05", "heading": "Show the result first", "notes": f"Start on the finished {topic} outcome so viewers stay."},
            {"time": "0:05–0:25", "heading": "The mistake", "notes": f"Show the slow or wrong way people usually do {topic}."},
            {"time": "0:25–0:48", "heading": "The simple fix", "notes": "Walk through the clean fix in one quick pass."},
            {"time": "0:48–0:58", "heading": "Wrap up", "notes": "Ask which step viewers find hardest."},
        ]
        opening = f"Most people waste time on {topic} — here is the simple fix."
        thumb_text = "SIMPLE FIX"
    elif clean_fmt == "story":
        sections = [
            {"time": "0:00–0:25", "heading": "Set up the challenge", "notes": f"Say what you are trying to build or test with {topic}."},
            {"time": "0:25–2:00", "heading": "First attempt", "notes": "Show what went right and the first surprise problem."},
            {"time": "2:00–5:00", "heading": "Testing the fix", "notes": "Walk through what changed and show the real comparison."},
            {"time": "5:00–7:00", "heading": "Final result", "notes": "Share what you learned and whether it was worth it."},
        ]
        opening = f"I tried doing {topic} the hard way first so you can see what actually works."
        thumb_text = "I TESTED IT"
    else:
        sections = [
            {"time": "0:00–0:25", "heading": "Opening", "notes": f"Show the finished {topic} result on screen right away."},
            {"time": "0:25–1:45", "heading": "Setup", "notes": f"Cover the starting settings or tools needed for {topic}."},
            {"time": "1:45–4:30", "heading": "Step-by-step walkthrough", "notes": "Show each main step clearly and mention common mistakes."},
            {"time": "4:30–6:30", "heading": "Finish and check", "notes": "Double-check the final result so viewers can follow along."},
        ]
        opening = f"In this video I will walk you through {topic} step by step, without skipping the tricky parts."
        thumb_text = "STEP BY STEP"

    clean_topic = re.sub(r"[^a-zA-Z0-9\s]+", "", topic).strip().lower()
    tags = list(dict.fromkeys([
        t for t in [clean_topic, f"{clean_topic} tutorial", f"{clean_topic} for beginners", f"how to {clean_topic}"]
        if t and len(t) > 2
    ]))[:6]

    return {
        "powered_by": "template",
        "model": "",
        "format": clean_fmt,
        "opening_line": opening,
        "sections": sections,
        "thumbnail_idea": {
            "scene": f"Close-up of the finished {topic} result on a clean, uncluttered background.",
            "text": thumb_text,
        },
        "description": f"Learn {topic} step by step. This video covers the setup, common mistakes to avoid, and the finished result.",
        "tags": tags,
    }


def ask_about_idea(
    question: str,
    idea_name: str,
    proof_titles: list[str],
    own_titles: list[str],
) -> dict[str, Any]:
    """Answer a creator's question about one specific video idea."""
    q = (question or "").strip()
    if not q:
        return {"powered_by": "template", "model": "", "answer": "Type a question about this idea first."}
    refs = "\n".join(f"- {t}" for t in proof_titles[:6] if t)
    mine = "\n".join(f"- {t}" for t in own_titles[:6] if t)
    prompt = (
        f"Video idea: {idea_name}\n"
        f"Proof hit videos from other channels:\n{refs or '(none)'}\n"
        f"Creator's related videos:\n{mine or '(none)'}\n\n"
        f"Question: {q}\n\n"
        "Answer in 3 to 5 plain, short sentences. Be honest about what the proof shows and what is just your suggestion.\n"
        'Return ONLY valid JSON: {"answer": "..."}'
    )
    sys_inst = "You are a helpful, plain-spoken YouTube advisor. Never use jargon."
    data, used_model = _call_gemini_json_with_meta(prompt, system_instruction=sys_inst)
    if isinstance(data, dict) and data.get("answer"):
        return {"powered_by": "gemini", "model": used_model, "answer": str(data["answer"]).strip()}
    return {
        "powered_by": "template",
        "model": "",
        "answer": (
            "Add a Gemini API key in Settings to get custom answers about this idea. "
            f"Right now, look at the {len(proof_titles)} proof videos listed above to see "
            "what angle, length, and title wording got views."
        ),
    }
