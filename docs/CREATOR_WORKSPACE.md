# Creator workspace implementation

The interface now follows **Home → Find ideas → Video brief → My plan**, with Competitors, Updates, Settings, and Help as supporting tools. The application still runs with Flask and ordinary JavaScript; no frontend build step is required.

## Using the workspace

1. Open Competitors. Add your own channel using **Track as: My channel**, and add related creators as competitors. An added competitor is not silently treated as your channel.
2. Use **Update analysis** to collect recent uploads. **Analyze more uploads** fetches up to 200 videos for an individual channel and reports genuine coverage.
3. In Find ideas, choose a topic and read its supporting videos, comparison, and limitations. Search and filters retain focus. Optional performance/competition analysis uses the same records.
4. Develop an original angle in the Video brief. Title options are explicitly labeled AI or template drafts; editorial checks do not predict click rate. The browse preview is approximate.
5. Save the brief to My plan. Sources, notes, next task, target date, and production stage survive reload. Existing browser pipeline cards are migrated without seeding new example work.
6. Link a published video explicitly. Similar titles do not automatically publish a card.

## What changed

- Shared topic calculations live in `intelligence.py`. `/api/intelligence/topics`, baseline reads, and persisted topic recalculation consume those calculations.
- Videos are deduplicated by ID and topic membership. Creator coverage is separate from competitor performance. Baselines match long-form or Shorts samples and require sufficient observations.
- Topic rankings expose their observations and limits. Missing history is unknown, not a guaranteed personal opportunity. There are no invented match percentages, search-volume claims, or unsupported peak-window advice.
- Home distinguishes lifetime views from observed interval growth. Thirty-day growth requires sufficiently spaced channel snapshots; otherwise it remains unavailable.
- New workspaces contain no fake charts, production cards, or seeded inbox signals. In-app updates arise from changes in collected topic evidence.
- Deep scans use paginated upload collection. Seven-day cache expiry is corrected; caches are keyed by requested size. Database catalog reads are paginated and avoid transferring embeddings.
- Primary-channel selection is explicit. Channel handles resolve through the YouTube channels API; supported channel URLs are parsed before resolution.
- Draft and plan writes report failure honestly. Device-storage failure preserves the editable brief. Legacy cards have a retained recovery copy; imports merge existing work.
- Screens support light/dark appearance, selected display timezone, mobile menus, list/board production views, keyboard controls, comparison, and research/backup exports.

## Storage and optional cloud sync

Local plan and draft storage works without a new database migration. The interface labels device-only storage when cloud sync is unavailable.

To enable optional Supabase plan sync, apply `scripts/migration_creator_ideas.sql` to the existing project using its SQL editor, then restart/reload the app. This migration adds a separate `creator_ideas` table with row-level security enabled. The server uses its existing service-role connection and filters every idea operation by a hashed random browser workspace key. It is private browser-workspace storage, not a new account-login or team-sharing system.

Keep device backups for recovery. The live Supabase migration was not applied during implementation, and no production channel, webhook, or credential configuration was changed by the tests.

## Verification

Run offline API and business regressions:

```powershell
python -m unittest discover -s tests -p 'test_creator_workspace.py' -v
```

The suite covers duplicate observations, channel/format separation, unavailable baselines, malformed inputs, future dates, title-review honesty, canonical route/recalculation agreement, database pagination, real deep-scan counts, explicit ownership, precise handle lookup, private plan scope, and connection failures.

For browser QA, install Playwright in a development environment, then run these in separate terminals:

```powershell
python tests/fixture_server.py
node tests/workspace-browser.cjs
```

The fixture server binds only to `127.0.0.1:5055`, uses an in-memory database, and disables external title-generation calls. The browser test is deliberately restricted to this fixture URL. `BROWSER_EXECUTABLE` can select an installed Chromium-based browser; `PLAYWRIGHT_MODULE` can point to an existing Playwright installation, and `CREATOR_QA_OUTPUT` can choose a screenshot directory.

Verified: topic → evidence → brief → save, saved-brief bookmarks, legacy migration, evidence/notes retention, stage movement, reload recovery, remove/undo, comparisons, deep scans, appearance, optional analysis, mobile menus at 320/390px, command navigation, storage-failure recovery, empty workspaces, and server errors. The final run produced no browser exceptions. All active JavaScript files passed syntax checks; 16 offline regressions passed.

Live YouTube collection, configured AI providers, deployment scheduling, and cloud migration were not exercised against the user's external accounts. Generated title text should still be reviewed by its creator. Keyword grouping is explicitly identified; semantic clustering remains a separate existing backend capability.

## Testing release and remaining feature gaps

This redesign is ready for testing of the core research and planning workflow. It does not yet have complete interface parity with the previous application. The former publishing-time heatmaps, achievements, and PDF report interface are not exposed in the new workspace; the channel inspector shows recorded history and research export currently produces Markdown. Some advanced competitive tools and legacy settings still need a feature-by-feature integration review. Retained backend or legacy rendering code does not by itself make those features available in the new interface.

Before treating this as a complete replacement, verify the live YouTube and Supabase connections, configured AI providers, scheduled collection, and external alert delivery in the intended environment, and restore or explicitly retire the remaining legacy features. The optional cloud-plan migration has not been applied by these changes. Existing local plan migration and fixture tests do not establish compatibility with every production record or integration.

## Code map

| File | Responsibility |
|---|---|
| `intelligence.py` | Pure normalization, topic grouping, scoring, baselines, title reviews |
| `server.py` | API adapters, data pagination, upload collection, optional plan sync |
| `static/js/workspace-data.js` | Shared analysis state, drafts, migration, transactional local saves, optional sync |
| `static/js/workspace.js` | Main screens, briefs, supporting inspectors, exports, interaction handling |
| `static/css/workspace.css` | Shared visual tokens, responsive workspace components, appearance |
| `static/js/main.js` | Navigation and command menu compatibility |
| `tests/test_creator_workspace.py` | Offline business/API regressions |
| `tests/fixture_server.py`, `tests/workspace-browser.cjs` | Repeatable isolated browser QA |

Older rendering modules remain for compatibility while active screens use the creator workspace and canonical analysis. Historical specifications are reference material; this document describes the implemented behavior.
