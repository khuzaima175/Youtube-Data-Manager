# YT Tracker: make the next video decision clear

Prepared 10 October 2026. Source reviewed: `G:\Important Projects\Youtube Data Manager`.

## 1. Product direction

The app should help a creator answer four questions:

1. What could I make next?
2. Why is that topic worth considering for my channel?
3. What angle and title would make a useful video?
4. Where is that idea in my production plan?

The central workflow is **Find a topic → inspect evidence → develop a video brief → save to your plan → link the published video**. Competitor analytics support this workflow. They should not be a prerequisite for understanding it.

This needs both a product redesign and corrections to the implementation. A visual refresh alone would leave misleading recommendations, inconsistent calculations, incomplete data coverage, and broken transitions in place.

This document is an implementation plan, supported by source inspection and isolated checks. The accompanying interactive preview uses fictional, labeled example data. Application behavior has not been changed by this planning work.

## 2. What the current project actually does

### Architecture

- Flask serves `static/index.html` and roughly forty API routes from a single `server.py`.
- The frontend loads classic deferred JavaScript files in a fixed order. Files are separated by feature, but share globals and inline `onclick` handlers; they are not isolated ES modules.
- Supabase stores channels, videos, channel snapshots, topic metrics, search suggestions, and video checkpoints. SQL migrations define additional vector and baseline structures.
- YouTube channel search and upload endpoints fetch metadata. The client enriches channels from their latest twenty videos and keeps browser caches.
- The visible Topic Radar builds keyword and bigram groups in the browser. A separate backend semantic clustering endpoint exists, but the current frontend does not call it. The interface's semantic-analysis copy therefore overstates the active path.
- Recommendation logic runs separately in the dashboard, topic page, and idea generator. Backend topic recalculation uses another formula.
- Titles are evaluated with word, length, and structure heuristics. Optional external generation can return title drafts; templates provide a fallback.
- Ideas, preferences, dismissals, and much of the workflow live in browser `localStorage`. The reactive store exists alongside legacy globals and does not own most feature state.
- WebSub and cron endpoints implement background discovery and checkpoint processing. Their existence in source does not establish that production subscriptions, scheduling, migrations, or alerts are working.

### Current feature disposition

| Existing feature | Current experience | Proposed destination |
|---|---|---|
| Overview, Next Best Action | Metrics and a prescription with unreliable eligibility | Home: recommendations with evidence and setup guidance |
| Topic Radar, gap detection, matrix | Keyword groups, cards, catalog, multiple ranking methods | Find ideas: one recommendation list; optional analysis view |
| Creator Studio, Title Lab, Synthesizer | Several generators and scores with unclear distinctions | Video brief: angle, titles, preview, sources, save |
| Content Pipeline | Browser-only board with example cards and loose publish matching | My plan: durable idea records, board/list, explicit video linking |
| Competitor table and search | Search duplicates adding channels; primary included as competitor | Competitors: manage tracked channels, inspect, compare |
| Channel deep dive | Full-screen overlay with several tabs | Channel analysis with preserved return context |
| Timing heatmap, outliers, topic overlap | Partially reachable or supported by legacy targets | Optional analysis and relevant evidence panels |
| Search Void Miner | Backend and UI helpers exist, but no clear entry in the current Lab | Advanced research: search questions with limited coverage labels |
| Inbox, reports, achievements | Some actions only reachable through command menu or missing anchors | Updates and exports; achievements optional and deferred |
| Stopwords, aliases, caches, thresholds | Settings opens directly on technical controls | Simple settings first, advanced analysis below |

## 3. Verified problems that must lead the backlog

Priorities: **P0** blocks a reliable core workflow; **P1** causes misleading interpretation or broken navigation; **P2** is maintenance or secondary experience work. These are implementation priorities, not security severity scores.

