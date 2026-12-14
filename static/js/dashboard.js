/* ══════════════════════════════════════════════════════════════════════════════
   YT TRACKER — DASHBOARD COMMAND CENTER ENGINE
   ══════════════════════════════════════════════════════════════════════════════ */

function genInsights(me, allChannels) {
  if (!me || allChannels.length < 2) {
    return [{ tone: 'info', text: 'Add more competitor channels to generate comparative insights.' }];
  }

  const insights = [];
  const total = allChannels.length;

  const sortedSubs = [...allChannels].sort((a, b) => (b.subscribers_raw || 0) - (a.subscribers_raw || 0));
  const subRank = sortedSubs.findIndex(c => c.id === me.id) + 1;
  insights.push({
    tone: subRank <= 2 ? 'up' : 'info',
    text: `You rank <strong>#${subRank}/${total}</strong> in subscribers with <strong>${esc(me.subscribers)}</strong>.`
  });

  if (subRank > 1) {
    const chAbove = sortedSubs[subRank - 2];
    const gap = (chAbove.subscribers_raw || 0) - (me.subscribers_raw || 0);
    insights.push({
      tone: 'info',
      text: `<strong>${fmtN(gap)}</strong> subs needed to overtake <strong>${esc(chAbove.name)}</strong> (#${subRank - 1}).`
    });
  }

  const sortedAvg = [...allChannels].sort((a, b) => (b.avg_views_raw || 0) - (a.avg_views_raw || 0));
  const avgRank = sortedAvg.findIndex(c => c.id === me.id) + 1;
  if (avgRank < subRank) {
    insights.push({
      tone: 'up',
      text: `High view efficiency: you rank <strong>#${avgRank}/${total}</strong> in Avg Views per Video (<strong>${esc(me.avg_views)}</strong>).`
    });
  }

  const myEnrich = _enrichCache[me.id];
  if (myEnrich && myEnrich.engagement > 0) {
    insights.push({
      tone: myEnrich.engagement >= 4 ? 'up' : 'info',
      text: `Active engagement rate is <strong>${myEnrich.engagement}%</strong> across recent long-form uploads.`
    });
  }

  return insights.slice(0, 4);
}

/* ── 00b. Next Best Action Engine ─────────────────────────────────────────── */
function genNextBestAction(primary, allChannels) {
  const cleanTopics = _topicCache.topics.size
    ? [..._topicCache.topics.values()]
        .filter(t => t.n >= 2 && (!primary || (t.channels || []).some(id => id !== primary.id)))
        .sort((a, b) => (b.blueOceanScore || 0) - (a.blueOceanScore || 0) || (b.avgViews || 0) - (a.avgViews || 0))
    : [];

  const untapped = cleanTopics.find(t => !(_topicCache.perChannel.get(primary?.id)?.get(t.topic)?.n));
  if (untapped) {
    const label = capWords(untapped.topic);
    return {
      id: 'nba_untapped_' + untapped.topic,
      kicker: 'Untapped Opportunity',
      title: `Explore "${label}" next`,
      sub: `${untapped.channels?.length || 1} tracked creator${(untapped.channels?.length || 1) === 1 ? ' averages' : 's average'} ${fmtN(untapped.avgViews)} views on "${label}" while your channel hasn't covered it yet.`,
      examples: (untapped.examples || []).slice(0, 2),
      topic: untapped.topic,
      actionText: 'Craft Title in Studio',
      actionFn: `openTitleLabWithTopic('${esc(untapped.topic)}')`
    };
  }

  // Fallback to strongest competitor breakout video
  let hotVid = null, hotCh = null, hotRatio = 0;
  allChannels.filter(c => !c.is_primary).forEach(ch => {
    const en = _enrichCache[ch.id];
    const base = Math.max(en?.medianViews || ch.avg_views_raw || 1, 1);
    (en?.vids || []).forEach(v => {
      const vc = parseInt(v.view_count ?? v.views_raw ?? 0) || 0;
      const ratio = vc / base;
      if (ratio > hotRatio) {
        hotRatio = ratio;
        hotVid = v;
        hotCh = ch;
      }
    });
  });

  if (hotVid && hotCh) {
    const tok = (typeof topicTokens === 'function' ? topicTokens(hotVid.title || '')[0] : '') || '';
    return {
      id: 'nba_breakout',
      kicker: 'Niche Breakout',
      title: `${hotCh.name} just hit ${hotRatio.toFixed(1)}× usual views`,
      sub: `"${hotVid.title}" pulled ${fmtN(hotVid.view_count ?? hotVid.views_raw)} views (${ago(hotVid.published_at || hotVid.date)}).`,
      examples: [{ ...hotVid, channelName: hotCh.name }],
      topic: tok,
      actionText: tok ? `Draft "${capWords(tok)}" in Studio` : 'Open Title Studio',
      actionFn: tok ? `openTitleLabWithTopic('${esc(tok)}')` : `sp('studio')`
    };
  }

  return {
    id: 'nba_studio',
    kicker: 'Ready to Create',
    title: 'Sculpt your next video title',
    sub: 'Test hooks before the 50-character mobile cutoff and save concepts to your production pipeline.',
    examples: [],
    topic: '',
    actionText: 'Open Title Studio',
    actionFn: `sp('studio')`
  };
}

let dashChartInstance = null;
let currentChartMetric = 'views';

