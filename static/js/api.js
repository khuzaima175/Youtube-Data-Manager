/* ══════════════════════════════════════════════════════════════════════════════
   YT TRACKER — API & DATA COMMUNICATIONS ENGINE
   ══════════════════════════════════════════════════════════════════════════════ */

/* ── Centralized API Choke Point with Quota Accounting ───────────────────── */
async function apiFetch(url, options = {}) {
  let cost = 1;
  const u = String(url);
  if (u.includes('/search-suggest') || u.includes('/channel?q=') || u.includes('/channels/add')) {
    cost = 100;
  } else if (u.includes('/videos?max=200')) {
    cost = 4; // deep scan
  } else if (u.includes('/refresh')) {
    cost = 2;
  } else if (
    u.includes('/img-proxy') ||
    u.includes('/snapshots') ||
    u.includes('/export/') ||
    u.includes('/videos/sync') ||
    u.includes('/channel-baselines') ||
    u.includes('/recalculate-topic-metrics') ||
    u.includes('/autocomplete-voids') ||
    u.includes('/mine-voids-batch') ||
    u.includes('/llm/generate-titles') ||
    u.includes('/velocity/trending') ||
    u.includes('/cron/')
  ) {
    cost = 0;
  }

  if (cost > 0) {
    recordQuotaUsage(cost);
  }

  return fetch(url, options);
}

/* ── Supabase Video Persistence Sync (Module 0 / P0) ──────────────────────── */
async function syncVideosToSupabase(channelId, videos) {
  if (!channelId || !Array.isArray(videos) || !videos.length) return;
  const BATCH_SIZE = 50;
  for (let i = 0; i < videos.length; i += BATCH_SIZE) {
    const chunk = videos.slice(i, i + BATCH_SIZE);
    try {
      await apiFetch('/api/videos/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channel_id: channelId, videos: chunk })
      });
    } catch (err) {
      console.warn('Video sync batch failed:', err);
    }
  }
}

/* ── Channel Baselines & Intelligence Engine API Calls ───────────────────── */
async function fetchChannelBaselines(force = false) {
  const now = Date.now();
  if (!force && _channelBaselinesCache && (now - _channelBaselinesTs < 6 * 3600 * 1000)) {
    return _channelBaselinesCache;
  }
  try {
    const r = await apiFetch('/api/channel-baselines');
    if (r.ok) {
      const data = await r.json();
      _channelBaselinesCache = data.baselines || {};
      _channelBaselinesTs = now;
      return _channelBaselinesCache;
    }
  } catch (err) {
    console.warn('fetchChannelBaselines error:', err);
  }
  return _channelBaselinesCache || {};
}

async function recalculateTopicMetricsAPI(topics) {
  try {
    const r = await apiFetch('/api/recalculate-topic-metrics', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topics: topics || [] })
    });
    if (r.ok) return await r.json();
  } catch (err) {
    console.warn('recalculateTopicMetrics error:', err);
  }
  return null;
}

async function fetchAutocompleteVoids(query, force = false) {
  if (!query || !query.trim()) return { voids: [], query: '' };
  try {
    const r = await apiFetch(`/api/autocomplete-voids?q=${encodeURIComponent(query.trim())}${force ? '&force=1' : ''}`);
    if (r.ok) {
      const data = await r.json();
      return {
        query: data.seed || query,
        voids: data.voids || [],
        unmet: data.unmet || [],
        covered: data.covered || []
      };
    }
  } catch (err) {
    console.warn('fetchAutocompleteVoids error:', err);
  }
  return { voids: [], query };
}

async function generateTitlesAI(topic, angle, currentTitle, archetype) {
  try {
    const r = await apiFetch('/api/llm/generate-titles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        topic: topic || '',
        angle: angle || '',
        current_title: currentTitle || '',
        archetype: archetype || 'all'
      })
    });
    if (r.ok) {
      const data = await r.json();
      const rawTitles = data.titles || [];
      const normalizedTitles = rawTitles.map(item => {
        if (typeof item === 'string') {
          return {
            title: item,
            archetype: data.archetype || archetype || 'viral',
            archetype_label: '✨ Viral Packaging',
            estimated_score: 91,
            explanation: 'Engineered for high CTR curiosity gap.',
            thumbnail_concept: {
              layout: 'Split-screen high contrast',
              focal_element: 'Core mechanism in focus',
              contrast_colors: 'Dark background with vibrant neon accent',
              text_overlay: 'REVEALED'
            }
          };
        }
        return item;
      });
      return { ...data, titles: normalizedTitles };
    }
  } catch (err) {
    console.warn('generateTitlesAI error:', err);
  }
  return { titles: [] };
}