| Priority | Finding and evidence | Required correction |
|---|---|---|
| P0 | `dashboard.js:50` creates a timing candidate without an eligibility condition. With no topics or timing evidence it returns “Peak Publishing Window Detected.” `getBestPostingSlots` has no definition in the active source. | Gate every recommendation on real supporting observations. Missing evidence produces setup/research guidance. |
| P0 | The same engine expects `name` and `channelCounts`, while topic records contain `topic` and coverage in `_topicCache.perChannel`. It ranks by occurrence count rather than the documented opportunity score. | Consume a single recommendation contract with stable IDs, coverage, and reasons. |
| P0 | `dashboard.js:113` calls an undefined `createPipelineCard` only if it exists, then always shows a success toast. An isolated execution reproduced success without creating anything. | Implement one save command used by every entry point. Success follows confirmed persistence; failures preserve the draft. |
| P0 | `server.py:934` uses K=5 and divides demand by `log10(supply+2)`. `compute_blue_ocean_metrics` and the frontend use K=15 and divide by `1+supply`. In an isolated five-video fixture, route score was 6.31 and helper score 1.45 for the same observations. | One production scoring service, formula version, and integration test. Existing tests of the helper do not validate the recalculation route. |
| P0 | `api.js:57` reads `data.baselines`, but `/api/channel-baselines` returns a top-level channel map containing `{median,count}`. `nlp-topics.js:45` expects a number; supplying that object produces a non-finite calculation. The fetch helper also has no current caller. | Normalize the response, load it explicitly, validate values, and attach baseline type/sample/time-window metadata. |
| P0 | `nlp-topics.js:327` requests `/videos?max=200`; `server.py:690` caps that endpoint at 20. Both topic and deep-scan cache expiry use `7*864e5*1000`, about 7,000 days. A 100-day-old topic cache was accepted in isolation. | Add genuine paginated analysis coverage, report actual fetched counts, correct TTLs, and invalidate affected caches. |
| P1 | `dashboard.js:130` labels lifetime `total_views` as “30-Day Views Velocity.” Its “velocity” chart plots cumulative view counts per upload and inserts fabricated data when empty. | Rename to measured values immediately, remove fabricated fallback, then add interval metrics only where snapshot coverage supports them. |
| P1 | `nlp-topics.js:59` counts duplicate title tokens as multiple observations. One video containing “Lithography lithography” produced n=2. Own videos and Shorts also enter global aggregates. | Deduplicate by video ID and topic membership. Separate channel roles and formats before scoring. |
| P1 | Topic cards label `t.n` as channels even though it is video observations. They infer search volume and high breakout probability from views. In the catalog, the fallback label also presents saturated topics as emerging. | Separate video count from unique channel count. Use bounded descriptive copy and explicit status mapping. |
| P1 | “0 videos by you” follows from an absent topic in a small browser sample; missing or incomplete primary-channel history can look like an uncovered opportunity. | Represent coverage as covered / not found in analyzed catalog / unknown, with analyzed range and count. |
| P1 | `studio.js:304` assigns idea scores such as 96 and 93 directly. `server.py:1187` assigns template scores around 90–94. `api.js:109` fabricates a score of 91 for string results. | Remove invented match percentages. Expose evidence quality separately from draft-generation source. |
| P1 | `server.py:2241` adds a fixed 35+15 to title scores; the client calls this “AI Verified.” Both title heuristics and a fixed 50-character cutoff are presented as predictive or exact. | Label title checks as editorial heuristics, unify their implementation, and render device previews as approximations. |
| P1 | The title generator sends `angle`, but backend generation does not use that field. Its external prompt does not honor selected archetype/count consistently. | Validate a brief contract and carry audience, angle, constraints, selected format, and count into generation. |
| P1 | Enrichment completion renders legacy `dashTopicRadar`, which no longer exists in `index.html`. Topic rebuilds can be skipped for five minutes despite new videos; the current page may remain stale. | Invalidate by data revision and render the active subscribers rather than a removed element. |
| P1 | The dashboard routes to `sp('topics')`, but the route is `radar`; its timing link targets a nonexistent deep-dive tab. `renderCompareTray` returns before rendering popover contents because `compareTrayChips` is absent. | Build a route/action inventory and repair or retire every exposed action. |
| P1 | `state.js:299` seeds fictional production cards and a niche-specific title. `studio.js:1129` marks ideas published at 50% token overlap without checking dates or explicit video identity. | Empty real workspaces by default; separate demo mode. Suggest a published match for review rather than silently changing stage. |
| P1 | `api.js:6` estimates quota from frontend URL strings; `fetchAll` marks data refreshed on a DB read. Several errors become empty arrays or disappear into catches. | Report upstream freshness, partial failures, and server-accounted usage; distinguish reads from syncs. |
| P2 | `data/glossary.js` contains conflicting definitions of 30-day views, velocity, averages, share, and engagement. “Niche share” adds subscriber counts without deduplicating audiences. | One metric dictionary with units and limits. Rename share to “Share of tracked subscriber counts.” |
| P2 | Previous UI specs and `docs/ui-refactor/DECISIONS.md` document a visual skin and checklist claims. Source still contains legacy renderers, inaccessible targets, duplicate state, tiny copy, and competing icon systems. | Treat old specs as historical references. Verify behavior against the active shell; consolidate documentation after migration. |

