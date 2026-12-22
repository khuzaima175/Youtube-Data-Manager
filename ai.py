"""
ai.py — Optional Gemini AI helper (Gemini only).

If no Gemini key is configured, every function returns an honest template
result with powered_by="template" so the UI always tells the truth.
"""

from __future__ import annotations

import json
import os
import re
from typing import Any

import db

ALLOWED_GEMINI_MODELS = [
    {"id": "gemini-3.5-flash-lite", "label": "Gemini 3.5 Flash-Lite (Fast, free tier)"},
    {"id": "gemini-4-hydrogen", "label": "Gemini 4 Hydrogen (Deeper writing)"},
]
_ALLOWED_IDS = {m["id"] for m in ALLOWED_GEMINI_MODELS}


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
    model = str(settings.get("gemini_model") or "gemini-3.5-flash-lite")
    if model not in _ALLOWED_IDS:
        model = "gemini-3.5-flash-lite"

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
        "models": ALLOWED_GEMINI_MODELS,
    }


def _call_gemini_json(
    prompt: str,
    system_instruction: str = "",
    model: str | None = None,
    api_key: str | None = None,
) -> Any | None:
    cfg_key, _, cfg_model = get_gemini_config()
    key = (api_key or cfg_key or "").strip()
    if not key:
        return None
    selected_model = model if model in _ALLOWED_IDS else cfg_model
    try:
        from google import genai
        client = genai.Client(api_key=key)
        kwargs: dict[str, Any] = {
            "model": selected_model,
            "input": prompt,
            "store": False,
        }
        if system_instruction:
            kwargs["system_instruction"] = system_instruction
        interaction = client.interactions.create(**kwargs)
        raw = (getattr(interaction, "output_text", None) or "").strip()
        if not raw:
            return None
        if raw.startswith("```"):
            raw = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw, flags=re.IGNORECASE | re.DOTALL).strip()
        match = re.search(r"(\{[\s\S]*\}|\[[\s\S]*\])", raw)
        if match:
            raw = match.group(1)
        return json.loads(raw)
    except Exception as exc:
        print(f"[ai] Gemini call fell back to template: {exc}")
        return None


def test_connection(api_key: str | None = None, model: str | None = None) -> tuple[bool, dict[str, Any]]:
    cfg_key, _, cfg_model = get_gemini_config()
    key = (api_key or cfg_key or "").strip()
    selected = model if model in _ALLOWED_IDS else cfg_model
    if not key:
        return False, {"success": False, "error": "Paste a Gemini API key first."}
    try:
        from google import genai
        client = genai.Client(api_key=key)
        client.interactions.create(
            model=selected,
            input='Reply with valid JSON only: {"ok": true}',
            store=False,
        )
        return True, {"success": True, "model": selected, "message": f"Connected to {selected}."}
    except Exception as exc:
        msg = str(exc)
        if len(msg) > 180:
            msg = msg[:180] + "..."
        return False, {"success": False, "error": f"Could not connect: {msg}"}


def suggest_titles(idea_name: str, proof_titles: list[str], channel_name: str = "") -> dict[str, Any]:
    """Suggest 5 plain, clickable YouTube titles grounded in real hit titles."""
    refs = "\n".join(f"- {t}" for t in proof_titles[:6] if t)
    prompt = (
        f"Topic idea: {idea_name}\n"
        f"Creator channel: {channel_name or 'YouTube creator'}\n"
        f"Real hit titles on this topic:\n{refs or '(none)'}\n\n"
        "Write 5 plain, natural YouTube titles (each 35 to 60 characters) for this creator. "
        "Do NOT include the creator's channel name. Do NOT use clickbait shouting or ALL CAPS. "
        "Use clear viewer value (beginner guide, common mistakes, comparison, step-by-step, or challenge).\n"
        'Return ONLY valid JSON: {"titles": ["...", "...", "...", "...", "..."]}'
    )
    sys_inst = "You write clear, honest YouTube titles a real human creator would actually upload."
    data = _call_gemini_json(prompt, system_instruction=sys_inst)
    if isinstance(data, dict) and isinstance(data.get("titles"), list):
        titles = [str(t).strip() for t in data["titles"] if str(t).strip()][:6]
        if titles:
            return {"powered_by": "gemini", "titles": titles}
    return {"powered_by": "template", "titles": []}


def write_outline(
    title: str,
    idea_name: str,
    fmt: str = "tutorial",
    channel_name: str = "",
    proof_titles: list[str] | None = None,
) -> dict[str, Any]:
    """Write a practical video outline. Always labels gemini vs template honestly."""
    clean_fmt = fmt if fmt in ("tutorial", "story", "short") else "tutorial"
    refs = ", ".join(proof_titles[:4]) if proof_titles else "none"
    prompt = (
        f"Title: {title}\n"
        f"Idea: {idea_name}\n"
        f"Video style: {clean_fmt}\n"
        f"Channel: {channel_name or 'YouTube creator'}\n"
        f"Hit videos for reference: {refs}\n\n"
        "Write a simple, practical video outline for a solo creator. "
        "Include: opening_line (first 15 seconds spoken aloud), sections (4 to 6 short steps with timestamp and notes), "
        "thumbnail_idea (plain 1-sentence visual idea + 2-3 word text), description (2-3 plain sentences), and tags (5-6 tags).\n"
        "Return ONLY valid JSON:\n"
        '{"opening_line": "...", "sections": [{"time": "0:00-0:20", "heading": "...", "notes": "..."}], '
        '"thumbnail_idea": {"scene": "...", "text": "..."}, "description": "...", "tags": ["..."]}'
    )
    sys_inst = "You write plain, helpful YouTube video outlines without jargon or fluff."
    data = _call_gemini_json(prompt, system_instruction=sys_inst)
    if isinstance(data, dict) and data.get("opening_line") and isinstance(data.get("sections"), list) and data["sections"]:
        thumb = data.get("thumbnail_idea") or {}
        return {
            "powered_by": "gemini",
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
        return {"powered_by": "template", "answer": "Type a question about this idea first."}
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
    data = _call_gemini_json(prompt, system_instruction=sys_inst)
    if isinstance(data, dict) and data.get("answer"):
        return {"powered_by": "gemini", "answer": str(data["answer"]).strip()}
    return {
        "powered_by": "template",
        "answer": (
            "Add a Gemini API key in Settings to get custom answers about this idea. "
            f"Right now, look at the {len(proof_titles)} proof videos listed above to see "
            "what angle, length, and title wording got views."
        ),
    }