function _renderNicheBreakoutsHtml(primary) {
  const competitors = all.filter(c => c.id !== primary?.id);
  const candidates = [];
  const now = Date.now();
  competitors.forEach(ch => {
    const en = _enrichCache[ch.id];
    const base = Math.max(en?.medianViews || ch.avg_views_raw || 1, 1);
    (en?.vids || []).forEach(v => {
      const vc = parseInt(v.view_count ?? v.views_raw ?? 0) || 0;
      const pubMs = new Date(v.published_at || v.date || 0).getTime();
      const ageDays = Math.max(1, (now - pubMs) / 864e5);
      const ratio = vc / base;
      if (ageDays <= 45 && ratio >= 1.25 && vc > 0) {
        candidates.push({ ch, v, vc, ratio, vpd: Math.round(vc / ageDays), pubMs });
      }
    });
  });
  candidates.sort((a, b) => b.ratio - a.ratio || b.vpd - a.vpd);
  const top = candidates.slice(0, 3);
  if (!top.length) {
    return `
      <div class="card reveal" style="--i: 0;padding:24px;text-align:center;color:var(--text-3);font-size:13px">
        Refresh competitors to spot recent breakout uploads in your niche.
      </div>`;
  }
  return `
    <div class="vid-card-grid">
      ${top.map((item, idx) => {
        const vid = item.v.id || item.v.video_id || '';
        const url = item.v.url || `https://www.youtube.com/watch?v=${vid}`;
        const tok = (typeof topicTokens === 'function' ? topicTokens(item.v.title || '')[0] : '') || '';
        return `
          <article class="vid-card spot-card reveal-card" style="--i: ${idx}">
            <a class="vid-thumb-box" href="${esc(url)}" target="_blank" rel="noopener">
              <img src="${esc(ytThumb(item.v))}" data-vid="${esc(vid)}" alt="" onerror="ytThumbError(this, '${esc(vid)}')">
              <div class="vid-thumb-fallback"><i data-lucide="film"></i><span>Preview unavailable</span></div>
              <span class="vid-perf-pill breakout">${item.ratio.toFixed(1)}× usual</span>
              ${item.v.duration ? `<span class="vid-dur-pill">${esc(item.v.duration)}</span>` : ''}
            </a>
            <div class="vid-card-body">
              <a class="vid-card-title" href="${esc(url)}" target="_blank" rel="noopener" title="${esc(item.v.title)}">${esc(item.v.title)}</a>
              <div class="vid-card-meta">
                <span>${esc(item.ch.name)}</span>
                <span class="mono">${fmtN(item.vc)} views · ${ago(item.v.published_at || item.v.date)}</span>
              </div>
              <div class="vid-card-actions">
                <span style="font-size:11.5px;color:var(--amber);font-weight:600">${fmtN(item.vpd)}/day</span>
                <button type="button" class="btn btn-gh btn-sm" style="padding:5px 10px;font-size:11.5px" onclick="${tok ? `openTitleLabWithTopic('${esc(tok)}')` : `sp('studio')`}">
                  Draft Similar →
                </button>
              </div>
            </div>
          </article>`;
      }).join('')}
    </div>`;
}

async function renderDash() {
  const el = document.getElementById('dashMain');
  if (!el) return;

  await fetchAll();
  const primary = all.find(c => c.is_primary) || all[0];

  if (!primary) {
    el.innerHTML = `
      <div class="cinema-hero">
        <img class="cinema-hero-bg" src="static/img/hero-cinema-backdrop.jpg" alt="" />
        <div class="cinema-hero-content">
          <div class="cinema-kicker"><span class="live-dot"></span> Creator Studio</div>
          <h1 class="cinema-title">Your <span class="serif-em">next</span> video starts here</h1>
          <p class="cinema-sub">Track your channel alongside creators serving a similar audience to spot breakout ideas and sharpen every title.</p>
        </div>
        <div class="cinema-hero-actions">
          <button class="btn btn-acc" onclick="sp('channels')"><i data-lucide="plus" style="width:15px;height:15px"></i> Add Your Channel</button>
        </div>
      </div>`;
    if (window.lucide) window.lucide.createIcons();
    if (window.Reveal) window.Reveal.init();
    return;
  }

  const primaryEnrich = await enrich(primary.id) || {};

  // Background enrich competitor channels so breakouts and ideas populate smoothly
  Promise.all(
    all.filter(c => c.id !== primary.id && !_enrichCache[c.id]).map(c => enrich(c.id).catch(() => null))
  ).then((results) => {
    if (results.some(Boolean)) {
      buildTopicCache(true);
      const breakoutsEl = document.getElementById('dashBreakoutsGrid');
      if (breakoutsEl) {
        breakoutsEl.innerHTML = _renderNicheBreakoutsHtml(primary);
        if (window.lucide) window.lucide.createIcons();
        if (window.Reveal) window.Reveal.init();
      }
    }
  });

  buildTopicCache();

  const sortedSubs = [...all].sort((a, b) => (b.subscribers_raw || 0) - (a.subscribers_raw || 0));
  const subRank = sortedSubs.findIndex(c => c.id === primary.id) + 1;

  const vids = primaryEnrich.vids || [];
  const lastVid = vids[0] || primaryEnrich.latestVideo;
  const daysSince = lastVid ? Math.floor((Date.now() - new Date(lastVid.published_at || lastVid.date).getTime()) / 864e5) : 0;
  const vids30d = typeof primaryEnrich.vids30d === 'number'
    ? primaryEnrich.vids30d
    : vids.filter(v => (Date.now() - new Date(v.published_at || v.date).getTime()) <= 30 * 864e5).length;
  const typicalViews = primaryEnrich.medianViews || primary.avg_views_raw || 0;

  const nba = genNextBestAction(primary, all);

  // 1. Cinema Editorial Hero Banner
  const heroHtml = `
    <section class="cinema-hero">
      <img class="cinema-hero-bg" src="static/img/hero-cinema-backdrop.jpg" alt="" />
      <div class="cinema-hero-content">
        <div class="cinema-kicker">
          <span class="live-dot"></span>
          <span>Studio Command Center · Updated ${ago(lastRefreshedTs)}</span>
        </div>
        <div class="cinema-avatar-wrap">
          ${primary.logo_url
            ? `<img class="cinema-avatar" src="${esc(proxyImg(primary.logo_url))}" alt="${esc(primary.name)}">`
            : `<div class="cinema-avatar" style="display:flex;align-items:center;justify-content:center;font-weight:700">${(primary.name || '?')[0].toUpperCase()}</div>`}
          <div>
            <h1 class="cinema-title">${esc(primary.name)} <span class="serif-em">Studio</span></h1>
            <p class="cinema-sub">${primary.handle ? `${esc(primary.handle)} · ` : ''}Tracking ${all.length} channel${all.length === 1 ? '' : 's'} · Ranked #${subRank} by subscribers</p>
          </div>
        </div>
      </div>
      <div class="cinema-hero-actions">
        <button class="btn btn-gh btn-sm" onclick="refreshOne('${esc(primary.id)}').then(()=>renderDash())">
          <i data-lucide="refresh-cw" style="width:14px;height:14px"></i> Sync Channel
        </button>
        <button class="btn btn-acc btn-sm" onclick="openDeepDive('${esc(primary.id)}')">
          <i data-lucide="compass" style="width:14px;height:14px"></i> Inspect Channel
        </button>
      </div>
    </section>`;

  // 2. 4 Honest KPI Cards
  const kpiHtml = `
    <div class="dash-kpi-grid" style="margin-bottom:22px">
      <div class="kpi-card spot-card reveal-card" style="--i: 0">
        <div class="kpi-hdr">
          <span>Subscribers</span>
          <i data-lucide="users" style="width:14px;height:14px;color:var(--text-3)"></i>
        </div>
        <div class="kpi-val" id="kpiValSubs">${esc(primary.subscribers)}</div>
        <div class="kpi-foot"><span>Rank #${subRank} of ${all.length} tracked</span></div>
      </div>

      <div class="kpi-card spot-card reveal-card" style="--i: 1">
        <div class="kpi-hdr">
          <span>Typical Video Views</span>
          <i data-lucide="bar-chart-2" style="width:14px;height:14px;color:var(--accent)"></i>
        </div>
        <div class="kpi-val" id="kpiValTypical">${fmtN(typicalViews)}</div>
        <div class="kpi-foot"><span>Median of recent long-form uploads</span></div>
      </div>

      <div class="kpi-card spot-card reveal-card" style="--i: 2">
        <div class="kpi-hdr">
          <span>Lifetime Views</span>
          <i data-lucide="eye" style="width:14px;height:14px;color:var(--text-3)"></i>
        </div>
        <div class="kpi-val" id="kpiValViews">${esc(primary.total_views)}</div>
        <div class="kpi-foot"><span>Across ${esc(primary.total_videos || 'all')} published videos</span></div>
      </div>

      <div class="kpi-card spot-card reveal-card" style="--i: 3">
        <div class="kpi-hdr">
          <span>Upload Rhythm</span>
          <i data-lucide="calendar" style="width:14px;height:14px;color:var(--amber)"></i>
        </div>
        <div class="kpi-val">${daysSince === 0 ? 'Today' : `${daysSince}d ago`}</div>
        <div class="kpi-foot"><span>${vids30d} ${vids30d === 1 ? 'upload' : 'uploads'} in last 30 days</span></div>
      </div>
    </div>`;

  // 3. Main Asymmetric Row (65% Chart / 35% Smart Next Move)
  const mainRowHtml = `
    <div class="studio-grid-main">
      <div class="dash-chart-card spot-card reveal-card" style="--i: 2">
        <div class="dash-chart-hdr">
          <div>
            <div class="dash-chart-title" data-tip="recent_upload_chart" style="cursor:help">
              <i data-lucide="trending-up" style="width:16px;height:16px;color:var(--accent)"></i>
              <span>Recent Upload Performance</span>
            </div>
            <div style="font-size:11.5px;color:var(--text-3);margin-top:2px">Click any point or bar to preview thumbnails and stats inline</div>
          </div>
          <div class="race-seg">
            <button type="button" class="race-seg-btn ${currentChartMetric === 'views' ? 'on' : ''}" onclick="toggleDashChartMetric('views')">Views</button>
            <button type="button" class="race-seg-btn ${currentChartMetric === 'cadence' ? 'on' : ''}" onclick="toggleDashChartMetric('cadence')">Uploads / Month</button>
          </div>
        </div>
        <div class="chart-canvas-wrap">
          <canvas id="dashGrowthCanvas"></canvas>
        </div>
        <div id="dashChartPreview" class="chart-spotlight" style="display:none"></div>
      </div>

      <div class="next-step-card spot-card reveal-card" style="--i: 3;padding:22px;display:flex;flex-direction:column;justify-content:space-between;gap:16px">
        <div>
          <div style="display:flex;align-items:center;gap:8px;margin-bottom:12px">
            <span style="padding:3px 9px;border-radius:999px;background:var(--accent-soft);color:#fda4af;border:1px solid rgba(255,59,48,0.3);font-size:11px;font-weight:600">${esc(nba.kicker)}</span>
          </div>
          <h3 style="font-size:18px;font-weight:700;color:var(--text-1);line-height:1.28;margin-bottom:8px;letter-spacing:-0.02em">${esc(nba.title)}</h3>
          <p style="font-size:13px;color:var(--text-2);line-height:1.55;margin-bottom:12px">${esc(nba.sub)}</p>
          ${nba.examples?.length ? `
            <div style="display:flex;flex-direction:column;gap:6px">
              ${nba.examples.map(ex => {
                const vid = ex.id || ex.video_id || '';
                const url = ex.url || `https://www.youtube.com/watch?v=${vid}`;
                return `<a class="idea-ex-link" href="${esc(url)}" target="_blank" rel="noopener">
                  <div class="idea-ex-thumb"><img src="${esc(ytThumb(ex))}" alt="" onerror="ytThumbError(this, '${esc(vid)}')"></div>
                  <div style="min-width:0;flex:1">
                    <div style="font-size:11.5px;font-weight:500;color:var(--text-1);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(ex.title)}</div>
                    <div style="font-size:10.5px;color:var(--text-3)">${fmtN(ex.view_count ?? ex.views_raw)} views</div>
                  </div>
                </a>`;
              }).join('')}
            </div>` : ''}
        </div>
        <div style="display:flex;flex-direction:column;gap:8px">
          <button type="button" class="btn btn-acc" style="width:100%" onclick="${nba.actionFn}">
            <span>${esc(nba.actionText)}</span>
            <i data-lucide="arrow-right" style="width:14px;height:14px"></i>
          </button>
          <button type="button" class="btn btn-gh btn-sm" style="width:100%" onclick="openChannelCoachModal()">
            <i data-lucide="bot" style="width:14px;height:14px;color:var(--accent)"></i>
            <span>Ask AI Coach: What Should I Upload Next?</span>
          </button>
        </div>
      </div>
    </div>`;

  // 4. Scroll-Revealed Niche Breakouts Section
  const breakoutsHtml = `
    <div class="section-head">
      <div>
        <h2 class="section-title scroll-text">Breaking Out Across <span class="serif-em">Your Niche</span></h2>
        <p class="section-sub scroll-fill-text">Recent competitor videos outperforming their usual channel baseline — click to watch or draft a fresh angle.</p>
      </div>
      <button class="btn btn-gh btn-sm" onclick="sp('radar')">Explore All Ideas →</button>
    </div>
    <div id="dashBreakoutsGrid">${_renderNicheBreakoutsHtml(primary)}</div>`;

  // 5. Scroll-Revealed Recent Uploads Grid
  const activityHtml = `
    <div class="section-head" id="dashRecentUploadsHead">
      <div>
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
          <h2 class="section-title scroll-text">Your Recent <span class="serif-em">Uploads</span></h2>
          <span id="dashRecentFilterBadge"></span>
        </div>
        <p class="section-sub scroll-fill-text">Every latest release benchmarked against your own median performance.</p>
      </div>
      <button class="btn btn-gh btn-sm" onclick="openDeepDive('${esc(primary.id)}', 'videos')">
        All Videos <i data-lucide="arrow-right" style="width:13px;height:13px"></i>
      </button>
    </div>
    <div id="dashRecentUploads" class="vid-card-grid">
      <div class="skel" style="height:230px;border-radius:14px"></div>
      <div class="skel" style="height:230px;border-radius:14px"></div>
      <div class="skel" style="height:230px;border-radius:14px"></div>
    </div>`;

  el.innerHTML = heroHtml + kpiHtml + mainRowHtml + breakoutsHtml + activityHtml;

  if (window.lucide) window.lucide.createIcons();

  if (typeof animateValue === 'function') {
    const subsEl = document.getElementById('kpiValSubs');
    const typEl = document.getElementById('kpiValTypical');
    const viewsEl = document.getElementById('kpiValViews');
    if (subsEl && primary.subscribers_raw) animateValue(subsEl, 0, primary.subscribers_raw, 650, v => fmtN(v));
    if (typEl && typicalViews) animateValue(typEl, 0, typicalViews, 650, v => fmtN(v));
    if (viewsEl && primary.total_views_raw) animateValue(viewsEl, 0, primary.total_views_raw, 650, v => fmtN(v));
  }

  renderOverviewGrowthChart(primaryEnrich, primary);
  loadDashboardRecentUploads(primary.id);

  if (window.Reveal && typeof window.Reveal.init === 'function') {
    window.Reveal.init();
  }
}

let _dashSelectedIdx = null;
let _dashMonthFilterKey = null;
let _dashChartState = { sampleVids: [], monthBuckets: [], typical: 0, primaryId: null };

function toggleDashChartMetric(metric) {
  currentChartMetric = metric;
  _dashSelectedIdx = null;
  _dashMonthFilterKey = null;
  const primary = all.find(c => c.is_primary) || all[0];
  if (!primary) return;
  const primaryEnrich = _enrichCache[primary.id] || {};

  document.querySelectorAll('.dash-chart-hdr .race-seg-btn').forEach((btn, idx) => {
    btn.classList.toggle('on', (idx === 0 && metric === 'views') || (idx === 1 && metric === 'cadence'));
  });

  clearDashChartSelection();
  renderOverviewGrowthChart(primaryEnrich, primary, false);
}

function clearDashChartSelection() {
  _dashSelectedIdx = null;
  _dashMonthFilterKey = null;
  const preview = document.getElementById('dashChartPreview');
  if (preview) {
    preview.style.display = 'none';
    preview.innerHTML = '';
  }
  const badge = document.getElementById('dashRecentFilterBadge');
  if (badge) badge.innerHTML = '';
  const primary = all.find(c => c.is_primary) || all[0];
  if (primary) {
    loadDashboardRecentUploads(primary.id);
    if (dashChartInstance) {
      if (currentChartMetric === 'views') {
        dashChartInstance.data.datasets[0].pointRadius = _dashChartState.sampleVids.map(() => 4);
      } else {
        dashChartInstance.data.datasets[0].backgroundColor = _dashChartState.monthBuckets.map(() => 'rgba(255, 59, 48, 0.72)');
      }
      dashChartInstance.update('none');
    }
  }
}

