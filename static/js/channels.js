// channels.js — Warm Obsidian Channels ("Channels like yours") with Table ↔ Cards toggle, Compare & 3-tab Channel Page.

import { api } from './api.js';
import { navigate, state } from './state.js';
import {
  closeModal, esc, fmtAgo, fmtDateShort, fmtDateSmart, fmtNum,
  openModal, refreshIcons, renderDropdown, renderError, renderLoading, thumbFallback, toast, wireDropdown,
} from './ui.js';

const CHANNEL_SORT_ITEMS = [
  { value: 'subs', label: 'Subscribers', group: 'Size & Reach' },
  { value: 'usual', label: 'Usual views', hint: 'Median of last 30 long videos', group: 'Size & Reach' },
  { value: 'vps', label: 'Views / Sub %', hint: 'Audience health & activity', group: 'Performance' },
  { value: 'hit_rate', label: 'Hit rate (%)', hint: '% of long videos clearing 2×', group: 'Performance' },
  { value: 'velocity', label: 'Best velocity', hint: 'Fastest views/day video', group: 'Performance' },
  { value: 'uploads', label: 'Uploads / month', group: 'Cadence' },
  { value: 'recent', label: 'Latest upload', group: 'Cadence' },
];

const VIDEO_SORT_ITEMS = [
  { value: 'date', label: 'Upload date', group: 'Overview' },
  { value: 'views', label: 'Total views', group: 'Overview' },
  { value: 'velocity', label: 'Velocity (views/day)', hint: 'Lifetime daily pace', group: 'Momentum' },
  { value: 'velocity_7d', label: '7-day momentum', hint: 'Views gained in last 7 days', group: 'Momentum' },
  { value: 'multiplier', label: 'Outlier (× usual)', hint: 'Raw multiple over baseline', group: 'Momentum' },
  { value: 'age_lift', label: 'Age-adjusted pace', hint: 'Fair lift across old & new', group: 'Momentum' },
  { value: 'likes', label: 'Likes', group: 'Engagement & Format' },
  { value: 'like_rate', label: 'Like rate (%)', hint: 'Viewer satisfaction ratio', group: 'Engagement & Format' },
  { value: 'comments', label: 'Comments', group: 'Engagement & Format' },
  { value: 'engagement', label: 'Engagement rate (%)', hint: 'Likes + comments per view', group: 'Engagement & Format' },
  { value: 'duration', label: 'Video length', group: 'Engagement & Format' },
];

const HITS_SORT_ITEMS = [
  { value: 'multiplier', label: 'Highest × usual', group: 'Outlier Strength' },
  { value: 'age_lift', label: 'Best age-adjusted pace', group: 'Outlier Strength' },
  { value: 'velocity', label: 'Fastest views/day', group: 'Speed & Reach' },
  { value: 'views', label: 'Most views', group: 'Speed & Reach' },
  { value: 'date', label: 'Most recent', group: 'Speed & Reach' },
];

let _viewMode = 'table';
let _chSortBy = 'subs';
let _vidViewMode = 'cards';