Source references above identify the inspected functions. Line locations may change during implementation. See the original source rather than treating README claims as runtime evidence.

## 4. Proposed information architecture

Use four primary destinations: **Home**, **Find ideas**, **My plan**, and **Competitors**. Place **Updates**, **Settings**, and **Help** in utility navigation. Search for channels becomes an action inside Competitors. A video brief opens from an idea or a plan record; it does not require users to choose between several vaguely named tools.

### Home: decide what to do next

The top of Home contains a creator-facing heading, one evidence-backed recommendation or setup action, and two alternatives. A recommendation states the topic, one reason, evidence quality, and the action “Explore idea.”

Below: continue the last draft, recent video results with precise labels, and at most three relevant competitor updates. Subscriber totals and comparisons belong in a compact secondary section. Use one primary action per section and keep the next decision visible without scrolling on a typical laptop.

When there is no explicit primary channel, ask the user to choose their channel; do not silently interpret the first competitor as theirs. In research-only mode, make the absence of personalization visible.

### Find ideas: compare options in plain language

Default to a ranked list with a readable topic name, recommendation type, short reason, evidence summary, and save/explore action. Show three leading ideas before the full list. Provide clear filters: new topics, proven topics, and watchlist. A text search and format/date choices apply to the same list and its evidence.

Each detail panel answers:

- Why consider this? A factual summary of observed performance and supply.
- What is the evidence? Example videos, channel names, publish dates, measured performance comparisons, and analyzed sample size.
- Is it relevant to me? Existing coverage and user-defined audience fit; allow “not relevant.”
- What is uncertain? Incomplete history, missing comparable checkpoints, dependence on one channel, or old evidence.
- What can I make? Suggested useful angles, with “Develop this idea.”

Keep the supply/demand matrix and formulas in an optional Analysis view. Selecting a matrix point opens the same detail panel. Group related keywords rather than offering twenty fragments of the same idea.

### Video brief: develop one coherent concept

Replace the scattered title lab/generator/modal flow with one editable brief:

1. Topic and target viewer.
2. Viewer question and original angle.
3. Three editable title options with short qualitative checks.
4. Thumbnail concept and an approximate browse preview.
5. Outline, sources, and production notes.
6. Save to My plan.

Keep the evidence visible in a secondary panel on desktop and an expandable section on mobile. Topic and source IDs travel with the brief. Moving between screens preserves inputs, focus, scroll, and selected title. Generation is optional and clearly labels “AI draft” or “Template draft.” Failed generation leaves the brief editable.

### My plan: know the next task

Offer a list by default for new users and a board option. Stages: **Ideas → Preparing → Making → Ready → Published**. Define one stage enum and map old `idea/making/scheduled/published` records during migration. Every card has a title, next task, optional target date, and saved evidence. Users can edit or move a card with a menu and keyboard, as well as dragging.

Autosave and display its result. Offer undo for local edits and removal. Link a published video explicitly; an automatic match can be a suggestion with title/date/URL, never an unreviewed status change. Show measured results only after the video is linked.

### Competitors: manage the comparison set

Separate My channel from tracked competitors. Adding a channel has a single search/preview/track flow; support handles and URLs. Use straightforward columns such as subscribers, typical recent video views, latest upload, and similarity of covered topics. Explain the last as topic similarity, not a probability of competitive threat.

Channel details use Overview, Videos, Topics, and History, with Compare as an explicit action. Show measured units and analyzed ranges. Restore the caller's search/filter position on return. Bound comparison selections visibly and populate them from the same store.

### Updates and settings

Updates contain useful changes with evidence, timestamps, grouping, dismiss/read controls, and links to the relevant idea/video. Digest thresholds are defaults, with advanced tuning available separately.

Settings starts with channel, timezone, notifications, appearance, and data status. Topic aliases, stopwords, formula details, raw quota, caches, and webhook configuration belong under Advanced. A missing connection or failed sync gets a clear recovery action.

## 5. Replace confusing vocabulary