function selectDashChartPoint(idx) {
  const { sampleVids, monthBuckets, typical } = _dashChartState;
  const preview = document.getElementById('dashChartPreview');
  if (!preview) return;

  if (currentChartMetric === 'views') {
    const v = sampleVids[idx];
    if (!v) return;
    if (_dashSelectedIdx === idx) {
      clearDashChartSelection();
      return;
    }
    _dashSelectedIdx = idx;
    if (dashChartInstance) {
      dashChartInstance.data.datasets[0].pointRadius = sampleVids.map((_, i) => i === idx ? 8 : 4);
      dashChartInstance.update('none');
    }
    const vc = parseInt(v.view_count ?? v.views_raw ?? 0) || 0;
    const vid = v.id || v.video_id || '';
    const url = v.url || `https://www.youtube.com/watch?v=${vid}`;
    const eng = calcEngagementRate(v.like_count, v.comment_count, vc);
    const ratio = typical > 0 ? (vc / typical) : 1;
    const ratioText = `${ratio.toFixed(1)}× your typical (${ratio >= 1 ? '+' : ''}${Math.round((ratio - 1) * 100)}%)`;
    const firstTopic = (typeof topicTokens === 'function' ? topicTokens(v.title || '')[0] : '') || v.title || '';

    preview.style.display = 'block';
    preview.innerHTML = `
      <div class="chart-spotlight-inner">
        <a class="vid-thumb-box chart-spot-thumb" href="${esc(url)}" target="_blank" rel="noopener">
          <img src="${esc(ytThumb(v))}" data-vid="${esc(vid)}" alt="" onerror="ytThumbError(this, '${esc(vid)}')">
          <div class="vid-thumb-fallback"><i data-lucide="film"></i></div>
          ${v.duration ? `<span class="vid-dur-pill">${esc(v.duration)}</span>` : ''}
        </a>
        <div style="min-width:0;flex:1;display:flex;flex-direction:column;gap:8px">
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px">
            <div style="font-size:14.5px;font-weight:700;color:var(--text-1);line-height:1.35">${esc(v.title)}</div>
            <button type="button" class="icon-btn" style="width:28px;height:28px;flex-shrink:0" aria-label="Close preview" onclick="clearDashChartSelection()">
              <i data-lucide="x" style="width:13px;height:13px"></i>
            </button>
          </div>
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:12px;color:var(--text-2)">
            <span class="mono" style="color:var(--text-1);font-weight:700">${fmtN(vc)} views</span>
            <span>· ${ago(v.published_at || v.date)}</span>
            <span class="idea-badge ${ratio >= 1.25 ? 'gem' : ratio <= 0.7 ? 'rising' : 'proven'}" style="font-size:11px;padding:2px 8px">${ratioText}</span>
            ${eng !== null ? `<span class="mono" style="color:var(--pos)">${eng}% eng</span>` : ''}
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:2px">
            <button type="button" class="btn btn-acc btn-sm" onclick="openBlueprintWithTopic('${esc(firstTopic)}', '${esc(v.title)}')">
              <i data-lucide="file-text" style="width:12px;height:12px"></i> Build Follow-Up Blueprint
            </button>
            <button type="button" class="btn btn-gh btn-sm" onclick="openTitleLabWithTopic('${esc(firstTopic)}')">
              Sculpt Title
            </button>
            <a class="btn btn-gh btn-sm" href="${esc(url)}" target="_blank" rel="noopener">
              Watch on YouTube <i data-lucide="external-link" style="width:12px;height:12px"></i>
            </a>
          </div>
        </div>
      </div>`;
  } else {
    const b = monthBuckets[idx];
    if (!b) return;
    if (_dashMonthFilterKey === b.key) {
      clearDashChartSelection();
      return;
    }
    _dashMonthFilterKey = b.key;
    _dashSelectedIdx = idx;
    if (dashChartInstance) {
      dashChartInstance.data.datasets[0].backgroundColor = monthBuckets.map((_, i) => i === idx ? '#ff3b30' : 'rgba(255, 59, 48, 0.25)');
      dashChartInstance.update('none');
    }

    preview.style.display = 'block';
    preview.innerHTML = `
      <div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px;flex-wrap:wrap">
          <div style="font-size:13px;font-weight:700;color:var(--text-1)">
            ${esc(b.label)} · <span style="color:var(--accent)">${b.videos.length} upload${b.videos.length === 1 ? '' : 's'}</span>
          </div>
          <button type="button" class="btn btn-gh btn-sm" onclick="clearDashChartSelection()">Show All Months ×</button>
        </div>
        ${b.videos.length ? `
          <div class="chart-month-strip">
            ${b.videos.map(v => {
              const vid = v.id || v.video_id || '';
              const vc = parseInt(v.view_count ?? v.views_raw ?? 0) || 0;
              const url = v.url || `https://www.youtube.com/watch?v=${vid}`;
              return `
                <a class="idea-ex-link" href="${esc(url)}" target="_blank" rel="noopener">
                  <div class="idea-ex-thumb"><img src="${esc(ytThumb(v))}" alt="" onerror="ytThumbError(this, '${esc(vid)}')"></div>
                  <div style="min-width:0;flex:1">
                    <div style="font-size:12px;font-weight:600;color:var(--text-1);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(v.title)}</div>
                    <div class="mono" style="font-size:10.5px;color:var(--text-3)">${fmtN(vc)} views · ${ago(v.published_at || v.date)}</div>
                  </div>
                </a>`;
            }).join('')}
          </div>` : `<div style="font-size:12px;color:var(--text-3)">No uploads recorded in ${esc(b.label)}.</div>`}
      </div>`;

    const primary = all.find(c => c.is_primary) || all[0];
    if (primary) {
      renderRecentUploadsSubset(b.videos, primary.id, b.label);
    }
  }
  if (window.lucide) window.lucide.createIcons();
}

function renderOverviewGrowthChart(enrichData, primary, animate = true) {
  const canvas = document.getElementById('dashGrowthCanvas');
  if (!canvas || typeof Chart === 'undefined') return;

  if (dashChartInstance) {
    dashChartInstance.destroy();
    dashChartInstance = null;
  }

  const ctx = canvas.getContext('2d');
  const fullList = (window._fullVidsCache && primary?.id && window._fullVidsCache[primary.id]?.length)
    ? window._fullVidsCache[primary.id]
    : (enrichData.vids || []);
  const vids = fullList;
  const typical = enrichData.medianViews || primary?.avg_views_raw || 0;

  let labels = [];
  let dataPoints = [];
  let sampleVids = [];
  let monthBuckets = [];

  if (currentChartMetric === 'views') {
    sampleVids = [...vids].slice(0, 15).reverse();
    if (sampleVids.length > 0) {
      labels = sampleVids.map((v, i) => {
        const pubDate = v.published_at || v.date;
        if (pubDate) {
          const d = new Date(pubDate);
          if (!isNaN(d.getTime())) {
            return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
          }
        }
        return `Drop #${i + 1}`;
      });
      dataPoints = sampleVids.map(v => parseInt(v.view_count ?? v.views_raw ?? 0) || 0);
    } else {
      labels = ['No uploads yet'];
      dataPoints = [0];
    }
  } else {
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleString('en-US', { month: 'short', year: 'numeric' });
      const matching = vids.filter(v => (v.published_at || v.date || '').startsWith(key));
      labels.push(d.toLocaleString('en-US', { month: 'short' }));
      dataPoints.push(matching.length);
      monthBuckets.push({ key, label, videos: matching });
    }
  }

  _dashChartState = { sampleVids, monthBuckets, typical, primaryId: primary?.id };

  const gradient = ctx.createLinearGradient(0, 0, 0, 220);
  gradient.addColorStop(0, 'rgba(255, 59, 48, 0.24)');
  gradient.addColorStop(1, 'rgba(255, 59, 48, 0.00)');

  dashChartInstance = new Chart(ctx, {
    type: currentChartMetric === 'views' ? 'line' : 'bar',
    data: {
      labels,
      datasets: [{
        label: currentChartMetric === 'views' ? 'Views' : 'Uploads',
        data: dataPoints,
        borderColor: '#ff3b30',
        borderWidth: currentChartMetric === 'views' ? 2.25 : 0,
        borderRadius: currentChartMetric === 'cadence' ? 6 : 0,
        backgroundColor: currentChartMetric === 'views' ? gradient : monthBuckets.map(() => 'rgba(255, 59, 48, 0.72)'),
        hoverBackgroundColor: currentChartMetric === 'cadence' ? '#ff3b30' : undefined,
        fill: currentChartMetric === 'views',
        tension: 0.36,
        pointBackgroundColor: '#ff3b30',
        pointBorderColor: '#111114',
        pointBorderWidth: 2,
        pointRadius: currentChartMetric === 'views' ? sampleVids.map((_, i) => i === _dashSelectedIdx ? 8 : 4) : 0,
        pointHoverRadius: 7
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: animate ? {
        duration: 500,
        easing: 'easeOutQuart'
      } : false,
      onClick: (event, elements) => {
        if (elements && elements.length > 0) {
          selectDashChartPoint(elements[0].index);
        }
      },
      onHover: (event, elements) => {
        const target = event.native ? event.native.target : canvas;
        if (target) {
          target.style.cursor = (elements && elements.length > 0) ? 'pointer' : 'default';
        }
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#111116',
          borderColor: 'rgba(255,255,255,0.14)',
          borderWidth: 1,
          titleColor: '#f4f4f6',
          bodyColor: '#a1a1aa',
          titleFont: { family: 'Plus Jakarta Sans', size: 12.5, weight: '600' },
          bodyFont: { family: 'Plus Jakarta Sans', size: 11.5 },
          padding: 10,
          displayColors: false,
          callbacks: {
            title: (items) => {
              if (!items.length) return '';
              const idx = items[0].dataIndex;
              if (currentChartMetric === 'views') {
                const v = sampleVids[idx];
                return v ? (v.title || `Upload #${idx + 1}`) : items[0].label;
              }
              return monthBuckets[idx]?.label || items[0].label;
            },
            label: (context) => {
              const label = context.dataset.label || 'Value';
              return `${label}: ${fmtN(context.parsed.y)}`;
            },
            afterLabel: (context) => {
              if (currentChartMetric === 'views') {
                const v = sampleVids[context.dataIndex];
                if (!v) return '';
                const pubDate = v.published_at || v.date;
                const timeStr = pubDate ? ago(pubDate) : '';
                return `${timeStr ? `${timeStr} · ` : ''}Click point to preview thumbnail & stats`;
              }
              return 'Click bar to show only that month\'s videos';
            }
          }
        }
      },
      scales: {
        x: {
          grid: { color: 'rgba(255, 255, 255, 0.05)', drawBorder: false },
          ticks: { color: '#71717a', font: { family: 'Plus Jakarta Sans', size: 11 }, maxRotation: 0 }
        },
        y: {
          beginAtZero: true,
          grid: { color: 'rgba(255, 255, 255, 0.05)', drawBorder: false },
          ticks: {
            color: '#71717a',
            font: { family: 'JetBrains Mono', size: 11 },
            callback: (val) => fmtN(val)
          }
        }
      }
    }
  });
}

