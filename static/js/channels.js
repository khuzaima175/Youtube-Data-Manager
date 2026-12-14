/* ══════════════════════════════════════════════════════════════════════════════
   YT TRACKER — CHANNELS & SEARCH MANAGEMENT ENGINE
   ══════════════════════════════════════════════════════════════════════════════ */

let chFilterQuery = '';

function _getFilteredSortedChannels() {
  const primary = all.find(c => c.is_primary);
  const sorted = [...all].sort((a, b) => {
    if (chSort === 'median_views') {
      const mA = _enrichCache[a.id]?.medianViews || a.avg_views_raw || 0;
      const mB = _enrichCache[b.id]?.medianViews || b.avg_views_raw || 0;
      return mB - mA;
    }
    if (chSort === 'threat_score') {
      const tA = calcThreatScore(a.id, primary?.id).score;
      const tB = calcThreatScore(b.id, primary?.id).score;
      return tB - tA;
    }
    return (b[chSort] || 0) - (a[chSort] || 0);
  });
  return chFilterQuery
    ? sorted.filter(c => (c.name || '').toLowerCase().includes(chFilterQuery.toLowerCase()) || (c.handle || '').toLowerCase().includes(chFilterQuery.toLowerCase()))
    : sorted;
}

async function renderChannels() {
  const el = document.getElementById('chTbl');
  const cnt = document.getElementById('chCntLbl');
  const summaryStrip = document.getElementById('channelsSummaryStrip');
  if (!el) return;

  await fetchAll();
  if (cnt) cnt.textContent = all.length || '0';

  if (summaryStrip) {
    summaryStrip.innerHTML = renderFieldPulseRow();
  }

  const primary = all.find(c => c.is_primary);
  const filtered = _getFilteredSortedChannels();

  el.innerHTML = `
    <!-- Unified Instant YouTube Channel Search & Add Bar -->
    <div class="comp-search-shell reveal-card" style="--i: 0">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;gap:10px;flex-wrap:wrap">
        <div>
          <div style="font-size:13.5px;font-weight:600;color:var(--text-1)">Track a new YouTube creator</div>
          <div style="font-size:12px;color:var(--text-3)">Search by name, @handle, or paste a channel URL</div>
        </div>
      </div>
      <div class="comp-search-row">
        <div class="comp-search-input-wrap">
          <i data-lucide="search" style="width:15px;height:15px;color:var(--text-3);position:absolute;left:12px;top:50%;transform:translateY(-50%)"></i>
          <input id="addInput" type="text" placeholder="Search YouTube channels (e.g. @mkbhd, Veritasium)…" autocomplete="off"
            onkeydown="if(event.key==='Enter'){closeAddSuggestions();addCh();}" />
          <div id="addDropdown" class="sr-dropdown" style="display:none"></div>
        </div>
        <button type="button" class="btn btn-acc" id="addBtn" onclick="addCh()"><i data-lucide="plus" style="width:14px;height:14px"></i> Add Channel</button>
      </div>
      <div class="niche-starter-chips">
        <span style="font-size:11.5px;color:var(--text-3)">Explore niches:</span>
        ${['Tech & Coding', 'CAD & Engineering', 'Gaming', 'Personal Finance', 'Video Editing', 'Fitness'].map(tag => `
          <button type="button" class="niche-chip" onclick="applyNicheStarter('${tag}')">${tag}</button>`).join('')}
      </div>
      <div class="err" id="addErr" style="margin-top:8px;margin-bottom:0"></div>
    </div>

    ${!all.length ? `
      <div class="empty card rev in" style="padding:48px 24px;text-align:center;max-width:540px;margin:24px auto">
        <div class="empty-ico" style="width:48px;height:48px;border-radius:50%;background:var(--surface-2);display:flex;align-items:center;justify-content:center;margin:0 auto 16px">
          <i data-lucide="users" style="width:24px;height:24px;color:var(--text-2)"></i>
        </div>
        <h3 style="font-size:16px;font-weight:600;color:var(--text-1);margin-bottom:8px">No Competitors Tracked Yet</h3>
        <p style="color:var(--text-3);font-size:13px;line-height:1.5">Use the search bar above to add your own channel and creators in your niche.</p>
      </div>` : `
      <!-- Filter Input (Never loses focus on type) -->
      <div class="bench-toolbar reveal-card" style="--i: 1;display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px;flex-wrap:wrap">
        <div class="bench-search-box" style="flex:1;max-width:340px;position:relative">
          <i data-lucide="filter" style="width:14px;height:14px;color:var(--text-3);position:absolute;left:11px;top:50%;transform:translateY(-50%)"></i>
          <input id="compTableFilter" type="text" style="width:100%;padding:8px 12px 8px 34px;background:var(--surface-1);border:1px solid var(--border);border-radius:10px;color:var(--text-1);font-size:13px;outline:none" placeholder="Filter tracked channels…" value="${esc(chFilterQuery)}" oninput="filterCompetitorGrid(this.value)">
        </div>
        <div style="font-size:12px;color:var(--text-3)">Click any row to inspect videos & publishing patterns</div>
      </div>

      <!-- Zero-Dash Benchmark Table -->
      <div class="card reveal-card scroll-x" style="--i: 2;padding:0;overflow-x:auto">
        <table class="data-table">
          <thead>
            <tr>
              <th style="width:44px;text-align:center">#</th>
              <th style="min-width:210px">Creator</th>
              <th class="sortable num" onclick="setChSort('subscribers_raw')" style="min-width:105px">Subscribers ▾</th>
              <th class="sortable num" onclick="setChSort('median_views')" style="min-width:115px">Typical Views ▾</th>
              <th style="text-align:center;min-width:140px">Recent Trend</th>
              <th style="min-width:190px">Latest Upload</th>
              <th style="text-align:center;width:130px">Compare</th>
            </tr>
          </thead>
          <tbody id="benchTableBody">
            ${filtered.map((ch, i) => renderBenchmarkRow(ch, i, primary)).join('')}
          </tbody>
        </table>
      </div>
      <div id="compDropsMount">${renderCompetitorActivityFeed()}</div>`}`;

  // Bind live autocomplete to #addInput
  const addInp = document.getElementById('addInput');
  if (addInp && !addInp.dataset.bound) {
    addInp.dataset.bound = '1';
    addInp.addEventListener('keyup', e => {
      if (['Enter', 'Escape', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
      const q = e.target.value.trim();
      clearTimeout(_addDebounce);
      if (q.length < 2) { closeAddSuggestions(); return; }
      _addDebounce = setTimeout(() => doAddAutocomplete(q), 320);
    });
  }

  if (window.lucide) window.lucide.createIcons();
  if (window.Reveal && typeof window.Reveal.init === 'function') window.Reveal.init();

  // Hydrate missing channel enrichments smoothly
  const missing = all.filter(ch => !_enrichCache[ch.id]);
  if (missing.length) {
    Promise.all(missing.map(ch => enrich(ch.id).catch(() => null))).then(() => {
      const tbody = document.getElementById('benchTableBody');
      if (tbody) tbody.innerHTML = _getFilteredSortedChannels().map((ch, i) => renderBenchmarkRow(ch, i, primary)).join('');
      const strip = document.getElementById('channelsSummaryStrip');
      if (strip) strip.innerHTML = renderFieldPulseRow();
      const dropsMount = document.getElementById('compDropsMount');
      if (dropsMount) dropsMount.innerHTML = renderCompetitorActivityFeed();
      if (window.lucide) window.lucide.createIcons();
      if (window.Reveal) window.Reveal.init();
    });
  }
}

function filterCompetitorGrid(val) {
  chFilterQuery = (val || '').trim();
  const tbody = document.getElementById('benchTableBody');
  if (!tbody) return;
  const primary = all.find(c => c.is_primary);
  const filtered = _getFilteredSortedChannels();
  tbody.innerHTML = filtered.length
    ? filtered.map((ch, i) => renderBenchmarkRow(ch, i, primary)).join('')
    : `<tr><td colspan="7" style="text-align:center;padding:28px;color:var(--text-3)">No tracked channels match "${esc(chFilterQuery)}"</td></tr>`;
  if (window.lucide) window.lucide.createIcons();
}

function renderBenchmarkRow(ch, i, primary) {
  const isMine = ch.is_primary;
  const en = _enrichCache[ch.id];
  const typicalViews = en?.medianViews || ch.avg_views_raw || 0;
  const vids30d = typeof en?.vids30d === 'number' ? en.vids30d : null;
  const sp30 = en?.sp30 || [];
  const sparkHtml = sp30.length >= 2
    ? sparkSVG(sp30, 82, 20, isMine ? 'var(--accent)' : '#a1a1aa')
    : `<span style="color:var(--text-3);font-size:11px">Loading…</span>`;

  const latest = en?.latestVideo || ch.video || null;
  const latestTitle = latest?.title || 'No uploads indexed';
  const latestViews = latest ? fmtN(latest.view_count ?? latest.views_raw ?? 0) : '';
  const latestWhen = latest ? ago(latest.published_at || latest.date) : '';
  const inCompare = compareSet.includes(ch.id);

  return `
    <tr class="bench-row" style="cursor:pointer" onclick="openDeepDive('${esc(ch.id)}')">
      <td class="mono" style="font-size:12px;color:var(--text-3);text-align:center">#${i + 1}</td>
      <td>
        <div style="display:flex;align-items:center;gap:10px;min-width:0">
          ${ch.logo_url
            ? `<img src="${esc(proxyImg(ch.logo_url))}" style="width:32px;height:32px;border-radius:50%;object-fit:cover;border:1px solid var(--border);flex-shrink:0" alt="">`
            : `<div style="width:32px;height:32px;border-radius:50%;background:var(--surface-3);display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;flex-shrink:0">${(ch.name || '?')[0]}</div>`}
          <div style="min-width:0">
            <div style="font-weight:600;font-size:13px;color:var(--text-1);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:flex;align-items:center;gap:6px">
              <span>${esc(ch.name)}</span>
              ${isMine ? '<span style="padding:1px 6px;border-radius:999px;background:var(--accent-soft);color:#fda4af;font-size:10px;font-weight:700">YOURS</span>' : ''}
            </div>
            <div style="font-size:11px;color:var(--text-3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">
              ${esc(ch.handle || '')} ${ch.country ? `· ${esc(ch.country)}` : ''}
            </div>
          </div>
        </div>
      </td>
      <td class="num" style="font-weight:600;color:var(--text-1)">${esc(ch.subscribers)}</td>
      <td class="num" style="color:var(--text-2)">${fmtN(typicalViews)}</td>
      <td style="text-align:center">
        <div style="display:inline-flex;align-items:center;gap:8px">
          ${sparkHtml}
          ${vids30d !== null ? `<span class="mono" style="font-size:11px;color:var(--text-3)">${vids30d}/30d</span>` : ''}
        </div>
      </td>
      <td style="max-width:220px">
        <div style="font-size:12px;color:var(--text-1);white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="${esc(latestTitle)}">${esc(latestTitle)}</div>
        ${latest ? `<div class="mono" style="font-size:11px;color:var(--text-3);margin-top:2px">${latestViews} views · ${latestWhen}</div>` : ''}
      </td>
      <td style="text-align:center" onclick="event.stopPropagation()">
        <div style="display:inline-flex;align-items:center;gap:6px">
          ${!isMine ? `
            <button type="button" class="btn ${inCompare ? 'btn-acc' : 'btn-gh'} btn-sm" style="padding:4px 9px;font-size:11px" onclick="toggleCompare('${esc(ch.id)}');renderChannels()">
              ${inCompare ? 'Comparing' : '+ Compare'}
            </button>` : `<span style="font-size:11px;color:var(--text-3)">Baseline</span>`}
          <button class="row-menu-btn" aria-label="Channel options for ${esc(ch.name)}" title="Channel options" onclick="showChannelRowMenu(event, '${esc(ch.id)}')">
            <i data-lucide="more-horizontal" style="width:15px;height:15px"></i>
          </button>
        </div>
      </td>
    </tr>`;
}

function setChSort(field) {
  chSort = field;
  renderChannels();
}

function toggleAdd() {
  document.getElementById('addInput')?.focus();
}

async function doSearchAutocomplete(q) {
  try {
    const r = await fetch('/api/channels/search-suggest?q=' + encodeURIComponent(q));
    if (!r.ok) { closeSearchSuggestions(); return; }
    const items = await r.json();
    showSearchSuggestions(items);
  } catch {
    closeSearchSuggestions();
  }
}

function showSearchSuggestions(items) {
  const dd = document.getElementById('srDropdown');
  if (!dd) return;
  if (!items || !items.length) { dd.style.display = 'none'; return; }
  dd.innerHTML = items.map(ch => `
    <div class="sug-row" onclick="selectSearchSuggestion('${esc(ch.id)}')">
      <img src="${esc(proxyImg(ch.logo_url))}" style="width:28px;height:28px;border-radius:50%;object-fit:cover" alt="">
      <div style="flex:1;min-width:0">
        <div style="font-size:12.5px;font-weight:600;color:var(--t1)">${esc(ch.name)}</div>
        <div style="font-size:11px;color:var(--t3)">${esc(ch.handle || '')} • ${esc(ch.subscribers)} subs</div>
      </div>
      <span class="badge bdg-pr">Select</span>
    </div>`).join('');
  dd.style.display = 'block';
}

function closeSearchSuggestions() {
  const dd = document.getElementById('srDropdown');
  if (dd) dd.style.display = 'none';
}

async function selectSearchSuggestion(channelId) {
  closeSearchSuggestions();
  const resEl = document.getElementById('srRes');
  const skelEl = document.getElementById('srSkel');
  if (resEl) resEl.style.display = 'none';
  if (skelEl) skelEl.style.display = 'block';

  try {
    const r = await fetch('/api/channel-by-id/' + encodeURIComponent(channelId));
    const d = await r.json();
    if (!r.ok) { showErr('srErr', d.error || 'Channel not found'); return; }
    renderSearchResult(d);
  } catch {
    showErr('srErr', 'Network error.');
  } finally {
    if (skelEl) skelEl.style.display = 'none';
  }
}

async function doSearch() {
  const q = document.getElementById('srInput')?.value.trim();
  if (!q) { showErr('srErr', 'Please enter a search query.'); return; }
  hideErr('srErr');
  closeSearchSuggestions();

  const resEl = document.getElementById('srRes');
  const skelEl = document.getElementById('srSkel');
  if (resEl) resEl.style.display = 'none';
  if (skelEl) skelEl.style.display = 'block';

  try {
    const r = await fetch('/api/channel?q=' + encodeURIComponent(q));
    const d = await r.json();
    if (!r.ok) { showErr('srErr', d.error || 'Channel not found'); return; }
    renderSearchResult(d);
  } catch {
    showErr('srErr', 'Network error.');
  } finally {
    if (skelEl) skelEl.style.display = 'none';
  }
}

function renderSearchResult(d) {
  const resEl = document.getElementById('srRes');
  if (!resEl) return;
  const inList = all.some(c => c.id === d.id);
  const vid = d.video || {};

  resEl.innerHTML = `
    <div class="card" style="padding:20px;margin-top:16px;display:flex;flex-direction:column;gap:16px">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap">
        <div style="display:flex;align-items:center;gap:12px">
          <img src="${esc(proxyImg(d.logo_url))}" style="width:44px;height:44px;border-radius:50%;object-fit:cover" alt="">
          <div>
            <div style="font-size:15px;font-weight:600;color:var(--text-1)">${esc(d.name)}</div>
            <div style="font-size:12px;color:var(--text-3)">${esc(d.handle || '')} ${d.created ? `· Joined ${d.created}` : ''}</div>
          </div>
        </div>
        <button class="btn ${inList ? 'btn-gh' : 'btn-acc'}" onclick="toggleTrackSearchResult('${esc(d.id)}')">
          <i data-lucide="${inList ? 'check' : 'plus'}" style="width:14px;height:14px"></i>
          ${inList ? 'Tracking' : 'Track Channel'}
        </button>
      </div>

      <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:12px">
        <div class="tile"><span class="lbl">Subscribers</span><span class="val num">${esc(d.subscribers)}</span></div>
        <div class="tile"><span class="lbl">Total Views</span><span class="val num">${esc(d.total_views)}</span></div>
        <div class="tile"><span class="lbl">Videos</span><span class="val num">${esc(d.total_videos)}</span></div>
        <div class="tile"><span class="lbl">Avg Views</span><span class="val num">${esc(d.avg_views)}</span></div>
      </div>

      ${vid.title ? `
        <div style="background:var(--surface-2);border:1px solid var(--border);border-radius:var(--r-sm);padding:10px 12px;display:flex;gap:12px;align-items:center">
          <img src="${esc(vid.thumb)}" style="width:80px;height:45px;border-radius:4px;object-fit:cover" alt="">
          <div style="flex:1;min-width:0">
            <div style="font-size:11px;font-weight:500;color:var(--text-3)">Latest upload</div>
            <div style="font-size:13px;font-weight:500;color:var(--text-1);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(vid.title)}</div>
            <div style="font-size:11px;color:var(--text-3);margin-top:2px">${esc(vid.views)} views · ${vid.date || ''}</div>
          </div>
        </div>` : ''}
    </div>`;

  if (window.lucide) window.lucide.createIcons();
  resEl.style.display = 'block';
}

async function toggleTrackSearchResult(channelId) {
  const inList = all.some(c => c.id === channelId);
  if (inList) {
    await deleteChannel(channelId);
  } else {
    try {
      const r = await fetch('/api/channels/add', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channel_id: channelId })
      });
      if (r.ok) {
        toast('Channel added!', 's');
        await fetchAll();
      }
    } catch {
      toast('Failed to add', 'e');
    }
  }
  doSearch();
}