async function fetchTrendingVelocity() {
  try {
    const r = await apiFetch('/api/velocity/trending');
    if (r.ok) {
      const data = await r.json();
      return Array.isArray(data) ? data : (data.trending || []);
    }
  } catch (err) {
    console.warn('fetchTrendingVelocity error:', err);
  }
  return [];
}

async function triggerVelocitySnapshot() {
  try {
    const r = await apiFetch('/api/cron/snapshot-velocity', { method: 'POST' });
    if (r.ok) return await r.json();
  } catch (err) {
    console.warn('triggerVelocitySnapshot error:', err);
  }
  return null;
}

/* ── 07. Enrichment Pipeline with LocalStorage Cache ──────────────────────── */
const _enrichQueue = [];
let _enrichActiveWorkers = 0;
const MAX_ENRICH_CONCURRENCY = 2;

function _hydrateEnrichRecord(ch, raw) {
  if (!raw || !Array.isArray(raw.vids)) return raw;
  const now = Date.now();
  const vids = raw.vids;
  const longForm = Array.isArray(raw.longForm) ? raw.longForm : vids.filter(v => !isYouTubeShort(v));
  const sorted = [...longForm].sort((a, b) => new Date(b.published_at || b.date) - new Date(a.published_at || a.date));
  const sp30 = Array.isArray(raw.sp30) && raw.sp30.length
    ? raw.sp30
    : sorted.slice(0, 10).map(v => parseInt(v.view_count ?? v.views_raw ?? 0) || 0).reverse();
  const viewCounts = sorted.map(v => parseInt(v.view_count ?? v.views_raw ?? 0) || 0).filter(n => n > 0).sort((a, b) => a - b);
  const medianViews = raw.medianViews || (viewCounts.length ? viewCounts[Math.floor(viewCounts.length / 2)] : (ch?.avg_views_raw || 0));
  const vids30d = typeof raw.vids30d === 'number'
    ? raw.vids30d
    : vids.filter(v => (now - new Date(v.published_at || v.date).getTime()) <= 30 * 864e5).length;
  const latestV = raw.latestVideo || sorted[0] || vids[0] || null;
  const latestVpd = raw.latestVpd || (latestV ? viewsPerDay(latestV.view_count ?? latestV.views_raw, latestV.published_at || latestV.date) : 0);
  const sample = sorted.slice(0, 5);
  const engValues = sample.map(v => calcEngagementRate(v.like_count, v.comment_count, v.view_count ?? v.views_raw)).filter(r => r !== null);
  const avgEng = typeof raw.engagement === 'number' ? raw.engagement : (engValues.length ? parseFloat((engValues.reduce((a, b) => a + b, 0) / engValues.length).toFixed(1)) : 0);

  return {
    ...raw,
    vids,
    longForm,
    sp30,
    medianViews,
    vids30d,
    engagement: avgEng,
    latestVpd,
    latestVideo: latestV
  };
}

async function enrich(channelId, forceRefresh = false) {
  const ch = all.find(c => c.id === channelId);
  if (!ch) return null;

  const now = Date.now();
  const storageKey = 'yt_enrich_' + channelId;

  if (!forceRefresh && _enrichCache[channelId] && (now - _enrichCache[channelId].ts) < ENRICH_TTL) {
    _enrichCache[channelId] = _hydrateEnrichRecord(ch, _enrichCache[channelId]);
    return _enrichCache[channelId];
  }

  if (!forceRefresh) {
    try {
      const stored = JSON.parse(localStorage.getItem(storageKey) || 'null');
      if (stored && (now - stored.ts) < ENRICH_TTL) {
        _enrichCache[channelId] = _hydrateEnrichRecord(ch, stored);
        return _enrichCache[channelId];
      }
    } catch { }
  }

  return new Promise(resolve => {
    _enrichQueue.push({ channelId, resolve });
    processEnrichQueue();
  });
}