async function loadDashboardCompetitorDrops(primaryId) {
  const el = document.getElementById('dashCompetitorDrops');
  if (!el) return;

  const competitors = all.filter(c => c.id !== primaryId);
  if (!competitors.length) {
    el.innerHTML = '<div style="color:var(--t3);font-size:12px;padding:24px 0;text-align:center">No competitor channels added yet.</div>';
    return;
  }

  const drops = [];
  competitors.forEach(ch => {
    const en = _enrichCache[ch.id];
    if (en && en.vids && en.vids.length > 0) {
      const latest = en.vids[0];
      drops.push({
        ch,
        vid: latest,
        published: new Date(latest.published_at || latest.date || 0).getTime()
      });
    }
  });

  drops.sort((a, b) => b.published - a.published);

  if (!drops.length) {
    el.innerHTML = '<div style="color:var(--t3);font-size:12px;padding:24px 0;text-align:center">Loading competitor telemetry…</div>';
    return;
  }

  el.innerHTML = drops.slice(0, 5).map(item => {
    const v = item.vid;
    const ch = item.ch;
    const vc = parseInt(v.view_count ?? v.views_raw ?? 0);
    const pub = item.published;
    const days = Math.max(0.1, (Date.now() - pub) / 864e5);
    const vpd = Math.round(vc / days);

    return `
      <div class="video-forensic-card">
        <a href="${esc(v.url || `https://www.youtube.com/watch?v=${v.id || v.video_id}`)}" target="_blank" rel="noopener" style="flex-shrink:0">
          <img class="video-card-thumb" src="${esc(proxyImg(v.thumb || v.thumbnail_url || ''))}" alt="" onerror="this.style.opacity='.3'">
        </a>
        <div class="video-card-body">
          <a class="video-card-title" href="${esc(v.url || `https://www.youtube.com/watch?v=${v.id || v.video_id}`)}" target="_blank" rel="noopener" title="${esc(v.title)}">
            ${esc(v.title)}
          </a>
          <div class="video-card-meta">
            <span style="display:flex;align-items:center;gap:4px;color:var(--t2);cursor:pointer" onclick="openDeepDive('${esc(ch.id)}')">
              ${ch.logo_url ? `<img src="${esc(proxyImg(ch.logo_url))}" style="width:14px;height:14px;border-radius:50%;object-fit:cover">` : ''}
              <strong>${esc(ch.name)}</strong>
            </span>
            <span>•</span>
            <span>${fmtN(vc)} views</span>
            <span>•</span>
            <span class="badge bdg-dim" style="font-size:9.5px">+${fmtN(vpd)}/day</span>
            <span>•</span>
            <span>${ago(v.published_at || v.date)}</span>
          </div>
        </div>
        <button class="icon-btn" onclick="openDeepDive('${esc(ch.id)}')" title="Inspect Channel" style="flex-shrink:0;width:26px;height:26px">
          <i data-lucide="scan-eye" style="width:13px;height:13px"></i>
        </button>
      </div>`;
  }).join('');

  if (window.lucide) window.lucide.createIcons();
}

/* ── 04c. Velocity Acceleration Radar Implementation (P5) ─────────────────── */
function renderAccelerationRadar() {
  return `
    <div id="sec-accel" class="card rev" style="margin-top:var(--s5);padding:24px;background:var(--bg-2);border:1px solid var(--line-1);border-radius:var(--r-l)">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;flex-wrap:wrap;gap:10px">
        <div style="display:flex;align-items:center;gap:10px">
          <span class="ic-tile cyan"><span class="msi" style="font-size:18px">rocket_launch</span></span>
          <div>
            <div style="font-family:var(--f-disp);font-size:15px;font-weight:700;color:var(--t1);display:flex;align-items:center;gap:6px">
              <span>Velocity Acceleration Radar</span>
              <span class="badge bdg-gr" style="font-size:10px">Virality Surge</span>
            </div>
            <div style="font-size:11px;color:var(--t3)">Surfaces competitor drops whose daily view accrual rate is actively accelerating.</div>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:8px">
          <button class="btn btn-gh btn-sm" onclick="snapshotDailyVelocityNow()">
            <span class="msi">camera</span> Snapshot Velocity
          </button>
          <span class="card-prov" data-tip="Near-zero quota daily velocity delta" onclick="loadAccelerationTrending()">live acceleration</span>
        </div>
      </div>
      <div id="accelRadarList" style="min-height:120px">
        <div style="display:flex;flex-direction:column;gap:10px;padding:8px 0">
          <div class="skel-row" style="border-radius:var(--r-m);background:var(--bg-3)">
            <div class="skel skel-avatar sm"></div>
            <div style="flex:1;display:flex;flex-direction:column;gap:6px">
              <div class="skel skel-text" style="width:45%"></div>
              <div class="skel skel-text sm" style="width:25%"></div>
            </div>
            <div class="skel skel-badge"></div>
          </div>
          <div class="skel-row" style="border-radius:var(--r-m);background:var(--bg-3)">
            <div class="skel skel-avatar sm"></div>
            <div style="flex:1;display:flex;flex-direction:column;gap:6px">
              <div class="skel skel-text" style="width:50%"></div>
              <div class="skel skel-text sm" style="width:30%"></div>
            </div>
            <div class="skel skel-badge"></div>
          </div>
        </div>
      </div>
    </div>`;
}

async function snapshotDailyVelocityNow() {
  toast('Recording daily velocity snapshot…');
  try {
    const res = await triggerVelocitySnapshot();
    if (res) {
      toast(`Snapshot recorded for ${res.processed_videos || 'active'} videos!`, 's');
      loadAccelerationTrending();
    } else {
      toast('Velocity snapshot completed', 's');
    }
  } catch (err) {
    toast('Snapshot error', 'e');
  }
}

async function loadAccelerationTrending() {
  const container = document.getElementById('accelRadarList');
  if (!container) return;

  try {
    let trending = await fetchTrendingVelocity();
    
    // Fallback: if backend table is empty or still backfilling, compute in-memory acceleration from enriched videos
    if (!trending || !trending.length) {
      const allVids = [];
      all.forEach(ch => {
        const en = _enrichCache[ch.id];
        if (en && en.vids) {
          en.vids.forEach(v => {
            if (!isYouTubeShort(v)) {
              allVids.push({ ...v, ch_name: ch.name, ch_logo: ch.logo_url, ch_id: ch.id });
            }
          });
        }
      });

      trending = allVids.map(v => {
        const vc = parseInt(v.view_count ?? v.views_raw ?? 0);
        const pub = new Date(v.published_at || v.date || 0).getTime();
        const days = Math.max(1, (Date.now() - pub) / 864e5);
        const vpd = vc / days;
        const approxAccel = days <= 14 ? Math.round(vpd * (1.5 - days * 0.05)) : Math.round(vpd * 0.1);
        return {
          video_id: v.id || v.video_id,
          title: v.title,
          url: v.url || `https://www.youtube.com/watch?v=${v.id || v.video_id}`,
          thumbnail_url: v.thumb || v.thumbnail_url,
          views: vc,
          velocity_vpd: Math.round(vpd),
          acceleration: approxAccel,
          channel_name: v.ch_name,
          channel_logo: v.ch_logo,
          channel_id: v.ch_id,
          published_at: v.published_at || v.date
        };
      }).filter(v => v.acceleration > 50).sort((a, b) => b.acceleration - a.acceleration).slice(0, 6);
    }

    if (!trending.length) {
      container.innerHTML = `
        <div style="padding:24px 0;text-align:center;color:var(--t3);font-size:12px;border:1px dashed var(--line-1);border-radius:var(--r-s)">
          No videos with positive acceleration detected in the active window. Refresh channels to accumulate velocity logs.
        </div>`;
      return;
    }

    container.innerHTML = `
      <div style="display:grid;grid-template-columns:repeat(auto-fill, minmax(320px, 1fr));gap:12px">
        ${trending.map(item => `
          <div class="card" style="padding:12px;background:var(--bg-3);border:1px solid var(--line-1);border-radius:var(--r-s);display:flex;gap:12px;align-items:flex-start">
            <div style="position:relative;flex-shrink:0">
              <img src="${esc(proxyImg(item.thumbnail_url || ''))}" style="width:96px;height:54px;object-fit:cover;border-radius:var(--r-s);background:var(--bg-1)" onerror="this.style.opacity='.3'" />
              <span class="badge bdg-gr" style="position:absolute;bottom:3px;right:3px;font-size:8.5px;padding:1px 4px;font-weight:700">
                🚀 +${fmtN(item.acceleration)}/d²
              </span>
            </div>
            <div style="min-width:0;flex:1;display:flex;flex-direction:column;justify-content:space-between;height:100%">
              <div>
                <a href="${esc(item.url)}" target="_blank" rel="noopener" style="font-size:12px;font-weight:700;color:var(--t1);line-height:1.35;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;text-decoration:none" title="${esc(item.title)}">
                  ${esc(item.title)}
                </a>
                <div style="font-size:10px;color:var(--t3);margin-top:4px;display:flex;align-items:center;gap:4px">
                  ${item.channel_logo ? `<img src="${esc(proxyImg(item.channel_logo))}" style="width:14px;height:14px;border-radius:50%;object-fit:cover">` : ''}
                  <span>${esc(item.channel_name || '')}</span>
                  <span>•</span>
                  <span>${ago(item.published_at)}</span>
                </div>
              </div>
              <div style="display:flex;align-items:center;justify-content:space-between;margin-top:8px;padding-top:6px;border-top:1px solid var(--line-1)">
                <div style="font-size:10px;color:var(--t2)">
                  <strong>${fmtN(item.views)}</strong> views <span style="color:var(--acc)">(~${fmtN(item.velocity_vpd)}/day)</span>
                </div>
                <div style="display:flex;gap:4px">
                  <button class="icon-btn" style="width:22px;height:22px" onclick="openDeepDive('${esc(item.channel_id || '')}')" title="Analyze Channel in Deep Dive">
                    <span class="msi" style="font-size:12px">analytics</span>
                  </button>
                  <a class="icon-btn" style="width:22px;height:22px;display:flex;align-items:center;justify-content:center" href="${esc(item.url)}" target="_blank" rel="noopener" title="Watch on YouTube">
                    <span class="msi" style="font-size:12px">open_in_new</span>
                  </a>
                </div>
              </div>
            </div>
          </div>`).join('')}
      </div>`;
  } catch (err) {
    container.innerHTML = '<div style="color:var(--t3);font-size:11.5px;padding:16px 0">Could not calculate velocity acceleration.</div>';
  }
}

function setYvfMetric(metric) {
  yvfMetric = metric;
  const primary = all.find(c => c.is_primary) || all[0];
  const ladderEl = document.getElementById('ladderList');
  const chartBox = document.getElementById('yvfChartWrap');

  if (ladderEl) {
    flip(ladderEl, () => {
      ladderEl.innerHTML = renderLadderRows(primary, all, yvfMetric);
    });
  }
  if (chartBox) {
    drawYvfBarsSvg(chartBox, primary, all, yvfMetric, chartBox.clientWidth, chartBox.clientHeight);
  }

  document.querySelectorAll('.yvf-chips .chip-btn').forEach(btn => {
    btn.classList.toggle('on', btn.textContent.toLowerCase().includes(metric === 'subscribers_raw' ? 'sub' : metric === 'avg_views_raw' ? 'avg' : 'tot'));
  });
  serializeStateToHash();
}

