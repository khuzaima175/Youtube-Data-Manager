/* ══════════════════════════════════════════════════════════════════════════════
   YT TRACKER — DEEP DIVE FORENSICS ENGINE
   ══════════════════════════════════════════════════════════════════════════════ */

window._fullVidsCache = window._fullVidsCache || {};
let _ddSelectedPulseWeek = null;
let _ddPulseBuckets = [];
let _ddPulseChId = null;
let _ddVidSearchQuery = '';
let _ddCompareMetric = 'subscribers_raw';
let _ddSelectedTopic = null;

function _getFullVidsCached(chId) {
  if (window._fullVidsCache[chId]?.length) return window._fullVidsCache[chId];
  try {
    const raw = JSON.parse(localStorage.getItem('yt_fullvids_' + chId) || 'null');
    if (raw && Array.isArray(raw.vids) && raw.vids.length && (Date.now() - (raw.ts || 0)) < 4 * 3600 * 1000) {
      window._fullVidsCache[chId] = raw.vids;
      return raw.vids;
    }
  } catch { }
  return null;
}

async function ensureFullChannelVideos(chId, force = false) {
  if (!chId) return [];
  const existing = !force ? _getFullVidsCached(chId) : null;
  if (existing && existing.length) {
    const statusEl = document.getElementById('ddCatalogStatus');
    if (statusEl && ddChannelId === chId) {
      statusEl.textContent = `${existing.length} videos loaded`;
      statusEl.className = 'idea-badge gem';
    }
    return existing;
  }

  const statusEl = document.getElementById('ddCatalogStatus');
  if (statusEl && ddChannelId === chId) {
    statusEl.textContent = 'Loading full catalog…';
    statusEl.className = 'idea-badge rising';
  }

  try {
    const r = await apiFetch(`/api/channels/${chId}/videos/full`);
    if (!r.ok) throw new Error('full catalog unavailable');
    const vids = await r.json();
    if (!Array.isArray(vids) || !vids.length) throw new Error('empty catalog');

    window._fullVidsCache[chId] = vids;
    try { localStorage.setItem('yt_fullvids_' + chId, JSON.stringify({ ts: Date.now(), vids })); } catch { }

    const ch = all.find(c => c.id === chId);
    if (typeof _hydrateEnrichRecord === 'function' && ch) {
      _enrichCache[chId] = { ..._hydrateEnrichRecord(ch, { vids }), deepScanned: true };
    }
    if (typeof clearTimingCache === 'function') clearTimingCache();
    if (typeof buildTopicCache === 'function') buildTopicCache();

    if (ddChannelId === chId) {
      ddFullVideos = vids;
      const st = document.getElementById('ddCatalogStatus');
      if (st) {
        st.textContent = `${vids.length} videos loaded`;
        st.className = 'idea-badge gem';
      }
      const metaEl = document.getElementById('ddMeta');
      if (metaEl && ch) {
        metaEl.textContent = `${ch.handle || ''} · ${ch.subscribers} subscribers · ${vids.length} loaded (${ch.total_videos || vids.length} total)`;
      }
      if (ddActiveTab === 'overview') renderDDOverview(ch, true);
      else if (ddActiveTab === 'videos') renderDDVideos(ch);
      else if (ddActiveTab === 'topics') renderDDTopics(ch);
      else if (ddActiveTab === 'growth') renderDDGrowth(ch);
    }
    return vids;
  } catch {
    if (ddChannelId === chId) {
      const st = document.getElementById('ddCatalogStatus');
      const curCount = _enrichCache[chId]?.vids?.length || 0;
      if (st) {
        st.textContent = `${curCount} recent videos (cached)`;
        st.className = 'idea-badge proven';
      }
    }
    return _enrichCache[chId]?.vids || [];
  }
}

async function openDeepDive(channelId, tab = 'overview') {
  const ch = all.find(c => c.id === channelId);
  if (!ch) return;

  const targetTab = tab || 'overview';

  ddChannelId = channelId;
  ddActiveTab = targetTab;
  _ddSelectedPulseWeek = null;
  _ddSelectedTopic = null;
  _ddVidSearchQuery = '';
  const fullCached = _getFullVidsCached(channelId);
  ddFullVideos = fullCached || _enrichCache[channelId]?.vids || null;
  ddSnapshots = null;
  ddVidPage = 0;
  ddVidList = [];

  const logoWrap = document.getElementById('ddLogoWrap');
  const nameEl = document.getElementById('ddName');
  const metaEl = document.getElementById('ddMeta');
  const actsEl = document.getElementById('ddActions');
  const col = colorOf(ch);

  if (logoWrap) {
    logoWrap.innerHTML = ch.logo_url
      ? `<img class="dd-avatar" src="${esc(proxyImg(ch.logo_url))}" style="border-color:${col}" alt="">`
      : `<div class="dd-avatar" style="background:var(--bg-3);border-color:${col};display:flex;align-items:center;justify-content:center;font-weight:700">${(ch.name || '?')[0]}</div>`;
  }
  if (nameEl) nameEl.textContent = ch.name || '';
  if (metaEl) metaEl.textContent = `${ch.handle || ''} · ${ch.subscribers} subscribers · ${ch.total_videos} videos`;

  const inCompare = compareSet.includes(ch.id) || ch.is_primary;
  if (actsEl) {
    actsEl.innerHTML = `
      <span id="ddCatalogStatus" class="idea-badge ${fullCached ? 'gem' : 'rising'}" style="font-size:11px">${fullCached ? `${fullCached.length} videos loaded` : 'Syncing full catalog…'}</span>
      ${!ch.is_primary ? `<button type="button" class="btn btn-gh btn-sm" onclick="setPrimary('${esc(ch.id)}')"><i data-lucide="star" style="width:13px;height:13px"></i> Set Mine</button>` : ''}
      <button type="button" class="btn ${inCompare ? 'btn-acc' : 'btn-gh'} btn-sm" onclick="toggleCompare('${esc(ch.id)}')">
        <i data-lucide="${inCompare ? 'check' : 'git-compare'}" style="width:13px;height:13px"></i> ${inCompare ? 'In Compare' : '+ Compare'}
      </button>
      <button type="button" class="icon-btn" aria-label="Refresh full channel catalog" title="Reload full channel catalog" onclick="ensureFullChannelVideos('${esc(ch.id)}', true)"><i data-lucide="refresh-cw" style="width:13px;height:13px"></i></button>
      <button type="button" class="icon-btn" aria-label="Close channel deep dive" title="Close deep dive (Esc)" onclick="closeDeepDive()"><i data-lucide="x" style="width:14px;height:14px"></i></button>`;
  }

  const ddEl = document.getElementById('page-channel');
  if (ddEl) {
    ddEl.classList.add('open');
    document.body.style.overflow = 'hidden';
  }

  achievementsState.inspectionsCount = (achievementsState.inspectionsCount || 0) + 1;
  saveAchievements();
  checkAchievements();

  switchDDTab(targetTab);
  if (!fullCached) {
    ensureFullChannelVideos(channelId);
  }
  if (window.lucide) window.lucide.createIcons();
  serializeStateToHash();
}

function closeDeepDive() {
  const ddEl = document.getElementById('page-channel');
  if (ddEl) {
    ddEl.classList.remove('open');
    document.body.style.overflow = '';
  }
  ddChannelId = null;
  serializeStateToHash();
}

function switchDDTab(tab = 'overview') {
  const targetTab = tab || 'overview';
  ddActiveTab = targetTab;
  // Persist last tab per channel
  if (ddChannelId) localStorage.setItem('dd_tab_' + ddChannelId, targetTab);

  document.querySelectorAll('#ddTabsWrap .tab').forEach(t => t.classList.remove('on'));
  document.querySelectorAll('.dd-panel').forEach(p => p.classList.remove('on'));

  const tabBtn = document.getElementById('ddTab-' + targetTab);
  const panelEl = document.getElementById('ddPanel-' + targetTab);
  if (tabBtn) {
    tabBtn.classList.add('on');
    requestAnimationFrame(() => {
      try {
        tabBtn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
      } catch { }
    });
  }
  if (panelEl) panelEl.classList.add('on');

  const ch = all.find(c => c.id === ddChannelId);
  if (!ch) return;

  serializeStateToHash();

  if (targetTab === 'overview') renderDDOverview(ch);
  if (targetTab === 'videos') renderDDVideos(ch);
  if (targetTab === 'growth') renderDDGrowth(ch);
  if (targetTab === 'compare') renderDDCompare(ch);
  if (targetTab === 'topics') renderDDTopics(ch);
}