export async function renderChannels(container, updateChrome) {
  const seq = state.renderSeq;
  if (!api.hasCached('/api/channels')) {
    renderLoading(container, 'Loading tracked channels…');
  }
  try {
    const data = await api.channels();
    if (seq !== state.renderSeq) return;
    const rawChannels = data.channels || [];
    if (updateChrome) updateChrome({ channelCount: rawChannels.length });

    function getSortedChannels() {
      return rawChannels.slice().sort((a, b) => {
        if (a.is_mine && !b.is_mine) return -1;
        if (!a.is_mine && b.is_mine) return 1;
        if (_chSortBy === 'usual') return (b.usual_views || 0) - (a.usual_views || 0);
        if (_chSortBy === 'vps') return (b.views_per_sub_pct || 0) - (a.views_per_sub_pct || 0);
        if (_chSortBy === 'hit_rate') return (b.hit_rate_pct || 0) - (a.hit_rate_pct || 0);
        if (_chSortBy === 'velocity') return (b.best_velocity || 0) - (a.best_velocity || 0);
        if (_chSortBy === 'uploads') return (b.uploads_per_month || 0) - (a.uploads_per_month || 0);
        if (_chSortBy === 'recent') return String(b.latest_upload || '').localeCompare(String(a.latest_upload || ''));
        return (b.subscribers_raw || 0) - (a.subscribers_raw || 0);
      });
    }

    const sel = state.selectedCompare;
    for (const id of [...sel]) {
      if (!rawChannels.some((c) => c.id === id)) sel.delete(id);
    }

    function drawList() {
      const channels = getSortedChannels();
      container.innerHTML = `
        <section class="cinema-hero hero-channels">
          <div>
            <div class="cinema-eyebrow">
              <span class="live-dot"></span>
              <span>${channels.length} tracked · ${data.last_updated ? `Updated ${esc(fmtAgo(data.last_updated))}` : 'Live YouTube data'}</span>
            </div>
            <h1 class="cinema-title">Channels Like <em>Yours</em></h1>
            <p class="cinema-sub">Compare usual views, views-per-sub health, hit rates, and fastest velocity across your niche. Your own channel stays pinned at the top.</p>
          </div>
          <div class="cinema-actions">
            <button type="button" class="btn" id="btnCompareSelected" ${sel.size >= 2 && sel.size <= 3 ? '' : 'disabled'}>
              <i data-lucide="git-compare"></i>
              <span>Compare (${sel.size})</span>
            </button>
            <button type="button" class="btn btn-primary" id="btnAddChannel">
              <i data-lucide="plus"></i>
              <span>Add channel</span>
            </button>
          </div>
        </section>

        <div class="studio-toolbar">
          <div class="toolbar-left">
            <span class="muted" style="font-size:13px">Tick 2–3 channels to compare side by side.</span>
          </div>
          <div class="toolbar-right">
            ${renderDropdown({ id: 'ddChannelSort', prefix: 'Sort:', value: _chSortBy, items: CHANNEL_SORT_ITEMS })}
            <div class="seg-group">
              <button type="button" class="seg-btn ${_viewMode === 'table' ? 'active' : ''}" data-ch-view="table">
                <i data-lucide="list" style="width:13px;height:13px"></i> Table
              </button>
              <button type="button" class="seg-btn ${_viewMode === 'cards' ? 'active' : ''}" data-ch-view="cards">
                <i data-lucide="layout-grid" style="width:13px;height:13px"></i> Cards
              </button>
            </div>
          </div>
        </div>

        ${channels.length ? (_viewMode === 'table' ? `
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th style="width:38px"></th>
                  <th>Channel</th>
                  <th class="num-col">Subscribers</th>
                  <th class="num-col">Usual views</th>
                  <th class="num-col" title="Usual views divided by subscribers — shows how active a channel's audience is">Views / Sub</th>
                  <th class="num-col">Hit rate</th>
                  <th class="num-col">Last upload</th>
                  <th>Latest hit</th>
                </tr>
              </thead>
              <tbody>
                ${channels.map((ch) => {
                  const hit = ch.latest_hit;
                  return `
                    <tr class="${ch.is_mine ? 'is-mine' : ''}">
                      <td>
                        <input type="checkbox" data-compare-id="${esc(ch.id)}" ${sel.has(ch.id) ? 'checked' : ''} aria-label="Compare ${esc(ch.name)}" />
                      </td>
                      <td>
                        <div class="ch-cell" data-open-channel="${esc(ch.id)}">
                          <img src="${esc(ch.logo_url)}" alt="" />
                          <div class="ch-cell-text">
                            <div class="ch-cell-name ch-cell-name-row">
                              <span class="ch-cell-name-txt" title="${esc(ch.name)}">${esc(ch.name)}</span>
                              ${ch.is_mine ? '<span class="badge badge-popular" style="padding:2px 7px;font-size:11px">You</span>' : ''}
                            </div>
                            <div class="ch-cell-sub-row">
                              ${ch.handle ? `<span class="ch-handle-txt" title="${esc(ch.handle)}">${esc(ch.handle)}</span>` : ''}
                              ${ch.uploads_per_month ? `<span>· ${ch.uploads_per_month}/mo</span>` : ''}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td class="num-col">${fmtNum(ch.subscribers_raw || 0)}</td>
                      <td class="num-col">${ch.usual_views ? fmtNum(ch.usual_views) : '<span class="muted">—</span>'}</td>
                      <td class="num-col">${ch.views_per_sub_pct != null ? `<span style="color:${ch.views_per_sub_pct >= 15 ? '#34d399' : 'var(--text-2)'};font-weight:600">${ch.views_per_sub_pct}%</span>` : '<span class="muted">—</span>'}</td>
                      <td class="num-col">${ch.hit_rate_pct != null ? `${ch.hit_rate_pct}%` : '<span class="muted">—</span>'}</td>
                      <td class="num-col">${ch.latest_upload ? esc(fmtDateShort(ch.latest_upload)) : '—'}</td>
                      <td>
                        ${hit ? `
                          <div class="latest-hit-cell">
                            <a class="latest-hit-link" href="${esc(hit.url)}" target="_blank" rel="noopener" title="${esc(hit.title)}">${esc(hit.title)}</a>
                            <div class="latest-hit-meta">
                              <span class="hit-mult-mini">${hit.multiplier}× usual</span>
                              ${hit.views ? `<span>${fmtNum(hit.views)} views</span>` : ''}
                              ${hit.date ? `<span>· ${esc(fmtDateShort(hit.date))}</span>` : ''}
                            </div>
                          </div>
                        ` : '<span class="muted">No hits yet</span>'}
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        ` : `
          <div class="channels-card-grid">
            ${channels.map((ch) => {
              const hit = ch.latest_hit;
              return `
                <div class="card card-clickable" data-open-channel="${esc(ch.id)}" style="gap:14px">
                  <div class="row-between" style="width:100%">
                    <div class="ch-cell">
                      <img src="${esc(ch.logo_url)}" alt="" />
                      <div>
                        <div class="ch-cell-name">${esc(ch.name)}</div>
                        <div class="ch-cell-sub">${esc(ch.handle || '')}${ch.uploads_per_month ? ` · ${ch.uploads_per_month} uploads/mo` : ''}</div>
                      </div>
                    </div>
                    ${ch.is_mine ? '<span class="badge badge-popular">You</span>' : ''}
                  </div>
                  <div class="row-between" style="width:100%;padding-top:10px;border-top:1px solid var(--border)">
                    <div>
                      <div class="muted" style="font-size:11.5px">Subscribers</div>
                      <div style="font-size:16px;font-weight:700" class="tabular">${fmtNum(ch.subscribers_raw || 0)}</div>
                    </div>
                    <div>
                      <div class="muted" style="font-size:11.5px">Usual views</div>
                      <div style="font-size:16px;font-weight:700" class="tabular">${ch.usual_views ? fmtNum(ch.usual_views) : '—'}</div>
                    </div>
                    <div>
                      <div class="muted" style="font-size:11.5px">Views / Sub</div>
                      <div style="font-size:15px;font-weight:700;color:${(ch.views_per_sub_pct || 0) >= 15 ? '#34d399' : 'var(--text)'}" class="tabular">${ch.views_per_sub_pct != null ? `${ch.views_per_sub_pct}%` : '—'}</div>
                    </div>
                    <div>
                      <div class="muted" style="font-size:11.5px">Hit rate</div>
                      <div style="font-size:15px;font-weight:700" class="tabular">${ch.hit_rate_pct != null ? `${ch.hit_rate_pct}%` : '—'}</div>
                    </div>
                  </div>
                  ${hit ? `
                    <div class="latest-hit-meta" style="width:100%;overflow:hidden">
                      <span class="hit-mult-mini">${hit.multiplier}×</span>
                      <span class="ellipsis-line" title="${esc(hit.title)}" style="color:var(--text-2);font-size:12.5px">${esc(hit.title)}</span>
                    </div>
                  ` : ''}
                </div>
              `;
            }).join('')}
          </div>
        `) : `
          <div class="card empty-state">
            <p>You are not tracking any channels yet.</p>
            <button type="button" class="btn btn-primary" id="btnAddFirstChannel">+ Add channel</button>
          </div>
        `}
      `;

      wireDropdown(container, 'ddChannelSort', (val) => {
        _chSortBy = val;
        drawList();
      });

      container.querySelectorAll('[data-ch-view]').forEach((b) => {
        b.addEventListener('click', () => {
          _viewMode = b.dataset.chView;
          drawList();
        });
      });

      container.querySelectorAll('[data-open-channel]').forEach((el) => {
        el.addEventListener('click', () => navigate('channel', { id: el.dataset.openChannel }));
      });

      container.querySelectorAll('[data-compare-id]').forEach((chk) => {
        chk.addEventListener('change', () => {
          const id = chk.dataset.compareId;
          if (chk.checked) {
            if (sel.size >= 3) {
              chk.checked = false;
              toast('Pick up to 3 channels to compare.');
              return;
            }
            sel.add(id);
          } else {
            sel.delete(id);
          }
          const btn = container.querySelector('#btnCompareSelected');
          if (btn) {
            btn.disabled = sel.size < 2;
            btn.innerHTML = `<i data-lucide="git-compare"></i><span>Compare (${sel.size})</span>`;
            refreshIcons();
          }
        });
      });

      container.querySelector('#btnCompareSelected')?.addEventListener('click', async () => {
        try {
          const res = await api.compareChannels([...sel]);
          const list = res.channels || [];
          openModal('Compare channels', `
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Channel</th>
                    <th>Subs</th>
                    <th>Usual</th>
                    <th>Views/Sub</th>
                    <th>Hit rate</th>
                    <th>Best vel.</th>
                    <th>Uploads/mo</th>
                  </tr>
                </thead>
                <tbody>
                  ${list.map((c) => `
                    <tr>
                      <td><strong>${esc(c.name)}</strong> ${c.is_mine ? '<span class="badge badge-popular" style="margin-left:4px">You</span>' : ''}</td>
                      <td>${fmtNum(c.subscribers_raw)}</td>
                      <td>${c.usual_views ? fmtNum(c.usual_views) : '—'}</td>
                      <td>${c.views_per_sub_pct != null ? `${c.views_per_sub_pct}%` : '—'}</td>
                      <td>${c.hit_rate_pct != null ? `${c.hit_rate_pct}%` : '—'}</td>
                      <td>${c.best_velocity ? `${fmtNum(c.best_velocity)}/d` : '—'}</td>
                      <td>${c.uploads_per_month ?? '—'}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          `);
        } catch (err) {
          toast(err.message);
        }
      });

      const openAdd = () => openAddChannelModal(() => renderChannels(container, updateChrome));
      container.querySelector('#btnAddChannel')?.addEventListener('click', openAdd);
      container.querySelector('#btnAddFirstChannel')?.addEventListener('click', openAdd);
      refreshIcons();
    }

    drawList();
  } catch (err) {
    if (seq !== state.renderSeq) return;
    renderError(container, err.message, () => renderChannels(container, updateChrome));
  }
}