function renderFieldPulseRow() {
  if (!all || all.length < 2) return '';

  let mostActive = null, maxVids30 = -1;
  let hottestCh = null, hottestVid = null, maxVpd = -1;
  const now = Date.now();

  all.forEach(ch => {
    const en = _enrichCache[ch.id];
    const v30 = typeof en?.vids30d === 'number' ? en.vids30d : (en?.vids?.filter(v => (now - new Date(v.published_at || v.date).getTime()) <= 30 * 864e5).length || 0);
    if (v30 > maxVids30) { maxVids30 = v30; mostActive = ch; }
    (en?.vids || []).forEach(v => {
      const vpd = viewsPerDay(v.view_count ?? v.views_raw, v.published_at || v.date);
      if (vpd > maxVpd) { maxVpd = vpd; hottestCh = ch; hottestVid = v; }
    });
  });

  return `
    <div class="cohort-pill-strip">
      <div class="cohort-stat-pill reveal-card" style="--i: 0">
        <span>Tracked Cohort</span>
        <strong>${all.length} creator${all.length === 1 ? '' : 's'} benchmarked</strong>
      </div>
      <div class="cohort-stat-pill reveal-card" style="--i: 1">
        <span>Most Active (30d)</span>
        <strong>${esc(mostActive?.name || '—')} ${maxVids30 > 0 ? `(${maxVids30} uploads)` : ''}</strong>
      </div>
      <div class="cohort-stat-pill reveal-card" style="--i: 2">
        <span>Fastest Recent Video</span>
        <strong>${hottestVid ? `${esc(hottestCh.name)} · ${fmtN(maxVpd)}/day` : 'Refreshing telemetry…'}</strong>
      </div>
    </div>`;
}