async function renderDDOverview(ch, preserveSelection = false) {
  const panel = document.getElementById('ddPanel-overview');
  if (!panel) return;

  if (!preserveSelection) {
    panel.innerHTML = `
      <div class="dd-overview-bento">
        <div class="dd-overview-left">
          <div class="dd-kpi-strip">
            <div class="skel skel-tile"></div>
            <div class="skel skel-tile"></div>
            <div class="skel skel-tile"></div>
            <div class="skel skel-tile"></div>
          </div>
          <div class="skel skel-card" style="height:180px"></div>
          <div class="skel skel-card" style="height:220px"></div>
        </div>
        <div style="display:flex;flex-direction:column;gap:16px">
          <div class="skel skel-card" style="height:140px"></div>
          <div class="skel skel-card" style="height:160px"></div>
        </div>
      </div>`;
  }

  const en = await enrich(ch.id) || {};
  const fullVids = _getFullVidsCached(ch.id);
  const vids = (fullVids && fullVids.length)
    ? fullVids
    : ((en.vids && Array.isArray(en.vids) && en.vids.length) ? en.vids : (ch.video?.id ? [ch.video] : []));
  const allLong = vids.filter(v => !isYouTubeShort(v));
  const poolForTop = allLong.length ? allLong : vids;
  const top5 = [...poolForTop].sort((a, b) => (parseInt(b.view_count ?? b.views_raw ?? 0) || 0) - (parseInt(a.view_count ?? a.views_raw ?? 0) || 0)).slice(0, 5);
  const maxTopViews = top5.length ? Math.max(...top5.map(v => parseInt(v.view_count ?? v.views_raw ?? 0) || 0)) : 1;

  const subCount = ch.subscriber_count ?? ch.subscribers_raw ?? 0;
  const totalVws = ch.total_views_raw ?? 0;
  const audienceRatio = totalVws > 0 ? ((subCount / totalVws) * 100).toFixed(1) : null;
  const engRate = en.engagement ?? 0;

  let cadenceStr = '—';
  if (poolForTop.length >= 2) {
    const timestamps = poolForTop.map(v => new Date(v.published_at || v.date || 0).getTime()).filter(t => t > 0);
    if (timestamps.length >= 2) {
      const oldest = Math.min(...timestamps);
      const mos = Math.max(1, (Date.now() - oldest) / (30 * 864e5));
      cadenceStr = (poolForTop.length / mos).toFixed(1) + '/mo';
    }
  }

  // Compute exact 90-day stats matching the 13-week Pulse bars
  _ddPulseChId = ch.id;
  const pulseSvg = buildPulseChart(vids, colorOf(ch));
  const cutoff90 = Date.now() - (91 * 864e5);
  const last90Vids = vids.filter(v => {
    const t = new Date(v.published_at || v.date || 0).getTime();
    return t >= cutoff90;
  });
  const last90Views = last90Vids.reduce((s, v) => s + (parseInt(v.view_count ?? v.views_raw ?? 0) || 0), 0);
  const best90 = [...last90Vids].sort((a, b) => (parseInt(b.view_count ?? b.views_raw ?? 0) || 0) - (parseInt(a.view_count ?? a.views_raw ?? 0) || 0))[0];

  if (ddChannelId !== ch.id) return;

  panel.innerHTML = `
    <div class="dd-overview-bento rev in">
      <div class="dd-overview-left">
        <div class="dd-kpi-strip">
          <div class="tile">
            <span class="lbl">Subscribers</span>
            <span class="val num">${esc(ch.subscribers)}</span>
            <span class="foot">${sparkSVG(en.sp30, 75, 18, 'var(--accent)')}</span>
          </div>
          <div class="tile">
            <span class="lbl">Total Views</span>
            <span class="val num">${esc(ch.total_views)}</span>
            <span class="foot">${fmtN(en.medianViews || ch.avg_views_raw)} typical</span>
          </div>
          <div class="tile">
            <span class="lbl">Avg Views</span>
            <span class="val num">${esc(ch.avg_views)}</span>
            <span class="foot"><span style="font-size:11px;color:var(--text-3)">catalog average</span></span>
          </div>
          <div class="tile">
            <span class="lbl">Subs ÷ Views</span>
            <span class="val num">${audienceRatio !== null ? audienceRatio + '%' : '—'}</span>
            <span class="foot"><span style="font-size:11px;color:var(--text-3)">audience ratio</span></span>
          </div>
        </div>

        <div class="dd-pulse-card" style="background:var(--surface-1);border:1px solid var(--border);border-radius:var(--r-md);padding:18px">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px;flex-wrap:wrap">
            <div>
              <div style="font-size:13.5px;font-weight:700;color:var(--text-1);display:flex;align-items:center;gap:6px;cursor:help" data-tip="upload_pulse">
                <i data-lucide="activity" style="width:15px;height:15px;color:var(--accent)"></i>
                <span>90-Day Upload Pulse</span>
              </div>
              <div style="font-size:11.5px;color:var(--text-3);margin-top:2px">Click any bar to show only that week's videos below</div>
            </div>
            <div class="mono" style="font-size:12px;color:var(--text-2);font-weight:600">${last90Vids.length} upload${last90Vids.length === 1 ? '' : 's'} in last 90d</div>
          </div>
          <div id="ddPulseSvgWrap">${pulseSvg}</div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:12px;font-size:12px;color:var(--text-3);padding-top:10px;border-top:1px solid var(--border);flex-wrap:wrap">
            <span>90-day views: <strong class="num" style="color:var(--text-1)">${fmtN(last90Views)}</strong></span>
            ${best90 ? `<span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:340px" title="${esc(best90.title)}">Top in 90d: <strong style="color:var(--text-2)">${esc(best90.title)}</strong></span>` : ''}
          </div>
        </div>

        <div class="card" id="ddOverviewVideosCard" style="padding:18px">
          ${_renderDDOverviewVideosContent(ch, vids, top5, maxTopViews)}
        </div>
      </div>

      <div class="dd-overview-right">
        <div class="card" style="padding:18px;gap:12px">
          <div style="font-size:13px;font-weight:600;color:var(--text-1);display:flex;align-items:center;gap:6px">
            <i data-lucide="info" style="width:15px;height:15px;color:var(--accent)"></i>
            <span>About Channel</span>
          </div>
          <p style="font-size:12.5px;color:var(--text-2);line-height:1.5;display:-webkit-box;-webkit-line-clamp:5;-webkit-box-orient:vertical;overflow:hidden">
            ${esc(ch.description || 'No description available for this channel.')}
          </p>
          <div style="display:flex;flex-direction:column;gap:8px;padding-top:10px;border-top:1px solid var(--border);font-size:12px">
            <div style="display:flex;justify-content:space-between"><span style="color:var(--text-3)">Country</span><span>${esc(ch.country || 'Global')}</span></div>
            <div style="display:flex;justify-content:space-between"><span style="color:var(--text-3)">Joined</span><span>${ch.created || '—'}</span></div>
            <div style="display:flex;justify-content:space-between"><span style="color:var(--text-3)">Catalog Loaded</span><span class="mono">${vids.length} videos</span></div>
          </div>
          <a href="https://www.youtube.com/${esc(ch.handle || 'channel/' + ch.id)}" target="_blank" rel="noopener" class="btn btn-gh btn-sm" style="width:100%;margin-top:4px">
            <i data-lucide="external-link" style="width:13px;height:13px"></i> Open on YouTube
          </a>
        </div>

        <div class="card" style="padding:18px;gap:12px">
          <div style="font-size:13px;font-weight:600;color:var(--text-1);display:flex;align-items:center;gap:6px">
            <i data-lucide="heart-pulse" style="width:15px;height:15px;color:var(--accent)"></i>
            <span>Channel Health &amp; Forensics</span>
          </div>

          <div style="display:flex;flex-direction:column;gap:10px;font-size:12.5px">
            <div style="display:flex;justify-content:space-between;align-items:center">
              <span style="color:var(--text-3)">Engagement Rate</span>
              <span class="num" style="font-weight:500;color:${engRate >= 4 ? 'var(--pos)' : 'var(--text-1)'}">${engRate > 0 ? engRate + '%' : '—'}</span>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center">
              <span style="color:var(--text-3)">Upload Cadence</span>
              <span class="num" style="font-weight:500;color:var(--text-1)">${cadenceStr}</span>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center">
              <span style="color:var(--text-3)">Upload Streak</span>
              <span class="num" style="font-weight:500;color:var(--text-1)">${(en.streak || 0) > 0 ? en.streak + ' week' + ((en.streak || 0) !== 1 ? 's' : '') : '—'}</span>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center">
              <span style="color:var(--text-3)">Total Videos</span>
              <span class="num" style="font-weight:500;color:var(--text-1)">${esc(ch.total_videos || '—')}</span>
            </div>
          </div>
        </div>
      </div>
    </div>`;

  if (window.lucide) window.lucide.createIcons();
}

function _renderDDOverviewVideosContent(ch, allVids, top5, maxTopViews) {
  if (_ddSelectedPulseWeek !== null && _ddPulseBuckets[_ddSelectedPulseWeek]) {
    const b = _ddPulseBuckets[_ddSelectedPulseWeek];
    const weekVids = b.videos || [];
    return `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:14px;flex-wrap:wrap">
        <div style="font-size:13.5px;font-weight:700;color:var(--text-1);display:flex;align-items:center;gap:8px">
          <i data-lucide="calendar-days" style="width:15px;height:15px;color:var(--accent)"></i>
          <span>Week ${b.idx + 1} (${esc(b.label)}) · ${weekVids.length} upload${weekVids.length === 1 ? '' : 's'}</span>
        </div>
        <button type="button" class="btn btn-gh btn-sm" onclick="selectDDPulseWeek(${b.idx})">Show Top Performing ×</button>
      </div>
      ${weekVids.length ? `
        <div class="dd-week-vids-grid">
          ${weekVids.map((v, idx) => {
            const vc = parseInt(v.view_count ?? v.views_raw ?? 0) || 0;
            const vid = v.id || v.video_id || '';
            const url = v.url || `https://www.youtube.com/watch?v=${vid}`;
            const eng = calcEngagementRate(v.like_count, v.comment_count, vc);
            const isShort = isYouTubeShort(v);
            const firstTok = (typeof topicTokens === 'function' ? topicTokens(v.title || '')[0] : '') || v.title || '';
            return `
              <article class="vid-card spot-card is-visible">
                <a class="vid-thumb-box" href="${esc(url)}" target="_blank" rel="noopener">
                  <img src="${esc(ytThumb(v))}" data-vid="${esc(vid)}" alt="" onerror="ytThumbError(this, '${esc(vid)}')">
                  <div class="vid-thumb-fallback"><i data-lucide="film"></i><span>Preview unavailable</span></div>
                  ${isShort ? '<span class="vid-perf-pill rising">Short</span>' : ''}
                  ${v.duration ? `<span class="vid-dur-pill">${esc(v.duration)}</span>` : ''}
                </a>
                <div class="vid-card-body">
                  <a class="vid-card-title" href="${esc(url)}" target="_blank" rel="noopener" title="${esc(v.title)}">${esc(v.title)}</a>
                  <div class="vid-card-meta">
                    <span class="mono" style="color:var(--text-1);font-weight:600">${fmtN(vc)} views</span>
                    <span>${ago(v.published_at || v.date)}</span>
                  </div>
                  <div class="vid-card-actions">
                    <span class="mono" style="font-size:11px;color:var(--pos)">${eng !== null ? eng + '% eng' : ''}</span>
                    <button type="button" class="btn btn-gh btn-sm" style="padding:4px 9px;font-size:11px" onclick="closeDeepDive();openBlueprintWithTopic('${esc(firstTok)}', '${esc(v.title)}')">Blueprint</button>
                  </div>
                </div>
              </article>`;
          }).join('')}
        </div>` : `<div style="padding:20px;text-align:center;color:var(--text-3);font-size:12.5px">No uploads recorded in Week ${b.idx + 1} (${esc(b.label)}).</div>`}`;
  }

  return `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:12px">
      <div style="font-size:13.5px;font-weight:700;color:var(--text-1);display:flex;align-items:center;gap:6px">
        <i data-lucide="trending-up" style="width:15px;height:15px;color:var(--accent)"></i>
        <span>Top Performing Videos</span>
      </div>
      <button type="button" class="btn btn-gh btn-sm" onclick="switchDDTab('videos')">Browse All ${allVids.length} →</button>
    </div>
    <div style="display:flex;flex-direction:column;gap:4px">
      ${top5.map((v, i) => {
        const vc = parseInt(v.view_count ?? v.views_raw ?? 0) || 0;
        const eng = calcEngagementRate(v.like_count, v.comment_count, vc);
        const vid = v.id || v.video_id || '';
        const url = v.url || `https://www.youtube.com/watch?v=${vid}`;
        return `
          <a href="${esc(url)}" target="_blank" rel="noopener" style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 0;border-bottom:1px solid var(--border);text-decoration:none">
            <span class="mono" style="font-size:12px;color:var(--text-3);width:22px;text-align:center">#${i + 1}</span>
            <div class="vid-thumb-box" style="width:76px;height:43px;border-radius:6px;flex-shrink:0">
              <img src="${esc(ytThumb(v))}" data-vid="${esc(vid)}" alt="" onerror="ytThumbError(this, '${esc(vid)}')">
              <div class="vid-thumb-fallback"></div>
            </div>
            <div style="flex:1;min-width:0">
              <div style="font-size:13px;font-weight:500;color:var(--text-1);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(v.title)}</div>
              <div style="font-size:11px;color:var(--text-3);margin-top:2px">${ago(v.published_at || v.date)}</div>
            </div>
            <div style="text-align:right;flex-shrink:0">
              <div class="num" style="font-size:13px;font-weight:600;color:var(--text-1)">${fmtN(vc)}</div>
              ${eng !== null ? `<span style="font-size:11px;color:var(--text-3)">${eng}% eng</span>` : ''}
            </div>
          </a>`;
      }).join('')}
    </div>`;
}

function selectDDPulseWeek(weekIdx) {
  _ddSelectedPulseWeek = (_ddSelectedPulseWeek === weekIdx) ? null : weekIdx;
  const svgWrap = document.getElementById('ddPulseSvgWrap');
  const ch = all.find(c => c.id === (_ddPulseChId || ddChannelId));
  if (svgWrap && _ddPulseBuckets.length) {
    svgWrap.querySelectorAll('.pulse-bar-group').forEach((g, idx) => {
      g.classList.toggle('is-selected', _ddSelectedPulseWeek === idx);
      g.classList.toggle('is-dimmed', _ddSelectedPulseWeek !== null && _ddSelectedPulseWeek !== idx);
    });
  }
  const card = document.getElementById('ddOverviewVideosCard');
  if (card && ch) {
    const full = _getFullVidsCached(ch.id) || _enrichCache[ch.id]?.vids || [];
    const pool = full.filter(v => !isYouTubeShort(v));
    const topPool = pool.length ? pool : full;
    const top5 = [...topPool].sort((a, b) => (parseInt(b.view_count ?? b.views_raw ?? 0) || 0) - (parseInt(a.view_count ?? a.views_raw ?? 0) || 0)).slice(0, 5);
    const maxTop = top5.length ? Math.max(...top5.map(v => parseInt(v.view_count ?? v.views_raw ?? 0) || 0)) : 1;
    card.innerHTML = _renderDDOverviewVideosContent(ch, full, top5, maxTop);
    if (window.lucide) window.lucide.createIcons();
    if (window.Reveal) window.Reveal.init();
  }
}

function buildPulseChart(vids, col) {
  if (!vids || !vids.length) {
    _ddPulseBuckets = [];
    return '<div style="padding:20px;text-align:center;color:var(--text-3);font-size:12px">No video data to chart.</div>';
  }

  const now = Date.now();
  const weeks = 13;
  const weekMs = 7 * 864e5;
  const buckets = Array.from({ length: weeks }, (_, i) => {
    const startMs = now - (weeks - i) * weekMs;
    const endMs = startMs + weekMs;
    const startD = new Date(startMs);
    const endD = new Date(endMs);
    const startStr = startD.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    const endStr = endD.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    return {
      idx: i,
      count: 0,
      totalViews: 0,
      videos: [],
      startMs,
      endMs,
      label: `${startStr} – ${endStr}`
    };
  });

  vids.forEach(v => {
    const pub = new Date(v.published_at || v.date || 0).getTime();
    if (!pub) return;
    const vc = parseInt(v.view_count ?? v.views_raw ?? 0) || 0;
    const idx = buckets.findIndex((b, i) => pub >= b.startMs && (i === weeks - 1 || pub < buckets[i + 1].startMs));
    if (idx >= 0) {
      buckets[idx].count++;
      buckets[idx].totalViews += vc;
      buckets[idx].videos.push(v);
    }
  });

  buckets.forEach(b => b.videos.sort((a, c) => (parseInt(c.view_count ?? c.views_raw ?? 0) || 0) - (parseInt(a.view_count ?? a.views_raw ?? 0) || 0)));
  _ddPulseBuckets = buckets;

  const maxC = Math.max(...buckets.map(b => b.count), 1);
  const W = 600, H = 68, padL = 4, padR = 4, padT = 6, padB = 4;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const bW = Math.floor(plotW / weeks) - 4;

  let bars = '';
  buckets.forEach((b, i) => {
    const h = b.count > 0 ? Math.max(8, Math.round((b.count / maxC) * plotH)) : 4;
    const x = padL + i * (plotW / weeks);
    const y = padT + plotH - h;
    const isSel = _ddSelectedPulseWeek === i;
    const isDim = _ddSelectedPulseWeek !== null && !isSel;
    const opacity = b.count > 0 ? (isDim ? 0.28 : 0.9) : 0.18;
    const isLatest = i === weeks - 1;
    const barLabel = isLatest ? `This week (${b.label})` : `Week ${i + 1} (${b.label})`;
    const tipHtml = `
      <div style="font-weight:600;color:var(--text-1);margin-bottom:2px">${esc(barLabel)}</div>
      <div style="color:var(--accent);font-weight:500">${b.count} upload${b.count !== 1 ? 's' : ''}</div>
      ${b.totalViews > 0 ? `<div style="color:var(--text-3);font-size:11px;margin-top:2px">${fmtN(b.totalViews)} views · Click to filter videos</div>` : ''}
    `.trim();

    bars += `
      <g class="pulse-bar-group ${isSel ? 'is-selected' : ''} ${isDim ? 'is-dimmed' : ''}" onclick="selectDDPulseWeek(${i})" data-tip-custom="${esc(tipHtml)}" style="cursor:pointer">
        <rect class="pulse-bar" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bW}" height="${h}" rx="3" fill="var(--accent)" opacity="${opacity}">
          <title>${esc(barLabel)}: ${b.count} uploads</title>
        </rect>
        <rect x="${x.toFixed(1)}" y="${padT}" width="${bW}" height="${plotH}" fill="transparent" />
      </g>`;
  });

  return `
    <div style="width:100%;overflow:hidden;border-radius:var(--r-sm);background:var(--surface-2);padding:10px">
      <svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" style="display:block;overflow:visible">
        ${bars}
      </svg>
      <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--text-3);margin-top:6px">
        <span>13 weeks ago</span>
        <span>Today</span>
      </div>
    </div>`;
}

/* ── Deep Dive Tab 2: Videos (Rebuilt) ────────────────────────────────────── */
async function renderDDVideos(ch) {
  const panel = document.getElementById('ddPanel-videos');
  if (!panel) return;

  ddVidFilter = localStorage.getItem('dd_vid_filter_' + ch.id) || 'longform';
  ddVidPreset = localStorage.getItem('dd_vid_sort_' + ch.id) || 'recent';
  ddVidPage = 0;

  let allVids = _getFullVidsCached(ch.id)
    || ((_enrichCache[ch.id]?.vids && _enrichCache[ch.id].vids.length) ? _enrichCache[ch.id].vids : null)
    || (Array.isArray(ddFullVideos) ? ddFullVideos : []);

  if (!allVids.length) {
    allVids = await ensureFullChannelVideos(ch.id);
  } else if (!_getFullVidsCached(ch.id)) {
    ensureFullChannelVideos(ch.id);
  }

  ddFullVideos = allVids;
  if (ddChannelId !== ch.id || ddActiveTab !== 'videos') return;

  const longForm = allVids.filter(v => !isYouTubeShort(v));
  const shorts = allVids.filter(v => isYouTubeShort(v));
  const totalViews = allVids.reduce((s, v) => s + (parseInt(v.view_count ?? v.views_raw ?? 0) || 0), 0);
  const avgViews = allVids.length ? Math.round(totalViews / allVids.length) : 0;
  const bestViews = allVids.length ? Math.max(...allVids.map(v => parseInt(v.view_count ?? v.views_raw ?? 0) || 0)) : 0;
  const col = colorOf(ch);

  const detectedSeries = detectSeries(allVids);
  const seriesStripHtml = detectedSeries.length ? `
    <div class="dd-series-strip" style="margin-bottom:14px;padding:12px 16px;background:var(--bg-3);border:1px solid var(--line-1);border-radius:var(--r-m)">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
        <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:var(--t2);display:flex;align-items:center;gap:6px">
          <i data-lucide="layers" style="width:14px;height:14px;color:var(--accent)"></i> Series Detector
        </div>
        <span style="font-size:10.5px;color:var(--t3)">${detectedSeries.length} active franchise${detectedSeries.length !== 1 ? 's' : ''}</span>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fill, minmax(220px, 1fr));gap:8px">
        ${detectedSeries.map(s => `
          <div class="dd-series-card" style="background:var(--bg-2);border:1px solid var(--line-1);border-radius:var(--r-s);padding:8px 10px">
            <div style="font-size:12px;font-weight:700;color:var(--t1);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(s.name)}</div>
            <div style="display:flex;align-items:center;justify-content:space-between;margin-top:4px">
              <span style="font-size:10.5px;color:var(--t3)">${s.count} episodes</span>
              <span class="badge ${s.status === 'double_down' ? 'bdg-gr' : s.status === 'diminishing' ? 'bdg-rd' : 'bdg-dim'}" style="font-size:9.5px">
                ${s.status === 'double_down' ? '▲ Double Down' : s.status === 'diminishing' ? '▼ Fading' : '• Steady'} (${s.ratio}×)
              </span>
            </div>
          </div>`).join('')}
      </div>
    </div>` : '';

  panel.innerHTML = `
    <div class="card rev">
      <div class="dd-vid-filter-bar" style="gap:12px">
        <div class="dd-vid-filter-top" style="flex-wrap:wrap;gap:10px">
          <div class="vid-seg" id="ddVidFormatSeg">
            <button type="button" class="vid-seg-btn ${ddVidFilter === 'all' ? 'on' : ''}"     onclick="setDDVidFilter('all','${esc(ch.id)}')">All ${allVids.length}</button>
            <button type="button" class="vid-seg-btn ${ddVidFilter === 'longform' ? 'on' : ''}" onclick="setDDVidFilter('longform','${esc(ch.id)}')">Long-form ${longForm.length}</button>
            <button type="button" class="vid-seg-btn ${ddVidFilter === 'shorts' ? 'on' : ''}"   onclick="setDDVidFilter('shorts','${esc(ch.id)}')">Shorts ${shorts.length}</button>
          </div>
          <div class="vid-seg" id="ddVidSortSeg">
            <button type="button" class="vid-seg-btn ${ddVidPreset === 'recent' ? 'on' : ''}" onclick="setDDVidSort('recent','${esc(ch.id)}')">Newest</button>
            <button type="button" class="vid-seg-btn ${ddVidPreset === 'views' ? 'on' : ''}"  onclick="setDDVidSort('views','${esc(ch.id)}')">Most Viewed</button>
            <button type="button" class="vid-seg-btn ${ddVidPreset === 'vel' ? 'on' : ''}"    onclick="setDDVidSort('vel','${esc(ch.id)}')">Velocity</button>
          </div>
          <div style="position:relative;flex:1;min-width:190px;max-width:280px">
            <i data-lucide="search" style="width:14px;height:14px;color:var(--text-3);position:absolute;left:10px;top:50%;transform:translateY(-50%)"></i>
            <input id="ddVidSearchInput" type="text" value="${esc(_ddVidSearchQuery)}" oninput="setDDVidSearch(this.value, '${esc(ch.id)}')"
              placeholder="Search ${allVids.length} videos…"
              style="width:100%;padding:7px 10px 7px 32px;background:var(--surface-2);border:1px solid var(--border);border-radius:10px;color:var(--text-1);font-size:12.5px;outline:none" />
          </div>
        </div>
        <div class="dd-vid-ctx-chips" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <span class="badge bdg-dim">Total ${fmtN(totalViews)} views</span>
          <span class="badge bdg-dim">Avg ${fmtN(avgViews)}</span>
          <span class="badge bdg-dim">Best ${fmtN(bestViews)}</span>
        </div>
      </div>

      ${seriesStripHtml}

      <div id="ddVidListContainer" class="vid-card-grid">
        ${renderDDVideoRows(allVids, ddVidFilter, ddVidPreset, 0, col, ch.id)}
      </div>
      <div id="ddVidLoadMore"></div>
    </div>`;

  if (window.lucide) window.lucide.createIcons();
  panel.querySelectorAll('.rev, .reveal-card').forEach(r => r.classList.add('in', 'is-visible'));
  updateDDLoadMore(ch.id, col);
}

function setDDVidSearch(q, chId) {
  _ddVidSearchQuery = q || '';
  ddVidPage = 0;
  const c = document.getElementById('ddVidListContainer');
  const col = colorOf(all.find(x => x.id === chId) || all[0]);
  if (c) {
    c.innerHTML = renderDDVideoRows(ddFullVideos || [], ddVidFilter, ddVidPreset, 0, col, chId);
    if (window.lucide) window.lucide.createIcons();
  }
  updateDDLoadMore(chId, col);
}

function setDDVidFilter(f, chId) {
  ddVidFilter = f;
  ddVidPage = 0;
  localStorage.setItem('dd_vid_filter_' + chId, f);
  document.querySelectorAll('#ddVidFormatSeg .vid-seg-btn').forEach(b => b.classList.toggle('on', b.textContent.startsWith(f === 'all' ? 'All' : f === 'longform' ? 'Long' : 'Shorts')));
  const c = document.getElementById('ddVidListContainer');
  const col = colorOf(all.find(x => x.id === chId) || all[0]);
  if (c) flip(c, () => { c.innerHTML = renderDDVideoRows(ddFullVideos || [], f, ddVidPreset, 0, col, chId); });
  if (window.lucide) window.lucide.createIcons();
  updateDDLoadMore(chId, col);
}

function setDDVidSort(s, chId) {
  ddVidPreset = s;
  ddVidPage = 0;
  localStorage.setItem('dd_vid_sort_' + chId, s);
  document.querySelectorAll('#ddVidSortSeg .vid-seg-btn').forEach(b => b.classList.toggle('on', b.textContent.includes(s === 'recent' ? 'Newest' : s === 'views' ? 'Viewed' : 'Velocity')));
  const c = document.getElementById('ddVidListContainer');
  const col = colorOf(all.find(x => x.id === chId) || all[0]);
  if (c) flip(c, () => { c.innerHTML = renderDDVideoRows(ddFullVideos || [], ddVidFilter, s, 0, col, chId); });
  if (window.lucide) window.lucide.createIcons();
  updateDDLoadMore(chId, col);
}

function getDDVidSorted(vids, formatFilter, sortPreset) {
  let list = formatFilter === 'longform' ? vids.filter(v => !isYouTubeShort(v))
    : formatFilter === 'shorts' ? vids.filter(v => isYouTubeShort(v))
      : [...vids];
  if (_ddVidSearchQuery) {
    const q = _ddVidSearchQuery.toLowerCase();
    list = list.filter(v => (v.title || '').toLowerCase().includes(q));
  }
  if (sortPreset === 'views') {
    list.sort((a, b) => (parseInt(b.view_count ?? b.views_raw ?? 0)) - (parseInt(a.view_count ?? a.views_raw ?? 0)));
  } else if (sortPreset === 'vel') {
    list.sort((a, b) => raceVelOf(b) - raceVelOf(a));
  } else {
    list.sort((a, b) => new Date(b.published_at || b.date) - new Date(a.published_at || a.date));
  }
  return list;
}

function _ddVideoCardHtml(v, i, chId, maxVc, myTopVids, isRival) {
  const vc = parseInt(v.view_count ?? v.views_raw ?? 0) || 0;
  const vel = Math.round(raceVelOf(v));
  const eng = calcEngagementRate(v.like_count, v.comment_count, vc);
  const isShort = isYouTubeShort(v);
  const pub = v.published_at || v.date;
  const dur = v.duration || '';
  const vid = v.id || v.video_id || '';
  const url = v.url || `https://www.youtube.com/watch?v=${vid}`;
  const engColor = eng !== null ? (eng >= 4 ? 'var(--pos)' : eng >= 2 ? 'var(--amber)' : 'var(--text-3)') : 'var(--text-3)';
  const copycat = isRival ? detectCopycatsForVideo(v, myTopVids) : null;

  return `
    <article class="vid-card spot-card reveal-card is-visible" style="--i: ${i % 9}">
      <a class="vid-thumb-box" href="${esc(url)}" target="_blank" rel="noopener">
        <img src="${esc(ytThumb(v))}" data-vid="${esc(vid)}" alt="" onerror="ytThumbError(this, '${esc(vid)}')">
        <div class="vid-thumb-fallback"><i data-lucide="film"></i><span>Preview unavailable</span></div>
        ${isShort ? '<span class="vid-perf-pill rising">Short</span>' : ''}
        ${dur ? `<span class="vid-dur-pill">${esc(dur)}</span>` : ''}
      </a>
      <div class="vid-card-body">
        <a class="vid-card-title" href="${esc(url)}" target="_blank" rel="noopener" title="${esc(v.title)}">${esc(v.title)}</a>
        <div class="vid-card-meta">
          <span class="mono" style="color:var(--text-1);font-weight:600">${fmtN(vc)} views</span>
          <span>${ago(pub)}</span>
        </div>
        <div class="vid-card-actions">
          <span class="mono" style="font-size:11px;color:var(--amber)">+${fmtN(vel)}/d</span>
          <span class="mono" style="font-size:11px;color:${engColor}">${eng !== null ? eng + '% eng' : ''}</span>
        </div>
        ${copycat ? `<div style="font-size:10.5px;color:var(--amber);margin-top:2px">${copycat.overlapPct}% topic overlap with yours</div>` : ''}
      </div>
    </article>`;
}

