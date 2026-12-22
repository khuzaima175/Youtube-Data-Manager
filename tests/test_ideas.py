"""Unit tests for ideas.py — the single brain of YT Tracker."""

from datetime import datetime, timedelta, timezone

import ideas


NOW = datetime(2026, 12, 22, 12, 0, 0, tzinfo=timezone.utc)


def _vid(vid_id, ch_id, title, views, days_ago, is_short=False):
    dt = NOW - timedelta(days=days_ago)
    return {
        "id": vid_id,
        "channel_id": ch_id,
        "title": title,
        "published_at": dt.isoformat(),
        "date": dt.strftime("%Y-%m-%d"),
        "url": f"https://www.youtube.com/watch?v={vid_id}",
        "thumb": f"https://i.ytimg.com/vi/{vid_id}/hqdefault.jpg",
        "view_count": views,
        "views_raw": views,
        "is_short": is_short,
    }


def _make_baseline_videos(ch_id, base_views, count=10):
    return [
        _vid(f"{ch_id}_base_{i}", ch_id, f"Routine video number {i}", base_views, days_ago=15 + i * 5)
        for i in range(count)
    ]


def test_usual_views_uses_median_and_excludes_shorts_and_new():
    vids = [
        _vid("new1", "c1", "Brand new video", 10, days_ago=2),
        _vid("short1", "c1", "Viral short", 999999, days_ago=20, is_short=True),
        _vid("v1", "c1", "Long 1", 1000, days_ago=10),
        _vid("v2", "c1", "Long 2", 1100, days_ago=20),
        _vid("v3", "c1", "Long 3", 1200, days_ago=30),
        _vid("v4", "c1", "Long 4", 500000, days_ago=40),  # viral outlier must not ruin median
        _vid("v5", "c1", "Long 5", 900, days_ago=50),
    ]
    usual, sample_n = ideas.compute_usual_views(vids, now=NOW)
    assert sample_n == 5
    assert usual == 1100


def test_gap_excludes_own_channel_and_strips_channel_names():
    channels = [
        {"id": "mine", "name": "CADable", "handle": "@cadable", "is_mine": True, "total_videos_raw": 45},
        {"id": "a", "name": "3D World", "handle": "@3dworld", "is_mine": False},
        {"id": "b", "name": "Maker Lab", "handle": "@makerlab", "is_mine": False},
    ]
    my_vids = _make_baseline_videos("mine", 500, count=42)
    # Give myself an orthographic video that was a hit (3x usual)
    my_vids.append(_vid("my_hit", "mine", "Orthographic projection practice CADable", 1800, days_ago=25))

    a_vids = _make_baseline_videos("a", 10000, count=10)
    a_vids.append(_vid("a_hit1", "a", "SolidWorks Sheet Metal for Beginners", 35000, days_ago=18))
    a_vids.append(_vid("a_hit2", "a", "5 SolidWorks Sheet Metal Mistakes", 28000, days_ago=40))

    b_vids = _make_baseline_videos("b", 800, count=10)
    b_vids.append(_vid("b_hit1", "b", "Sheet Metal Bend Guide in SolidWorks", 2400, days_ago=12))

    payload = ideas.build_ideas_payload(
        channels=channels,
        videos_by_channel={"mine": my_vids, "a": a_vids, "b": b_vids},
        now=NOW,
    )

    sheet_metal = [i for i in payload["ideas"] if "sheet metal" in i["phrase"] and not i["is_repeat"]]
    assert sheet_metal, "Expected a Sheet Metal idea grouped from hits across channels A and B"
    sm = sheet_metal[0]
    assert sm["label"] == "gap"
    assert sm["proof_strength"] == "strong"
    assert sm["channel_count"] == 2
    assert sm["hit_count"] == 3
    assert sm["coverage"]["status"] == "not_found"
    assert all(p["channel_id"] != "mine" for p in sm["proof_videos"])

    # My own hit becomes a separate "Your hit, do it again" idea, never mixed into competitor proof
    repeats = [i for i in payload["ideas"] if i["label"] == "repeat"]
    assert len(repeats) == 1
    assert repeats[0]["proof_videos"][0]["id"] == "my_hit"
    assert "cadable" not in " ".join(i["phrase"] for i in payload["ideas"] if not i["is_repeat"])