export function openAddChannelModal(onAdded) {
  const body = openModal('Add a channel', `
    <p class="muted">Paste a YouTube channel link, @handle, or search by niche.</p>
    <form class="row" id="addChForm" style="flex-wrap:nowrap">
      <input class="input" style="flex:1" id="addChInput" placeholder="e.g. youtube.com/@channel or CAD tutorials" required />
      <button type="submit" class="btn btn-primary" id="btnAddChSearch">Find</button>
    </form>
    <div id="addChResults" class="suggest-list"></div>
  `);
  if (!body) return;

  const form = body.querySelector('#addChForm');
  const input = body.querySelector('#addChInput');
  const results = body.querySelector('#addChResults');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = input.value.trim();
    if (!q) return;

    if (q.includes('youtube.com/') || q.startsWith('@') || /^UC[a-zA-Z0-9_-]{22}$/.test(q)) {
      results.innerHTML = `<p class="muted">Reading channel and videos… this takes a few seconds.</p>`;
      try {
        const res = await api.addChannel({ query: q, fetch_videos: true });
        closeModal();
        toast(`Added ${res.channel?.name || 'channel'}.`);
        onAdded?.();
      } catch (err) {
        results.innerHTML = `<p class="notice notice-warn">${esc(err.message)}</p>`;
      }
      return;
    }

    results.innerHTML = `<p class="muted">Searching YouTube…</p>`;
    try {
      const data = await api.searchChannels(q);
      const list = data.results || [];
      if (!list.length) {
        results.innerHTML = `<p class="muted">No channels found. Try pasting the channel link instead.</p>`;
        return;
      }
      results.innerHTML = list.map((c) => `
        <div class="suggest-row">
          <div class="suggest-left">
            <img src="${esc(c.logo_url)}" alt="" />
            <div style="min-width:0">
              <div class="ch-cell-name">${esc(c.name)}</div>
              <div class="ch-cell-sub">${esc(c.handle)} · ${fmtNum(c.subscribers_raw)} subscribers</div>
            </div>
          </div>
          <button type="button" class="btn btn-sm" data-pick-ch="${esc(c.id)}">Add</button>
        </div>
      `).join('');

      results.querySelectorAll('[data-pick-ch]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          btn.disabled = true;
          btn.textContent = 'Adding…';
          try {
            const res = await api.addChannel({ channel_id: btn.dataset.pickCh, fetch_videos: true });
            closeModal();
            toast(`Added ${res.channel?.name || 'channel'}.`);
            onAdded?.();
          } catch (err) {
            toast(err.message);
            btn.disabled = false;
            btn.textContent = 'Add';
          }
        });
      });
    } catch (err) {
      results.innerHTML = `<p class="notice notice-warn">${esc(err.message)}</p>`;
    }
  });
}