function renderDDVideoRows(vids, formatFilter, sortPreset, page, col, chId) {
  const list = getDDVidSorted(vids, formatFilter, sortPreset);
  ddVidList = list;
  const maxVc = list.length ? Math.max(...list.map(v => parseInt(v.view_count ?? v.views_raw ?? 0))) : 1;
  const PAGE = 12;
  const slice = list.slice(0, (page + 1) * PAGE);

  if (!slice.length) return '<div style="color:var(--text-3);padding:24px;text-align:center;grid-column:1/-1">No videos matching filters.</div>';

  const primary = all.find(c => c.is_primary) || all[0];
  const primaryId = primary?.id;
  const isRival = chId && chId !== primaryId;
  const myTopVids = (isRival && _enrichCache[primaryId]?.vids) ? _enrichCache[primaryId].vids.slice(0, 20) : [];

  return slice.map((v, i) => _ddVideoCardHtml(v, i, chId, maxVc, myTopVids, isRival)).join('');
}

function updateDDLoadMore(chId, col) {
  const btn = document.getElementById('ddVidLoadMore');
  if (!btn) return;
  const PAGE = 12;
  const total = ddVidList.length;
  const shown = (ddVidPage + 1) * PAGE;
  const remaining = Math.max(0, total - shown);
  if (remaining <= 0) { btn.innerHTML = ''; return; }
  btn.innerHTML = `
    <button type="button" class="dd-loadmore-btn btn btn-gh btn-sm" onclick="ddLoadMore('${esc(chId)}','${esc(col)}')"
            title="Load more videos">
      <i data-lucide="chevron-down" style="width:15px;height:15px"></i>
      Show ${Math.min(12, remaining)} more (${remaining} left)
    </button>`;
  if (window.lucide) window.lucide.createIcons();
}

