// api.js — Thin wrapper around YT Tracker REST endpoints with in-memory SWR tab caching.

const _cache = new Map();    // url -> { data, ts }
const _inflight = new Map(); // url -> Promise
const DEFAULT_STALE_MS = 30 * 1000;
const DEFAULT_MAX_AGE_MS = 5 * 60 * 1000;
let _prefetchedCore = false;

async function request(url, options = {}) {
  const opts = {
    credentials: 'same-origin',
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
    ...options,
  };
  const res = await fetch(url, opts);
  if (res.status === 401) {
    window.location.href = '/login';
    throw new Error('Please sign in first.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Something went wrong. Please try again.');
  }
  return data;
}

function fetchAndStore(url) {
  if (_inflight.has(url)) return _inflight.get(url);
  const p = request(url)
    .then((data) => {
      _cache.set(url, { data, ts: Date.now() });
      return data;
    })
    .finally(() => {
      _inflight.delete(url);
    });
  _inflight.set(url, p);
  return p;
}

function cachedGet(url, { force = false, staleMs = DEFAULT_STALE_MS, maxAgeMs = DEFAULT_MAX_AGE_MS } = {}) {
  if (!force) {
    const entry = _cache.get(url);
    if (entry) {
      const age = Date.now() - entry.ts;
      if (age < maxAgeMs) {
        if (age >= staleMs) {
          // Stale-while-revalidate: refresh silently for the next visit without blocking UI
          fetchAndStore(url).catch(() => {});
        }
        return Promise.resolve(entry.data);
      }
      _cache.delete(url);
    }
  }
  return fetchAndStore(url);
}

function hasCached(url, maxAgeMs = DEFAULT_MAX_AGE_MS) {
  const entry = _cache.get(url);
  return Boolean(entry && (Date.now() - entry.ts) < maxAgeMs);
}

function invalidateCache(...prefixes) {
  if (!prefixes.length) {
    _cache.clear();
    _prefetchedCore = false;
    return;
  }
  for (const key of [..._cache.keys()]) {
    if (prefixes.some((p) => key === p || key.startsWith(p))) {
      _cache.delete(key);
    }
  }
}

function ideasUrl(params = {}) {
  const qs = new URLSearchParams();
  if (params.label) qs.set('label', params.label);
  if (params.q) qs.set('q', params.q);
  if (params.hideMade !== undefined) qs.set('hide_made', params.hideMade ? '1' : '0');
  if (params.includeWeak) qs.set('include_weak', '1');
  if (params.refresh) qs.set('refresh', '1');
  const str = qs.toString();
  return str ? `/api/ideas?${str}` : '/api/ideas';
}

