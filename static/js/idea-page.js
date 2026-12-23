// idea-page.js — Idea Detail: Proof, Win Rate, Live Search Demand & On-Demand Deep Teardown.

import { api } from './api.js';
import { navigate, state } from './state.js';
import {
  esc, fmtAgo, fmtNum, labelBadge, proofBadge,
  refreshIcons, renderDropdown, renderError, renderLoading, thumbFallback, toast, wireDropdown,
} from './ui.js';

function renderDeepAnalysisHtml(analysis) {
  if (!analysis) {
    return `
      <div class="notice">
        Click <strong>Run Deep Teardown</strong> to pull top viewer comments (1 YT unit/video),
        live YouTube Autocomplete demand, and a multimodal Gemini Vision thumbnail autopsy comparing winners vs. flops.
      </div>
    `;
  }
  const ta = analysis.thumbnail_autopsy || {};
  const uqs = analysis.unanswered_questions || [];
  const gaps = analysis.competitor_blind_spots || [];
  const hooks = analysis.unfair_edge_hooks || [];
  const comments = analysis.top_comments || [];
  const badgeText = analysis.powered_by === 'gemini'
    ? `Powered by ${esc(analysis.model || 'Gemini')}${analysis.used_vision ? ' + Vision' : ''} · ${analysis.comments_analyzed || 0} comments scanned`
    : `Raw Data Mode · ${analysis.comments_analyzed || 0} comments scanned`;

  return `
    <div class="stack" style="gap:16px">
      <div class="row-between" style="flex-wrap:wrap;gap:8px">
        <span class="badge ${analysis.powered_by === 'gemini' ? 'badge-gap' : ''}">
          <i data-lucide="${analysis.powered_by === 'gemini' ? 'sparkles' : 'database'}"></i>
          ${badgeText}
        </span>
        ${analysis.cached_at ? `<span class="muted" style="font-size:12px">Saved ${esc(fmtAgo(analysis.cached_at))}</span>` : ''}
      </div>

      <div class="deep-grid">
        <div class="deep-panel">
          <div class="deep-label">Why It Wins</div>
          <p class="deep-text">${esc(analysis.why_it_wins || '')}</p>
          ${analysis.winning_angle ? `<div class="muted" style="margin-top:8px">Best angle: <strong style="color:var(--text)">${esc(analysis.winning_angle)}</strong></div>` : ''}
          ${analysis.sweet_spot_format ? `<div class="muted" style="margin-top:4px">Format: <strong style="color:var(--text)">${esc(analysis.sweet_spot_format)}</strong></div>` : ''}
        </div>

        <div class="deep-panel">
          <div class="deep-label">Thumbnail Autopsy ${analysis.used_vision ? '(Gemini Vision)' : ''}</div>
          ${ta.winning_pattern ? `<p class="deep-text"><strong style="color:#34d399">Winning pattern:</strong> ${esc(ta.winning_pattern)}</p>` : ''}
          ${ta.avoid_pattern ? `<p class="deep-text" style="margin-top:6px"><strong style="color:#ff6b63">Avoid:</strong> ${esc(ta.avoid_pattern)}</p>` : ''}
          ${ta.suggested_concept ? `<p class="deep-text" style="margin-top:6px"><strong style="color:var(--text)">Your shot:</strong> ${esc(ta.suggested_concept)}${ta.text_on_thumbnail ? ` · Text: <code>${esc(ta.text_on_thumbnail)}</code>` : ''}</p>` : ''}
        </div>

        <div class="deep-panel">
          <div class="deep-label">Unanswered Viewer Questions (From Comments)</div>
          ${uqs.length ? `
            <ul class="deep-list">
              ${uqs.map((q) => `<li>${esc(q)}</li>`).join('')}
            </ul>
          ` : '<p class="muted">No unanswered questions extracted yet.</p>'}
        </div>

        <div class="deep-panel">
          <div class="deep-label">Competitor Blind Spots (How To Beat Them)</div>
          ${gaps.length ? `
            <ul class="deep-list">
              ${gaps.map((g) => `<li>${esc(g)}</li>`).join('')}
            </ul>
          ` : '<p class="muted">No gaps highlighted yet.</p>'}
        </div>
      </div>

      ${hooks.length ? `
        <div class="stack" style="gap:8px">
          <div class="deep-label">Unfair Edge Title + Opening Hook Pairs (Click any to start Making)</div>
          ${hooks.map((h) => `
            <button type="button" class="hook-card" data-use-hook-title="${esc(h.title)}">
              <div style="min-width:0;flex:1">
                <div class="hook-title">${esc(h.title)}</div>
                ${h.opening_hook ? `<div class="hook-line">0:00–0:15: "${esc(h.opening_hook)}"</div>` : ''}
              </div>
              <span class="muted" style="white-space:nowrap">Make →</span>
            </button>
          `).join('')}
        </div>
      ` : ''}

      ${analysis.search_demand_takeaway ? `
        <div class="notice">${esc(analysis.search_demand_takeaway)}</div>
      ` : ''}

      ${comments.length ? `
        <details>
          <summary class="muted" style="cursor:pointer;font-size:13px">View ${comments.length} real top comments sampled from competitor hits</summary>
          <div class="stack" style="gap:6px;margin-top:10px">
            ${comments.map((c) => `
              <div class="deep-panel" style="padding:10px 12px">
                <div style="font-size:13px;color:var(--text-2)">"${esc(c.text)}"</div>
                <div class="muted" style="font-size:11.5px;margin-top:4px">${c.likes || 0} likes · on ${esc(c.video_title || 'proof video')}</div>
              </div>
            `).join('')}
          </div>
        </details>
      ` : ''}
    </div>
  `;
}