function ddLoadMore(chId, col) {
  ddVidPage++;
  const PAGE = 12;
  const list = ddVidList;
  const slice = list.slice(ddVidPage * PAGE, (ddVidPage + 1) * PAGE);
  const maxVc = list.length ? Math.max(...list.map(v => parseInt(v.view_count ?? v.views_raw ?? 0))) : 1;
  const container = document.getElementById('ddVidListContainer');
  if (!container) return;

  const primary = all.find(c => c.is_primary) || all[0];
  const primaryId = primary?.id;
  const isRival = chId && chId !== primaryId;
  const myTopVids = (isRival && _enrichCache[primaryId]?.vids) ? _enrichCache[primaryId].vids.slice(0, 20) : [];

  const offset = ddVidPage * PAGE;
  const newHtml = slice.map((v, ii) => _ddVideoCardHtml(v, offset + ii, chId, maxVc, myTopVids, isRival)).join('');

  const tempDiv = document.createElement('div');
  tempDiv.innerHTML = newHtml;
  while (tempDiv.firstChild) container.appendChild(tempDiv.firstChild);
  if (window.lucide) window.lucide.createIcons();
  updateDDLoadMore(chId, col);
}

/* ── Deep Dive Tab 3: Growth ──────────────────────────────────────────────── */
async function renderDDGrowth(ch) {
  const panel = document.getElementById('ddPanel-growth');
  if (!panel) return;

  panel.innerHTML = `
    <div style="display:flex;align-items:center;gap:10px;color:var(--t3);padding:40px 0">
      <div class="spin"></div> Loading growth trends…
    </div>`;

  if (!ddSnapshots) {
    try {
      const r = await fetch(`/api/snapshots/${ch.id}`);
      const res = await r.json();
      ddSnapshots = Array.isArray(res) ? res : [];
    } catch {
      ddSnapshots = [];
    }
  }

  const snaps = Array.isArray(ddSnapshots) ? ddSnapshots : [];
  const snapsHtml = snaps.length >= 2
    ? `<div class="card">
         <div class="sect-lbl" style="margin:0 0 10px 0">
           <span class="msi">trending_up</span> Historical Growth Timeline (${snaps.length} snapshots)
         </div>
         ${renderSnapshotLineChart(snaps, colorOf(ch))}
       </div>`
    : `<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 16px;border-radius:12px;background:var(--surface-1);border:1px solid var(--border);font-size:12.5px;color:var(--text-2)">
         <span><strong style="color:var(--text-1)">Growth Timeline:</strong> Collecting daily snapshots (${snaps.length} recorded so far) — sync this channel over multiple days to plot its curve.</span>
         <button class="btn btn-gh btn-sm" onclick="refreshOne('${esc(ch.id)}')">Sync Now</button>
       </div>`;

  const heatmapVids = (Array.isArray(ddFullVideos) && ddFullVideos.length)
    ? ddFullVideos
    : (_enrichCache[ch.id]?.vids || []);

  panel.innerHTML = `
    <div class="rev in" style="display:flex;flex-direction:column;gap:18px">
      ${snaps.length >= 2 ? snapsHtml : ''}

      ${renderDDTimingSection(ch)}

      <div class="card" style="padding:18px">
        <div class="sect-lbl" style="margin:0 0 10px 0">
          <span class="msi">calendar_month</span> Upload Activity Heatmap
        </div>
        ${renderCalendarHeatmap(heatmapVids)}
      </div>

      ${snaps.length < 2 ? snapsHtml : ''}
    </div>`;

  panel.querySelectorAll('.rev').forEach(r => r.classList.add('in'));

  panel.querySelectorAll('.snap-dot').forEach(circle => {
    circle.addEventListener('mouseenter', e => {
      const r = e.target.getBoundingClientRect();
      showTip(circle.dataset.tip, r.left + r.width / 2, r.top);
    });
    circle.addEventListener('mouseleave', hideTip);
  });

  panel.querySelectorAll('.cal-cell').forEach(cell => {
    cell.addEventListener('mouseenter', e => {
      const r = e.target.getBoundingClientRect();
      showTip(cell.dataset.tip, r.left + r.width / 2, r.top);
    });
    cell.addEventListener('mouseleave', hideTip);
  });

  attachTimingTooltips(panel);
}