async function processEnrichQueue() {
  if (_enrichActiveWorkers >= MAX_ENRICH_CONCURRENCY || !_enrichQueue.length) return;
  _enrichActiveWorkers++;

  const { channelId, resolve } = _enrichQueue.shift();
  const ch = all.find(c => c.id === channelId);

  try {
    const r = await apiFetch(`/api/channels/${channelId}/videos?max=20`);
    const vids = await r.json();
    if (!Array.isArray(vids)) {
      resolve(null);
      return;
    }

    const now = Date.now();
    const longForm = vids.filter(v => !isYouTubeShort(v));
    const sorted = [...longForm].sort((a, b) => new Date(b.published_at || b.date) - new Date(a.published_at || a.date));

    const sample = sorted.slice(0, 5);
    const engValues = sample.map(v => calcEngagementRate(v.like_count, v.comment_count, v.view_count ?? v.views_raw)).filter(r => r !== null);
    const avgEng = engValues.length ? parseFloat((engValues.reduce((a, b) => a + b, 0) / engValues.length).toFixed(1)) : 0;

    const sp30 = sorted.slice(0, 10).map(v => v.view_count ?? v.views_raw ?? 0).reverse();
    const latestV = sorted[0];
    const latestVpd = latestV ? viewsPerDay(latestV.view_count ?? latestV.views_raw, latestV.published_at || latestV.date) : 0;

    const subCount = ch.subscriber_count ?? ch.subscribers_raw ?? 0;
    const totViews = ch.total_views_raw ?? 0;
    const audiencePct = totViews > 0 ? parseFloat(((subCount / totViews) * 100).toFixed(1)) : 0;

    let streak = 0, lastW = -1;
    for (const v of sorted) {
      const pubTime = new Date(v.published_at || v.date).getTime();
      if (isNaN(pubTime)) continue;
      const wa = Math.floor((now - pubTime) / (7 * 864e5));
      if (streak === 0 && wa <= 1) { streak = 1; lastW = wa; }
      else if (streak > 0 && wa === lastW + 1) { streak++; lastW = wa; }
      else if (streak > 0) break;
    }

    const data = _hydrateEnrichRecord(ch, {
      ts: now,
      vids,
      longForm,
      engagement: avgEng,
      sp30,
      latestVpd,
      audiencePct,
      streak,
      latestVideo: latestV || null,
    });

    _enrichCache[channelId] = data;
    try { localStorage.setItem('yt_enrich_' + channelId, JSON.stringify(data)); } catch { }
    if (typeof clearTimingCache === 'function') clearTimingCache();
    // Non-blocking asynchronous sync to Supabase videos table (P0)
    syncVideosToSupabase(channelId, vids).catch(e => console.warn('Supabase sync background warning:', e));
    // Rebuild topic intelligence from freshly cached videos
    setTimeout(() => {
      buildTopicCache();
      renderTopicRadar();
      syncPipelineWithPublishedVideos();
    }, 0);
    resolve(data);
  } catch {
    resolve(null);
  } finally {
    _enrichActiveWorkers--;
    processEnrichQueue();
  }
}

/* ── 08. Data Health Telemetry ────────────────────────────────────────────── */
function getDataHealthReport() {
  const now = Date.now();
  return all.map(ch => {
    const en = _enrichCache[ch.id];
    const ts = en?.ts || null;
    const isStale = !ts || (now - ts) > (4 * 3600000);
    return {
      id: ch.id,
      name: ch.name,
      handle: ch.handle,
      logo_url: ch.logo_url,
      ts,
      vidsCount: en?.vids?.length || 0,
      isStale,
      isPrimary: !!ch.is_primary
    };
  });
}

async function refreshStaleChannels() {
  const health = getDataHealthReport();
  const stale = health.filter(h => h.isStale);
  if (!stale.length) {
    toast('All channels fresh (<4h)', 's');
    return;
  }
  toast(`Refreshing ${stale.length} stale channels…`);
  for (const item of stale) {
    await refreshOne(item.id);
  }
  toast('Stale channels refreshed!', 's');
  renderDataHealthPopover();
}