| Current wording | Main interface wording | Meaning to preserve in details |
|---|---|---|
| Next Best Action / Timing Synergy | Suggested next step | A conditional recommendation with evidence |
| Topic Radar | Find ideas | Topic research and recommendations |
| Blue Ocean | Promising new topic | Above-baseline evidence, limited observed supply, uncovered status when known |
| High Demand / Red Ocean | Proven topic | Repeated observed performance; competition disclosed |
| Emerging | Watch this topic | Requires a positive recent signal; low activity alone is insufficient |
| Saturated / Dead | Crowded topic / weak evidence | Separate competition from observed performance |
| Moat Convergence | Build on your strengths | A related idea based on the creator's observed catalog |
| Gap Attack | Explore a topic you haven't covered | Only within known analyzed coverage |
| Void Miner | Find search questions | Suggestions absent from the tracked sample, not measured global search demand |
| AI Synthesizer / archetypes | Generate title options / video formats | Drafts by comparison, explanation, tutorial, test, or other useful format |
| RPI / VRPI | Performance vs typical uploads | Separate cumulative comparison from measured checkpoint performance |
| Niche share | Share of tracked subscriber counts | A ratio of counts, not unique audience share |
| Re-index / Deep Scan | Update analysis / Analyze more videos | Actual operation, coverage, progress, and estimated usage |

Technical names can remain in implementation and optional methodology. Essential explanations must be visible in the screen, not hidden behind a glossary or hover.

## 6. Correct the recommendation logic

### Normalize and qualify the evidence first

Normalize every video at ingestion: stable `video_id`, channel ID, role, title, publish timestamp, format, cumulative views, observed timestamp, and optional checkpoints. Never replace missing values with an invented zero. Unknown format remains unknown.

Deduplicate video IDs, then count each video once per topic. Apply format and date filters before building groups. Keep competitor performance, creator coverage, and combined vocabulary as distinct aggregates. Record pagination completeness and analyzed history for each channel. A database query that returns one page is not a complete catalog.

Normalize baselines with their unit, format, sample count, observation period, and checkpoint age. An absent baseline means an unavailable comparison. Cumulative views of differently aged uploads are descriptive, not a clean causal estimate. Use matched checkpoints for performance recommendations where available; use a labeled provisional catalog comparison elsewhere.

### One topic and scoring contract

Make the backend own persistent topic membership and recommendation metrics. Start with a deterministic, documented keyword grouping if that is the reliable available path. Expose that mode honestly. Introduce semantic grouping as an optional improvement after validating stable memberships, labels, and availability; do not silently present a different algorithm as equivalent.

Use the existing K=15 helper as an initial consistency baseline, then verify it on representative histories. Its prior is a configurable heuristic until calibrated; sample count alone is not statistical confidence. Avoid learning a variance ratio from raw views and applying it uncritically to normalized RPI.

Return one versioned result contract:

```text
topic_id, topic_label, grouping_mode, formula_version
competitor_video_count, competitor_channel_count, recent_supply
creator_coverage: {status, count, analyzed_from, complete}
performance: {value, unit, baseline_type, checkpoint, sample_count}
evidence_quality: {label, reasons}
recommendation_type, rank_value, reason_codes
supporting_video_ids, analyzed_at, data_revision
```

The dashboard, list, detail view, brief, alerts, and exports consume this record. They must agree on ranking, coverage, labels, and evidence. Do not create a new opaque 0–100 score to disguise the same uncertainty.

### Eligibility before ranking

- No primary channel: research recommendations only; no personal gaps or upload cadence claims.
- Insufficient or stale catalog: explain the limitation and offer analysis/setup, rather than claiming a new opportunity.
- One viral video or one dominant channel: expose concentrated evidence; do not rank it as broadly proven solely because it has large views.
- Uncovered topic: require known creator coverage; otherwise say “Not found in the analyzed sample.”
- Rising topic: require adequate recent and comparison observations; low supply and low demand do not establish a trend.
- Timing: describe historical publishing results, not audience receptivity. Show timezone and sample coverage, and treat suggested windows as experiments.
- Weak measured performance: allow no recommendation. “No strong signal yet” is a valid result.

Rank eligible options by the canonical observed performance/supply heuristic, expose the components, and include creator-entered relevance as a separate filter. Dismissals are tied to topic/evidence revision so new evidence can be reconsidered without repetitive alerts.

### Titles and publication tracking

Use one editorial check implementation for length, readability, topic relevance, and a clear promise. Avoid rewarding repeated tokens, forced numbers, or unrelated trending terms. Remove “AI verified,” predicted CTR, and invented match percentages. The generation contract includes the full brief and distinguishes generated drafts from template drafts. Device previews use actual layout width and are labeled approximate.