function renderSnapshotLineChart(snaps, col) {
  const sorted = [...snaps].sort((a, b) => a.date.localeCompare(b.date));
  const maxS = Math.max(...sorted.map(s => s.subscribers || 0), 1);
  const minS = Math.min(...sorted.map(s => s.subscribers || 0), 0);
  const rS = maxS - minS || 1;

  const W = 800, H = 130, pad = 24;
  const pts = sorted.map((s, i) => {
    const x = pad + (i / (sorted.length - 1)) * (W - pad * 2);
    const y = H - pad - ((s.subscribers - minS) / rS) * (H - pad * 2);
    return [x, y, s];
  });

  const polyline = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');

  return `
    <svg viewBox="0 0 ${W} ${H}" width="100%" height="130" style="overflow:visible">
      <polyline points="${polyline}" fill="none" stroke="${col}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      ${pts.map(([x, y, s]) => `
        <circle class="snap-dot" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.5" fill="${col}" stroke="var(--bg-2)" stroke-width="1.5"
                data-tip="${s.date}: <strong>${fmtN(s.subscribers)}</strong> subs (${fmtN(s.views)} views)" style="cursor:pointer"/>
      `).join('')}
      <text x="${pad}" y="${H - 4}" font-size="9.5" fill="var(--t3)" font-family="JetBrains Mono">${sorted[0].date}</text>
      <text x="${W - pad}" y="${H - 4}" font-size="9.5" text-anchor="end" fill="var(--t3)" font-family="JetBrains Mono">${sorted[sorted.length - 1].date}</text>
    </svg>`;
}