/* ── 09. API Data Fetching ────────────────────────────────────────────────── */
async function fetchAll() {
  try {
    const r = await apiFetch('/api/channels');
    if (!r.ok) {
      console.error('fetchAll failed: HTTP status', r.status);
      return all;
    }
    const data = await r.json();
    if (Array.isArray(data)) {
      all = data;
    }
    lastRefreshedTs = Date.now();
    const b = document.getElementById('sbBadge');
    if (b) b.textContent = all.length || '';
    if (typeof renderCompareTray === 'function') renderCompareTray();
    if (typeof updateStatusFooter === 'function') updateStatusFooter();
    return all;
  } catch (err) {
    console.error('fetchAll network error:', err);
    return all;
  }
}

async function refreshAll() {
  const btn = document.getElementById('refAllBtn');
  if (btn) {
    btn.style.animation = 'rot 0.6s linear infinite';
    btn.disabled = true;
  }
  try {
    await fetchAll();
    if (!all.length) { toast('No channels to refresh', 'e'); return; }
    toast(`Refreshing ${all.length} channels…`);
    for (const ch of all) {
      try {
        await apiFetch(`/api/channels/${ch.id}/refresh`, { method: 'POST' });
        delete _enrichCache[ch.id];
        try { localStorage.removeItem('yt_enrich_' + ch.id); } catch { }
      } catch { }
    }
    if (typeof clearTimingCache === 'function') clearTimingCache();
    await fetchAll();
    lastRefreshedTs = Date.now();
    const dashActive = document.getElementById('page-dash')?.classList.contains('on');
    const chActive = document.getElementById('page-channels')?.classList.contains('on');
    if (dashActive) renderDash();
    if (chActive) renderChannels();
    toast('All channels refreshed!', 's');
  } catch {
    toast('Refresh failed', 'e');
  } finally {
    if (btn) {
      btn.style.animation = '';
      btn.disabled = false;
    }
    if (typeof updateStatusFooter === 'function') updateStatusFooter();
  }
}

/* ══════════════════════════════════════════════════════════════════════════════
   PAGE 1: DASHBOARD
   ══════════════════════════════════════════════════════════════════════════════ */

async function addCh() {
  closeAddSuggestions();
  const inp = document.getElementById('addInput');
  const q = inp?.value.trim();
  if (!q) { showErr('addErr', 'Please enter a channel name or handle.'); return; }
  hideErr('addErr');

  const btn = document.getElementById('addBtn');
  if (btn) { btn.disabled = true; btn.textContent = 'Adding…'; }

  try {
    const r = await apiFetch('/api/channels/add', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ q })
    });
    const res = await r.json();
    if (r.status === 409) { showErr('addErr', 'Already in your list.'); return; }
    if (!r.ok) { showErr('addErr', res.error || 'Could not add channel.'); return; }
    if (inp) inp.value = '';
    toggleAdd();
    await renderChannels();
    toast('Channel added!', 's');
  } catch {
    showErr('addErr', 'Network error.');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Add'; }
  }
}

async function setPrimary(id) {
  try {
    const r = await apiFetch(`/api/channels/${id}/set-primary`, { method: 'POST' });
    if (!r.ok) { toast('Could not set primary', 'e'); return; }
    toast('Primary channel updated!', 's');
    if (typeof clearTimingCache === 'function') clearTimingCache();
    await fetchAll();
    renderChannels();
    renderDash();
  } catch {
    toast('Network error', 'e');
  }
}

async function refreshOne(id) {
  try {
    const r = await apiFetch(`/api/channels/${id}/refresh`, { method: 'POST' });
    if (!r.ok) { toast('Refresh failed', 'e'); return; }
    const prevVids = _enrichCache[id]?.vids || [];
    delete _enrichCache[id];
    try { localStorage.removeItem('yt_enrich_' + id); } catch { }
    if (typeof clearTimingCache === 'function') clearTimingCache();
    toast('Channel updated!', 's');
    await fetchAll();
    // Check for new videos and fire topic alerts
    const newEn = _enrichCache[id];
    if (newEn?.vids?.length) {
      const prevIds = new Set(prevVids.map(v => v.id || v.video_id));
      const newVids = newEn.vids.filter(v => !prevIds.has(v.id || v.video_id));
      const ch = all.find(c => c.id === id);
      if (newVids.length && ch) topicAlerts_check(ch, newVids);
    }
    renderChannels();
  } catch {
    toast('Refresh failed', 'e');
  }
}