def test_rising_label_is_strict_not_fallback():
    channels = [
        {"id": "mine", "name": "Mine", "handle": "@mine", "is_mine": True, "total_videos_raw": 50},
        {"id": "a", "name": "Other A", "handle": "@othera", "is_mine": False},
    ]
    my_vids = _make_baseline_videos("mine", 500, count=42)
    a_vids = _make_baseline_videos("a", 1000, count=10)
    # Old hit 150 days ago — NOT rising, only 1 channel (NOT gap, NOT popular)
    a_vids.append(_vid("old1", "a", "Laser Cutting Calibration Guide", 3200, days_ago=150))
    a_vids.append(_vid("old2", "a", "Laser Cutting Calibration Mistakes", 2900, days_ago=120))

    payload = ideas.build_ideas_payload(
        channels=channels,
        videos_by_channel={"mine": my_vids, "a": a_vids},
        now=NOW,
    )
    old_ideas = [i for i in payload["ideas"] if "laser cutting" in i["phrase"]]
    assert old_ideas
    assert old_ideas[0]["label"] is None
    assert old_ideas[0]["label_text"] == "Worth checking"


def test_coverage_reports_made_when_already_covered():
    channels = [
        {"id": "mine", "name": "CADable", "is_mine": True, "total_videos_raw": 50},
        {"id": "a", "name": "Ch A", "is_mine": False},
        {"id": "b", "name": "Ch B", "is_mine": False},
    ]
    my_vids = _make_baseline_videos("mine", 500, count=42)
    my_vids.append(_vid("m1", "mine", "AutoCAD Layer Tricks for Beginners", 700, days_ago=60))
    my_vids.append(_vid("m2", "mine", "AutoCAD Layer Setup Guide", 650, days_ago=90))

    a_vids = _make_baseline_videos("a", 1000, count=10) + [
        _vid("a1", "a", "AutoCAD Layer Organization Tips", 2500, days_ago=20),
    ]
    b_vids = _make_baseline_videos("b", 1000, count=10) + [
        _vid("b1", "b", "Best AutoCAD Layer Workflow", 3000, days_ago=15),
    ]

    payload = ideas.build_ideas_payload(
        channels=channels,
        videos_by_channel={"mine": my_vids, "a": a_vids, "b": b_vids},
        now=NOW,
    )
    layer_ideas = [i for i in payload["ideas"] if "autocad layer" in i["phrase"]]
    assert layer_ideas
    assert layer_ideas[0]["label"] != "gap"
    assert layer_ideas[0]["coverage"]["status"] == "made"
    assert layer_ideas[0]["coverage"]["count"] == 2


def test_coverage_reports_unknown_when_catalog_not_loaded():
    channels = [
        {"id": "mine", "name": "New Creator", "is_mine": True, "total_videos_raw": 300},
        {"id": "a", "name": "Ch A", "is_mine": False},
        {"id": "b", "name": "Ch B", "is_mine": False},
    ]
    # Only 2 videos loaded out of 300 -> must NOT falsely claim "not found" or "Gap"
    my_vids = _make_baseline_videos("mine", 500, count=2)
    a_vids = _make_baseline_videos("a", 1000, count=10) + [_vid("a1", "a", "Fusion Sheet Metal Tips", 2600, days_ago=15)]
    b_vids = _make_baseline_videos("b", 1000, count=10) + [_vid("b1", "b", "Fusion Sheet Metal Basics", 2800, days_ago=20)]

    payload = ideas.build_ideas_payload(
        channels=channels,
        videos_by_channel={"mine": my_vids, "a": a_vids, "b": b_vids},
        now=NOW,
    )
    found = [i for i in payload["ideas"] if "sheet metal" in i["phrase"]]
    assert found
    assert found[0]["coverage"]["status"] == "unknown"
    assert found[0]["label"] != "gap"


def test_check_title_is_honest_checklist_without_fake_score():
    own = [{"id": "v1", "title": "SolidWorks Sheet Metal for Beginners", "url": "https://youtube.com/watch?v=v1", "date": "2026-03-01"}]
    res = ideas.check_title("SolidWorks Sheet Metal for Beginners", topic="SolidWorks Sheet Metal", own_videos=own)
    assert "score" not in res
    checks = {c["id"]: c for c in res["checks"]}
    assert checks["length"]["status"] == "pass"
    assert checks["topic_position"]["status"] == "pass"
    assert checks["not_duplicate"]["status"] == "warn"
    assert checks["viewer_value"]["status"] == "pass"
    assert checks["clean_tone"]["status"] == "pass"