function renderCalendarHeatmap(vids) {
  if (!vids || !vids.length) return '<div style="color:var(--t3);padding:14px 0">No upload history available.</div>';

  const dateMap = {};
  vids.forEach(v => {
    const d = (v.published_at || v.date || '').slice(0, 10);
    if (d) dateMap[d] = (dateMap[d] || 0) + 1;
  });

  const today = new Date();
  const cols = 52, rows = 7, size = 9, gap = 3;
  const W = cols * (size + gap) + 30, H = rows * (size + gap) + 16;

  let cells = '';
  const startDate = new Date(today);
  startDate.setDate(today.getDate() - (52 * 7) + 1);

  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      const d = new Date(startDate);
      d.setDate(d.getDate() + c * 7 + r);
      if (d > today) continue;
      const iso = d.toISOString().slice(0, 10);
      const count = dateMap[iso] || 0;
      const x = 16 + c * (size + gap);
      const y = r * (size + gap);
      const fill = count === 0 ? 'rgba(255,255,255,0.05)' : count === 1 ? 'rgba(255, 59, 48, 0.38)' : count === 2 ? 'rgba(255, 59, 48, 0.68)' : '#ff3b30';
      cells += `<rect class="cal-cell" x="${x}" y="${y}" width="${size}" height="${size}" rx="2" fill="${fill}" data-tip="${iso}: ${count} uploads" style="cursor:pointer"/>`;
    }
  }

  return `
    <div style="overflow-x:auto">
      <svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}">
        ${cells}
      </svg>
    </div>`;
}