function renderLadderRows(primary, allChannels, metricKey) {
  const sorted = [...allChannels].sort((a, b) => (b[metricKey] || 0) - (a[metricKey] || 0));
  const maxVal = Math.max(...sorted.map(c => c[metricKey] || 0), 1);

  return sorted.slice(0, 6).map((ch, i) => {
    const isMe = ch.id === primary.id;
    const col = colorOf(ch);
    const pct = Math.max(4, Math.round(((ch[metricKey] || 0) / maxVal) * 100));
    return `
      <div class="ladder-row ${isMe ? 'me' : ''}" onclick="openDeepDive('${esc(ch.id)}')">
        <div class="ladder-row-bar" style="width:${pct}%;background:${col}"></div>
        <div class="ladder-left">
          <span style="font-family:var(--f-mono);font-size:10px;color:var(--t3);display:flex;align-items:center;gap:3px;flex-shrink:0">#${i + 1} ${renderRankDeltaChip(ch.id)}</span>
          <span style="width:7px;height:7px;border-radius:50%;background:${col};flex-shrink:0"></span>
          <span class="ladder-name">${esc(ch.name)} ${isMe ? '◀ YOU' : ''}</span>
        </div>
        <span class="ladder-val">${fmtN(ch[metricKey] || 0)}</span>
      </div>`;
  }).join('');
}

function drawYvfBarsSvg(box, primary, allChannels, metricKey, width, height) {
  const sorted = [...allChannels].sort((a, b) => (b[metricKey] || 0) - (a[metricKey] || 0));
  const top3 = sorted.filter(c => c.id !== primary.id).slice(0, 3);
  const compareSetBars = [primary, ...top3];

  const maxVal = Math.max(...compareSetBars.map(c => c[metricKey] || 0), 1);
  const medVal = sorted[Math.floor(sorted.length / 2)]?.[metricKey] || 0;

  const W = Math.max(width || 400, 280);
  const H = Math.max(height || 200, 160);
  const padB = 36, padT = 20, plotH = H - padB - padT;

  const nBars = compareSetBars.length;
  const barW = Math.min(42, Math.max(24, Math.floor((W - 80) / nBars) - 20));
  const gap = Math.floor((W - 50 - nBars * barW) / (nBars + 1));

  const medY = H - padB - Math.round((medVal / maxVal) * plotH);

  let gridlines = '';
  [0, Math.round(maxVal / 2), maxVal].forEach(t => {
    const y = H - padB - Math.round((t / maxVal) * plotH);
    gridlines += `
      <line x1="36" y1="${y}" x2="${W - 16}" y2="${y}" stroke="var(--line-1)" stroke-width="1" stroke-dasharray="3 3"/>
      <text x="32" y="${y + 3}" text-anchor="end" fill="var(--t3)" font-size="8.5" font-family="JetBrains Mono">${fmtN(t)}</text>`;
  });

  const barsSvg = compareSetBars.map((ch, i) => {
    const val = ch[metricKey] || 0;
    const h = Math.max(6, Math.round((val / maxVal) * plotH));
    const x = 40 + gap + i * (barW + gap);
    const y = H - padB - h;
    const isMe = ch.id === primary.id;
    const col = colorOf(ch);
    const gradId = 'yvfBarGrad_' + Math.abs(hash(ch.id));

    return `
      <g class="bars" data-tip="<strong>${esc(ch.name)}</strong>: ${fmtN(val)}">
        <defs>
          <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${col}" stop-opacity="${isMe ? '1' : '0.85'}"/>
            <stop offset="100%" stop-color="${col}" stop-opacity="0.35"/>
          </linearGradient>
        </defs>
        <rect x="${x}" y="${y}" width="${barW}" height="${h}" rx="4" fill="url(#${gradId})"
              style="cursor:pointer;filter:${isMe ? 'drop-shadow(0 0 6px rgba(245,197,66,0.3))' : 'none'}"/>
        <text x="${x + barW / 2}" y="${y - 5}" text-anchor="middle" font-size="9.5" font-weight="700" font-family="JetBrains Mono" fill="${col}">
          ${fmtN(val)}
        </text>
        <text x="${x + barW / 2}" y="${H - 14}" text-anchor="middle" font-size="10" fill="var(--t2)" font-family="DM Sans">
          ${esc(ch.name.length > 8 ? ch.name.slice(0, 8) + '…' : ch.name)}
        </text>
      </g>`;
  }).join('');

  box.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" style="overflow:visible">
      ${gridlines}
      <line x1="36" y1="${medY}" x2="${W - 16}" y2="${medY}" stroke="var(--acc)" stroke-width="1.5" stroke-dasharray="3 3" opacity="0.6"/>
      <text x="${W - 18}" y="${medY - 4}" text-anchor="end" fill="var(--acc)" font-size="8.5" font-family="DM Sans" opacity="0.8">median: ${fmtN(medVal)}</text>
      ${barsSvg}
    </svg>`;

  box.querySelectorAll('.bars').forEach(g => {
    g.addEventListener('mouseenter', e => {
      const rect = e.target.getBoundingClientRect();
      showTip(g.dataset.tip, rect.left + rect.width / 2, rect.top);
    });
    g.addEventListener('mouseleave', hideTip);
  });
}

function setLeaderboardSort(field) {
  sort = field;
  const tbody = document.getElementById('lbTableBody');
  const cardsList = document.getElementById('lbCardsList');
  const primary = all.find(c => c.is_primary) || all[0];
  if (tbody) {
    flip(tbody, () => {
      tbody.innerHTML = renderLeaderboardRows(primary, all);
    });
  }
  if (cardsList) {
    cardsList.innerHTML = renderLeaderboardCards(primary, all);
  }
  document.querySelectorAll('.lb-mobile-sort .race-seg-btn').forEach(btn => {
    const txt = btn.textContent.toLowerCase();
    const active = (field === 'subscribers_raw' && txt === 'subs') ||
      (field === 'avg_views_raw' && txt.includes('avg')) ||
      (field === 'total_views_raw' && txt.includes('total')) ||
      (field === 'threat_score' && txt.includes('threat'));
    btn.classList.toggle('on', active);
  });
  serializeStateToHash();
}

function renderLeaderboardRows(primary, allChannels) {
  // Precompute threat scores for all channels
  const withThreat = allChannels.map(ch => {
    const threat = calcThreatScore(ch.id, primary?.id);
    return { ...ch, _threatScore: threat.score, _sharedTopics: threat.sharedTopics };
  });

  const sorted = [...withThreat].sort((a, b) => {
    if (sort === 'threat_score') return (b._threatScore || 0) - (a._threatScore || 0);
    return (b[sort] || 0) - (a[sort] || 0);
  });
  const maxVal = Math.max(...sorted.map(c => sort === 'threat_score' ? (c._threatScore || 0) : (c[sort] || 0)), 1);

  return sorted.map((ch, i) => {
    const isMe = ch.id === primary?.id;
    const curVal = sort === 'threat_score' ? (ch._threatScore || 0) : (ch[sort] || 0);
    const pct = Math.max(4, Math.round((curVal / maxVal) * 100));
    const col = colorOf(ch);
    const inCompare = compareSet.includes(ch.id) || isMe;
    const threatScore = ch._threatScore || 0;
    const threatColor = threatScore >= 50 ? 'var(--down)' : threatScore >= 25 ? 'var(--warn)' : 'var(--t3)';

    const rankDisplay = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `#${i + 1}`;
    return `
      <tr class="lb-row ${isMe ? 'me' : ''}" onclick="openDeepDive('${esc(ch.id)}', 'overview')">
        <td style="font-family:var(--f-mono);font-size:12px;font-weight:700;color:var(--t3);text-align:center;white-space:nowrap">
          <span style="font-size:${i < 3 ? '14px' : '11px'}">${rankDisplay}</span> ${renderRankDeltaChip(ch.id)}
        </td>
        <td>
          <div style="display:flex;align-items:center;gap:10px;min-width:0">
            ${ch.logo_url
        ? `<img src="${esc(proxyImg(ch.logo_url))}" style="width:28px;height:28px;border-radius:50%;object-fit:cover;border:1.5px solid ${col};flex-shrink:0" alt="">`
        : `<div style="width:28px;height:28px;border-radius:50%;background:var(--bg-3);border:1.5px solid ${col};display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;flex-shrink:0">${(ch.name || '?')[0]}</div>`}
            <div style="min-width:0">
              <div style="font-weight:600;font-size:13px;color:${isMe ? 'var(--me)' : 'var(--t1)'};white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(ch.name)} ${isMe ? '<span class="badge bdg-gd" style="font-size:9px;margin-left:4px">YOU</span>' : ''}</div>
              <div style="font-size:11px;color:var(--t3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(ch.handle || '')}</div>
            </div>
          </div>
        </td>
        <td class="lb-bar-cell">
          <div style="font-family:var(--f-mono);font-size:13px;font-weight:700;color:var(--t1)">${esc(ch.subscribers)}</div>
          <div class="lb-bar-bg">
            <div class="lb-bar-fill" style="width:${pct}%;background:${col}"></div>
          </div>
        </td>
        <td style="font-family:var(--f-mono);font-size:13px;color:var(--up);font-weight:700">${esc(ch.avg_views)}</td>
        <td style="font-family:var(--f-mono);font-size:13px;color:var(--t2)">${esc(ch.total_views)}</td>
        <td style="font-family:var(--f-mono);font-size:13px;color:var(--t3)">${esc(ch.total_videos)}</td>
        <td style="font-size:11.5px;color:var(--t3)">${ch.video?.date || '—'}</td>
        <td style="text-align:center;padding:6px 4px" onclick="event.stopPropagation()">
          ${isMe
        ? `<span class="badge bdg-gd">YOU</span>`
        : !_topicCache.topics.size
          ? `<span class="badge bdg-dim" title="Enrich channels to compute topic overlap">—</span>`
          : `<span class="badge" style="background:${threatScore >= 50 ? 'rgba(244,63,94,0.12)' : threatScore >= 25 ? 'rgba(245,158,11,0.12)' : 'var(--bg-3)'};color:${threatColor}" title="Shared topics: ${(ch._sharedTopics || []).join(', ') || 'none'}">${threatScore}% overlap</span>`}
        </td>
        <td style="text-align:center;overflow:visible;text-overflow:clip;padding:6px 0" onclick="event.stopPropagation()">
          <button class="icon-btn ${inCompare ? 'active' : ''}" style="display:inline-flex;margin:0 auto;width:28px;height:28px" onclick="toggleCompare('${esc(ch.id)}')" title="Toggle compare tray">
            <span class="msi" style="font-size:14px">${inCompare ? 'check' : 'add'}</span>
          </button>
        </td>
      </tr>`;
  }).join('');
}