export const api = {
  hasCached,
  invalidateCache,
  clearCache: () => invalidateCache(),
  ideasUrl,

  prefetchCoreTabs: () => {
    if (_prefetchedCore) return;
    _prefetchedCore = true;
    const urls = [
      ideasUrl({ label: 'all', hideMade: true }),
      '/api/plan',
      '/api/channels',
    ];
    for (const u of urls) {
      if (!hasCached(u)) {
        fetchAndStore(u).catch(() => {});
      }
    }
  },

  authStatus: () => request('/api/auth/status'),
  logout: () => request('/api/auth/logout', { method: 'POST' }).finally(() => invalidateCache()),

  home: (opts = {}) => cachedGet('/api/home', opts),

  ideas: (params = {}) => {
    const url = ideasUrl(params);
    if (params.refresh) {
      invalidateCache('/api/ideas', '/api/home', '/api/plan', '/api/channels');
      return fetchAndStore(url);
    }
    return cachedGet(url);
  },
  idea: (id, opts = {}) => cachedGet(`/api/ideas/${encodeURIComponent(id)}`, opts),
  enrichIdeas: () => request('/api/ideas/enrich', { method: 'POST' })
    .then((res) => { invalidateCache('/api/ideas', '/api/home', '/api/plan', '/api/channels'); return res; }),
  ideaDemand: (id) => cachedGet(`/api/ideas/${encodeURIComponent(id)}/demand`, { staleMs: 5 * 60 * 1000 }),
  deepAnalyzeIdea: (id, payload = {}) => request(`/api/ideas/${encodeURIComponent(id)}/deep-analyze`, {
    method: 'POST',
    body: JSON.stringify(payload),
  }).then((res) => { invalidateCache(`/api/ideas/${encodeURIComponent(id)}`); return res; }),
  dismissIdea: (id, name) => request(`/api/ideas/${encodeURIComponent(id)}/dismiss`, {
    method: 'POST',
    body: JSON.stringify({ name }),
  }).then((res) => { invalidateCache('/api/ideas', '/api/home', '/api/plan'); return res; }),
  suggestTitles: (payload) => request('/api/ideas/suggest-titles', {
    method: 'POST',
    body: JSON.stringify(payload),
  }),
  askAboutIdea: (payload) => request('/api/ideas/ask', {
    method: 'POST',
    body: JSON.stringify(payload),
  }),

  checkTitle: (title, topic) => request('/api/title/check', {
    method: 'POST',
    body: JSON.stringify({ title, topic }),
  }),
  writeOutline: (payload) => request('/api/outline', {
    method: 'POST',
    body: JSON.stringify(payload),
  }),

  plan: (opts = {}) => cachedGet('/api/plan', opts),
  createPlanItem: (payload) => request('/api/plan', {
    method: 'POST',
    body: JSON.stringify(payload),
  }).then((res) => { invalidateCache('/api/plan', '/api/home'); return res; }),
  updatePlanItem: (id, patch) => request(`/api/plan/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  }).then((res) => { invalidateCache('/api/plan', '/api/home'); return res; }),
  deletePlanItem: (id) => request(`/api/plan/${encodeURIComponent(id)}`, { method: 'DELETE' })
    .then((res) => { invalidateCache('/api/plan', '/api/home'); return res; }),
  linkPlanVideo: (id, videoId) => request(`/api/plan/${encodeURIComponent(id)}/link-video`, {
    method: 'POST',
    body: JSON.stringify({ video_id: videoId }),
  }).then((res) => { invalidateCache('/api/plan', '/api/home'); return res; }),

  channels: (opts = {}) => cachedGet('/api/channels', opts),
  searchChannels: (q) => request(`/api/channels/search-suggest?q=${encodeURIComponent(q)}`),
  addChannel: (payload) => request('/api/channels/add', {
    method: 'POST',
    body: JSON.stringify(payload),
  }).then((res) => { invalidateCache(); return res; }),
  removeChannel: (id) => request(`/api/channels/${encodeURIComponent(id)}`, { method: 'DELETE' })
    .then((res) => { invalidateCache(); return res; }),
  setMineChannel: (id) => request(`/api/channels/${encodeURIComponent(id)}/set-mine`, { method: 'POST' })
    .then((res) => { invalidateCache(); return res; }),
  refreshChannel: (id, maxVideos) => request(`/api/channels/${encodeURIComponent(id)}/refresh`, {
    method: 'POST',
    body: JSON.stringify(maxVideos ? { max_videos: maxVideos } : {}),
  }).then((res) => { invalidateCache(); return res; }),
  channelDetail: (id, opts = {}) => cachedGet(`/api/channels/${encodeURIComponent(id)}/detail`, opts),
  compareChannels: (ids) => request('/api/channels/compare', {
    method: 'POST',
    body: JSON.stringify({ channel_ids: ids }),
  }),

  settings: (opts = {}) => cachedGet('/api/settings', opts),
  saveSettings: (payload) => request('/api/settings', {
    method: 'POST',
    body: JSON.stringify(payload),
  }).then((res) => { invalidateCache(); return res; }),
  testAi: (payload) => request('/api/settings/ai/test', {
    method: 'POST',
    body: JSON.stringify(payload),
  }),
  resetData: (payload) => request('/api/settings/reset', {
    method: 'POST',
    body: JSON.stringify(payload || {}),
  }).then((res) => { invalidateCache(); return res; }),
};