/* ── Deep Dive Tab 4: Interactive Compare Matrix ──────────────────────────── */
function setDDCompareMetric(metricKey, focusedChId) {
  _ddCompareMetric = metricKey;
  const ch = all.find(c => c.id === focusedChId);
  if (ch) renderDDCompare(ch);
}

function renderDDCompare(focusedCh) {
  const panel = document.getElementById('ddPanel-compare');
  if (!panel || !all.length) return;

  const me = all.find(c => c.is_primary) || all[0];
  const metrics = [
    { key: 'subscribers_raw', label: 'Subscribers', fmt: v => fmtN(v), getVal: c => c.subscribers_raw || 0 },
    { key: 'typical_views', label: 'Typical Views', fmt: v => fmtN(v), getVal: c => _enrichCache[c.id]?.medianViews || c.avg_views_raw || 0 },
    { key: 'total_views_raw', label: 'Lifetime Views', fmt: v => fmtN(v), getVal: c => c.total_views_raw || 0 },
    { key: 'total_videos_raw', label: 'Videos', fmt: v => fmtN(v), getVal: c => c.total_videos_raw || 0 },
    { key: 'engagement', label: 'Engagement %', fmt: v => (v ? v + '%' : '—'), getVal: c => _enrichCache[c.id]?.engagement || 0 }
  ];

  const activeMetric = metrics.find(m => m.key === _ddCompareMetric) || metrics[0];
  const barSorted = [...all].sort((a, b) => activeMetric.getVal(b) - activeMetric.getVal(a));
  const maxBar = Math.max(...barSorted.map(c => activeMetric.getVal(c)), 1);

  const subGap = (focusedCh.subscribers_raw || 0) - (me.subscribers_raw || 0);
  const myTyp = _enrichCache[me.id]?.medianViews || me.avg_views_raw || 0;
  const fTyp = _enrichCache[focusedCh.id]?.medianViews || focusedCh.avg_views_raw || 0;
  const typRatio = myTyp > 0 ? (fTyp / myTyp) : 0;

  const sorted = [...all].sort((a, b) => (b.subscribers_raw || 0) - (a.subscribers_raw || 0));
  const headCells = sorted.map(ch => {
    const isMe = ch.id === me.id;
    const isFocus = ch.id === focusedCh.id;
    const colClass = isMe ? 'col-me' : isFocus ? 'col-focus' : '';
    return `
      <th class="${colClass}" style="cursor:pointer" onclick="openDeepDive('${esc(ch.id)}', 'compare')" title="Focus ${esc(ch.name)}">
        <div style="display:flex;flex-direction:column;align-items:center;gap:4px">
          ${ch.logo_url
            ? `<img src="${esc(proxyImg(ch.logo_url))}" style="width:28px;height:28px;border-radius:50%;object-fit:cover;border:1.5px solid ${isMe ? 'var(--accent)' : isFocus ? 'var(--amber)' : 'var(--border-strong)'}" alt="">`
            : `<div style="width:28px;height:28px;border-radius:50%;background:var(--surface-2);display:flex;align-items:center;justify-content:center;font-weight:700">${(ch.name || '?')[0]}</div>`}
          <span style="color:${isMe ? 'var(--accent)' : isFocus ? 'var(--amber)' : 'var(--text-1)'}">${esc(ch.name.length > 14 ? ch.name.slice(0, 14) + '…' : ch.name)}</span>
          ${isMe ? '<span class="idea-badge proven" style="font-size:9px;padding:1px 6px">YOU</span>' : isFocus ? '<span class="idea-badge gem" style="font-size:9px;padding:1px 6px">FOCUSED</span>' : ''}
        </div>
      </th>`;
  }).join('');

  const rows = metrics.map(m => {
    const vals = sorted.map(c => m.getVal(c));
    const best = Math.max(...vals);
    const cells = sorted.map(ch => {
      const v = m.getVal(ch);
      const isBest = v === best && best > 0;
      const isMe = ch.id === me.id;
      const isFocus = ch.id === focusedCh.id;
      const colClass = isMe ? 'col-me' : isFocus ? 'col-focus' : '';
      const rank = vals.filter(x => x > v).length + 1;
      return `
        <td class="${colClass}">
          <div class="mono" style="font-size:13px;font-weight:700;color:${isBest ? 'var(--pos)' : 'var(--text-1)'}">
            ${m.fmt(v)}
          </div>
          <span class="rank">#${rank} ${isBest ? '<em class="best">▲ Best</em>' : ''}</span>
        </td>`;
    }).join('');
    return `<tr><td>${m.label}</td>${cells}</tr>`;
  }).join('');

  panel.innerHTML = `
    <div style="display:flex;flex-direction:column;gap:18px">
      <div class="guide-strip" data-tip="dd_compare_guide">
        <div class="guide-item">
          <i data-lucide="bar-chart-2" style="width:15px;height:15px;color:var(--accent);flex-shrink:0"></i>
          <span>Pick any metric pill below to rank all ${sorted.length} creators visually, or click a creator bar to inspect them side by side against <strong>${esc(me.name)}</strong>.</span>
        </div>
      </div>

      ${focusedCh.id !== me.id ? `
        <div class="cmp-h2h-grid">
          <div class="card spot-card is-visible" style="padding:16px">
            <div style="font-size:11.5px;color:var(--text-3);margin-bottom:4px">Subscriber Gap vs ${esc(me.name)}</div>
            <div class="mono" style="font-size:20px;font-weight:700;color:var(--text-1)">${subGap >= 0 ? '+' : '-'}${fmtN(Math.abs(subGap))}</div>
            <div style="font-size:12px;color:var(--text-2);margin-top:4px">${subGap >= 0 ? `${esc(focusedCh.name)} leads by ${fmtN(subGap)} subscribers.` : `You lead ${esc(focusedCh.name)} by ${fmtN(Math.abs(subGap))} subscribers.`}</div>
          </div>
          <div class="card spot-card is-visible" style="padding:16px">
            <div style="font-size:11.5px;color:var(--text-3);margin-bottom:4px">Typical Views Per Video</div>
            <div class="mono" style="font-size:20px;font-weight:700;color:var(--amber)">${fmtN(fTyp)} vs ${fmtN(myTyp)}</div>
            <div style="font-size:12px;color:var(--text-2);margin-top:4px">${typRatio >= 1 ? `${esc(focusedCh.name)} gets ${typRatio.toFixed(1)}× your median views per upload.` : `Your median views outperform ${esc(focusedCh.name)}.`}</div>
          </div>
        </div>` : ''}

      <div class="card" style="padding:20px">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:16px;flex-wrap:wrap">
          <div style="font-size:14px;font-weight:700;color:var(--text-1);display:flex;align-items:center;gap:8px">
            <i data-lucide="trophy" style="width:15px;height:15px;color:var(--amber)"></i>
            <span>Cohort Leaderboard · ${activeMetric.label}</span>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            ${metrics.map(m => `
              <button type="button" class="btn ${m.key === _ddCompareMetric ? 'btn-acc' : 'btn-gh'} btn-sm" onclick="setDDCompareMetric('${m.key}', '${esc(focusedCh.id)}')">${m.label}</button>`).join('')}
          </div>
        </div>
        <div class="cmp-bar-list">
          ${barSorted.map((ch, idx) => {
            const val = activeMetric.getVal(ch);
            const pct = Math.max(4, Math.round((val / maxBar) * 100));
            const isMe = ch.id === me.id;
            const isFocus = ch.id === focusedCh.id;
            const barCol = isMe ? 'var(--accent)' : isFocus ? 'var(--amber)' : 'rgba(255, 255, 255, 0.25)';
            return `
              <div class="cmp-bar-row ${isFocus ? 'is-focused' : ''}" onclick="openDeepDive('${esc(ch.id)}', 'compare')" title="Click to focus ${esc(ch.name)}">
                <div style="display:flex;align-items:center;gap:8px;min-width:170px">
                  <span class="mono" style="font-size:11px;color:var(--text-3);width:18px">#${idx + 1}</span>
                  ${ch.logo_url ? `<img src="${esc(proxyImg(ch.logo_url))}" style="width:22px;height:22px;border-radius:50%;object-fit:cover" alt="">` : ''}
                  <span style="font-size:13px;font-weight:600;color:var(--text-1);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:130px">${esc(ch.name)}</span>
                  ${isMe ? '<span class="idea-badge proven" style="font-size:9px;padding:1px 5px">YOU</span>' : ''}
                </div>
                <div class="cmp-bar-track">
                  <div class="cmp-bar-fill" style="width:${pct}%;background:${barCol}"></div>
                </div>
                <div class="mono" style="font-size:12.5px;font-weight:700;color:var(--text-1);min-width:74px;text-align:right">${activeMetric.fmt(val)}</div>
              </div>`;
          }).join('')}
        </div>
      </div>

      <div class="card rev in" style="padding:20px">
        <div style="font-size:13.5px;font-weight:700;color:var(--text-1);margin-bottom:12px;display:flex;align-items:center;gap:8px">
          <i data-lucide="table" style="width:15px;height:15px;color:var(--accent)"></i>
          <span>Full Comparison Matrix (${sorted.length} creators)</span>
        </div>
        <div class="cmp-wrap can-r">
          <table class="cmp">
            <thead>
              <tr>
                <th>Metric</th>
                ${headCells}
              </tr>
            </thead>
            <tbody>
              ${rows}
            </tbody>
          </table>
        </div>
      </div>
    </div>`;

  if (window.lucide) window.lucide.createIcons();
}

