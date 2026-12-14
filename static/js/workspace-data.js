/* Creator workspace: one analysis result, recoverable local work, optional cloud sync. */
(function () {
  'use strict';
  const KEY = 'yt_creator_workspace_v1';
  const STAGES = ['idea', 'preparing', 'making', 'ready', 'published'];
  const stageMap = { scheduled: 'ready', production: 'making', research: 'preparing' };
  let storageError = '';
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { storageError = 'Saved work could not be read. Export a backup before replacing it.'; }
  const uuid = () => crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(24)), n => n.toString(16).padStart(2, '0')).join('');
  function normalizeIdea(c) {
    if (!c || typeof c !== 'object' || typeof c.title !== 'string' || !c.title.trim()) return null;
    return { ...c, id: /^[a-zA-Z0-9_-]{1,100}$/.test(c.id || '') ? String(c.id) : uuid(),
      title: c.title.slice(0, 500), channelId: c.channelId || null,
      stage: STAGES.includes(c.stage) ? c.stage : stageMap[c.stage] || 'idea',
      createdAt: Number(c.createdAt) || Date.now(), updatedAt: Number(c.updatedAt) || Number(c.createdAt) || Date.now() };
  }
  let disk = saved && saved.version === 1 ? saved : { version: 1, ideas: [], drafts: {}, tombstones: [], preferences: {}, workspaceKey: uuid() };
  disk.ideas = Array.isArray(disk.ideas) ? disk.ideas.map(normalizeIdea).filter(Boolean) : [];
  disk.drafts = disk.drafts && typeof disk.drafts === 'object' ? disk.drafts : {};
  disk.tombstones = Array.isArray(disk.tombstones) ? disk.tombstones : [];
  disk.preferences = disk.preferences || {};
  disk.workspaceKey = /^[a-zA-Z0-9_-]{32,128}$/.test(disk.workspaceKey || '') ? disk.workspaceKey : uuid();
  if (!saved && !storageError) {
    try {
      const legacy = localStorage.getItem('yt_pipeline_cards');
      if (legacy) {
        const cards = JSON.parse(legacy);
        if (Array.isArray(cards)) {
          localStorage.setItem('yt_pipeline_cards_before_workspace', legacy);
          disk.ideas = cards.map(normalizeIdea).filter(Boolean);
        }
      }
      localStorage.setItem(KEY, JSON.stringify(disk));
    } catch { storageError = 'Device storage is unavailable. Keep this page open and export your work.'; }
  }
  const state = { channels: [], analysis: null, videos: [], snapshots: {}, loading: false, analyzing: false,
    channelError: '', analysisError: '', partialErrors: [], cloud: 'local', storageError,
    query: '', filter: 'all', range: 90, format: 'longform', selectedTopic: null, planView: 'list',
    competitorQuery: '', topicLimit: 8, preferences: disk.preferences, revision: 0 };
  let loadingPromise = null;
  let analysisPromise = null;
  let calculationSerial = 0;
  let cloudQueue = Promise.resolve();
  const emit = () => { state.revision++; window.dispatchEvent(new CustomEvent('creator:data', { detail: state })); };
  const jsonCopy = value => JSON.parse(JSON.stringify(value));
  function commit(next) {
    // Write first: the caller must never receive a false success after storage fails.
    if (state.storageError) {
      const original = localStorage.getItem(KEY);
      if (original) localStorage.setItem('yt_creator_workspace_recovery_backup', original);
    }
    localStorage.setItem(KEY, JSON.stringify(next));
    disk = next;
    state.preferences = disk.preferences;
    state.storageError = '';
    pipelineCards = disk.ideas;
    emit();
  }
  async function request(url, options = {}) {
    const res = await fetch(url, options);
    let data;
    try { data = await res.json(); } catch { throw new Error('The server returned an unreadable response. Please retry.'); }
    if (!res.ok || data?.success === false) throw new Error(data?.error || `Request failed (${res.status}). Please retry.`);
    return { data, response: res };
  }
  function primary() { return state.channels.find(c => c.is_primary) || null; }
  function visibleIdeas() { const id = primary()?.id || null; return disk.ideas.filter(c => !c.channelId || c.channelId === id); }
  function sources() {
    const map = new Map(state.videos.map(v => [v.video_id || v.id, v]));
    state.channels.forEach(ch => (_enrichCache[ch.id]?.vids || []).forEach(v => map.set(v.video_id || v.id, { ...v, channel_id: ch.id })));
    return [...map.values()];
  }
  async function calculate() {
    const serial = ++calculationSerial;
    const previous = state.analysis;
    const { data } = await request('/api/intelligence/topics', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ videos: sources(), days: state.range, format: state.format,
        aliases: userPrefs.topicAliases || {}, stopwords: userPrefs.customStopwords || [] }) });
    if (serial !== calculationSerial) return state.analysis;
    state.analysis = data; state.videos = data.videos || []; state.analysisError = '';
    state.selectedTopic = data.topics.some(t => t.topic_id === state.selectedTopic) ? state.selectedTopic : data.topics[0]?.topic_id || null;
    _channelBaselinesCache = data.baselines || {};
    buildTopicCache(true);
    if (previous && state.preferences.updates !== false && typeof pushInboxAlert === 'function') {
      const old = new Map(previous.topics.map(t => [t.topic_id, t]));
      data.topics.filter(t => t.eligible).forEach(t => {
        const before = old.get(t.topic_id);
        const ids = new Set(before?.supporting_videos.map(v => v.video_id) || []);
        if (before && (!before.eligible || t.supporting_videos.some(v => !ids.has(v.video_id)))) {
          pushInboxAlert({ id:`topic-${t.topic_id}-${data.data_revision}`, ts:Date.now(), type:'opportunity', topicId:t.topic_id,
            title:`Updated evidence for ${t.topic_label}`, text:t.reason, read:false, url:t.supporting_videos[0]?.url || '' });
        }
      });
    }
    emit(); return data;
  }
  async function load(force = false) {
    if (loadingPromise) return loadingPromise;
    if (state.channels.length && !force) return state;
    loadingPromise = (async () => {
      state.loading = true; state.channelError = ''; emit();
      let shouldAutoAnalyze = false;
      try {
        const { data } = await request('/api/channels');
        if (!Array.isArray(data)) throw new Error('Channel data could not be read.');
        state.channels = data; all = data;

        let deviceCacheUsed = false;
        data.forEach(ch => {
          try {
            const cached = JSON.parse(localStorage.getItem('yt_enrich_' + ch.id) || 'null');
            if (cached && Array.isArray(cached.vids) && cached.vids.length <= 500 && Date.now() - cached.ts < ENRICH_TTL) {
              _enrichCache[ch.id] = cached;
              deviceCacheUsed = true;
            }
          } catch { /* Ignore invalid caches while preserving durable user work. */ }
        });

        try {
          const { data: a } = await request(`/api/intelligence/topics?days=${state.range}&format=${state.format}`);
          state.analysis = a; state.videos = a.videos || []; state.analysisError = '';
          state.selectedTopic = a.topics.some(t => t.topic_id === state.selectedTopic) ? state.selectedTopic : a.topics[0]?.topic_id || null;
          _channelBaselinesCache = a.baselines || {};
          // Populate legacy inspectors from the same normalized catalog, without upstream calls.
          data.forEach(ch => {
            if (_enrichCache[ch.id]?.vids?.length) return;
            const vids = state.videos.filter(v => v.channel_id === ch.id).map(v => ({ ...v, id: v.video_id, views_raw: v.view_count, thumb: v.thumbnail }));
            if (vids.length) _enrichCache[ch.id] = { vids, longForm: vids.filter(v => v.is_short === false), ts: 0, latestVideo: vids.sort((a, b) => b.published_at.localeCompare(a.published_at))[0] };
          });
        } catch (err) { state.analysisError = err.message; }

        buildTopicCache(true);
        if (deviceCacheUsed) {
          await calculate().catch(err => { state.analysisError = err.message; });
        }
        try { const { data: s } = await request('/api/snapshots'); state.snapshots = s || {}; _snapshotsCache = state.snapshots; } catch { /* History is optional and remains unavailable. */ }
        shouldAutoAnalyze = state.channels.length > 0 && sources().length === 0 && !state.analysisError && !analysisPromise;
      } catch (err) { state.channelError = err.message; }
      finally { state.loading = false; loadingPromise = null; emit(); }
      if (shouldAutoAnalyze) {
        analyze().catch(() => {});
      }
      return state;
    })();
    return loadingPromise;
  }
  async function analyze(channelId = null, deep = false) {
    if (analysisPromise) return analysisPromise;
    analysisPromise = (async () => {
      state.analyzing = true; state.partialErrors = []; emit();
      const channels = channelId ? state.channels.filter(c => c.id === channelId) : state.channels;
      let index = 0;
      async function worker() {
        while (index < channels.length) {
          const ch = channels[index++];
          try {
            const { data: vids, response } = await request(`/api/channels/${encodeURIComponent(ch.id)}/videos?max=${deep ? 200 : 20}${deep ? '&force=1' : ''}`);
            if (!Array.isArray(vids)) throw new Error('Upload list is unavailable');
            _enrichCache[ch.id] = { vids, longForm: vids.filter(v => !isYouTubeShort(v)), ts: Date.now(),
              observedAt: response.headers.get('X-Observed-At'), catalogComplete: response.headers.get('X-Catalog-Complete') === 'true',
              deepScanned: deep, latestVideo: vids[0] || null };
            try { localStorage.setItem('yt_enrich_' + ch.id, JSON.stringify(_enrichCache[ch.id])); } catch { /* Storage quota exceeded; keep in-memory cache. */ }
            // Persist collected data for later server-side reads; failure does not discard analysis.
            await syncVideosToSupabase(ch.id, vids);
          } catch (err) { state.partialErrors.push(`${ch.name}: ${err.message}`); }
        }
      }
      try { await Promise.all([worker(), worker()]); await calculate(); }
      catch (err) { state.analysisError = err.message; }
      finally { state.analyzing = false; analysisPromise = null; emit(); }
    })();
    return analysisPromise;
  }
  function savedDraft() { return disk.drafts[primary()?.id || 'research'] || null; }
  function storeDraft(draft) {
    const next = jsonCopy(disk); next.drafts[primary()?.id || 'research'] = { ...draft, draftUpdatedAt: Date.now() };
    commit(next);
  }
  function saveIdea(brief) {
    if (!brief.title || !brief.title.trim()) throw new Error('Enter a title before saving.');
    const next = jsonCopy(disk);
    const previous = next.ideas.find(v => v.id === brief.id);
    const idea = normalizeIdea({ ...previous, ...brief, id: brief.id || uuid(), title: brief.title.trim(),
      channelId: brief.channelId || primary()?.id || null, stage: brief.stage || previous?.stage || 'idea',
      updatedAt: Date.now(), createdAt: previous?.createdAt || Date.now() });
    const i = next.ideas.findIndex(v => v.id === idea.id);
    if (i >= 0) next.ideas[i] = idea; else next.ideas.unshift(idea);
    delete next.drafts[primary()?.id || 'research'];
    commit(next);
    syncCloud();
    return idea;
  }
  function move(id, stage) {
    if (!STAGES.includes(stage)) throw new Error('Unknown production stage.');
    const idea = disk.ideas.find(c => c.id === id); if (!idea) throw new Error('Idea not found.');
    if (stage === 'published' && !idea.publishedVideoId) throw new Error('Link a published video in the brief first.');
    return saveIdea({ ...idea, stage });
  }
  function remove(id) {
    const removed = disk.ideas.find(c => c.id === id); if (!removed) return null;
    const next = jsonCopy(disk); next.ideas = next.ideas.filter(c => c.id !== id);
    next.tombstones = [...new Set([...next.tombstones, id])]; commit(next); syncCloud(); return removed;
  }
  function restore(idea) {
    const next = jsonCopy(disk); next.tombstones = next.tombstones.filter(id => id !== idea.id); commit(next);
    return saveIdea(idea);
  }
  function cloudHeaders() { return { 'Content-Type': 'application/json', 'X-Creator-Workspace': disk.workspaceKey }; }
  function syncCloud() {
    cloudQueue = cloudQueue.catch(() => {}).then(async () => {
      try {
        let synced = true;
        for (const id of disk.tombstones) {
          const { data } = await request('/api/creator/ideas/' + encodeURIComponent(id), { method: 'DELETE', headers: cloudHeaders() });
          if (data.storage && data.storage !== 'cloud') { synced = false; break; }
        }
        if (synced) {
          for (const idea of disk.ideas) {
            const { data } = await request('/api/creator/ideas', { method: 'POST', headers: cloudHeaders(), body: JSON.stringify({ idea }) });
            if (data.storage !== 'cloud') { synced = false; break; }
          }
        }
        state.cloud = synced ? 'synced' : 'local';
      } catch { state.cloud = 'local'; }
      emit();
    });
    return cloudQueue;
  }
  async function loadCloud() {
    try {
      const { data } = await request('/api/creator/ideas', { headers: cloudHeaders() });
      if (data.storage !== 'cloud') { state.cloud = 'local'; emit(); return; }
      const next = jsonCopy(disk), map = new Map(next.ideas.map(c => [c.id, c]));
      (data.ideas || []).map(normalizeIdea).filter(Boolean).forEach(c => {
        if (!next.tombstones.includes(c.id) && (!map.has(c.id) || map.get(c.id).updatedAt < c.updatedAt)) map.set(c.id, c);
      });
      next.ideas = [...map.values()]; commit(next); state.cloud = 'synced'; syncCloud();
    } catch { state.cloud = 'local'; emit(); }
  }
  function preferences(values) { const next = jsonCopy(disk); next.preferences = { ...next.preferences, ...values }; commit(next); }
  function exportBackup() {
    const backup = jsonCopy(disk);
    try { backup.legacyBackup = localStorage.getItem('yt_pipeline_cards_before_workspace'); backup.recoveryBackup = localStorage.getItem('yt_creator_workspace_recovery_backup'); } catch { /* Current in-memory work is still exportable. */ }
    return backup;
  }
  function importBackup(raw) {
    if (!raw || !Array.isArray(raw.ideas || raw.pipelineCards)) throw new Error('This backup does not contain a plan.');
    const records = (raw.ideas || raw.pipelineCards).map(normalizeIdea).filter(Boolean);
    const next = jsonCopy(disk), map = new Map(next.ideas.map(c => [c.id, c]));
    records.forEach(c => { if (!map.has(c.id) || map.get(c.id).updatedAt < c.updatedAt) map.set(c.id, c); });
    next.ideas = [...map.values()];
    if (raw.drafts && typeof raw.drafts === 'object') {
      Object.entries(raw.drafts).forEach(([key,draft]) => {
        if (draft && typeof draft === 'object' && typeof draft.title === 'string' &&
            (!next.drafts[key] || Number(next.drafts[key].draftUpdatedAt||0) < Number(draft.draftUpdatedAt||0))) next.drafts[key]=draft;
      });
    }
    commit(next); syncCloud(); return records.length;
  }
  function thirtyDayViews() {
    const ch = primary(); if (!ch) return null;
    const rows = (state.snapshots[ch.id] || []).filter(s => Number.isFinite(Number(s.views))).sort((a,b) => new Date(a.date) - new Date(b.date));
    const end = rows.at(-1); if (!end || Date.now() - new Date(end.date).getTime() > 2 * 864e5) return null;
    const target = new Date(end.date).getTime() - 30 * 864e5;
    const start = rows.reduce((best,s) => !best || Math.abs(new Date(s.date)-target) < Math.abs(new Date(best.date)-target) ? s : best, null);
    if (!start || Math.abs(new Date(start.date)-target) > 2 * 864e5 || start === end) return null;
    const delta = Number(end.views)-Number(start.views);
    return delta >= 0 ? { value: delta, from: start.date, to: end.date } : null;
  }
  window.addEventListener('storage', e => {
    if (e.key !== KEY || !e.newValue) return;
    try { const next = JSON.parse(e.newValue); if (next.version === 1 && Array.isArray(next.ideas)) { disk = next; emit(); } } catch { /* Keep current work on corrupt changes. */ }
  });
  window.CreatorData = { state, primary, load, analyze, calculate, saveIdea, storeDraft, savedDraft, move, remove, restore,
    ideas: () => disk.ideas, visibleIdeas, request, sources, preferences, exportBackup, importBackup, thirtyDayViews, loadCloud, syncCloud, stages: STAGES };
  pipelineCards = disk.ideas;
})();