Saved ideas retain the selected title, angle, evidence snapshot, notes, and source. Match publication by explicit video ID or a user-confirmed candidate with date checks. A similar older video must not publish a newly created card.

## 7. Visual and interaction system

Keep the existing Flask app and improve its visual system consistently. Use the current indigo accent as the default, restrained surfaces, a clear type hierarchy, and readable body copy. A lighter appearance can share the same semantic tokens. Reserve colors for actionable status, always accompanied by text.

- Page title 24–28px; section title 18–20px; body 14–16px; supporting labels normally at least 12px.
- Use 4/8/12/16/24/32px spacing, comfortable row height, and clear separation between evidence and actions.
- Standard components: page header, idea row/card, evidence panel, source-video row, empty/error state, save status, editable brief, filter toolbar, accessible dialog.
- One icon system, one button hierarchy, one typography scale. Move repeated inline styles into components rather than piling on overrides.
- Desktop: list/detail or brief/evidence layout. Mobile: stacked sections, visible back navigation, readable filters, and explicit stage controls.
- Screen-wide horizontal scrolling is a failure. Dense tables may have a contained scroll area with clear headers; primary workflows remain usable at 320px.
- Native labeled controls, visible focus, focus restoration, keyboard dialog handling, reduced motion, and roughly 44px touch targets.
- Loading states end in ready, empty, partial, or failed. Each state has honest content and a next action; no endless “Analyzing” screen.
- Updates preserve current input and selection. Saving never resets the brief or routes away before success.

The preview compares a guided Home layout with a list-and-evidence research layout. Both use the same proposed workflow and fictional sample observations.

## 8. Implementation architecture and migration

Use incremental changes rather than a framework rewrite as a prerequisite. The immediate maintainability problems are duplicated contracts, globals, and side effects; a new framework would not correct the metrics.

### Backend boundaries

Extract tested pure services for normalization, baselines, topics, recommendations, and title checks. Keep Flask routes as thin adapters and external YouTube/DB/generation clients separate. Add read endpoints for analysis/recommendations and saved ideas. Add job status for longer analysis requests. Server timestamps and collection metadata are authoritative.

### Frontend boundaries

Consolidate route, resource, filter, brief, and save state in one store. Replace duplicated globals gradually. Separate rendering from fetches and writes. Deduplicate in-flight requests, invalidate caches by data/config revision, and cancel or ignore stale responses. Read-only filtering must not fetch channels or refresh upstream data on every keystroke.

Use event handlers with IDs and command payloads rather than generated executable strings. Retain temporary compatibility wrappers only where existing callers require them, with explicit removal tasks. Provide valid named routes and a redirect map for old hashes.

### Persistence and migration

Create durable idea storage scoped to the current workspace/primary channel. Confirm the current deployment's access model before exposing a shared cloud plan. If server persistence is unavailable, clearly label local-only storage and retain/export the draft.

Validate existing `yt_pipeline_cards`, generate stable IDs, map stages, preserve notes and dates, and keep a recoverable local copy. Import once with idempotency. Existing fictional seed cards cannot safely be deleted just by matching their titles; let users review suspected examples. Invalidate topic/deep-scan caches with the faulty TTL, while preserving actual user-created work.

Rebuild canonical metrics under a new version rather than comparing old and new scores as if they had the same scale. Update the glossary and README only after the active behavior is verified. Old spec files can stay as archived context with a pointer to the new source of truth.

## 9. Delivery phases and acceptance gates

These are implementation slices, not a promised calendar schedule. Each should be demonstrable before the next expands scope.

| Phase | Concrete work | Main files/areas | Acceptance gate |
|---|---|---|---|
| 1. Repair trust and actions | Fix false save, route targets, baseline adapter, deep scan cap/TTL, duplicate observations, false KPI labels, sample chart fallback, seeded content for new workspaces | `dashboard.js`, `api.js`, `nlp-topics.js`, `state.js`, `studio.js`, `server.py` | A topic can be saved and recovered after reload; empty data produces no fabricated recommendation or chart; reported scan count matches fetched count. |
| 2. Establish shared analysis | Canonical topic/recommendation service, normalized records, coverage states, formula version, checkpoint-aware comparisons, route integration tests | Backend services, topic API, migrations, frontend adapters | Home, topic list, detail, and export agree for the same data revision; unsupported comparisons remain unavailable. |
| 3. Build the clear shell | Four primary destinations, channel setup, page components, typography, status/error states, accessible navigation | `index.html`, `main.js`, `css/*`, UI primitives | A new user can choose their channel, add competitors, and reach ideas through visible controls; mobile navigation works. |
| 4. Deliver topic → brief → plan | Ranked ideas, evidence details, editable brief, generation provenance, one save command, source retention | New ideas/brief views, `studio.js`, topic view, persistence routes | Pick a topic, inspect source videos, edit the angle/title, save, reload, and recover the exact brief and evidence. |
| 5. Simplify supporting tools | Competitor details and compare, Updates, settings, optional analysis, search-question research, export corrections | `channels.js`, `deep-dive.js`, `settings-inbox.js`, `timing.js`, `report-gamification.js` | Every exposed action works; old routes redirect; advanced tools are reachable without dominating the default journey. |
| 6. Validate and finish | User task sessions, responsive/keyboard checks, realistic failures, performance, migration recovery, documentation and removal of obsolete paths | Entire active workflow | The core tasks meet the criteria below and no user work is lost during migration. |