/* ══════════════════════════════════════════════════════════════════════════════
   T3: DEEP DIVE — INTERACTIVE TOPICS TAB (5th tab)
   ══════════════════════════════════════════════════════════════════════════════ */

function selectDDTopic(chId, topicName) {
  _ddSelectedTopic = (_ddSelectedTopic === topicName) ? null : topicName;
  const ch = all.find(c => c.id === chId);
  if (ch) renderDDTopics(ch);
}

function renderDDTopics(ch) {
  const panel = document.getElementById('ddPanel-topics');
  if (!panel || !ch) return;

  if (!_getFullVidsCached(ch.id)) {
    ensureFullChannelVideos(ch.id);
  }

  buildTopicCache();

  const primaryId = (all.find(c => c.is_primary) || all[0])?.id;
  const myTopics = _topicCache.perChannel.get(ch.id) || new Map();
  const globalTopics = _topicCache.topics;
  const isMe = ch.is_primary;
  const chVids = _getFullVidsCached(ch.id) || _enrichCache[ch.id]?.vids || [];

  const chTopicsSorted = [...myTopics.values()]
    .filter(t => t.n >= 1)
    .sort((a, b) => (b.n >= 2 ? 1 : 0) - (a.n >= 2 ? 1 : 0) || b.avgViews - a.avgViews)
    .slice(0, 12);

  const maxChAvg = chTopicsSorted.length ? Math.max(...chTopicsSorted.map(t => t.avgViews), 1) : 1;
  const myChTopics = primaryId !== ch.id ? (_topicCache.perChannel.get(primaryId) || new Map()) : new Map();

  if (_ddSelectedTopic && !myTopics.has(_ddSelectedTopic)) {
    _ddSelectedTopic = null;
  }
  const activeTopic = _ddSelectedTopic || (chTopicsSorted[0]?.topic || null);
  const matchingVids = activeTopic
    ? chVids.filter(v => (typeof cleanTokens === 'function' ? cleanTokens(v.title || '') : topicTokens(v.title || '')).includes(activeTopic))
        .sort((a, b) => (parseInt(b.view_count ?? b.views_raw ?? 0) || 0) - (parseInt(a.view_count ?? a.views_raw ?? 0) || 0))
    : [];

  panel.innerHTML = `
    <div style="display:flex;flex-direction:column;gap:18px">
      <div class="guide-strip" data-tip="dd_topics_guide">
        <div class="guide-item">
          <i data-lucide="sparkles" style="width:15px;height:15px;color:var(--accent);flex-shrink:0"></i>
          <span>Recurring themes extracted from <strong>${chVids.length}</strong> ${esc(ch.name)} videos. Click any topic card to filter its exact videos below and see whether your channel covers it yet.</span>
        </div>
      </div>

      ${chTopicsSorted.length ? `
        <div class="dd-topic-grid">
          ${chTopicsSorted.map(t => {
            const globalT = globalTopics.get(t.topic);
            const myStat = myChTopics.get(t.topic);
            const isSel = activeTopic === t.topic;
            const pct = Math.max(8, Math.round((t.avgViews / maxChAvg) * 100));
            const statusClass = !isMe && !myStat ? 'gem' : (!isMe && myStat && myStat.avgViews > t.avgViews) ? 'proven' : 'rising';
            const statusText = isMe ? 'Your Theme' : !myStat ? 'Untapped Gap' : (myStat.avgViews > t.avgViews ? 'You Lead' : 'Shared Topic');
            return `
              <div class="card spot-card dd-topic-card is-visible ${isSel ? 'active' : ''}" onclick="selectDDTopic('${esc(ch.id)}', '${esc(t.topic)}')">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">
                  <span class="idea-badge ${statusClass}" style="font-size:10.5px">${statusText}</span>
                  <span class="mono" style="font-size:11px;color:var(--text-3)">${t.n} vid${t.n === 1 ? '' : 's'}</span>
                </div>
                <div style="font-size:16px;font-weight:700;color:var(--text-1);margin-bottom:6px">${capWords(t.topic)}</div>
                <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">
                  <div style="flex:1;height:5px;background:var(--surface-3);border-radius:3px;overflow:hidden">
                    <div style="height:100%;width:${pct}%;background:var(--accent);border-radius:3px"></div>
                  </div>
                  <span class="mono" style="font-size:12px;font-weight:700;color:var(--text-1)">${fmtN(t.avgViews)}</span>
                </div>
                <div style="font-size:11.5px;color:var(--text-3)">
                  ${t.avgEng !== null ? `${t.avgEng}% avg eng · ` : ''}${!isMe ? (myStat ? `You: ${myStat.n} vid${myStat.n === 1 ? '' : 's'} (${fmtN(myStat.avgViews)})` : 'You: 0 videos') : `Latest ${ago(t.lastUsed)}`}
                </div>
              </div>`;
          }).join('')}
        </div>

        ${activeTopic ? `
          <div class="card" style="padding:20px" id="ddTopicVideosMount">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px;flex-wrap:wrap">
              <div>
                <div style="font-size:14.5px;font-weight:700;color:var(--text-1)">Videos about "${capWords(activeTopic)}" (${matchingVids.length})</div>
                <div style="font-size:12px;color:var(--text-3)">Sorted by total views from ${esc(ch.name)}</div>
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap">
                <button type="button" class="btn btn-acc btn-sm" onclick="closeDeepDive();openBlueprintWithTopic('${esc(activeTopic)}')">Build Blueprint →</button>
                <button type="button" class="btn btn-gh btn-sm" onclick="closeDeepDive();openTitleLabWithTopic('${esc(activeTopic)}')">Craft Title</button>
              </div>
            </div>
            <div class="dd-week-vids-grid">
              ${matchingVids.slice(0, 6).map(v => {
                const vc = parseInt(v.view_count ?? v.views_raw ?? 0) || 0;
                const vid = v.id || v.video_id || '';
                const url = v.url || `https://www.youtube.com/watch?v=${vid}`;
                return `
                  <article class="vid-card spot-card is-visible">
                    <a class="vid-thumb-box" href="${esc(url)}" target="_blank" rel="noopener">
                      <img src="${esc(ytThumb(v))}" data-vid="${esc(vid)}" alt="" onerror="ytThumbError(this, '${esc(vid)}')">
                      <div class="vid-thumb-fallback"><i data-lucide="film"></i></div>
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
              }).join('')}
            </div>
          </div>` : ''}` : `
        <div class="card" style="padding:32px;text-align:center;color:var(--text-3)">
          No recurring topics detected yet. Reloading the full channel catalog above will unlock deeper topic analysis.
        </div>`}
    </div>`;

  if (window.lucide) window.lucide.createIcons();
}