async function deleteChannel(id) {
  try {
    await apiFetch(`/api/channels/${id}`, { method: 'DELETE' });
    delete _enrichCache[id];
    try { localStorage.removeItem('yt_enrich_' + id); } catch { }
    if (typeof clearTimingCache === 'function') clearTimingCache();
    compareSet = compareSet.filter(x => x !== id);
    localStorage.setItem('yt_compare_set', JSON.stringify(compareSet));
    toast('Channel removed', 'e');
    await fetchAll();
    renderChannels();
    renderDash();
  } catch {
    toast('Failed to remove channel', 'e');
  }
}

function exportCSV() {
  const a = document.createElement('a');
  a.href = '/api/export/csv';
  a.download = 'yt_tracker_channels.csv';
  a.click();
  toast('Exporting CSV…', 's');
}

/* ══════════════════════════════════════════════════════════════════════════════
   PAGE 3: SEARCH
   ══════════════════════════════════════════════════════════════════════════════ */
let _srDebounce = null;

document.getElementById('srInput')?.addEventListener('keydown', e => {
  if (e.key === 'Enter') { closeSearchSuggestions(); doSearch(); }
  if (e.key === 'Escape') closeSearchSuggestions();
});

document.getElementById('srInput')?.addEventListener('keyup', e => {
  if (['Enter', 'Escape', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
  const q = e.target.value.trim();
  clearTimeout(_srDebounce);
  if (q.length < 2) { closeSearchSuggestions(); return; }
  _srDebounce = setTimeout(() => doSearchAutocomplete(q), 380);
});

document.getElementById('srInput')?.addEventListener('blur', () => {
  setTimeout(closeSearchSuggestions, 250);
});

/* ── 1. Snapshot Delta & Rank Movement Engine ─────────────────────────────── */
async function loadAllSnapshots() {
  if (_snapshotsCache) return _snapshotsCache;
  try {
    const r = await apiFetch('/api/snapshots');
    if (r.ok) {
      _snapshotsCache = await r.json();
      calcRankDeltas();
      return _snapshotsCache;
    }
  } catch { }
  _snapshotsCache = {};
  return _snapshotsCache;
}

/* ── 2. Gemini AI Settings & Creator Co-Pilot Helpers ─────────────────────── */
window._aiStatus = { configured: false, source: 'none', masked_key: '', model: 'gemini-3.5-flash-lite', models: [] };

function updateAiReadyDot() {
  const dot = document.getElementById('aiReadyDot');
  if (dot) dot.style.display = window._aiStatus?.configured ? 'block' : 'none';
}

async function fetchAiStatus() {
  try {
    const r = await apiFetch('/api/settings/ai');
    if (r.ok) {
      window._aiStatus = await r.json();
      updateAiReadyDot();
    }
  } catch { }
  return window._aiStatus;
}

async function saveAiSettings(payload) {
  const r = await apiFetch('/api/settings/ai', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload || {})
  });
  const data = await r.json();
  if (r.ok && data) {
    window._aiStatus = data;
    updateAiReadyDot();
  }
  return { ok: r.ok, data };
}

async function testAiSettings(payload) {
  const r = await apiFetch('/api/settings/ai/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload || {})
  });
  const data = await r.json().catch(() => ({}));
  return { ok: r.ok, data };
}

async function requestVideoBlueprint(payload) {
  const r = await apiFetch('/api/ai/video-blueprint', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload || {})
  });
  if (!r.ok) throw new Error('Blueprint request failed');
  return r.json();
}

async function requestChannelCoach(payload) {
  const r = await apiFetch('/api/ai/channel-coach', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload || {})
  });
  if (!r.ok) throw new Error('Channel coach request failed');
  return r.json();
}