function renderDemandHtml(demand) {
  if (!demand) {
    return `<span class="muted">Checking live YouTube search autocomplete…</span>`;
  }
  const sugg = demand.suggestions || [];
  const lvl = demand.demand_level || 'unknown';
  const lvlBadge = lvl === 'high' ? 'badge-gap' : (lvl === 'medium' ? 'badge-popular' : '');
  if (!sugg.length) {
    return `<span class="muted">No live YouTube autocomplete suggestions found — this topic may win mostly from Browse/Suggested feeds.</span>`;
  }
  return `
    <div class="stack" style="gap:10px">
      <div class="row" style="gap:8px">
        <span class="badge ${lvlBadge}">Search demand: ${esc(lvl)}</span>
        <span class="muted" style="font-size:12.5px">Live phrases viewers type into YouTube right now (0 API quota)</span>
      </div>
      <div class="demand-chips">
        ${sugg.map((s) => `<span class="demand-chip">${esc(s)}</span>`).join('')}
      </div>
    </div>
  `;
}

export async function renderIdeaPage(container, ideaId) {
  const seq = state.renderSeq;
  const ideaUrl = `/api/ideas/${encodeURIComponent(ideaId)}`;
  if (!api.hasCached(ideaUrl)) {
    renderLoading(container, 'Loading proof videos & signals for this idea…');
  }
  try {
    const data = await api.idea(ideaId);
    if (seq !== state.renderSeq) return;
    const idea = data.idea;
    const cov = idea.coverage || {};
    const models = data.models || [
      { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (Fast)' },
      { id: 'gemini-helium', label: 'Gemini Helium (Deep strategy)' },
      { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash' },
    ];
    let selectedModel = data.ai_model || 'gemini-3.5-flash-lite';
    let deepAnalysis = data.deep_analysis || null;
    let searchDemand = data.search_demand || (deepAnalysis && deepAnalysis.search_demand) || null;
    let titles = [...(idea.title_ideas || [])];

    let coverageHtml = '';
    if (cov.status === 'made') {
      coverageHtml = `
        <div class="stack">
          <p class="text-2" style="font-size:13.5px">
            You made <strong style="color:var(--text)">${cov.count}</strong> similar video${cov.count === 1 ? '' : 's'}
            (checked ${cov.total_checked} of your videos${cov.match_mode === 'semantic' ? ' semantically' : ''}):
          </p>
          ${(cov.matches || []).map((m) => `
            <a class="proof-row" href="${esc(m.url)}" target="_blank" rel="noopener">
              <img class="proof-thumb" src="${esc(m.thumb || thumbFallback(m.id))}" alt="" loading="lazy" />
              <div class="proof-info">
                <div class="proof-title">${esc(m.title)}</div>
                <div class="proof-meta">
                  ${fmtNum(m.views)} views · ${esc(fmtAgo(m.date))}
                  ${m.similarity_pct ? ` · ${m.similarity_pct}% meaning match` : ''}
                </div>
              </div>
            </a>
          `).join('')}
        </div>
      `;
    } else if (cov.status === 'not_found') {
      coverageHtml = `<p class="text-2" style="font-size:13.5px">No matching video found across all <strong style="color:var(--text)">${cov.total_checked}</strong> of your loaded videos${cov.match_mode === 'semantic' ? ' (checked semantically with Gemini Embedding 2)' : ''}.</p>`;
    } else {
      coverageHtml = `<p class="notice notice-warn">Not sure yet — your full video list hasn't loaded yet. Click Update data on Home first.</p>`;
    }

    const flopVideos = idea.flop_videos || [];
    const angleStats = idea.angle_stats || [];

    container.innerHTML = `
      <div style="margin-bottom:14px">
        <button type="button" class="btn btn-text btn-sm" id="btnBackIdeas">← Back to ideas</button>
      </div>

      <div class="card" style="margin-bottom:18px;padding:24px 26px">
        <div class="row-between" style="align-items:flex-start;gap:20px;flex-wrap:wrap">
          <div style="max-width:680px">
            <div class="row" style="margin-bottom:10px;gap:8px;flex-wrap:wrap">
              ${labelBadge(idea)}
              ${proofBadge(idea.proof_strength)}
              <span class="badge">Winning angle: ${esc(idea.winning_angle || idea.video_style || 'Beginner guide')}</span>
              ${idea.clustering_mode === 'semantic' ? `<span class="badge"><i data-lucide="sparkles"></i>Semantic cluster</span>` : ''}
            </div>
            <h1 class="page-title">${esc(idea.name)}</h1>
            <p class="page-subtitle">${esc(idea.reason)}</p>
          </div>
          <div class="row">
            <button type="button" class="btn btn-text" id="btnDismissIdea">Not interested</button>
            <button type="button" class="btn" id="btnQuickSavePlan">
              <i data-lucide="bookmark-plus"></i>
              <span>Save to Plan</span>
            </button>
            <button type="button" class="btn btn-primary" id="btnMakeThisVideo">
              <span>Make this video</span>
              <i data-lucide="arrow-right"></i>
            </button>
          </div>
        </div>

        <!-- Honest Intelligence Signal Strip -->
        <div class="intel-strip">
          <div class="intel-kpi">
            <div class="intel-kpi-label">Win Rate (Hits / Tries)</div>
            <div class="intel-kpi-val">${idea.win_rate_pct ?? 100}% <span class="muted" style="font-size:12px;font-weight:500">(${idea.hit_count}/${idea.attempt_count || idea.hit_count})</span></div>
            <div class="intel-kpi-sub">${esc(idea.saturation_label || 'Early')}</div>
          </div>
          <div class="intel-kpi">
            <div class="intel-kpi-label">Age-Adjusted Lift</div>
            <div class="intel-kpi-val">${idea.age_adjusted_lift || idea.max_multiplier}×</div>
            <div class="intel-kpi-sub">Raw ${idea.min_multiplier}×–${idea.max_multiplier}× usual</div>
          </div>
          <div class="intel-kpi">
            <div class="intel-kpi-label">Sweet-Spot Length</div>
            <div class="intel-kpi-val" style="font-size:15px">${esc(idea.sweet_spot_duration_label || 'Mixed lengths')}</div>
            <div class="intel-kpi-sub">${idea.avg_like_rate_pct ? `Avg ${idea.avg_like_rate_pct}% like rate` : 'From hit videos'}</div>
          </div>
          <div class="intel-kpi">
            <div class="intel-kpi-label">Momentum</div>
            <div class="intel-kpi-val">${idea.hits_last_30_days || 0} <span class="muted" style="font-size:12px;font-weight:500">in last 30d</span></div>
            <div class="intel-kpi-sub">${idea.max_views_gained_7d ? `+${fmtNum(idea.max_views_gained_7d)} views / 7d` : `${idea.hits_prev_60_days || 0} in prior 60d`}</div>
          </div>
        </div>

        ${angleStats.length > 1 ? `
          <div class="row" style="margin-top:14px;gap:8px;flex-wrap:wrap">
            <span class="muted" style="font-size:12.5px">Angles that won:</span>
            ${angleStats.map((a) => `<span class="signal-pill">${esc(a.angle)} · ${a.avg_multiplier}× (${a.hits})</span>`).join('')}
          </div>
        ` : ''}
      </div>

      <!-- On-Demand Deep Teardown (Comments + Thumbnails + Unfair Edge) -->
      <section class="card stack" style="margin-bottom:20px;gap:14px">
        <div class="row-between" style="flex-wrap:wrap;gap:12px">
          <div>
            <h2 class="section-title">Unfair Edge Deep Teardown</h2>
            <p class="muted" style="margin-top:2px">Mines top viewer comments, compares winning vs. flop thumbnails with Vision, and spots competitor blind spots.</p>
          </div>
          <div class="row" style="gap:8px;flex-wrap:wrap">
            ${data.ai_configured ? renderDropdown({
              id: 'ddDeepModel',
              prefix: 'Model:',
              icon: 'cpu',
              value: selectedModel,
              items: models.map((m) => ({
                value: m.id,
                label: m.id === 'gemini-3.5-flash-lite'
                  ? '3.5 Flash-Lite'
                  : (m.id === 'gemini-helium' ? 'Gemini Helium' : '3.8 Flash'),
                hint: m.id === 'gemini-3.5-flash-lite'
                  ? 'Fastest · High free-tier limit'
                  : (m.id === 'gemini-helium' ? 'Deep strategy & creative hooks' : 'Balanced multimodal'),
                group: 'Free-Tier Gemini Models',
              })),
            }) : ''}
            <button type="button" class="btn btn-primary" id="btnDeepAnalyze">
              <i data-lucide="sparkles"></i>
              <span>${deepAnalysis ? 'Refresh Teardown' : 'Run Deep Teardown'}</span>
            </button>
          </div>
        </div>
        <div id="deepAnalysisMount">${renderDeepAnalysisHtml(deepAnalysis)}</div>
      </section>

      <!-- Live YouTube Autocomplete Search Demand -->
      <section class="card stack" style="margin-bottom:20px;gap:10px">
        <div class="row-between">
          <h2 class="section-title">Live YouTube Search Demand</h2>
          <span class="muted" style="font-size:12px">Real-time autocomplete</span>
        </div>
        <div id="searchDemandMount">${renderDemandHtml(searchDemand)}</div>
      </section>

      <section class="section" style="margin-top:0">
        <div class="section-header">
          <h2 class="section-title">Winning Proof Videos (${(idea.proof_videos || []).length})</h2>
          <span class="section-note">Click any video to watch it on YouTube</span>
        </div>
        <div class="proof-list">
          ${(idea.proof_videos || []).map((v) => `
            <a class="proof-row" href="${esc(v.url)}" target="_blank" rel="noopener">
              <img class="proof-thumb" src="${esc(v.thumb || thumbFallback(v.id))}" alt="${esc(v.title)}" loading="lazy" />
              <div class="proof-info">
                <div class="proof-title">${esc(v.title)}</div>
                <div class="proof-meta">
                  ${esc(v.channel_name)} · ${fmtNum(v.views)} views (usual ${fmtNum(v.usual_views)}) · ${esc(fmtAgo(v.date))}
                  ${v.duration ? ` · ${esc(v.duration)}` : ''}
                  ${v.ai_angle ? ` · ${esc(v.ai_angle)}` : ''}
                  ${v.views_gained_7d ? ` · +${fmtNum(v.views_gained_7d)} last 7d` : ''}
                </div>
              </div>
              <div class="proof-mult">${v.multiplier}× usual</div>
            </a>
          `).join('')}
        </div>

        ${flopVideos.length ? `
          <details style="margin-top:14px">
            <summary class="muted" style="cursor:pointer;font-size:13px">Compare against ${flopVideos.length} lower-performing upload${flopVideos.length === 1 ? '' : 's'} on this same topic</summary>
            <div class="proof-list" style="margin-top:10px">
              ${flopVideos.map((v) => `
                <a class="proof-row" href="${esc(v.url)}" target="_blank" rel="noopener" style="opacity:0.82">
                  <img class="proof-thumb" src="${esc(v.thumb || thumbFallback(v.id))}" alt="${esc(v.title)}" loading="lazy" />
                  <div class="proof-info">
                    <div class="proof-title">${esc(v.title)}</div>
                    <div class="proof-meta">${esc(v.channel_name)} · ${fmtNum(v.views)} views · ${esc(fmtAgo(v.date))}${v.duration ? ` · ${esc(v.duration)}` : ''}</div>
                  </div>
                  <div class="proof-mult" style="color:var(--text-3)">${v.multiplier}× usual</div>
                </a>
              `).join('')}
            </div>
          </details>
        ` : ''}
      </section>

      <section class="home-split">
        <div class="card">
          <div class="section-header" style="margin-bottom:10px">
            <h2 class="section-title">Title Ideas</h2>
            <button type="button" class="btn btn-sm" id="btnSuggestTitles">
              <i data-lucide="sparkles"></i>
              <span>Suggest titles</span>
            </button>
          </div>
          <div class="title-list" id="ideaTitlesList"></div>
          <p class="muted" id="ideaTitlesNote" style="margin-top:10px">Click any title to open Make a Video with it pre-filled.</p>
        </div>

        <div class="stack" style="gap:16px">
          <div class="card">
            <div class="section-header" style="margin-bottom:8px">
              <h2 class="section-title">Your Closest Videos</h2>
            </div>
            ${coverageHtml}
          </div>

          <div class="card stack">
            <h2 class="section-title">Ask AI about this idea</h2>
            <form class="row" id="askIdeaForm" style="flex-wrap:nowrap">
              <input class="input" style="flex:1;min-width:0" id="askIdeaInput" placeholder="e.g. Best angle for beginners?" />
              <button type="submit" class="btn">Ask</button>
            </form>
            <div id="askIdeaAnswer" class="text-2" hidden></div>
          </div>
        </div>
      </section>
    `;

    function openMakeWithTitle(pickedTitle) {
      state.draftVideo = {
        ideaId: idea.id,
        ideaName: idea.name,
        title: pickedTitle || titles[0] || idea.name,
        titleIdeas: titles,
        proofVideos: idea.proof_videos || [],
        videoStyle: idea.winning_angle || idea.video_style || 'Beginner guide',
      };
      navigate('make');
    }

    function wireHookCards() {
      container.querySelectorAll('[data-use-hook-title]').forEach((btn) => {
        btn.addEventListener('click', () => openMakeWithTitle(btn.dataset.useHookTitle));
      });
    }
    wireHookCards();

    function renderTitlesList() {
      const list = container.querySelector('#ideaTitlesList');
      list.innerHTML = titles.map((t) => `
        <button type="button" class="title-option" data-pick-title="${esc(t)}">
          <span>${esc(t)}</span>
          <span class="muted">Use →</span>
        </button>
      `).join('');
      list.querySelectorAll('[data-pick-title]').forEach((btn) => {
        btn.addEventListener('click', () => openMakeWithTitle(btn.dataset.pickTitle));
      });
    }
    renderTitlesList();

    // Auto-load free YouTube Autocomplete demand if not cached yet
    if (!searchDemand && !idea.is_repeat) {
      api.ideaDemand(idea.id).then((res) => {
        searchDemand = res.search_demand;
        const mount = container.querySelector('#searchDemandMount');
        if (mount) mount.innerHTML = renderDemandHtml(searchDemand);
      }).catch(() => {
        const mount = container.querySelector('#searchDemandMount');
        if (mount) mount.innerHTML = `<span class="muted">Live autocomplete unavailable right now.</span>`;
      });
    }

    wireDropdown(container, 'ddDeepModel', (val) => {
      selectedModel = val;
    });

    container.querySelector('#btnDeepAnalyze')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const mount = container.querySelector('#deepAnalysisMount');
      btn.disabled = true;
      btn.innerHTML = '<i data-lucide="sparkles"></i><span>Analyzing…</span>';
      if (mount) {
        mount.innerHTML = `<div class="notice">Fetching top comments, thumbnails, and running teardown with <strong>${esc(selectedModel)}</strong>…</div>`;
      }
      refreshIcons();
      try {
        const res = await api.deepAnalyzeIdea(idea.id, {
          force: Boolean(deepAnalysis),
          model: selectedModel,
        });
        deepAnalysis = res.analysis;
        if (mount) mount.innerHTML = renderDeepAnalysisHtml(deepAnalysis);
        if (deepAnalysis?.search_demand) {
          searchDemand = deepAnalysis.search_demand;
          const dm = container.querySelector('#searchDemandMount');
          if (dm) dm.innerHTML = renderDemandHtml(searchDemand);
        }
        wireHookCards();
        btn.innerHTML = '<i data-lucide="sparkles"></i><span>Refresh Teardown</span>';
        toast(deepAnalysis?.powered_by === 'gemini'
          ? `Deep teardown ready (${deepAnalysis.model}).`
          : 'Raw comment & demand data ready.');
      } catch (err) {
        toast(err.message);
        if (mount) mount.innerHTML = `<div class="notice notice-warn">${esc(err.message)}</div>`;
        btn.innerHTML = '<i data-lucide="sparkles"></i><span>Run Deep Teardown</span>';
      } finally {
        btn.disabled = false;
        refreshIcons();
      }
    });

    container.querySelector('#btnBackIdeas')?.addEventListener('click', () => navigate('ideas'));
    container.querySelector('#btnQuickSavePlan')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        await api.createPlanItem({
          idea_id: idea.id,
          idea_name: idea.name,
          title: titles[0] || idea.name,
          stage: 'ideas',
          format: 'tutorial',
        });
        toast('Saved straight to My Plan.');
        btn.innerHTML = '<i data-lucide="check"></i><span>In My Plan</span>';
        refreshIcons();
      } catch (err) {
        toast(err.message);
        btn.disabled = false;
      }
    });
    container.querySelector('#btnMakeThisVideo')?.addEventListener('click', () => openMakeWithTitle(titles[0] || idea.name));

    container.querySelector('#btnDismissIdea')?.addEventListener('click', async () => {
      try {
        await api.dismissIdea(idea.id, idea.name);
        toast('Hidden. We will not show this idea again.');
        navigate('ideas');
      } catch (err) {
        toast(err.message);
      }
    });

    container.querySelector('#btnSuggestTitles')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      const note = container.querySelector('#ideaTitlesNote');
      try {
        const res = await api.suggestTitles({
          idea_id: idea.id,
          idea_name: idea.name,
          winning_angle: idea.winning_angle || idea.video_style || '',
          proof_titles: (idea.proof_videos || []).map((v) => v.title),
          is_repeat: idea.is_repeat,
        });
        titles = res.titles || titles;
        renderTitlesList();
        note.textContent = res.powered_by === 'gemini'
          ? `Written with ${res.model || 'Gemini AI'} (grounded in hits${deepAnalysis ? ' + comment pain points' : ''}).`
          : 'Starter template suggestions — add a free Gemini key in Settings for custom titles.';
      } catch (err) {
        toast(err.message);
      } finally {
        btn.disabled = false;
      }
    });

    container.querySelector('#askIdeaForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = container.querySelector('#askIdeaInput');
      const ansEl = container.querySelector('#askIdeaAnswer');
      const question = input.value.trim();
      if (!question) return;
      ansEl.hidden = false;
      ansEl.textContent = 'Thinking…';
      try {
        const res = await api.askAboutIdea({
          question,
          idea_name: idea.name,
          proof_titles: (idea.proof_videos || []).map((v) => v.title),
          own_titles: (cov.matches || []).map((m) => m.title),
        });
        ansEl.innerHTML = `<div class="notice">${esc(res.answer)}</div>`;
      } catch (err) {
        ansEl.textContent = err.message;
      }
    });

    refreshIcons();
  } catch (err) {
    if (seq !== state.renderSeq) return;
    renderError(container, err.message, () => navigate('ideas'));
  }
}
