// api.js — Thin wrapper around YT Tracker REST endpoints.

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

export const api = {
  authStatus: () => request('/api/auth/status'),
  logout: () => request('/api/auth/logout', { method: 'POST' }),

  home: () => request('/api/home'),

  ideas: (params = {}) => {
    const qs = new URLSearchParams();
    if (params.label) qs.set('label', params.label);
    if (params.q) qs.set('q', params.q);
    if (params.hideMade !== undefined) qs.set('hide_made', params.hideMade ? '1' : '0');
    if (params.includeWeak) qs.set('include_weak', '1');
    if (params.refresh) qs.set('refresh', '1');
    return request(`/api/ideas?${qs.toString()}`);
  },
  idea: (id) => request(`/api/ideas/${encodeURIComponent(id)}`),
  enrichIdeas: () => request('/api/ideas/enrich', { method: 'POST' }),
  ideaDemand: (id) => request(`/api/ideas/${encodeURIComponent(id)}/demand`),
  deepAnalyzeIdea: (id, payload = {}) => request(`/api/ideas/${encodeURIComponent(id)}/deep-analyze`, {
    method: 'POST',
    body: JSON.stringify(payload),
  }),
  dismissIdea: (id, name) => request(`/api/ideas/${encodeURIComponent(id)}/dismiss`, {
    method: 'POST',
    body: JSON.stringify({ name }),
  }),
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

  plan: () => request('/api/plan'),
  createPlanItem: (payload) => request('/api/plan', {
    method: 'POST',
    body: JSON.stringify(payload),
  }),
  updatePlanItem: (id, patch) => request(`/api/plan/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  }),
  deletePlanItem: (id) => request(`/api/plan/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  linkPlanVideo: (id, videoId) => request(`/api/plan/${encodeURIComponent(id)}/link-video`, {
    method: 'POST',
    body: JSON.stringify({ video_id: videoId }),
  }),

  channels: () => request('/api/channels'),
  searchChannels: (q) => request(`/api/channels/search-suggest?q=${encodeURIComponent(q)}`),
  addChannel: (payload) => request('/api/channels/add', {
    method: 'POST',
    body: JSON.stringify(payload),
  }),
  removeChannel: (id) => request(`/api/channels/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  setMineChannel: (id) => request(`/api/channels/${encodeURIComponent(id)}/set-mine`, { method: 'POST' }),
  refreshChannel: (id, maxVideos) => request(`/api/channels/${encodeURIComponent(id)}/refresh`, {
    method: 'POST',
    body: JSON.stringify(maxVideos ? { max_videos: maxVideos } : {}),
  }),
  channelDetail: (id) => request(`/api/channels/${encodeURIComponent(id)}/detail`),
  compareChannels: (ids) => request('/api/channels/compare', {
    method: 'POST',
    body: JSON.stringify({ channel_ids: ids }),
  }),

  settings: () => request('/api/settings'),
  saveSettings: (payload) => request('/api/settings', {
    method: 'POST',
    body: JSON.stringify(payload),
  }),
  testAi: (payload) => request('/api/settings/ai/test', {
    method: 'POST',
    body: JSON.stringify(payload),
  }),
  resetData: (payload) => request('/api/settings/reset', {
    method: 'POST',
    body: JSON.stringify(payload || {}),
  }),
};