function renderLeaderboardCards(primary, allChannels) {
  const withThreat = allChannels.map(ch => {
    const threat = calcThreatScore(ch.id, primary?.id);
    return { ...ch, _threatScore: threat.score, _sharedTopics: threat.sharedTopics };
  });

  const sorted = [...withThreat].sort((a, b) => {
    if (sort === 'threat_score') return (b._threatScore || 0) - (a._threatScore || 0);
    return (b[sort] || 0) - (a[sort] || 0);
  });
  const maxVal = Math.max(...sorted.map(c => sort === 'threat_score' ? (c._threatScore || 0) : (c[sort] || 0)), 1);

  return sorted.map((ch, i) => {
    const isMe = ch.id === primary?.id;
    const curVal = sort === 'threat_score' ? (ch._threatScore || 0) : (ch[sort] || 0);
    const pct = Math.max(4, Math.round((curVal / maxVal) * 100));
    const col = colorOf(ch);
    const inCompare = compareSet.includes(ch.id) || isMe;
    const threatScore = ch._threatScore || 0;
    const threatColor = threatScore >= 50 ? 'var(--down)' : threatScore >= 25 ? 'var(--warn)' : 'var(--t3)';

    return `
      <div class="lb-card ${isMe ? 'me' : ''}" onclick="openDeepDive('${esc(ch.id)}', 'overview')">
        <div class="lb-card-top">
          <div class="lb-card-ident">
            <span class="lb-card-rank">#${i + 1}</span>
            ${ch.logo_url
        ? `<img class="lb-card-av" src="${esc(proxyImg(ch.logo_url))}" style="border:1.5px solid ${col}" alt="">`
        : `<div class="lb-card-av-fb" style="border:1.5px solid ${col};color:${col}">${(ch.name || '?')[0]}</div>`}
            <div style="min-width:0">
              <div class="lb-card-name">${esc(ch.name)} ${isMe ? '<span class="badge bdg-gd" style="font-size:9px">YOU</span>' : ''}</div>
              <div class="lb-card-meta">${esc(ch.handle || '')} ${renderRankDeltaChip(ch.id)}</div>
            </div>
          </div>
          <div class="lb-card-acts" onclick="event.stopPropagation()">
            ${threatScore > 0 && !isMe ? `<span class="badge" style="background:${threatScore >= 50 ? 'rgba(255,107,107,0.12)' : 'rgba(245,197,66,0.12)'};color:${threatColor};font-size:9.5px">⚔️ ${threatScore}%</span>` : ''}
            <button class="icon-btn ${inCompare ? 'active' : ''}" style="width:28px;height:28px" onclick="toggleCompare('${esc(ch.id)}')" title="Toggle compare">
              <span class="msi" style="font-size:14px">${inCompare ? 'check' : 'add'}</span>
            </button>
          </div>
        </div>
        <div class="lb-card-bar">
          <div class="lb-card-bar-fill" style="width:${pct}%;background:${col}"></div>
        </div>
        <div class="lb-card-stats">
          <div class="lb-stat-item"><span class="lb-stat-lbl">Subs</span><span class="mono" style="color:var(--t1);font-weight:700">${esc(ch.subscribers)}</span></div>
          <div class="lb-stat-item"><span class="lb-stat-lbl">Avg</span><span class="mono" style="color:var(--up);font-weight:700">${esc(ch.avg_views)}</span></div>
          <div class="lb-stat-item"><span class="lb-stat-lbl">Total</span><span class="mono" style="color:var(--t2)">${esc(ch.total_views)}</span></div>
          <div class="lb-stat-item"><span class="lb-stat-lbl">Vids</span><span class="mono" style="color:var(--t3)">${esc(ch.total_videos)}</span></div>
        </div>
      </div>`;
  }).join('');
}

/* ══════════════════════════════════════════════════════════════════════════════
   LATEST DROPS RACE WINDOW
   ══════════════════════════════════════════════════════════════════════════════ */

function raceVelOf(v) {
  const vc = parseInt(v.view_count ?? v.views_raw ?? 0);
  const pub = v.published_at || v.date;
  if (!pub) return 0;
  const days = Math.max(1, (Date.now() - new Date(pub).getTime()) / 864e5);
  return vc / days;
}

function raceEngOf(v) {
  const vc = parseInt(v.view_count ?? v.views_raw ?? 0);
  if (!vc) return null;
  const lc = parseInt(v.like_count || v.likes || 0);
  const cc = parseInt(v.comment_count || v.comments || 0);
  if (!lc && !cc) return null;
  return parseFloat(((lc + cc) / vc * 100).toFixed(1));
}

function raceData() {
  const now = Date.now();
  const cut = now - raceState.range * 864e5;
  return all.map(ch => {
    const cached = _enrichCache[ch.id];
    const rawVids = cached?.vids || [];
    const vids = rawVids
      .filter(v => {
        const pub = v.published_at || v.date;
        if (!pub || +new Date(pub) < cut) return false;
        if (raceTopicFilter) {
          const toks = topicTokens(v.title || '');
          return toks.includes(raceTopicFilter);
        }
        return true;
      })
      .map(v => ({
        ...v,
        _vel: raceVelOf(v),
        _eng: raceEngOf(v),
        _pub: new Date(v.published_at || v.date).getTime()
      }))
      .sort((a, b) => b._pub - a._pub);
    return { ch, vids, hasCache: !!cached };
  });
}

const raceSorters = {
  vel: (a, b) => (b.vids[0]?._vel || 0) - (a.vids[0]?._vel || 0),
  views: (a, b) => (parseInt(b.vids[0]?.view_count ?? b.vids[0]?.views_raw ?? 0)) - (parseInt(a.vids[0]?.view_count ?? a.vids[0]?.views_raw ?? 0)),
  newest: (a, b) => (b.vids[0]?._pub || 0) - (a.vids[0]?._pub || 0)
};

function renderRaceWindow() {
  const el = document.getElementById('dashRaceWindow');
  if (!el) return;

  const rows = raceData();
  // Enrich channels missing cache
  rows.forEach(r => { if (!r.hasCache) enrich(r.ch.id).then(() => renderRaceWindow()); });

  const ranked = rows.filter(r => r.vids[0]).sort(raceSorters[raceState.sort] || raceSorters.vel);
  const muted = rows.filter(r => !r.vids[0]);
  const bestViews = ranked.length ? Math.max(...ranked.map(r => parseInt(r.vids[0].view_count ?? r.vids[0].views_raw ?? 0))) : 1;

  // Caption
  let caption = ranked.length
    ? `⚡ fastest right now: <strong>${esc(ranked[0].ch.name)}</strong> · ${fmtN(Math.round(ranked[0].vids[0]._vel))}/day${raceTopicFilter ? ` <span style="color:var(--acc)">· filtered: "${esc(raceTopicFilter)}"</span>` : ''}`
    : (raceTopicFilter ? `No channels published on "${esc(raceTopicFilter)}" in ${raceState.range}d window` : 'Waiting for enrichment data…');

  // Medal emojis
  const medals = ['🥇', '🥈', '🥉'];

  const rankedRowsHtml = ranked.map((r, i) => {
    const ch = r.ch;
    const v = r.vids[0];
    const col = colorOf(ch);
    const vc = parseInt(v.view_count ?? v.views_raw ?? 0);
    const vel = Math.round(v._vel);
    const eng = v._eng;
    const pct = bestViews > 0 ? Math.max(4, Math.round(vc / bestViews * 100)) : 4;
    const pub = v.published_at || v.date;
    const ageMs = Date.now() - new Date(pub).getTime();
    const isNew = ageMs < 48 * 3600000;
    const isMe = ch.is_primary;
    const isOpen = raceState.open.has(ch.id);
    const medal = i < 3 ? medals[i] : `<span style="font-size:11px">#${i + 1}</span>`;

    // Avatar
    const avatarHtml = ch.logo_url
      ? `<img class="rrow-avatar" src="${esc(proxyImg(ch.logo_url))}" style="border:1.5px solid ${col}" alt="">`
      : `<div class="rrow-avatar-fb" style="border:1.5px solid ${col};color:${col}">${(ch.name || '?')[0]}</div>`;

    // Thumb
    const thumbHtml = v.thumb
      ? `<img class="rrow-thumb" src="${esc(v.thumb)}" alt="">`
      : `<div class="rrow-thumb-fb"><span class="msi" style="color:var(--t3);font-size:18px">play_circle</span></div>`;

    // Expanded inset: vids #2-#5
    const insetVids = r.vids.slice(1, 5);
    const insetHtml = insetVids.length ? insetVids.map((iv, ii) => {
      const ivc = parseInt(iv.view_count ?? iv.views_raw ?? 0);
      const ivel = Math.round(iv._vel);
      return `
        <div class="race-inset-row vrow" style="--i:${ii}">
          <span style="font-family:var(--f-mono);font-size:10px;color:var(--t3)">#${ii + 2}</span>
          <img class="race-inset-thumb" src="${esc(iv.thumb || '')}" alt="">
          <span class="race-inset-title" title="${esc(iv.title)}">${esc(iv.title)}</span>
          <span class="race-inset-stat">${fmtN(ivc)} 👁</span>
          <span class="race-inset-stat" style="color:var(--acc)">${fmtN(ivel)}/d ⚡</span>
        </div>`;
    }).join('') + `
      <div class="race-inset-footer">
        <button class="btn btn-gh btn-sm" onclick="event.stopPropagation();openDeepDive('${esc(ch.id)}','videos')">Full catalog →</button>
      </div>` : `<div style="font-size:11px;color:var(--t3);padding:8px 0">No other drops in ${raceState.range}d window.</div>`;

    return `
      <div class="rrow ${isMe ? 'me' : ''} ${isOpen ? 'open' : ''}" id="rrow-${esc(ch.id)}"
           onclick="raceToggleRow('${esc(ch.id)}')">
        <div class="rrow-rank" style="display:flex;flex-direction:column;align-items:center;gap:2px">${medal} ${renderRankDeltaChip(ch.id)}</div>
        <div class="rrow-ch">
          ${avatarHtml}
          <div class="rrow-ch-info">
            <div class="rrow-ch-name" onclick="event.stopPropagation();openDeepDive('${esc(ch.id)}','overview')">
              ${esc(ch.name)}
              ${isMe ? '<span class="you-chip">YOU</span>' : ''}
              ${isNew ? '<span class="new-dot">NEW</span>' : ''}
            </div>
            <div class="rrow-ch-ago">${ago(pub)}</div>
          </div>
        </div>
        <div class="rrow-vid">
          <div class="rrow-thumb-wrap">
            ${thumbHtml}
          </div>
          <div class="rrow-vid-title" title="${esc(v.title)}">${esc(v.title)}</div>
        </div>
        <div class="rrow-stats-strip">
          <div class="rrow-views">${fmtN(vc)} <span style="font-size:9.5px;color:var(--t3);font-family:var(--f-ui);font-weight:400">views</span></div>
          <div class="rrow-vel">${fmtN(vel)}<span style="font-size:9.5px;font-weight:400">/d</span> ⚡</div>
          <div class="rrow-eng">${eng !== null ? eng + '%' : '<span style="color:var(--t3)">—</span>'}</div>
          <div class="race-vs-wrap">
            <span class="race-vs-label">${Math.round(pct)}% of best</span>
            <div class="race-vs-track"><div class="race-vs-fill" style="width:${pct}%;background:${col}"></div></div>
          </div>
        </div>
        <div class="rrow-chev"><span class="msi" style="font-size:18px">expand_more</span></div>
      </div>
      <div class="fold ${isOpen ? 'open' : ''}" id="rfold-${esc(ch.id)}">
        <div class="fold-inner">
          <div class="race-inset">${insetHtml}</div>
        </div>
      </div>`;
  }).join('');

  const mutedHtml = muted.map(r => {
    const col = colorOf(r.ch);
    const lastDate = r.ch.video?.date || '—';
    return `
      <div class="race-muted-row">
        <span class="race-muted-dot" style="background:${col}"></span>
        <span>${esc(r.ch.name)}</span>
        <span style="font-size:10.5px">— no drops in ${raceState.range}d window · last: ${lastDate}</span>
      </div>`;
  }).join('');

  const isSlim = raceState.slim === 1;
  const filterBadgeHtml = raceTopicFilter
    ? `<span class="badge bdg-pr" style="margin-left:8px;cursor:pointer;display:inline-flex;align-items:center;gap:4px" onclick="event.stopPropagation();filterRaceByTopic(null)" title="Click to clear topic filter">
        topic: ${esc(raceTopicFilter)} ✕
       </span>`
    : '';

  el.innerHTML = `
    <div class="race-window">
      <div class="race-win-bar ${isSlim ? 'slim-mode' : ''}">
        <div class="race-pulse-dot"></div>
        <div class="race-title">LATEST DROPS${filterBadgeHtml} <span>· newest uploads head-to-head</span></div>
        <div class="race-controls">
          <div class="race-seg" data-tip="Time window">
            ${[7, 30, 90].map(d => `<button class="race-seg-btn ${raceState.range === d ? 'on' : ''}" onclick="setRaceRange(${d})">${d}d</button>`).join('')}
          </div>
          <div class="race-seg" data-tip="Sort by">
            <button class="race-seg-btn ${raceState.sort === 'vel' ? 'on' : ''}" onclick="setRaceSort('vel')">⚡ Velocity</button>
            <button class="race-seg-btn ${raceState.sort === 'views' ? 'on' : ''}" onclick="setRaceSort('views')">👁 Views</button>
            <button class="race-seg-btn ${raceState.sort === 'newest' ? 'on' : ''}" onclick="setRaceSort('newest')">🕒 Newest</button>
          </div>
          <button class="icon-btn" onclick="raceExpandAll()" title="Expand all drops insets"><span class="msi" style="font-size:16px">unfold_more</span></button>
          <button class="icon-btn" onclick="raceToggleSlim()" title="${isSlim ? 'Expand Drops Window' : 'Minimize Drops Window'}"><span class="msi" style="font-size:16px">${isSlim ? 'expand_more' : 'minimize'}</span></button>
        </div>
      </div>
      <div class="race-caption"><span>${caption}</span></div>
      ${isSlim ? '' : `<div class="race-body" id="raceBody">${rankedRowsHtml}${mutedHtml}</div>`}
    </div>`;
}