The smallest useful release includes phases 1–4. Secondary tools should not delay a trustworthy core workflow. Within phase 1, save reliability, truthful metrics, and data contracts take priority over decorative changes.

## 10. Verification strategy

### What was checked for this plan

- Read the active HTML shell, all major JavaScript feature areas, backend routes/functions, SQL schemas, existing specs, and test definitions.
- All active frontend JavaScript files passed `node --check`; the backend parsed with Python AST.
- Isolated Node executions reproduced evidence-free timing advice, false save success, duplicate topic observations, a baseline-object numeric failure, and acceptance of a 100-day-old cache.
- Isolated production Python functions, with a fake database and no network, reproduced the route/helper formula mismatch and fixed title points.
- The full existing test suite was not executed: it includes settings writes, external ingestion/cron paths, and model initialization. These isolated checks avoid altering the user's settings or external data.
- The running application, production data, upstream service availability, live migrations, and scheduled jobs were not verified. Source-level conclusions are distinguished from live operational findings.
- The interactive concept preview passed headless-browser checks for topic selection, brief editing, saving, plan recovery, empty-title validation, and evidence filters in both design variants. It produced no JavaScript errors or horizontal overflow at 320px and 390px. Desktop and mobile renders were visually inspected. These checks validate the proposed interaction model, not the current application's behavior.

### Required implementation tests

1. Integration fixtures exercise the real recalculation/recommendation routes, not just math helpers; compare every consumer against the returned canonical record.
2. Topic fixtures cover repeated tokens, synonyms, video duplicates, one viral outlier, mixed formats, concentrated channels, missing baselines, old/future/malformed dates, and incomplete primary history.
3. Period metrics distinguish current views on recent uploads from actual views gained during a period. Missing checkpoint history cannot become a zero or a forecast.
4. Browser tests exercise onboarding, topic evidence, brief editing, title generation failure, save/reload, stage movement, publication linking, filtering, back navigation, and recovery after a failed API call.
5. Persistence tests cover idempotent save/import, malformed legacy records, quota-exceeded local storage, server failure, retry, duplicate clicks, and channel switching.
6. UI tests at 320, 390, 768, 1024, and 1440px, with keyboard-only use and reduced motion. Search inputs retain caret/focus and do not refetch channels per character.
7. Job/collection tests verify actual pagination, partial failures, snapshot coverage, data timestamps, and server-accounted quota before those claims reach the interface.

### Usability acceptance targets

Validate these with 3–5 creators unfamiliar with the app; they are release targets rather than current measured results.

- At least 4 of 5 can explain the reason for a recommended topic in their own words.
- A user can inspect supporting evidence and save an idea within two minutes of reaching Find ideas, excluding external collection time.
- No participant needs to understand RPI, Bayesian shrinkage, moats, or archetypes to complete the core task.
- Saved work and its source context survive reload; a save failure is visible and recoverable.
- Real empty workspaces contain no fictional cards or performance charts.
- Every visible feature has a reachable entry, meaningful result, and clear next action.
- No prediction or audience-activity claim is presented as a measurement without data that supports it.

## 11. First implementation package

Begin with the actual save command and normalized baseline/topic contract, then remove unsupported metric/recommendation claims. Repair analysis coverage and stale-cache behavior next. Build Home and Find ideas against the corrected records, and complete the brief/save/reload journey before adding secondary analysis views.

Keep the design ambitious by making decisions easy: recognizable video topics, clear evidence, an editable creative brief, reliable saved work, and a calm interface. Additional scoring widgets and terminology should earn their place by helping a creator make a better decision.