export async function renderChannelPage(container, channelId) {
  const seq = state.renderSeq;
  const detailUrl = `/api/channels/${encodeURIComponent(channelId)}/detail`;
  if (!api.hasCached(detailUrl)) {
    renderLoading(container, 'Loading channel page…');
  }
  try {
    const data = await api.channelDetail(channelId);
    if (seq !== state.renderSeq) return;
    const ch = data.channel;
    const allVideos = data.videos || [];
    const allHits = data.hits || allVideos
      .filter((v) => v.is_hit)
      .sort((a, b) => (Number(b.multiplier) || 0) - (Number(a.multiplier) || 0));

    let activeTab = 'videos';
    let activeChart = 'perf'; // 'perf' | 'growth'
    let typeFilter = 'all';
    let searchText = '';
    let sortBy = 'date';
    let sortDir = 'desc'; // 'desc' | 'asc'
    let visibleLimit = 60;
    let hitsSortBy = 'multiplier';
    let _activeChartInstance = null;

    // Precompute honest channel-wide summary stats across loaded videos
    const longVids = allVideos.filter((v) => !v.is_short);
    const shortVids = allVideos.filter((v) => v.is_short);
    const eligibleLong = longVids.filter((v) => !v.too_new || v.is_early_breakout);
    const hitRatePct = eligibleLong.length ? Math.round((allHits.length / eligibleLong.length) * 100) : 0;
    const avgLoadedViews = allVideos.length
      ? Math.round(allVideos.reduce((s, v) => s + (Number(v.view_count) || 0), 0) / allVideos.length)
      : 0;
    const subsRaw = Number(ch.subscribers_raw) || 0;
    const viewsPerSubPct = (data.usual_views && subsRaw > 0)
      ? Number(((data.usual_views / subsRaw) * 100).toFixed(1))
      : null;

    function calcEngagementPct(v) {
      const views = Number(v.view_count) || 0;
      if (views <= 0) return 0;
      const likes = Number(v.like_count) || 0;
      const cmts = Number(v.comment_count) || 0;
      return ((likes + cmts) / views) * 100;
    }

    const likeSamples = allVideos.filter((v) => Number(v.like_rate_pct) > 0);
    const avgLikeRateNum = likeSamples.length
      ? likeSamples.reduce((s, v) => s + Number(v.like_rate_pct), 0) / likeSamples.length
      : null;
    const avgLikeRate = avgLikeRateNum != null ? avgLikeRateNum.toFixed(2) : null;

    const cmtSamples = allVideos.filter((v) => Number(v.view_count) > 0 && Number(v.comment_count) > 0);
    const avgCommentRateNum = cmtSamples.length
      ? cmtSamples.reduce((s, v) => s + ((Number(v.comment_count) / Number(v.view_count)) * 100), 0) / cmtSamples.length
      : null;
    const avgCommentRate = avgCommentRateNum != null ? avgCommentRateNum.toFixed(2) : null;

    const engSamples = allVideos.filter((v) => calcEngagementPct(v) > 0);
    const avgEngRateNum = engSamples.length
      ? engSamples.reduce((s, v) => s + calcEngagementPct(v), 0) / engSamples.length
      : null;
    const avgEngRate = avgEngRateNum != null ? avgEngRateNum.toFixed(2) : null;

    const durSamples = longVids.filter((v) => Number(v.duration_secs) >= 60);
    const avgDurSecs = durSamples.length
      ? Math.round(durSamples.reduce((s, v) => s + Number(v.duration_secs), 0) / durSamples.length)
      : 0;
    const avgDurLabel = avgDurSecs >= 3600
      ? `${Math.floor(avgDurSecs / 3600)}h ${Math.round((avgDurSecs % 3600) / 60)}m`
      : (avgDurSecs >= 60 ? `${Math.round(avgDurSecs / 60)}m` : '');

    let uploadsPerMonth = data.habits?.uploads_per_month ?? null;
    if (uploadsPerMonth == null && longVids.length >= 2) {
      const dates = longVids
        .map((v) => Date.parse(v.published_at || (v.date ? `${v.date}T00:00:00Z` : '')))
        .filter((t) => Number.isFinite(t))
        .sort((a, b) => b - a);
      if (dates.length >= 2) {
        const sample = Math.min(dates.length, 20);
        const spanDays = Math.max(14, (dates[0] - dates[sample - 1]) / 86400000);
        uploadsPerMonth = Number(((sample / spanDays) * 30).toFixed(1));
      }
    }

    const bestVelocityVid = allVideos.slice().sort(
      (a, b) => (Number(b.velocity_per_day ?? b.views_per_day) || 0) - (Number(a.velocity_per_day ?? a.views_per_day) || 0)
    )[0] || null;
    const topViewsVid = allVideos.slice().sort(
      (a, b) => (Number(b.view_count) || 0) - (Number(a.view_count) || 0)
    )[0] || null;

    function sortMetricValue(v, key) {
      switch (key) {
        case 'views': return Number(v.view_count) || 0;
        case 'velocity': return Number(v.views_per_day) || 0;
        case 'velocity_7d': return Number(v.views_gained_7d ?? v.velocity_per_day ?? v.views_per_day) || 0;
        case 'multiplier': return v.multiplier != null ? Number(v.multiplier) : -1;
        case 'age_lift': return v.age_adjusted_multiplier != null ? Number(v.age_adjusted_multiplier) : (v.multiplier != null ? Number(v.multiplier) : -1);
        case 'likes': return Number(v.like_count) || 0;
        case 'like_rate': return Number(v.like_rate_pct) || 0;
        case 'comments': return Number(v.comment_count) || 0;
        case 'engagement': return calcEngagementPct(v);
        case 'duration': return Number(v.duration_secs) || 0;
        case 'date':
        default:
          return String(v.published_at || v.date || '');
      }
    }

    function getFilteredSortedVideos() {
      const q = searchText.trim().toLowerCase();
      const filtered = allVideos.filter((v) => {
        if (typeFilter === 'long' && v.is_short) return false;
        if (typeFilter === 'short' && !v.is_short) return false;
        if (typeFilter === 'hits' && !v.is_hit) return false;
        if (q && !(v.title || '').toLowerCase().includes(q)) return false;
        return true;
      });
      const mul = sortDir === 'asc' ? 1 : -1;
      filtered.sort((a, b) => {
        const va = sortMetricValue(a, sortBy);
        const vb = sortMetricValue(b, sortBy);
        if (typeof va === 'string' || typeof vb === 'string') {
          return String(va).localeCompare(String(vb)) * mul;
        }
        if (va === vb) return (Number(b.view_count) || 0) - (Number(a.view_count) || 0);
        return (va - vb) * mul;
      });
      return filtered;
    }

    function syncSortToolbarUI() {
      const dd = container.querySelector('#ddVidSort');
      if (dd) {
        const found = VIDEO_SORT_ITEMS.find((it) => it.value === sortBy);
        const cur = dd.querySelector('.dd-current');
        if (cur && found) cur.textContent = found.label;
        dd.querySelectorAll('.dd-item').forEach((b) => b.classList.toggle('active', b.dataset.ddValue === sortBy));
      }
      const dirBtn = container.querySelector('#chVidDir');
      if (dirBtn) {
        dirBtn.innerHTML = `<i data-lucide="${sortDir === 'desc' ? 'arrow-down-wide-narrow' : 'arrow-up-narrow-wide'}"></i><span>${sortDir === 'desc' ? 'High → Low' : 'Low → High'}</span>`;
      }
    }

    function renderVideoListInto(mountEl, summaryEl, sliceEl) {
      const filtered = getFilteredSortedVideos();
      const shown = filtered.slice(0, visibleLimit);
      if (summaryEl) {
        summaryEl.textContent = `Showing ${shown.length} of ${filtered.length} video${filtered.length === 1 ? '' : 's'}`;
      }
      if (sliceEl) {
        if (filtered.length) {
          const sortedViews = filtered.map((v) => Number(v.view_count) || 0).sort((a, b) => a - b);
          const sliceMedian = sortedViews[Math.floor(sortedViews.length / 2)] || 0;
          const sliceHits = filtered.filter((v) => v.is_hit).length;
          const sliceEngSamples = filtered.map((v) => calcEngagementPct(v)).filter((n) => n > 0);
          const sliceAvgEng = sliceEngSamples.length
            ? (sliceEngSamples.reduce((a, b) => a + b, 0) / sliceEngSamples.length).toFixed(2)
            : null;
          sliceEl.innerHTML = `
            <span>Median: <strong>${fmtNum(sliceMedian)}</strong> views</span>
            ${sliceAvgEng ? `<span>Avg engagement: <strong>${sliceAvgEng}%</strong></span>` : ''}
            <span>Hits: <strong>${sliceHits}</strong></span>
          `;
        } else {
          sliceEl.innerHTML = '';
        }
      }
      if (!mountEl) return;

      const sortArrow = sortDir === 'desc' ? 'arrow-down' : 'arrow-up';
      const colBtn = (key, label, isNum = true, extraCls = '') => {
        const isActive = sortBy === key;
        return `
          <button type="button" class="vid-col-sort ${isNum ? 'num' : ''} ${isActive ? 'active' : ''} ${extraCls}" data-col-sort="${key}" title="Sort by ${esc(label)}">
            <span>${esc(label)}</span>
            ${isActive ? `<i data-lucide="${sortArrow}"></i>` : ''}
          </button>
        `;
      };

      const renderListMarkup = () => `
        <div class="vid-table-head">
          ${colBtn('date', 'Video & Upload Date', false)}
          ${colBtn('views', 'Views')}
          ${colBtn('likes', 'Likes')}
          ${colBtn('comments', 'Comments')}
          ${colBtn('engagement', 'Engagement', true, 'vid-col-eng')}
          ${colBtn('multiplier', 'vs Usual')}
        </div>
        <div class="vid-list">
          ${shown.map((v) => {
            const views = Number(v.view_count) || 0;
            const likes = Number(v.like_count) || 0;
            const cmts = Number(v.comment_count) || 0;
            const likeRate = Number(v.like_rate_pct) || (views > 0 && likes > 0 ? Number(((likes / views) * 100).toFixed(2)) : 0);
            const cmtRate = Number(v.comment_rate_pct) || (views > 0 && cmts > 0 ? Number(((cmts / views) * 100).toFixed(2)) : 0);
            const engPct = calcEngagementPct(v);
            const engDelta = (avgEngRateNum != null && engPct > 0) ? (engPct - avgEngRateNum) : null;
            const vpd = v.views_per_day != null ? `${fmtNum(v.views_per_day)} / day` : '';
            const v7 = v.views_gained_7d ? `+${fmtNum(v.views_gained_7d)} last 7d` : '';
            const dateSmart = fmtDateSmart(v.date);
            const agoTxt = fmtAgo(v.published_at || v.date);

            let perfLabel = '—';
            let perfCls = 'below';
            if (v.is_early_breakout && v.multiplier != null) {
              perfLabel = `${v.multiplier.toFixed(1)}× breakout`;
              perfCls = 'breakout';
            } else if (v.too_new) {
              perfLabel = 'Too new';
              perfCls = 'below';
            } else if (v.multiplier != null) {
              perfLabel = `${v.multiplier.toFixed(1)}× usual`;
              perfCls = v.is_hit ? 'hit' : (v.multiplier >= 1.0 ? 'above' : 'below');
            } else if (v.is_short) {
              perfLabel = 'Short';
              perfCls = 'below';
            }

            let perfSub = '';
            let perfTitle = '';
            if (!v.too_new && v.age_adjusted_multiplier != null && v.multiplier != null && Math.abs(v.age_adjusted_multiplier - v.multiplier) >= 0.25) {
              perfSub = `${v.age_adjusted_multiplier.toFixed(1)}× age pace`;
              perfTitle = 'Age-adjusted pace compared to typical videos of the same age on this channel';
            } else if (v.too_new && !v.is_early_breakout) {
              perfSub = 'Under 7 days';
            } else if (v.is_early_breakout) {
              perfSub = 'Hit in < 7 days';
            }

            const likeGood = avgLikeRateNum != null && likeRate >= avgLikeRateNum * 1.1;
            const engGood = engDelta != null && engDelta >= 0.25;

            return `
              <a class="vid-row" href="${esc(v.url)}" target="_blank" rel="noopener">
                <div class="vid-main">
                  <div class="vid-thumb-wrap">
                    <img src="${esc(v.thumb || thumbFallback(v.id))}" alt="" loading="lazy" />
                    ${v.is_short ? '<span class="vid-short-tag">Short</span>' : ''}
                    ${v.duration ? `<span class="proof-dur-pill">${esc(v.duration)}</span>` : ''}
                  </div>
                  <div class="vid-info">
                    <div class="vid-title" title="${esc(v.title)}">${esc(v.title)}</div>
                    <div class="vid-sub">
                      <span class="vid-date-txt">
                        <i data-lucide="calendar"></i>
                        <span>${esc(dateSmart)} · ${esc(agoTxt)}</span>
                      </span>
                      ${v7 ? `<span class="vid-tag good">${esc(v7)}</span>` : ''}
                      ${v.is_early_breakout ? '<span class="vid-tag warn">Fast breakout</span>' : ''}
                    </div>
                  </div>
                </div>

                <div class="vid-stats-grid">
                  <div class="vid-stat">
                    <span class="vid-stat-label">Views</span>
                    <span class="vid-stat-val primary">${fmtNum(views)}</span>
                    <span class="vid-stat-sub" title="Lifetime average views per day">${vpd ? esc(vpd) : '—'}</span>
                  </div>

                  <div class="vid-stat">
                    <span class="vid-stat-label">Likes</span>
                    <span class="vid-stat-val ${likes > 0 ? '' : 'muted-val'}">${likes > 0 ? fmtNum(likes) : '—'}</span>
                    <span class="vid-stat-sub ${likeGood ? 'good' : ''}">${likeRate > 0 ? `${likeRate.toFixed(2)}% rate` : '—'}</span>
                  </div>

                  <div class="vid-stat">
                    <span class="vid-stat-label">Comments</span>
                    <span class="vid-stat-val ${cmts > 0 ? '' : 'muted-val'}">${cmts > 0 ? fmtNum(cmts) : '—'}</span>
                    <span class="vid-stat-sub">${cmtRate > 0 ? `${cmtRate.toFixed(2)}% rate` : '—'}</span>
                  </div>

                  <div class="vid-stat vid-col-eng" title="Total engagement = (likes + comments) ÷ views">
                    <span class="vid-stat-label">Engagement</span>
                    <span class="vid-stat-val ${engGood ? 'good' : (engPct > 0 ? '' : 'muted-val')}">${engPct > 0 ? `${engPct.toFixed(2)}%` : '—'}</span>
                    <span class="vid-stat-sub ${engGood ? 'good' : ''}">${engDelta != null ? `${engDelta >= 0 ? '+' : ''}${engDelta.toFixed(2)}% vs avg` : 'Likes + cmts'}</span>
                  </div>

                  <div class="vid-stat vid-stat-perf" ${perfTitle ? `title="${esc(perfTitle)}"` : ''}>
                    <span class="vid-stat-label">vs Usual</span>
                    <span class="vid-perf-pill ${perfCls}">${esc(perfLabel)}</span>
                    ${perfSub ? `<span class="vid-stat-sub">${esc(perfSub)}</span>` : ''}
                  </div>
                </div>
              </a>
            `;
          }).join('')}
        </div>
      `;

      const renderCardsMarkup = () => `
        <div class="hits-grid channel-hits-grid">
          ${shown.map((v) => renderVideoCard(v)).join('')}
        </div>
      `;

      mountEl.innerHTML = shown.length ? `
        ${_vidViewMode === 'list' ? renderListMarkup() : renderCardsMarkup()}
        ${filtered.length > shown.length ? `
          <div class="row" style="justify-content:center;gap:10px;margin-top:20px">
            <button type="button" class="btn" id="btnLoadMoreVids">Show 60 more (${filtered.length - shown.length} left)</button>
            <button type="button" class="btn btn-text" id="btnShowAllVids">Show all ${filtered.length}</button>
          </div>
        ` : ''}
      ` : '<div class="card empty-state"><p class="muted">No videos match these filters.</p></div>';

      mountEl.querySelectorAll('[data-col-sort]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const key = btn.dataset.colSort;
          if (sortBy === key) {
            sortDir = sortDir === 'desc' ? 'asc' : 'desc';
          } else {
            sortBy = key;
            sortDir = 'desc';
          }
          visibleLimit = 60;
          syncSortToolbarUI();
          renderVideoListInto(mountEl, summaryEl, sliceEl);
        });
      });

      mountEl.querySelector('#btnLoadMoreVids')?.addEventListener('click', () => {
        visibleLimit += 60;
        renderVideoListInto(mountEl, summaryEl, sliceEl);
      });
      mountEl.querySelector('#btnShowAllVids')?.addEventListener('click', () => {
        visibleLimit = filtered.length;
        renderVideoListInto(mountEl, summaryEl, sliceEl);
      });

      refreshIcons();
    }

    function renderVideoCard(v) {
      const views = Number(v.view_count) || 0;
      const likes = Number(v.like_count) || 0;
      const cmts = Number(v.comment_count) || 0;
      const likeRate = Number(v.like_rate_pct) || (views > 0 && likes > 0 ? Number(((likes / views) * 100).toFixed(2)) : 0);
      const cmtRate = Number(v.comment_rate_pct) || (views > 0 && cmts > 0 ? Number(((cmts / views) * 100).toFixed(2)) : 0);
      const eng = calcEngagementPct(v);
      const likeGood = avgLikeRateNum != null && likeRate >= avgLikeRateNum * 1.1;
      const engGood = avgEngRateNum != null && eng >= avgEngRateNum + 0.25;
      const v7 = v.views_gained_7d ? `+${fmtNum(v.views_gained_7d)} / 7d` : '';

      let pillText = '';
      let pillCls = 'is-below';
      if (v.is_early_breakout && v.multiplier != null) {
        pillText = `${v.multiplier.toFixed(1)}× breakout`;
        pillCls = 'is-breakout';
      } else if (v.too_new) {
        pillText = 'Too new';
        pillCls = 'is-below';
      } else if (v.multiplier != null) {
        pillText = `${v.multiplier.toFixed(1)}× usual`;
        pillCls = v.is_hit ? 'is-hit' : (v.multiplier >= 1.0 ? 'is-above' : 'is-below');
      } else if (v.is_short) {
        pillText = 'Short';
        pillCls = 'is-below';
      }

      const agePace = (!v.too_new && v.age_adjusted_multiplier != null && v.multiplier != null && Math.abs(v.age_adjusted_multiplier - v.multiplier) >= 0.3)
        ? `${v.age_adjusted_multiplier.toFixed(1)}× pace`
        : '';

      return `
        <a class="hit-card" href="${esc(v.url)}" target="_blank" rel="noopener">
          <div class="hit-thumb-wrap">
            <img src="${esc(v.thumb || thumbFallback(v.id))}" alt="${esc(v.title)}" loading="lazy" />
            ${pillText ? `<span class="hit-mult-pill ${pillCls}">${esc(pillText)}</span>` : ''}
            ${v.duration ? `<span class="proof-dur-pill">${esc(v.duration)}</span>` : ''}
          </div>
          <div class="hit-card-body">
            <div class="hit-card-title" title="${esc(v.title)}">${esc(v.title)}</div>
            <div class="hit-card-meta-row">
              <span>${esc(fmtDateSmart(v.date))} · ${esc(fmtAgo(v.published_at || v.date))}</span>
              ${v7 ? `<span class="vid-tag good" style="padding:1px 7px;font-size:11px">${esc(v7)}</span>` : (agePace ? `<span title="Age-adjusted pace">${esc(agePace)}</span>` : '')}
            </div>
            <div class="hit-stat-row">
              <div class="hit-stat-cell" title="Total views & lifetime daily pace">
                <span class="hit-stat-lbl">Views</span>
                <span class="hit-stat-num">${fmtNum(views)}</span>
                <span class="hit-stat-sub">${v.views_per_day ? `${fmtNum(v.views_per_day)}/d` : '—'}</span>
              </div>
              <div class="hit-stat-cell" title="Likes & like-to-view rate">
                <span class="hit-stat-lbl">Likes</span>
                <span class="hit-stat-num ${likes > 0 ? '' : 'muted-val'}">${likes > 0 ? fmtNum(likes) : '—'}</span>
                <span class="hit-stat-sub ${likeGood ? 'good' : ''}">${likeRate > 0 ? `${likeRate.toFixed(2)}%` : '—'}</span>
              </div>
              <div class="hit-stat-cell" title="${cmtRate > 0 ? `${cmtRate.toFixed(2)}% comment rate · ` : ''}${eng > 0 ? `${eng.toFixed(2)}% total engagement` : 'Comments'}">
                <span class="hit-stat-lbl">Comments</span>
                <span class="hit-stat-num ${cmts > 0 ? '' : 'muted-val'}">${cmts > 0 ? fmtNum(cmts) : '—'}</span>
                <span class="hit-stat-sub ${engGood ? 'good' : ''}">${eng > 0 ? `${eng.toFixed(1)}% eng.` : '—'}</span>
              </div>
            </div>
          </div>
        </a>
      `;
    }

    function draw() {
      let tabBody = '';
      if (activeTab === 'videos') {
        tabBody = `
          <div class="studio-toolbar">
            <div class="toolbar-left">
              <div class="toolbar-search">
                <i data-lucide="search"></i>
                <input class="input" id="chVidSearch" placeholder="Search videos…" value="${esc(searchText)}" />
              </div>
              <div class="seg-group" role="tablist" aria-label="Filter video type">
                <button type="button" class="seg-btn ${typeFilter === 'all' ? 'active' : ''}" data-vtype="all">All <span class="seg-count">${allVideos.length}</span></button>
                <button type="button" class="seg-btn ${typeFilter === 'long' ? 'active' : ''}" data-vtype="long">Long <span class="seg-count">${longVids.length}</span></button>
                <button type="button" class="seg-btn ${typeFilter === 'short' ? 'active' : ''}" data-vtype="short">Shorts <span class="seg-count">${allVideos.length - longVids.length}</span></button>
                <button type="button" class="seg-btn ${typeFilter === 'hits' ? 'active' : ''}" data-vtype="hits">Hits <span class="seg-count">${allHits.length}</span></button>
              </div>
            </div>
            <div class="toolbar-right">
              ${renderDropdown({ id: 'ddVidSort', prefix: 'Sort:', value: sortBy, items: VIDEO_SORT_ITEMS })}
              <button type="button" class="btn btn-sm" id="chVidDir" title="Flip sort order">
                <i data-lucide="${sortDir === 'desc' ? 'arrow-down-wide-narrow' : 'arrow-up-narrow-wide'}"></i>
                <span>${sortDir === 'desc' ? 'High → Low' : 'Low → High'}</span>
              </button>
              <div class="seg-group" aria-label="Video layout">
                <button type="button" class="seg-btn ${_vidViewMode === 'cards' ? 'active' : ''}" data-vid-view="cards" title="Card grid layout">
                  <i data-lucide="layout-grid" style="width:13px;height:13px"></i> Cards
                </button>
                <button type="button" class="seg-btn ${_vidViewMode === 'list' ? 'active' : ''}" data-vid-view="list" title="Compact table layout">
                  <i data-lucide="list" style="width:13px;height:13px"></i> List
                </button>
              </div>
            </div>
          </div>
          <div class="vid-summary-bar">
            <span class="muted" id="chVidCountSummary" style="font-size:12.5px"></span>
            <div class="vid-slice-stats" id="chVidSliceStats"></div>
          </div>
          <div id="chVideosListMount"></div>
        `;
      } else if (activeTab === 'hits') {
        const sortedHits = allHits.slice().sort((a, b) => {
          if (hitsSortBy === 'views') return (Number(b.view_count) || 0) - (Number(a.view_count) || 0);
          if (hitsSortBy === 'velocity') return (Number(b.views_per_day) || 0) - (Number(a.views_per_day) || 0);
          if (hitsSortBy === 'age_lift') return (Number(b.age_adjusted_multiplier || b.multiplier) || 0) - (Number(a.age_adjusted_multiplier || a.multiplier) || 0);
          if (hitsSortBy === 'date') return String(b.published_at || b.date || '').localeCompare(String(a.published_at || a.date || ''));
          return (Number(b.multiplier) || 0) - (Number(a.multiplier) || 0);
        });
        tabBody = sortedHits.length ? `
          <div class="studio-toolbar">
            <div class="toolbar-left">
              <span class="muted" style="font-size:13px"><strong style="color:var(--text)">${sortedHits.length}</strong> videos cleared 2× usual views (${data.usual_views ? fmtNum(data.usual_views) : '—'})</span>
            </div>
            <div class="toolbar-right">
              ${renderDropdown({ id: 'ddHitsSort', prefix: 'Sort:', value: hitsSortBy, items: HITS_SORT_ITEMS })}
            </div>
          </div>
          <div class="hits-grid channel-hits-grid">
            ${sortedHits.map((h) => renderVideoCard(h)).join('')}
          </div>
        ` : `<div class="card"><p class="muted">No videos reached 2× usual views (${data.usual_views ? fmtNum(data.usual_views) : '—'}) yet.</p></div>`;
      } else {
        const h = data.habits;
        const buckets = data.duration_buckets || [];
        const maxBucketViews = buckets.length ? Math.max(...buckets.map((b) => Number(b.median_views) || 0), 1) : 1;
        const bestBucket = buckets.slice().sort((a, b) => (b.median_views || 0) - (a.median_views || 0))[0] || null;
        const fmtSplit = data.format_split || {};
        const pillars = data.top_hit_pillars || [];
        const growthSnaps = data.growth_snapshots || [];
        const hasGrowth = growthSnaps.length >= 2;
        if (!hasGrowth) activeChart = 'perf';

        const orderedWeekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
        const dayMap = (h && h.day_counts) || {};
        const maxDayCount = Math.max(...orderedWeekdays.map((d) => Number(dayMap[d]) || 0), 1);

        tabBody = `
          <div class="stack" style="gap:16px">
            <!-- Unified Hero Chart Card with Segmented Switcher -->
            <div class="card">
              <div class="row-between" style="margin-bottom:12px;flex-wrap:wrap;gap:10px">
                <div>
                  <h3 class="section-title" id="chChartTitle">
                    ${activeChart === 'growth' ? 'Subscriber Growth History' : 'Recent 30 Long Videos vs Usual Baseline'}
                  </h3>
                  <p class="muted" id="chChartSub" style="font-size:12.5px">
                    ${activeChart === 'growth'
                      ? `${growthSnaps.length} daily snapshots tracked`
                      : `Green bars = 2×+ breakout hits · Dashed line = usual median (${data.usual_views ? fmtNum(data.usual_views) : '—'})`}
                  </p>
                </div>
                ${hasGrowth ? `
                  <div class="seg-group">
                    <button type="button" class="seg-btn ${activeChart === 'perf' ? 'active' : ''}" data-chart-mode="perf">Performance (30)</button>
                    <button type="button" class="seg-btn ${activeChart === 'growth' ? 'active' : ''}" data-chart-mode="growth">Sub Growth (${growthSnaps.length})</button>
                  </div>
                ` : ''}
              </div>
              <div class="chart-wrap" style="height:230px">
                <canvas id="chUnifiedChart"></canvas>
              </div>
            </div>

            <!-- Compact 2-Column Insights Bento -->
            <div class="deep-grid">
              <div class="card stack" style="gap:12px">
                <div>
                  <h3 class="section-title">Video Length Sweet-Spot</h3>
                  <p class="muted" style="font-size:12.5px">Median views &amp; hit rate by video duration</p>
                </div>
                ${buckets.length ? `
                  <div class="stack" style="gap:8px">
                    ${buckets.map((b) => {
                      const isBest = bestBucket && b.key === bestBucket.key;
                      const pct = Math.max(8, Math.round(((Number(b.median_views) || 0) / maxBucketViews) * 100));
                      return `
                        <div style="padding:10px 12px;border-radius:var(--radius);background:#0b0b0f;border:1px solid ${isBest ? 'rgba(16,185,129,0.38)' : 'var(--border)'}">
                          <div class="row-between">
                            <div>
                              <strong style="color:var(--text);font-size:13.5px">${esc(b.label)}</strong>
                              ${isBest ? '<span class="badge badge-gap" style="margin-left:6px;padding:2px 7px;font-size:10.5px">Sweet spot</span>' : ''}
                              <div class="muted" style="font-size:11.5px;margin-top:2px">${b.count} vids · ${b.hits} hits (${b.hit_rate_pct}%)</div>
                            </div>
                            <div style="text-align:right">
                              <div style="font-weight:700;color:${isBest ? '#34d399' : 'var(--text)'}" class="tabular">${fmtNum(b.median_views)}</div>
                              <div class="muted" style="font-size:11px">median</div>
                            </div>
                          </div>
                          <div class="bucket-bar-track"><div class="bucket-bar-fill ${isBest ? 'best' : ''}" style="width:${pct}%"></div></div>
                        </div>
                      `;
                    }).join('')}
                  </div>
                ` : '<p class="muted">Not enough long videos with durations yet.</p>'}
              </div>

              <div class="card stack" style="gap:16px">
                <div>
                  <h3 class="section-title">Format Split</h3>
                  <div class="deep-grid" style="margin-top:10px">
                    <div class="deep-panel">
                      <div class="deep-label">Long Videos</div>
                      <div style="font-size:21px;font-weight:700" class="tabular">${fmtNum(fmtSplit.long?.median_views || 0)}</div>
                      <div class="muted" style="font-size:12px">median · ${fmtSplit.long?.count || 0} vids${fmtSplit.long?.avg_like_rate_pct ? ` · ${fmtSplit.long.avg_like_rate_pct}% likes` : ''}</div>
                    </div>
                    <div class="deep-panel">
                      <div class="deep-label">Shorts</div>
                      <div style="font-size:21px;font-weight:700" class="tabular">${fmtNum(fmtSplit.short?.median_views || 0)}</div>
                      <div class="muted" style="font-size:12px">median · ${fmtSplit.short?.count || 0} vids${fmtSplit.short?.avg_like_rate_pct ? ` · ${fmtSplit.short.avg_like_rate_pct}% likes` : ''}</div>
                    </div>
                  </div>
                </div>

                ${pillars.length ? `
                  <div>
                    <div class="row-between" style="margin-bottom:8px">
                      <h3 class="section-title">Top Hit Pillars</h3>
                      <span class="muted" style="font-size:11.5px">Click to filter videos</span>
                    </div>
                    <div class="demand-chips">
                      ${pillars.map((p) => `
                        <button type="button" class="chip" data-filter-pillar="${esc(p.topic)}" style="padding:5px 11px;font-size:12px">
                          <span>${esc(p.topic)}</span>
                          <span class="muted">${p.hits}</span>
                        </button>
                      `).join('')}
                    </div>
                  </div>
                ` : ''}
              </div>
            </div>

            <!-- Compact Upload Cadence & 7-Day Vertical Mini-Bars -->
            ${h ? `
              <div class="card stack" style="gap:14px">
                <div class="row-between" style="flex-wrap:wrap;gap:10px">
                  <div>
                    <h3 class="section-title">Upload Schedule</h3>
                    <p class="muted" style="font-size:12.5px">Red = most frequent day · Green = highest median views day</p>
                  </div>
                  <div class="row" style="gap:8px;flex-wrap:wrap">
                    <span class="meta-chip"><strong style="color:var(--text)">${h.uploads_per_month ?? '—'}</strong> /month</span>
                    ${h.best_day ? `<span class="meta-chip good">Best views: ${esc(h.best_day)}</span>` : ''}
                    <span class="meta-chip">${h.sample_count} analyzed</span>
                  </div>
                </div>
                <div class="weekday-grid">
                  ${orderedWeekdays.map((day) => {
                    const count = Number(dayMap[day]) || 0;
                    const pct = count > 0 ? Math.max(10, Math.round((count / maxDayCount) * 100)) : 0;
                    const isTop = count > 0 && count === maxDayCount;
                    const isBest = h.best_day === day;
                    const cls = isBest ? 'best' : (isTop ? 'top' : '');
                    return `
                      <div class="weekday-col" title="${esc(day)}: ${count} videos">
                        <span class="weekday-count">${count}</span>
                        <div class="weekday-track">
                          <div class="weekday-fill ${cls}" style="height:${pct}%"></div>
                        </div>
                        <span class="weekday-name">${day.slice(0, 3)}</span>
                      </div>
                    `;
                  }).join('')}
                </div>
              </div>
            ` : `<div class="card"><p class="muted">Upload schedule appears after 20+ videos are loaded (${data.loaded_videos} loaded).</p></div>`}
          </div>
        `;
      }

      container.innerHTML = `
        <div style="margin-bottom:14px">
          <button type="button" class="btn btn-text btn-sm" id="btnBackChannels">← Back to channels</button>
        </div>

        <section class="cinema-hero hero-channels">
          <div class="cinema-title-row">
            <img class="cinema-avatar" src="${esc(ch.logo_url)}" alt="" />
            <div>
              <h1 class="cinema-title">${esc(ch.name)} ${ch.is_mine ? '<span class="badge badge-popular" style="vertical-align:middle;margin-left:8px">You</span>' : ''}</h1>
              <p class="cinema-sub">
                ${ch.handle ? `${esc(ch.handle)} · ` : ''}${fmtNum(ch.subscribers_raw || 0)} subscribers · Usual views: ${data.usual_views ? fmtNum(data.usual_views) : 'Too early'} · ${data.loaded_videos}${ch.total_videos_raw && ch.total_videos_raw > data.loaded_videos ? ` of ${fmtNum(ch.total_videos_raw)}` : ''} videos loaded
              </p>
            </div>
          </div>
          <div class="cinema-actions">
            <button type="button" class="btn" id="btnRefreshCh">
              <i data-lucide="refresh-cw"></i>
              <span>Update data</span>
            </button>
            ${!ch.is_mine ? `<button type="button" class="btn btn-text" id="btnRemoveCh">Remove</button>` : ''}
          </div>
        </section>

        <!-- Spacious 6-Card Channel Analytics Strip -->
        <div class="ch-kpi-strip">
          <div class="ch-kpi-card">
            <div class="ch-kpi-head">
              <span class="ch-kpi-label">Channel Views</span>
              <span class="ch-kpi-icon"><i data-lucide="eye"></i></span>
            </div>
            <div class="ch-kpi-val">${fmtNum(ch.total_views_raw || 0)}</div>
            <div class="ch-kpi-sub">Avg ${fmtNum(avgLoadedViews)} / loaded video</div>
          </div>

          <div class="ch-kpi-card" title="Usual video views divided by subscribers — measures how active the audience is">
            <div class="ch-kpi-head">
              <span class="ch-kpi-label">Views / Sub</span>
              <span class="ch-kpi-icon ${viewsPerSubPct != null && viewsPerSubPct >= 15 ? 'good' : ''}"><i data-lucide="users"></i></span>
            </div>
            <div class="ch-kpi-val" style="${viewsPerSubPct != null && viewsPerSubPct >= 15 ? 'color:#34d399' : ''}">${viewsPerSubPct != null ? `${viewsPerSubPct}%` : '—'}</div>
            <div class="ch-kpi-sub">${data.usual_views ? `${fmtNum(data.usual_views)} usual views` : 'Need more long videos'}</div>
          </div>

          <div class="ch-kpi-card">
            <div class="ch-kpi-head">
              <span class="ch-kpi-label">Hit Rate (2×)</span>
              <span class="ch-kpi-icon ${hitRatePct >= 20 ? 'good' : ''}"><i data-lucide="flame"></i></span>
            </div>
            <div class="ch-kpi-val">${hitRatePct}%<span class="ch-kpi-unit">(${allHits.length}/${eligibleLong.length})</span></div>
            <div class="ch-kpi-sub">Top video: ${topViewsVid ? fmtNum(topViewsVid.view_count) : '—'} views</div>
          </div>

          <div class="ch-kpi-card">
            <div class="ch-kpi-head">
              <span class="ch-kpi-label">Fastest Pace</span>
              <span class="ch-kpi-icon warm"><i data-lucide="zap"></i></span>
            </div>
            <div class="ch-kpi-val">${bestVelocityVid && bestVelocityVid.views_per_day ? `${fmtNum(bestVelocityVid.views_per_day)}/d` : '—'}</div>
            <div class="ch-kpi-sub ellipsis-line" title="${esc(bestVelocityVid ? bestVelocityVid.title : '')}">${bestVelocityVid ? esc(bestVelocityVid.title) : 'No videos yet'}</div>
          </div>

          <div class="ch-kpi-card" title="Combined likes and comments divided by total views">
            <div class="ch-kpi-head">
              <span class="ch-kpi-label">Engagement</span>
              <span class="ch-kpi-icon amber"><i data-lucide="heart"></i></span>
            </div>
            <div class="ch-kpi-val">${avgEngRate ? `${avgEngRate}%` : (avgLikeRate ? `${avgLikeRate}%` : '—')}</div>
            <div class="ch-kpi-sub">${avgLikeRate ? `${avgLikeRate}% likes` : 'No like data'}${avgCommentRate ? ` · ${avgCommentRate}% cmts` : ''}</div>
          </div>

          <div class="ch-kpi-card">
            <div class="ch-kpi-head">
              <span class="ch-kpi-label">Cadence & Length</span>
              <span class="ch-kpi-icon"><i data-lucide="clock"></i></span>
            </div>
            <div class="ch-kpi-val">${uploadsPerMonth != null ? `${uploadsPerMonth}` : (avgDurLabel || '—')}${uploadsPerMonth != null ? '<span class="ch-kpi-unit">/ mo</span>' : ''}</div>
            <div class="ch-kpi-sub">${avgDurLabel ? `Avg ${avgDurLabel} · ` : ''}${longVids.length} long · ${shortVids.length} shorts</div>
          </div>
        </div>

        <div class="tabs">
          <button type="button" class="tab-btn ${activeTab === 'videos' ? 'active' : ''}" data-tab="videos">All Videos (${allVideos.length})</button>
          <button type="button" class="tab-btn ${activeTab === 'hits' ? 'active' : ''}" data-tab="hits">Their hits (${allHits.length})</button>
          <button type="button" class="tab-btn ${activeTab === 'habits' ? 'active' : ''}" data-tab="habits">Analytics &amp; Habits</button>
        </div>

        ${tabBody}
      `;

      container.querySelector('#btnBackChannels')?.addEventListener('click', () => navigate('channels'));
      container.querySelectorAll('[data-tab]').forEach((b) => {
        b.addEventListener('click', () => {
          activeTab = b.dataset.tab;
          draw();
        });
      });

      if (activeTab === 'videos') {
        const listMount = container.querySelector('#chVideosListMount');
        const summaryEl = container.querySelector('#chVidCountSummary');
        const sliceEl = container.querySelector('#chVidSliceStats');
        renderVideoListInto(listMount, summaryEl, sliceEl);

        container.querySelectorAll('[data-vtype]').forEach((b) => {
          b.addEventListener('click', () => {
            typeFilter = b.dataset.vtype;
            visibleLimit = 60;
            container.querySelectorAll('[data-vtype]').forEach((c) => c.classList.toggle('active', c.dataset.vtype === typeFilter));
            renderVideoListInto(listMount, summaryEl, sliceEl);
          });
        });

        const vs = container.querySelector('#chVidSearch');
        vs?.addEventListener('input', () => {
          searchText = vs.value;
          visibleLimit = 60;
          renderVideoListInto(listMount, summaryEl, sliceEl);
        });

        wireDropdown(container, 'ddVidSort', (val) => {
          sortBy = val;
          visibleLimit = 60;
          renderVideoListInto(listMount, summaryEl, sliceEl);
        });

        container.querySelector('#chVidDir')?.addEventListener('click', (e) => {
          sortDir = sortDir === 'desc' ? 'asc' : 'desc';
          const btn = e.currentTarget;
          btn.innerHTML = `<i data-lucide="${sortDir === 'desc' ? 'arrow-down-wide-narrow' : 'arrow-up-narrow-wide'}"></i><span>${sortDir === 'desc' ? 'High → Low' : 'Low → High'}</span>`;
          refreshIcons();
          renderVideoListInto(listMount, summaryEl, sliceEl);
        });

        container.querySelectorAll('[data-vid-view]').forEach((b) => {
          b.addEventListener('click', () => {
            _vidViewMode = b.dataset.vidView;
            container.querySelectorAll('[data-vid-view]').forEach((c) => c.classList.toggle('active', c.dataset.vidView === _vidViewMode));
            renderVideoListInto(listMount, summaryEl, sliceEl);
          });
        });
      }

      if (activeTab === 'hits') {
        wireDropdown(container, 'ddHitsSort', (val) => {
          hitsSortBy = val;
          draw();
        });
      }

      if (activeTab === 'habits') {
        container.querySelectorAll('[data-filter-pillar]').forEach((btn) => {
          btn.addEventListener('click', () => {
            searchText = btn.dataset.filterPillar;
            typeFilter = 'all';
            activeTab = 'videos';
            draw();
          });
        });

        function mountUnifiedChart() {
          if (!window.Chart) return;
          const canvas = container.querySelector('#chUnifiedChart');
          if (!canvas) return;
          if (_activeChartInstance) {
            _activeChartInstance.destroy();
            _activeChartInstance = null;
          }
          if (activeChart === 'growth') {
            const gSnaps = data.growth_snapshots || [];
            if (gSnaps.length < 2) return;
            _activeChartInstance = new window.Chart(canvas.getContext('2d'), {
              type: 'line',
              data: {
                labels: gSnaps.map((s) => fmtDateShort(s.date)),
                datasets: [{
                  label: 'Subscribers',
                  data: gSnaps.map((s) => Number(s.subscribers) || 0),
                  borderColor: '#ff3b30',
                  backgroundColor: 'rgba(255, 59, 48, 0.14)',
                  fill: true,
                  tension: 0.28,
                  borderWidth: 2,
                }],
              },
              options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: {
                  x: { grid: { display: false }, ticks: { color: '#71717a' } },
                  y: { grid: { color: 'rgba(255,255,255,0.06)' }, ticks: { color: '#71717a', callback: (v) => fmtNum(v) } },
                },
              },
            });
          } else {
            const recent30 = longVids.slice(0, 30).reverse();
            if (!recent30.length) return;
            _activeChartInstance = new window.Chart(canvas.getContext('2d'), {
              type: 'bar',
              data: {
                labels: recent30.map((v) => fmtDateShort(v.date)),
                datasets: [
                  {
                    type: 'bar',
                    label: 'Views',
                    data: recent30.map((v) => Number(v.view_count) || 0),
                    backgroundColor: recent30.map((v) => v.is_hit ? 'rgba(16, 185, 129, 0.84)' : 'rgba(255, 255, 255, 0.20)'),
                    borderRadius: 5,
                  },
                  ...(data.usual_views ? [{
                    type: 'line',
                    label: 'Usual views',
                    data: recent30.map(() => data.usual_views),
                    borderColor: '#f59e0b',
                    borderDash: [5, 5],
                    borderWidth: 1.8,
                    pointRadius: 0,
                  }] : []),
                ],
              },
              options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                  legend: { display: false },
                  tooltip: {
                    callbacks: {
                      title: (items) => {
                        const v = recent30[items[0].dataIndex];
                        return v ? v.title : '';
                      },
                      label: (ctx) => `${ctx.dataset.label}: ${fmtNum(ctx.parsed.y)}`,
                    },
                  },
                },
                scales: {
                  x: { grid: { display: false }, ticks: { color: '#71717a', maxRotation: 0, autoSkip: true } },
                  y: { grid: { color: 'rgba(255,255,255,0.06)' }, ticks: { color: '#71717a', callback: (v) => fmtNum(v) } },
                },
              },
            });
          }
        }

        container.querySelectorAll('[data-chart-mode]').forEach((btn) => {
          btn.addEventListener('click', () => {
            activeChart = btn.dataset.chartMode;
            container.querySelectorAll('[data-chart-mode]').forEach((b) => b.classList.toggle('active', b.dataset.chartMode === activeChart));
            const titleEl = container.querySelector('#chChartTitle');
            const subEl = container.querySelector('#chChartSub');
            if (titleEl) titleEl.textContent = activeChart === 'growth' ? 'Subscriber Growth History' : 'Recent 30 Long Videos vs Usual Baseline';
            if (subEl) {
              subEl.textContent = activeChart === 'growth'
                ? `${(data.growth_snapshots || []).length} daily snapshots tracked`
                : `Green bars = 2×+ breakout hits · Dashed line = usual median (${data.usual_views ? fmtNum(data.usual_views) : '—'})`;
            }
            mountUnifiedChart();
          });
        });

        mountUnifiedChart();
      }

      container.querySelector('#btnRefreshCh')?.addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        try {
          await api.refreshChannel(channelId);
          toast('Channel data updated.');
          renderChannelPage(container, channelId);
        } catch (err) {
          toast(err.message);
          btn.disabled = false;
        }
      });
      container.querySelector('#btnRemoveCh')?.addEventListener('click', async () => {
        if (!window.confirm(`Remove ${ch.name} from your tracked channels?`)) return;
        try {
          await api.removeChannel(channelId);
          toast('Channel removed.');
          navigate('channels');
        } catch (err) {
          toast(err.message);
        }
      });

      refreshIcons();
    }

    draw();
  } catch (err) {
    if (seq !== state.renderSeq) return;
    renderError(container, err.message, () => navigate('channels'));
  }
}