function setRaceRange(days) {
  raceState.range = days;
  localStorage.setItem('race.range', days);
  renderRaceWindow();
}

function setRaceSort(s) {
  raceState.sort = s;
  localStorage.setItem('race.sort', s);
  const body = document.getElementById('raceBody');
  if (body) flip(body, () => renderRaceWindow());
  else renderRaceWindow();
}

function raceToggleRow(id) {
  if (raceState.open.has(id)) {
    raceState.open.delete(id);
  } else {
    raceState.open.add(id);
  }
  const rowEl = document.getElementById('rrow-' + id);
  const foldEl = document.getElementById('rfold-' + id);
  if (rowEl) rowEl.classList.toggle('open', raceState.open.has(id));
  if (foldEl) foldEl.classList.toggle('open', raceState.open.has(id));
}

function raceExpandAll() {
  const rows = raceData().filter(r => r.vids[0]);
  const allOpen = rows.every(r => raceState.open.has(r.ch.id));
  if (allOpen) {
    raceState.open.clear();
  } else {
    rows.forEach(r => raceState.open.add(r.ch.id));
  }
  renderRaceWindow();
}

function raceToggleSlim() {
  raceState.slim = raceState.slim ? 0 : 1;
  localStorage.setItem('race.slim', raceState.slim);
  renderRaceWindow();
}

function scrollRecentRail(offset) {
  const rail = document.getElementById('dashRecentUploads');
  if (rail) rail.scrollBy({ left: offset, behavior: 'smooth' });
}

function renderRecentUploadsSubset(vids, primaryId, filterLabel = '') {
  const el = document.getElementById('dashRecentUploads');
  const badge = document.getElementById('dashRecentFilterBadge');
  if (!el) return;

  if (badge) {
    badge.innerHTML = filterLabel
      ? `<button type="button" class="idea-badge gem" style="cursor:pointer" onclick="clearDashChartSelection()">Filtered: ${esc(filterLabel)} (${vids.length}) ×</button>`
      : '';
  }

  if (!vids || !vids.length) {
    el.innerHTML = `<div style="color:var(--text-3);font-size:13px;padding:24px;text-align:center;grid-column:1/-1">No uploads found${filterLabel ? ` in ${esc(filterLabel)}` : ''}.</div>`;
    return;
  }

  const en = _enrichCache[primaryId] || {};
  const typical = en.medianViews || (vids.reduce((a, v) => a + (parseInt(v.view_count ?? v.views_raw ?? 0) || 0), 0) / Math.max(1, vids.length));

  el.innerHTML = vids.slice(0, filterLabel ? 12 : 6).map((v, idx) => {
    const vc = parseInt(v.view_count ?? v.views_raw ?? 0) || 0;
    const ratio = typical > 0 ? (vc / typical) : 1;
    let pillClass = 'steady';
    let pillLabel = 'Steady';
    if (ratio >= 1.25) {
      pillClass = 'above';
      pillLabel = `Above usual (${ratio.toFixed(1)}×)`;
    } else if (ratio <= 0.7) {
      pillClass = 'below';
      pillLabel = 'Below usual';
    }
    const vid = v.id || v.video_id || '';
    const url = v.url || `https://www.youtube.com/watch?v=${vid}`;

    return `
      <article class="vid-card spot-card reveal-card is-visible" style="--i: ${idx % 6}">
        <a class="vid-thumb-box" href="${esc(url)}" target="_blank" rel="noopener">
          <img src="${esc(ytThumb(v))}" data-vid="${esc(vid)}" alt="" onerror="ytThumbError(this, '${esc(vid)}')">
          <div class="vid-thumb-fallback"><i data-lucide="film"></i><span>Preview unavailable</span></div>
          <span class="vid-perf-pill ${pillClass}">${pillLabel}</span>
          ${v.duration ? `<span class="vid-dur-pill">${esc(v.duration)}</span>` : ''}
        </a>
        <div class="vid-card-body">
          <a class="vid-card-title" href="${esc(url)}" target="_blank" rel="noopener" title="${esc(v.title)}">${esc(v.title)}</a>
          <div class="vid-card-meta">
            <span class="mono" style="color:var(--text-1);font-weight:600">${fmtN(vc)} views</span>
            <span>${ago(v.published_at || v.date)}</span>
          </div>
        </div>
      </article>`;
  }).join('');

  if (window.lucide) window.lucide.createIcons();
  if (window.Reveal) window.Reveal.init();
}

async function loadDashboardRecentUploads(primaryId) {
  const el = document.getElementById('dashRecentUploads');
  if (!el) return;
  try {
    let vids = (window._fullVidsCache && window._fullVidsCache[primaryId]?.length)
      ? window._fullVidsCache[primaryId]
      : (_enrichCache[primaryId]?.vids?.length ? _enrichCache[primaryId].vids : null);

    if (!vids) {
      const r = await apiFetch(`/api/channels/${primaryId}/videos?max=20`);
      vids = await r.json();
    }
    if (_dashMonthFilterKey && _dashChartState.monthBuckets?.length) {
      const mb = _dashChartState.monthBuckets.find(b => b.key === _dashMonthFilterKey);
      if (mb) {
        renderRecentUploadsSubset(mb.videos, primaryId, mb.label);
        return;
      }
    }
    renderRecentUploadsSubset(Array.isArray(vids) ? vids : [], primaryId, '');
  } catch {
    el.innerHTML = '<div style="color:var(--text-3);font-size:12px;padding:24px 0;text-align:center">Could not load recent uploads.</div>';
  }
}

let velPopoverOpen = false;

function loadVelocityWithFit(channels) {
  const box = document.getElementById('dashVelocity');
  const legendChipsEl = document.getElementById('velLegendChips');
  if (!box || !channels.length) return;

  if (legendChipsEl) {
    const top4 = channels.slice(0, 4);
    const overflow = channels.slice(4);

    let html = top4.map(ch => {
      const isMuted = mutedVelocity.has(ch.id);
      return `
        <div class="vel-legend-chip ${isMuted ? 'muted' : ''}" onclick="toggleMuteVelocity('${esc(ch.id)}')">
          <span style="width:6px;height:6px;border-radius:2px;background:${colorOf(ch)}"></span>
          <span>${esc(ch.name.length > 8 ? ch.name.slice(0, 8) + '…' : ch.name)}</span>
        </div>`;
    }).join('');

    if (overflow.length > 0) {
      html += `
        <div style="position:relative;display:inline-block">
          <button class="chip chip-btn" style="padding:2px 8px;font-size:10.5px" onclick="toggleVelPopover(event)">
            +${overflow.length} more
          </button>
          <div class="nav-overflow-popover" id="velLegendPopover" style="position:absolute;right:0;top:calc(100% + 4px);width:200px;display:${velPopoverOpen ? 'flex' : 'none'};z-index:90">
            <div style="font-size:10px;font-weight:700;color:var(--t3);text-transform:uppercase;padding:4px 8px">All Channels</div>
            ${channels.map(ch => `
              <div class="nav-overflow-item" onclick="toggleMuteVelocity('${esc(ch.id)}')" style="font-size:11px;padding:5px 8px">
                <span style="width:8px;height:8px;border-radius:2px;background:${colorOf(ch)};opacity:${mutedVelocity.has(ch.id) ? 0.3 : 1}"></span>
                <span style="flex:1;text-decoration:${mutedVelocity.has(ch.id) ? 'line-through' : 'none'}">${esc(ch.name)}</span>
                <span class="msi" style="font-size:13px">${mutedVelocity.has(ch.id) ? 'visibility_off' : 'visibility'}</span>
              </div>
            `).join('')}
          </div>
        </div>`;
    }

    legendChipsEl.innerHTML = html;
  }

  fit(box, (w, h) => drawVelocitySvg(box, channels, w, h));
}

function toggleVelPopover(e) {
  if (e) e.stopPropagation();
  velPopoverOpen = !velPopoverOpen;
  const p = document.getElementById('velLegendPopover');
  if (p) p.style.display = velPopoverOpen ? 'flex' : 'none';
}

document.addEventListener('click', (e) => {
  if (velPopoverOpen && !e.target.closest('#velLegendPopover')) {
    velPopoverOpen = false;
    const p = document.getElementById('velLegendPopover');
    if (p) p.style.display = 'none';
  }
});

function toggleMuteVelocity(channelId) {
  if (mutedVelocity.has(channelId)) {
    mutedVelocity.delete(channelId);
  } else {
    mutedVelocity.add(channelId);
  }
  localStorage.setItem('yt_muted_velocity', JSON.stringify([...mutedVelocity]));
  loadVelocityWithFit(all);
}