function renderCompetitorActivityFeed() {
  const competitors = all.filter(c => !c.is_primary);
  if (!competitors.length) return '';

  const drops = [];
  competitors.forEach(ch => {
    const en = _enrichCache[ch.id];
    const base = Math.max(en?.medianViews || ch.avg_views_raw || 1, 1);
    (en?.vids || []).forEach(vid => {
      const vc = parseInt(vid.view_count ?? vid.views_raw ?? 0) || 0;
      drops.push({
        ch,
        vid,
        base,
        vc,
        ratio: vc / base,
        published: new Date(vid.published_at || vid.date || 0).getTime()
      });
    });
  });

  drops.sort((a, b) => b.published - a.published);
  const topDrops = drops.slice(0, 6);

  return `
    <div class="section-head">
      <div>
        <h2 class="section-title scroll-text">Recent Competitor <span class="serif-em">Releases</span></h2>
        <p class="section-sub scroll-fill-text">Latest uploads from tracked creators with breakout indicators.</p>
      </div>
    </div>
    ${!topDrops.length ? `
      <div class="card" style="padding:24px;text-align:center;color:var(--text-3);font-size:13px">Loading recent uploads…</div>` : `
      <div class="vid-card-grid">
        ${topDrops.map((item, idx) => {
          const v = item.vid;
          const ch = item.ch;
          const vid = v.id || v.video_id || '';
          const url = v.url || `https://www.youtube.com/watch?v=${vid}`;
          const days = Math.max(1, (Date.now() - item.published) / 864e5);
          const vpd = Math.round(item.vc / days);
          const pillClass = item.ratio >= 1.8 ? 'breakout' : item.ratio >= 1.25 ? 'above' : 'steady';
          const pillLabel = item.ratio >= 1.25 ? `${item.ratio.toFixed(1)}× usual` : 'Steady';

          return `
            <article class="vid-card spot-card reveal-card" style="--i: ${idx}">
              <a class="vid-thumb-box" href="${esc(url)}" target="_blank" rel="noopener">
                <img src="${esc(ytThumb(v))}" data-vid="${esc(vid)}" alt="" onerror="ytThumbError(this, '${esc(vid)}')">
                <div class="vid-thumb-fallback"><i data-lucide="film"></i><span>Preview unavailable</span></div>
                <span class="vid-perf-pill ${pillClass}">${pillLabel}</span>
                ${v.duration ? `<span class="vid-dur-pill">${esc(v.duration)}</span>` : ''}
              </a>
              <div class="vid-card-body">
                <a class="vid-card-title" href="${esc(url)}" target="_blank" rel="noopener" title="${esc(v.title)}">${esc(v.title)}</a>
                <div class="vid-card-meta">
                  <span style="cursor:pointer;color:var(--text-2)" onclick="openDeepDive('${esc(ch.id)}')">${esc(ch.name)}</span>
                  <span class="mono">${fmtN(item.vc)} · ${ago(v.published_at || v.date)}</span>
                </div>
                <div class="vid-card-actions">
                  <span class="mono" style="font-size:11.5px;color:var(--amber)">+${fmtN(vpd)}/day</span>
                  <button type="button" class="btn btn-gh btn-sm" style="padding:4px 9px;font-size:11px" onclick="openDeepDive('${esc(ch.id)}')">Inspect →</button>
                </div>
              </div>
            </article>`;
        }).join('')}
      </div>`}`;
}

