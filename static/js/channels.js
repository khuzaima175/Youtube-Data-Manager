// channels.js — Warm Obsidian Channels ("Channels like yours") with Table ↔ Cards toggle, Compare & 3-tab Channel Page.

import { api } from './api.js';
import { navigate, state } from './state.js';
import {
  closeModal, esc, fmtAgo, fmtDateShort, fmtNum,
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
    const eligibleLong = longVids.filter((v) => !v.too_new || v.is_early_breakout);
    const hitRatePct = eligibleLong.length ? Math.round((allHits.length / eligibleLong.length) * 100) : 0;
    const avgLoadedViews = allVideos.length
      ? Math.round(allVideos.reduce((s, v) => s + (Number(v.view_count) || 0), 0) / allVideos.length)
      : 0;
    const likeSamples = allVideos.filter((v) => Number(v.like_rate_pct) > 0);
    const avgLikeRate = likeSamples.length
      ? (likeSamples.reduce((s, v) => s + Number(v.like_rate_pct), 0) / likeSamples.length).toFixed(2)
      : null;
    const durSamples = longVids.filter((v) => Number(v.duration_secs) >= 60);
    const avgDurSecs = durSamples.length
      ? Math.round(durSamples.reduce((s, v) => s + Number(v.duration_secs), 0) / durSamples.length)
      : 0;
    const avgDurLabel = avgDurSecs >= 3600
      ? `${Math.floor(avgDurSecs / 3600)}h ${Math.round((avgDurSecs % 3600) / 60)}m`
      : (avgDurSecs >= 60 ? `${Math.round(avgDurSecs / 60)}m` : '');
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

    function renderVideoListInto(mountEl, summaryEl) {
      const filtered = getFilteredSortedVideos();
      const shown = filtered.slice(0, visibleLimit);
      if (summaryEl) {
        summaryEl.textContent = `Showing ${shown.length} of ${filtered.length} video${filtered.length === 1 ? '' : 's'}`;
      }
      if (!mountEl) return;

      mountEl.innerHTML = shown.length ? `
        <div class="proof-list">
          ${shown.map((v) => {
            const vpd = v.views_per_day != null ? `${fmtNum(v.views_per_day)}/day` : '';
            const v7 = v.views_gained_7d ? `+${fmtNum(v.views_gained_7d)} / 7d` : '';
            const likesTxt = Number(v.like_count) > 0
              ? `${fmtNum(v.like_count)} likes${Number(v.like_rate_pct) > 0 ? ` (${v.like_rate_pct}%)` : ''}`
              : '';
            const cmtsNum = Number(v.comment_count) || 0;
            const cmtsTxt = cmtsNum > 0 ? `${fmtNum(cmtsNum)} ${cmtsNum === 1 ? 'comment' : 'comments'}` : '';
            const rightTop = v.is_early_breakout
              ? `${v.multiplier.toFixed(1)}× breakout`
              : (v.too_new ? 'Too new' : (v.multiplier != null ? `${v.multiplier.toFixed(1)}× usual` : (v.is_short ? 'Short' : '—')));
            const rightSub = (!v.too_new && v.age_adjusted_multiplier != null && v.multiplier != null && Math.abs(v.age_adjusted_multiplier - v.multiplier) >= 0.3)
              ? `${v.age_adjusted_multiplier.toFixed(1)}× pace`
              : (vpd || '');
            return `
              <a class="proof-row" href="${esc(v.url)}" target="_blank" rel="noopener">
                <div class="proof-thumb-wrap">
                  <img class="proof-thumb" src="${esc(v.thumb || thumbFallback(v.id))}" alt="" loading="lazy" />
                  ${v.duration ? `<span class="proof-dur-pill">${esc(v.duration)}</span>` : ''}
                </div>
                <div class="proof-info">
                  <div class="proof-title" title="${esc(v.title)}">${esc(v.title)}</div>
                  <div class="proof-meta">
                    <span class="meta-chip"><strong style="color:var(--text)">${fmtNum(v.view_count)}</strong> views</span>
                    ${vpd ? `<span class="meta-chip">${esc(vpd)}</span>` : ''}
                    ${v7 ? `<span class="meta-chip good">${esc(v7)}</span>` : ''}
                    ${likesTxt ? `<span class="meta-chip">${esc(likesTxt)}</span>` : ''}
                    ${cmtsTxt ? `<span class="meta-chip">${esc(cmtsTxt)}</span>` : ''}
                    <span class="meta-chip">${esc(fmtDateShort(v.date))}</span>
                    ${v.is_short ? '<span class="meta-chip">Short</span>' : ''}
                    ${v.too_new && !v.is_early_breakout ? '<span class="meta-chip">Too new</span>' : ''}
                  </div>
                </div>
                <div class="proof-mult-col">
                  <div class="proof-mult" style="color:${v.is_hit ? '#34d399' : 'var(--text-3)'}">${esc(rightTop)}</div>
                  ${rightSub ? `<div class="muted" style="font-size:11.5px;margin-top:2px;font-family:var(--font-mono)">${esc(rightSub)}</div>` : ''}
                </div>
              </a>
            `;
          }).join('')}
        </div>
        ${filtered.length > shown.length ? `
          <div class="row" style="justify-content:center;gap:10px;margin-top:16px">
            <button type="button" class="btn" id="btnLoadMoreVids">Show 60 more (${filtered.length - shown.length} left)</button>
            <button type="button" class="btn btn-text" id="btnShowAllVids">Show all ${filtered.length}</button>
          </div>
        ` : ''}
      ` : '<div class="card"><p class="muted">No videos match these filters.</p></div>';

      mountEl.querySelector('#btnLoadMoreVids')?.addEventListener('click', () => {
        visibleLimit += 60;
        renderVideoListInto(mountEl, summaryEl);
      });
      mountEl.querySelector('#btnShowAllVids')?.addEventListener('click', () => {
        visibleLimit = filtered.length;
        renderVideoListInto(mountEl, summaryEl);
      });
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
            </div>
          </div>
          <div class="row-between" style="margin-bottom:10px;padding:0 2px">
            <span class="muted" id="chVidCountSummary" style="font-size:12.5px"></span>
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
          <div class="hits-grid">
            ${sortedHits.map((h) => `
              <a class="hit-card" href="${esc(h.url)}" target="_blank" rel="noopener">
                <div class="hit-thumb-wrap">
                  <img src="${esc(h.thumb || thumbFallback(h.id))}" alt="${esc(h.title)}" loading="lazy" />
                  <span class="hit-mult-pill">${h.multiplier.toFixed(1)}× usual</span>
                </div>
                <div class="hit-card-body">
                  <div class="hit-card-title">${esc(h.title)}</div>
                  <div class="hit-card-meta">
                    ${fmtNum(h.view_count)} views${h.views_per_day ? ` · ${fmtNum(h.views_per_day)}/day` : ''} · ${esc(fmtDateShort(h.date))}
                  </div>
                </div>
              </a>
            `).join('')}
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
                ${fmtNum(ch.subscribers_raw || 0)} subscribers · Usual views: ${data.usual_views ? fmtNum(data.usual_views) : 'Too early'} · ${data.loaded_videos} videos loaded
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

        <!-- Channel Analytics Strip (Views, Hit Rate, Best Velocity, Engagement) -->
        <div class="intel-strip" style="margin-top:0;padding-top:0;border-top:0;margin-bottom:18px">
          <div class="intel-kpi">
            <div class="intel-kpi-label">Channel Views</div>
            <div class="intel-kpi-val">${fmtNum(ch.total_views_raw || 0)}</div>
            <div class="intel-kpi-sub">Avg ${fmtNum(avgLoadedViews)} / loaded video</div>
          </div>
          <div class="intel-kpi">
            <div class="intel-kpi-label">Hit Rate (2× Usual)</div>
            <div class="intel-kpi-val">${hitRatePct}% <span class="muted" style="font-size:12px;font-weight:500">(${allHits.length}/${eligibleLong.length})</span></div>
            <div class="intel-kpi-sub">Top video: ${topViewsVid ? fmtNum(topViewsVid.view_count) : '—'} views</div>
          </div>
          <div class="intel-kpi">
            <div class="intel-kpi-label">Fastest Velocity</div>
            <div class="intel-kpi-val">${bestVelocityVid && bestVelocityVid.views_per_day ? `${fmtNum(bestVelocityVid.views_per_day)}/day` : '—'}</div>
            <div class="intel-kpi-sub ellipsis-line" title="${esc(bestVelocityVid ? bestVelocityVid.title : '')}">${bestVelocityVid ? esc(bestVelocityVid.title) : 'No videos yet'}</div>
          </div>
          <div class="intel-kpi">
            <div class="intel-kpi-label">Engagement & Length</div>
            <div class="intel-kpi-val">${avgLikeRate ? `${avgLikeRate}%` : '—'} <span class="muted" style="font-size:12px;font-weight:500">likes</span></div>
            <div class="intel-kpi-sub">${avgDurLabel ? `Avg long video: ${avgDurLabel}` : `${longVids.length} long · ${allVideos.length - longVids.length} shorts`}</div>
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
        renderVideoListInto(listMount, summaryEl);

        container.querySelectorAll('[data-vtype]').forEach((b) => {
          b.addEventListener('click', () => {
            typeFilter = b.dataset.vtype;
            visibleLimit = 60;
            container.querySelectorAll('[data-vtype]').forEach((c) => c.classList.toggle('active', c.dataset.vtype === typeFilter));
            renderVideoListInto(listMount, summaryEl);
          });
        });

        const vs = container.querySelector('#chVidSearch');
        vs?.addEventListener('input', () => {
          searchText = vs.value;
          visibleLimit = 60;
          renderVideoListInto(listMount, summaryEl);
        });

        wireDropdown(container, 'ddVidSort', (val) => {
          sortBy = val;
          visibleLimit = 60;
          renderVideoListInto(listMount, summaryEl);
        });

        container.querySelector('#chVidDir')?.addEventListener('click', (e) => {
          sortDir = sortDir === 'desc' ? 'asc' : 'desc';
          const btn = e.currentTarget;
          btn.innerHTML = `<i data-lucide="${sortDir === 'desc' ? 'arrow-down-wide-narrow' : 'arrow-up-narrow-wide'}"></i><span>${sortDir === 'desc' ? 'High → Low' : 'Low → High'}</span>`;
          refreshIcons();
          renderVideoListInto(listMount, summaryEl);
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