async function drawVelocitySvg(box, channels, width, height) {
  try {
    const now = new Date();
    const months = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      months.push({
        key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
        label: d.toLocaleString('en-US', { month: 'short' }) + " '" + String(d.getFullYear()).slice(2),
        isCurrent: i === 0
      });
    }

    const activeChannels = channels.filter(c => !mutedVelocity.has(c.id));
    if (!activeChannels.length) {
      box.innerHTML = '<div style="color:var(--t3);font-size:12px;padding:40px 0;text-align:center">All channels are muted. Click legend chips to unmute.</div>';
      return;
    }

    const videoLists = await Promise.all(
      activeChannels.map(async ch => {
        const cached = _enrichCache[ch.id];
        if (cached && cached.vids && cached.vids.length > 0) return cached.vids;
        try {
          const r = await apiFetch(`/api/channels/${ch.id}/videos?max=50`);
          const vids = await r.json();
          if (Array.isArray(vids)) {
            _enrichCache[ch.id] = { ts: Date.now(), vids };
            return vids;
          }
        } catch { }
        return [];
      })
    );

    const data = activeChannels.map((ch, i) => ({
      ch,
      color: colorOf(ch),
      counts: months.map(m =>
        (videoLists[i] || []).filter(v => (v.published_at || v.date || '').startsWith(m.key)).length
      ),
    }));

    const maxC = Math.max(...data.flatMap(d => d.counts), 1);
    const W = Math.max(width || 400, 280);
    const H = Math.max(height || 180, 140);
    const padB = 26, padT = 16, padL = 36, padR = 16;
    const pH = H - padB - padT;
    const plotW = W - padL - padR;

    const nMonths = months.length;
    const bandW = plotW / nMonths;
    const nCh = activeChannels.length;
    const bW = Math.min(14, Math.max(3, Math.floor((bandW * 0.75) / nCh)));
    const bGap = 2;
    const groupW = nCh * bW + (nCh - 1) * bGap;

    let bars = '';
    [0, Math.round(maxC / 2), maxC].forEach(t => {
      const y = H - padB - Math.round((t / maxC) * pH);
      bars += `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="var(--line-1)" stroke-width="1" stroke-dasharray="3 3"/>
               <text x="${padL - 6}" y="${y + 3}" text-anchor="end" fill="var(--t3)" font-size="8.5" font-family="JetBrains Mono">${t}</text>`;
    });

    months.forEach((m, mi) => {
      const bandCenterX = padL + mi * bandW + bandW / 2;
      const startX = bandCenterX - groupW / 2;

      data.forEach((d, ci) => {
        const c = d.counts[mi];
        if (c === 0) return;
        const h = Math.max(4, Math.round((c / maxC) * pH));
        const x = startX + ci * (bW + bGap), y = H - padB - h;
        bars += `<rect class="bars" x="${x}" y="${y}" width="${bW}" height="${h}" rx="2" fill="${d.color}" opacity="0.9"
                       data-tip="<strong>${esc(d.ch.name)}</strong> · ${m.label}: ${c} videos" style="cursor:pointer"/>`;
      });

      // Today tick & label on ongoing month
      if (m.isCurrent) {
        bars += `
          <line x1="${bandCenterX + groupW / 2 + 6}" y1="${padT}" x2="${bandCenterX + groupW / 2 + 6}" y2="${H - padB}" stroke="var(--acc)" stroke-width="1" stroke-dasharray="2 2" opacity="0.7"/>
          <text x="${bandCenterX + groupW / 2 + 8}" y="${padT + 8}" font-size="8" fill="var(--acc)" font-family="JetBrains Mono" font-weight="700">today</text>`;
      }

      bars += `<text x="${bandCenterX}" y="${H - 6}" text-anchor="middle" font-size="9" fill="${m.isCurrent ? 'var(--acc)' : 'var(--t3)'}" font-family="DM Sans" font-weight="${m.isCurrent ? '700' : '400'}">${m.label}</text>`;
    });

    box.innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" style="display:block;overflow:visible">
        ${bars}
      </svg>`;

    box.querySelectorAll('.bars').forEach(rect => {
      rect.addEventListener('mouseenter', e => {
        const r = e.target.getBoundingClientRect();
        showTip(rect.dataset.tip, r.left + r.width / 2, r.top);
      });
      rect.addEventListener('mouseleave', hideTip);
    });
  } catch {
    box.innerHTML = '<div style="color:var(--t3);font-size:12px">Could not load chart.</div>';
  }
}

/* ── AI Channel Coach Modal (Overview Co-Pilot) ───────────────────────────── */
let _coachState = { loading: false, data: null, goal: 'Grow views and subscribers steadily' };

function openChannelCoachModal() {
  document.getElementById('coachOvrl')?.classList.add('open');
  document.getElementById('coachModal')?.classList.add('open');
  renderChannelCoachModalHtml();
  if (!_coachState.data && !_coachState.loading) {
    runChannelCoach();
  }
}

function closeChannelCoachModal() {
  document.getElementById('coachOvrl')?.classList.remove('open');
  document.getElementById('coachModal')?.classList.remove('open');
}

async function runChannelCoach() {
  const goalInp = document.getElementById('coachGoalInput');
  if (goalInp) _coachState.goal = goalInp.value.trim() || _coachState.goal;
  _coachState.loading = true;
  renderChannelCoachModalHtml();

  try {
    const primary = all.find(c => c.is_primary) || all[0];
    const en = primary ? _enrichCache[primary.id] : null;
    const topTopics = [...(_topicCache?.topics?.values() || [])]
      .sort((a, b) => (b.blueOceanScore || 0) - (a.blueOceanScore || 0))
      .slice(0, 6)
      .map(t => t.topic);

    const breakouts = [];
    all.filter(c => c.id !== primary?.id).forEach(ch => {
      (_enrichCache[ch.id]?.vids || []).slice(0, 3).forEach(v => {
        if (v.title) breakouts.push(v.title);
      });
    });

    _coachState.data = await requestChannelCoach({
      channel_name: primary?.name || 'New Creator Channel',
      subscribers: primary?.subscribers || '0',
      typical_views: en?.medianViews || primary?.avg_views_raw || 0,
      top_topics: topTopics,
      breakout_titles: breakouts.slice(0, 5),
      goal: _coachState.goal
    });
  } catch {
    toast('Could not reach AI Coach', 'e');
  } finally {
    _coachState.loading = false;
    renderChannelCoachModalHtml();
  }
}

function saveCoachRecToPipeline(idx) {
  const rec = _coachState.data?.recommendations?.[idx];
  if (!rec) return;
  if (typeof createPipelineCard === 'function') {
    createPipelineCard({
      title: rec.title,
      topic: rec.topic || 'general',
      stage: 'idea',
      score: 90,
      notes: rec.first_line_hook || ''
    });
  }
  toast('Saved idea to My Pipeline!', 's');
}

function openCoachRecBlueprint(idx) {
  const rec = _coachState.data?.recommendations?.[idx];
  if (!rec) return;
  closeChannelCoachModal();
  if (typeof _blueprintState !== 'undefined') {
    _blueprintState.format = ['tutorial', 'story', 'short'].includes(rec.format) ? rec.format : 'tutorial';
  }
  if (typeof openBlueprintWithTopic === 'function') {
    openBlueprintWithTopic(rec.topic || rec.title, rec.title);
  }
}

function renderChannelCoachModalHtml() {
  const el = document.getElementById('coachModalContent');
  if (!el) return;
  const aiReady = Boolean(window._aiStatus?.configured);
  const d = _coachState.data;

  el.innerHTML = `
    <div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:16px">
        <div style="display:flex;align-items:center;gap:10px">
          <div class="modal-icon-chip"><i data-lucide="bot" style="width:16px;height:16px"></i></div>
          <div>
            <div style="font-size:16px;font-weight:700;color:var(--text-1)">AI Channel Coach</div>
            <div style="font-size:12px;color:var(--text-3)">3 concrete next uploads tailored to your channel stage and tracked niche</div>
          </div>
        </div>
        <button type="button" class="icon-btn" aria-label="Close AI Coach" onclick="closeChannelCoachModal()">
          <i data-lucide="x" style="width:15px;height:15px"></i>
        </button>
      </div>

      <form onsubmit="event.preventDefault();runChannelCoach()" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px">
        <input id="coachGoalInput" type="text" value="${esc(_coachState.goal)}"
          placeholder="Your current goal (e.g. Reach first 1K subs, double tutorial views)…"
          style="flex:1;min-width:220px;padding:9px 12px;background:var(--surface-2);border:1px solid var(--border-strong);border-radius:10px;color:var(--text-1);font-size:13px;outline:none" />
        <button type="submit" class="btn btn-acc btn-sm" ${_coachState.loading ? 'disabled' : ''}>
          <i data-lucide="sparkles" style="width:13px;height:13px"></i> ${_coachState.loading ? 'Thinking…' : 'Refresh Plan'}
        </button>
        <button type="button" class="btn btn-gh btn-sm" onclick="closeChannelCoachModal();openSettingsModal('ai')">
          ${aiReady ? 'Gemini AI' : 'Add Gemini Key'}
        </button>
      </form>

      <div style="max-height:56vh;overflow-y:auto;padding-right:4px">
        ${_coachState.loading ? `
          <div style="padding:44px 16px;text-align:center;color:var(--text-3);display:flex;flex-direction:column;align-items:center;gap:10px">
            <div class="spin" style="width:24px;height:24px"></div>
            <div style="font-size:14px;font-weight:600;color:var(--text-1)">Analyzing your niche momentum &amp; opportunities…</div>
          </div>` : d?.recommendations?.length ? `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:12px;flex-wrap:wrap">
            <div style="font-size:13.5px;font-weight:600;color:var(--text-1)">${esc(d.headline || 'Recommended Next Uploads')}</div>
            <span class="idea-badge ${d.powered_by === 'gemini' ? 'gem' : 'proven'}">${d.powered_by === 'gemini' ? 'Gemini AI' : 'Smart Strategy Brief'}</span>
          </div>
          <div style="display:flex;flex-direction:column;gap:12px">
            ${d.recommendations.map((rec, idx) => `
              <div class="coach-rec-card">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px">
                  <span class="idea-badge rising">${esc(rec.format || 'tutorial')}</span>
                  <span style="font-size:11.5px;color:var(--text-3)">Topic: ${esc(rec.topic || 'General')}</span>
                </div>
                <div style="font-size:15px;font-weight:700;color:var(--text-1);line-height:1.35;margin-bottom:6px">${esc(rec.title)}</div>
                <p style="font-size:12.5px;color:var(--text-2);line-height:1.5;margin-bottom:8px">${esc(rec.why_now)}</p>
                <div style="padding:8px 10px;border-radius:8px;background:var(--surface-1);border:1px solid var(--border);font-size:12px;color:var(--text-2);margin-bottom:10px">
                  <strong style="color:var(--pos)">Hook:</strong> ${esc(rec.first_line_hook)}
                </div>
                <div style="display:flex;gap:8px;flex-wrap:wrap">
                  <button type="button" class="btn btn-acc btn-sm" onclick="openCoachRecBlueprint(${idx})">Build Blueprint →</button>
                  <button type="button" class="btn btn-gh btn-sm" onclick="saveCoachRecToPipeline(${idx})">Save to Pipeline</button>
                </div>
              </div>`).join('')}
          </div>` : ''}
      </div>
    </div>`;

  if (window.lucide) window.lucide.createIcons();
}

/* ══════════════════════════════════════════════════════════════════════════════
   PAGE 2: MY CHANNELS
   ══════════════════════════════════════════════════════════════════════════════ */