function applyNicheStarter(query) {
  const inp = document.getElementById('addInput');
  if (!inp) return;
  inp.value = query;
  inp.focus();
  if (typeof doAddAutocomplete === 'function') {
    doAddAutocomplete(query);
  }
}

/* Autocomplete for inline Add Panel on My Channels */
let _addDebounce = null;
document.getElementById('addInput')?.addEventListener('keyup', e => {
  if (['Enter', 'Escape', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
  const q = e.target.value.trim();
  clearTimeout(_addDebounce);
  if (q.length < 2) { closeAddSuggestions(); return; }
  _addDebounce = setTimeout(() => doAddAutocomplete(q), 350);
});

async function doAddAutocomplete(q) {
  try {
    const r = await apiFetch('/api/channels/search-suggest?q=' + encodeURIComponent(q));
    if (!r.ok) { closeAddSuggestions(); return; }
    const items = await r.json();
    const dd = document.getElementById('addDropdown');
    if (!dd) return;
    if (!items.length) { dd.style.display = 'none'; return; }
    dd.innerHTML = items.map(ch => `
      <div class="sug-row" onclick="selectAddSuggestion('${esc(ch.id)}')">
        <img src="${esc(proxyImg(ch.logo_url))}" style="width:26px;height:26px;border-radius:50%;object-fit:cover" alt="">
        <div style="flex:1;min-width:0">
          <div style="font-size:12px;font-weight:600;color:var(--t1)">${esc(ch.name)}</div>
          <div style="font-size:10px;color:var(--t3)">${esc(ch.handle || '')} • ${esc(ch.subscribers)} subs</div>
        </div>
        <span class="badge bdg-pr">+ Add</span>
      </div>`).join('');
    dd.style.display = 'block';
  } catch {
    closeAddSuggestions();
  }
}

function closeAddSuggestions() {
  const dd = document.getElementById('addDropdown');
  if (dd) dd.style.display = 'none';
}

async function selectAddSuggestion(channelId) {
  closeAddSuggestions();
  const inp = document.getElementById('addInput');
  if (inp) inp.value = channelId;
  addCh();
}

/* ══════════════════════════════════════════════════════════════════════════════
   PAGE 4: DEEP DIVE FULL-VIEWPORT OVERLAY ROUTE (#page-channel)
   ══════════════════════════════════════════════════════════════════════════════ */
