// channels.js — Warm Obsidian Channels ("Channels like yours") with Table ↔ Cards toggle, Compare & 3-tab Channel Page.

import { api } from './api.js';
import { navigate, state } from './state.js';
import {
  closeModal, esc, fmtAgo, fmtDateShort, fmtNum,
  openModal, refreshIcons, renderError, renderLoading, thumbFallback, toast,
} from './ui.js';

let _viewMode = 'table';

export async function renderChannels(container, updateChrome) {
  renderLoading(container, 'Loading tracked channels…');
  try {
    const data = await api.channels();
    const channels = (data.channels || []).slice().sort((a, b) => {
      if (a.is_mine && !b.is_mine) return -1;
      if (!a.is_mine && b.is_mine) return 1;
      return (b.subscribers_raw || 0) - (a.subscribers_raw || 0);
    });
    if (updateChrome) updateChrome({ channelCount: channels.length });

    const sel = state.selectedCompare;
    for (const id of [...sel]) {
      if (!channels.some((c) => c.id === id)) sel.delete(id);
    }

    function drawList() {
      container.innerHTML = `
        <section class="cinema-hero hero-channels">
          <div>
            <div class="cinema-eyebrow">
              <span class="live-dot"></span>
              <span>${channels.length} tracked · ${data.last_updated ? `Updated ${esc(fmtAgo(data.last_updated))}` : 'Live YouTube data'}</span>
            </div>
            <h1 class="cinema-title">Channels Like <em>Yours</em></h1>
            <p class="cinema-sub">Compare usual views, spot each channel's biggest hits, and keep your own channel pinned at the top.</p>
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

        <div class="row-between" style="margin-bottom:14px">
          <span class="muted">Tick 2 or 3 channels to compare them side by side.</span>
          <div class="tabs" style="margin-bottom:0">
            <button type="button" class="tab-btn ${_viewMode === 'table' ? 'active' : ''}" data-ch-view="table">
              <i data-lucide="list" style="width:14px;height:14px"></i> Table
            </button>
            <button type="button" class="tab-btn ${_viewMode === 'cards' ? 'active' : ''}" data-ch-view="cards">
              <i data-lucide="layout-grid" style="width:14px;height:14px"></i> Cards
            </button>
          </div>
        </div>

        ${channels.length ? (_viewMode === 'table' ? `
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th style="width:42px"></th>
                  <th>Channel</th>
                  <th>Subscribers</th>
                  <th>Usual views</th>
                  <th>Last upload</th>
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
                          <div>
                            <div class="ch-cell-name">
                              ${esc(ch.name)}
                              ${ch.is_mine ? '<span class="badge badge-popular" style="margin-left:6px">You</span>' : ''}
                            </div>
                            <div class="ch-cell-sub">${esc(ch.handle || '')}</div>
                          </div>
                        </div>
                      </td>
                      <td>${fmtNum(ch.subscribers_raw || 0)}</td>
                      <td>${ch.usual_views ? fmtNum(ch.usual_views) : '<span class="muted">Not enough data</span>'}</td>
                      <td>${ch.latest_upload ? esc(fmtDateShort(ch.latest_upload)) : '—'}</td>
                      <td>
                        ${hit
                          ? `<a href="${esc(hit.url)}" target="_blank" rel="noopener" style="color:var(--text)">${esc(hit.title.slice(0, 44))}${hit.title.length > 44 ? '…' : ''}</a> <span style="color:#34d399;font-size:12.5px;font-weight:600">(${hit.multiplier}× usual)</span>`
                          : '<span class="muted">No hits yet</span>'}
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
                        <div class="ch-cell-sub">${esc(ch.handle || '')}</div>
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
                      <div class="muted" style="font-size:11.5px">Last upload</div>
                      <div style="font-size:14px;font-weight:600">${ch.latest_upload ? esc(fmtDateShort(ch.latest_upload)) : '—'}</div>
                    </div>
                  </div>
                  ${hit ? `<div class="muted" style="font-size:12.5px">Latest hit: <strong style="color:#34d399">${hit.multiplier}× usual</strong> — ${esc(hit.title.slice(0, 48))}</div>` : ''}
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
                    <th>Subscribers</th>
                    <th>Usual views</th>
                    <th>Last upload</th>
                  </tr>
                </thead>
                <tbody>
                  ${list.map((c) => `
                    <tr>
                      <td><strong>${esc(c.name)}</strong> ${c.is_mine ? '<span class="badge badge-popular" style="margin-left:4px">You</span>' : ''}</td>
                      <td>${fmtNum(c.subscribers_raw)}</td>
                      <td>${c.usual_views ? fmtNum(c.usual_views) : '—'}</td>
                      <td>${c.latest_upload ? esc(fmtDateShort(c.latest_upload)) : '—'}</td>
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
  renderLoading(container, 'Loading channel page…');
  try {
    const data = await api.channelDetail(channelId);
    const ch = data.channel;
    let activeTab = 'videos';
    let typeFilter = 'all';
    let searchText = '';

    function draw() {
      const filteredVideos = (data.videos || []).filter((v) => {
        if (typeFilter === 'long' && v.is_short) return false;
        if (typeFilter === 'short' && !v.is_short) return false;
        if (searchText && !v.title.toLowerCase().includes(searchText.toLowerCase())) return false;
        return true;
      });

      let tabBody = '';
      if (activeTab === 'videos') {
        tabBody = `
          <div class="filter-bar">
            <input class="input" id="chVidSearch" placeholder="Search videos…" value="${esc(searchText)}" style="max-width:260px;padding:8px 12px" />
            <button type="button" class="chip ${typeFilter === 'all' ? 'active' : ''}" data-vtype="all">All</button>
            <button type="button" class="chip ${typeFilter === 'long' ? 'active' : ''}" data-vtype="long">Long videos</button>
            <button type="button" class="chip ${typeFilter === 'short' ? 'active' : ''}" data-vtype="short">Shorts</button>
          </div>
          <div class="proof-list">
            ${filteredVideos.slice(0, 60).map((v) => `
              <a class="proof-row" href="${esc(v.url)}" target="_blank" rel="noopener">
                <img class="proof-thumb" src="${esc(v.thumb || thumbFallback(v.id))}" alt="" loading="lazy" />
                <div class="proof-info">
                  <div class="proof-title">${esc(v.title)}</div>
                  <div class="proof-meta">
                    ${fmtNum(v.view_count)} views · ${esc(fmtDateShort(v.date))}
                    ${v.is_short ? ' · Short' : ''}
                    ${v.too_new ? ' · Too new to judge' : ''}
                  </div>
                </div>
                <div class="proof-mult" style="color:${v.is_hit ? '#34d399' : 'var(--text-3)'}">
                  ${v.too_new ? 'Too new' : (v.multiplier != null ? `${v.multiplier.toFixed(1)}× usual` : '')}
                </div>
              </a>
            `).join('') || '<div class="card"><p class="muted">No videos match.</p></div>'}
          </div>
        `;
      } else if (activeTab === 'hits') {
        const hits = data.hits || [];
        tabBody = hits.length ? `
          <div class="hits-grid">
            ${hits.map((h) => `
              <a class="hit-card" href="${esc(h.url)}" target="_blank" rel="noopener">
                <div class="hit-thumb-wrap">
                  <img src="${esc(h.thumb || thumbFallback(h.id))}" alt="${esc(h.title)}" loading="lazy" />
                  <span class="hit-mult-pill">${h.multiplier.toFixed(1)}× usual</span>
                </div>
                <div class="hit-card-body">
                  <div class="hit-card-title">${esc(h.title)}</div>
                  <div class="hit-card-meta">${fmtNum(h.view_count)} views (usual ${fmtNum(data.usual_views)}) · ${esc(fmtDateShort(h.date))}</div>
                </div>
              </a>
            `).join('')}
          </div>
        ` : `<div class="card"><p class="muted">No videos reached 2× usual views (${data.usual_views ? fmtNum(data.usual_views) : '—'}) yet.</p></div>`;
      } else {
        const h = data.habits;
        if (!h) {
          tabBody = `<div class="card"><p class="muted">Upload habits appear after at least 20 videos are loaded (${data.loaded_videos} loaded so far).</p></div>`;
        } else {
          const days = Object.entries(h.day_counts || {}).sort((a, b) => b[1] - a[1]);
          tabBody = `
            <div class="stat-strip">
              <div class="stat-item">
                <div class="stat-label">Uploads per month</div>
                <div class="stat-value">${h.uploads_per_month ?? '—'}</div>
              </div>
              <div class="stat-item">
                <div class="stat-label">Best day (median views)</div>
                <div class="stat-value">${h.best_day ? esc(h.best_day) : 'Not enough data'}</div>
              </div>
              <div class="stat-item">
                <div class="stat-label">Videos checked</div>
                <div class="stat-value">${h.sample_count}</div>
              </div>
            </div>
            <div class="card stack">
              <h3 class="section-title">When they usually post</h3>
              ${days.map(([day, count]) => `
                <div class="row-between" style="padding:6px 0;border-bottom:1px solid var(--border)">
                  <span>${esc(day)}</span>
                  <span class="muted tabular">${count} video${count === 1 ? '' : 's'}</span>
                </div>
              `).join('')}
            </div>
          `;
        }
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

        <div class="tabs">
          <button type="button" class="tab-btn ${activeTab === 'videos' ? 'active' : ''}" data-tab="videos">Videos</button>
          <button type="button" class="tab-btn ${activeTab === 'hits' ? 'active' : ''}" data-tab="hits">Their hits (${(data.hits || []).length})</button>
          <button type="button" class="tab-btn ${activeTab === 'habits' ? 'active' : ''}" data-tab="habits">Upload habits</button>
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
      container.querySelectorAll('[data-vtype]').forEach((b) => {
        b.addEventListener('click', () => {
          typeFilter = b.dataset.vtype;
          draw();
        });
      });
      const vs = container.querySelector('#chVidSearch');
      vs?.addEventListener('input', () => {
        searchText = vs.value;
        draw();
      });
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
    renderError(container, err.message, () => navigate('channels'));
  }
}
