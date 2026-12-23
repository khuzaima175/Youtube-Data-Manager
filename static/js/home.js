// home.js — Warm Obsidian Studio Home: "What should I make next?"

import { api } from './api.js';
import { navigate, state } from './state.js';
import {
  esc, fmtAgo, fmtDateShort, fmtNum,
  refreshIcons, renderError, renderIdeaCard, renderLoading, thumbFallback, toast,
} from './ui.js';

let _homeChart = null;

function drawPerformanceChart(canvas, orderedVideos, usualViews, onSelect) {
  if (!canvas || !window.Chart || !orderedVideos.length) return;
  if (_homeChart) {
    _homeChart.destroy();
    _homeChart = null;
  }

  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 210);
  grad.addColorStop(0, 'rgba(255, 59, 48, 0.30)');
  grad.addColorStop(1, 'rgba(255, 59, 48, 0.0)');

  const labels = orderedVideos.map((v) => fmtDateShort(v.date));
  const dataPoints = orderedVideos.map((v) => Number(v.views || 0));
  const pointColors = orderedVideos.map((v) => {
    if (v.too_new) return '#71717a';
    if (v.is_hit) return '#10b981';
    return '#ff3b30';
  });

  const datasets = [
    {
      label: 'Views',
      data: dataPoints,
      borderColor: '#ff3b30',
      backgroundColor: grad,
      borderWidth: 2.2,
      tension: 0.38,
      fill: true,
      pointBackgroundColor: pointColors,
      pointBorderColor: '#08080a',
      pointBorderWidth: 2,
      pointRadius: orderedVideos.map((v) => (v.too_new ? 4.5 : 5)),
      pointHoverRadius: 7,
      segment: {
        borderDash: (sCtx) => {
          const i1 = sCtx.p1DataIndex;
          return orderedVideos[i1]?.too_new ? [5, 5] : undefined;
        },
        borderColor: (sCtx) => {
          const i1 = sCtx.p1DataIndex;
          return orderedVideos[i1]?.too_new ? 'rgba(131,131,142,0.55)' : '#ff3b30';
        },
      },
    },
  ];

  if (usualViews && usualViews > 0) {
    datasets.push({
      label: 'Usual views',
      data: orderedVideos.map(() => usualViews),
      borderColor: 'rgba(255, 255, 255, 0.22)',
      borderWidth: 1.2,
      borderDash: [4, 4],
      pointRadius: 0,
      pointHoverRadius: 0,
      fill: false,
    });
  }

  _homeChart = new window.Chart(ctx, {
    type: 'line',
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      onClick: (_evt, elems) => {
        if (elems && elems.length) {
          const idx = elems[0].index;
          if (orderedVideos[idx]) onSelect?.(orderedVideos[idx]);
        }
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: 'rgba(17, 17, 20, 0.96)',
          titleColor: '#f5f5f7',
          bodyColor: '#b4b4be',
          borderColor: 'rgba(255, 255, 255, 0.14)',
          borderWidth: 1,
          padding: 10,
          displayColors: false,
          callbacks: {
            title: (items) => {
              const v = orderedVideos[items[0]?.dataIndex];
              return v ? v.title.slice(0, 52) + (v.title.length > 52 ? '…' : '') : '';
            },
            label: (item) => {
              if (item.datasetIndex === 1) return `Usual views: ${fmtNum(usualViews)}`;
              const v = orderedVideos[item.dataIndex];
              if (!v) return '';
              if (v.too_new) return `${fmtNum(v.views)} views · Too new to judge (< 7 days)`;
              return `${fmtNum(v.views)} views · ${Number(v.multiplier || 0).toFixed(1)}× usual`;
            },
          },
        },
      },
      scales: {
        x: {
          grid: { color: 'rgba(255, 255, 255, 0.04)' },
          ticks: { color: '#83838e', font: { size: 11 } },
        },
        y: {
          beginAtZero: true,
          grid: { color: 'rgba(255, 255, 255, 0.05)' },
          ticks: {
            color: '#83838e',
            font: { size: 11 },
            callback: (val) => fmtNum(val),
          },
        },
      },
    },
  });
}

export async function renderHome(container, updateChrome) {
  const seq = state.renderSeq;
  if (!api.hasCached('/api/home')) {
    renderLoading(container, 'Reading your channels and finding ideas…');
  }
  try {
    const data = await api.home();
    if (seq !== state.renderSeq) return;
    updateChrome({
      myChannel: data.my_channel,
      channelCount: data.channel_count,
      planCount: data.plan_summary?.total || 0,
    });

    if (data.setup_needed) {
      navigate('setup');
      return;
    }

    const myName = data.my_channel?.name || 'Your Channel';
    const handle = data.my_channel?.handle ? `${data.my_channel.handle} · ` : '';
    const last10 = (data.my_last_10 || []).slice().reverse();
    const recentHits = (data.recent_hits || []).slice(0, 6);
    const hasChartJs = Boolean(window.Chart);

    container.innerHTML = `
      <!-- Cinema Hero Command Center -->
      <section class="cinema-hero hero-home">
        <div>
          <div class="cinema-eyebrow">
            <span class="live-dot"></span>
            <span>${data.last_updated ? `Updated ${esc(fmtAgo(data.last_updated))}` : 'Live YouTube data'}</span>
          </div>
          <div class="cinema-title-row">
            ${data.my_channel?.logo_url ? `<img class="cinema-avatar" src="${esc(data.my_channel.logo_url)}" alt="${esc(myName)}" />` : ''}
            <div>
              <h1 class="cinema-title">${esc(myName)} <em>Studio</em></h1>
              <p class="cinema-sub">${esc(handle)}Watching ${data.channel_count} channel${data.channel_count === 1 ? '' : 's'} to find your next hit video.</p>
            </div>
          </div>
        </div>
        <div class="cinema-actions">
          <button type="button" class="btn" id="btnHomeUpdate">
            <i data-lucide="refresh-cw"></i>
            <span>Update data</span>
          </button>
          <button type="button" class="btn btn-primary" id="btnHomeSeeIdeas">
            <i data-lucide="sparkles"></i>
            <span>Browse ideas</span>
          </button>
        </div>
      </section>

      <!-- 3 Clean Honest KPIs -->
      <div class="stat-strip">
        <div class="stat-item">
          <div class="stat-top">
            <span class="stat-label">Subscribers</span>
            <span class="stat-icon"><i data-lucide="users"></i></span>
          </div>
          <div class="stat-value">${fmtNum(data.my_channel?.subscribers_raw || 0)}</div>
          <div class="stat-hint">Across ${fmtNum(data.my_channel?.total_videos_raw || 0)} published videos</div>
        </div>
        <div class="stat-item">
          <div class="stat-top">
            <span class="stat-label">Usual views per video</span>
            <span class="stat-icon warm"><i data-lucide="bar-chart-2"></i></span>
          </div>
          <div class="stat-value">${data.my_usual_views ? fmtNum(data.my_usual_views) : 'Too early'}</div>
          <div class="stat-hint">Middle value of recent long videos</div>
        </div>
        <div class="stat-item">
          <div class="stat-top">
            <span class="stat-label">Last upload</span>
            <span class="stat-icon amber"><i data-lucide="calendar"></i></span>
          </div>
          <div class="stat-value">${data.my_last_upload ? esc(fmtAgo(data.my_last_upload)) : '—'}</div>
          <div class="stat-hint">${data.my_last_upload ? esc(fmtDateShort(data.my_last_upload)) : 'Update data to check'}</div>
        </div>
      </div>

      <!-- Your Next Video (Top 3 Proof-Backed Ideas) -->
      <section class="section">
        <div class="section-header">
          <div>
            <h2 class="section-title">Your Next <em>Video</em></h2>
            <p class="section-note">Pick any idea to see the hit videos behind it and check if you covered it.</p>
          </div>
          <button type="button" class="btn btn-text btn-sm" id="btnSeeAllIdeas">See all ideas →</button>
        </div>
        ${data.top_ideas?.length ? `
          <div class="ideas-grid">
            ${data.top_ideas.map((idea) => renderIdeaCard(idea)).join('')}
          </div>
        ` : `
          <div class="card empty-state">
            <p>We need a few more videos from channels like yours to spot clear ideas.</p>
            <button type="button" class="btn" id="btnGoChannels">Manage channels</button>
          </div>
        `}
      </section>

      <!-- Recent Upload Performance (Honest "Too new" Curve) + In Your Plan -->
      <section class="home-split">
        <div class="card">
          <div class="section-header" style="margin-bottom:4px">
            <div>
              <h2 class="section-title">Recent Upload Performance</h2>
              <p class="section-note">
                Click any dot to preview · Videos under 7 days old are dashed as <strong>too new to judge</strong>.
              </p>
            </div>
            ${data.my_usual_views ? `<span class="badge">Usual: ${fmtNum(data.my_usual_views)} views</span>` : ''}
          </div>
          ${last10.length ? (hasChartJs ? `
            <div class="chart-wrap">
              <canvas id="homePerfChart"></canvas>
            </div>
            <div id="homeVideoSpotlight"></div>
          ` : `
            <div class="bars-grid">
              ${last10.map((v) => {
                const maxMult = Math.max(2.5, ...last10.map((x) => Number(x.multiplier || 0)));
                if (v.too_new) {
                  return `
                    <a class="bar-col" href="${esc(v.url)}" target="_blank" rel="noopener">
                      <div class="bar-track"><div class="bar-fill new" style="height:24%"></div></div>
                      <span class="bar-label muted">Too new</span>
                      <span class="bar-date">${esc(fmtDateShort(v.date))}</span>
                    </a>
                  `;
                }
                const mult = Number(v.multiplier || 0);
                const pct = Math.max(8, Math.min(100, Math.round((mult / maxMult) * 100)));
                const cls = v.is_hit ? 'hit' : (mult < 1 ? 'below' : '');
                return `
                  <a class="bar-col" href="${esc(v.url)}" target="_blank" rel="noopener">
                    <div class="bar-track"><div class="bar-fill ${cls}" style="height:${pct}%"></div></div>
                    <span class="bar-label">${mult.toFixed(1)}×</span>
                    <span class="bar-date">${esc(fmtDateShort(v.date))}</span>
                  </a>
                `;
              }).join('')}
            </div>
          `) : '<p class="muted" style="padding:20px 0">No long videos loaded yet. Click Update data to load your uploads.</p>'}
        </div>

        <div class="card stack" style="justify-content:space-between">
          <div class="stack" style="gap:10px">
            <span class="badge badge-popular" style="width:fit-content"><i data-lucide="list-checks"></i>In Your Plan</span>
            <h2 class="section-title">Keep moving forward</h2>
            <p class="text-2" style="font-size:13.5px;line-height:1.55">
              You have <strong style="color:var(--text)">${data.plan_summary.making}</strong> video${data.plan_summary.making === 1 ? '' : 's'} in <strong style="color:var(--text)">Making</strong> and <strong style="color:var(--text)">${data.plan_summary.ideas}</strong> saved in <strong style="color:var(--text)">Ideas</strong>.
            </p>
            <p class="muted">When you publish a video, link it in My Plan to see how it performs after 7 days.</p>
          </div>
          <div class="row" style="padding-top:10px">
            <button type="button" class="btn" id="btnGoPlan">Open My Plan →</button>
          </div>
        </div>
      </section>

      <!-- Breaking Out Across Channels You Follow (16:9 Showcase) -->
      <section class="section">
        <div class="section-header">
          <div>
            <h2 class="section-title">Hit Videos From <em>Channels You Follow</em></h2>
            <p class="section-note">Last ${esc(data.recent_hits_window)} · Videos getting 2× or more of their own channel's usual views.</p>
          </div>
          <button type="button" class="btn btn-text btn-sm" id="btnSeeChannels">View channels →</button>
        </div>
        ${recentHits.length ? `
          <div class="hits-grid">
            ${recentHits.map((h) => `
              <a class="hit-card" href="${esc(h.url)}" target="_blank" rel="noopener">
                <div class="hit-thumb-wrap">
                  <img src="${esc(h.thumb || thumbFallback(h.id))}" alt="${esc(h.title)}" loading="lazy" />
                  <span class="hit-mult-pill">${h.multiplier}× usual</span>
                </div>
                <div class="hit-card-body">
                  <div class="hit-card-title">${esc(h.title)}</div>
                  <div class="hit-card-meta">${esc(h.channel_name)} · ${fmtNum(h.views)} views · ${esc(fmtAgo(h.date))}</div>
                </div>
              </a>
            `).join('')}
          </div>
        ` : `<div class="card"><p class="muted">No new hit videos from the last ${esc(data.recent_hits_window)}. Check back after your next update.</p></div>`}
      </section>
    `;

    // Wire Chart.js curve + inline click spotlight
    const canvas = container.querySelector('#homePerfChart');
    const spotlight = container.querySelector('#homeVideoSpotlight');
    if (canvas && hasChartJs && last10.length) {
      drawPerformanceChart(canvas, last10, data.my_usual_views, (v) => {
        if (!spotlight) return;
        const statusText = v.too_new
          ? 'Too new to judge (< 7 days old)'
          : `${Number(v.multiplier || 0).toFixed(1)}× your usual views`;
        spotlight.innerHTML = `
          <div class="inline-preview">
            <img src="${esc(v.thumb || thumbFallback(v.id))}" alt="" />
            <div style="min-width:0;flex:1">
              <div style="font-size:13.5px;font-weight:600;color:var(--text)">${esc(v.title)}</div>
              <div class="muted">${fmtNum(v.views)} views · ${esc(fmtDateShort(v.date))} · ${esc(statusText)}</div>
            </div>
            <a class="btn btn-sm" href="${esc(v.url)}" target="_blank" rel="noopener">Watch →</a>
          </div>
        `;
      });
    }

    container.querySelectorAll('[data-open-idea]').forEach((btn) => {
      btn.addEventListener('click', () => navigate('idea', { id: btn.dataset.openIdea }));
    });
    container.querySelector('#btnHomeSeeIdeas')?.addEventListener('click', () => navigate('ideas'));
    container.querySelector('#btnSeeAllIdeas')?.addEventListener('click', () => navigate('ideas'));
    container.querySelector('#btnGoPlan')?.addEventListener('click', () => navigate('plan'));
    container.querySelector('#btnGoChannels')?.addEventListener('click', () => navigate('channels'));
    container.querySelector('#btnSeeChannels')?.addEventListener('click', () => navigate('channels'));

    container.querySelector('#btnHomeUpdate')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.innerHTML = '<i data-lucide="refresh-cw"></i><span>Updating…</span>';
      refreshIcons();
      try {
        if (data.my_channel?.id) {
          await api.refreshChannel(data.my_channel.id, 100);
        }
        await api.ideas({ refresh: true });
        toast('Data updated.');
        renderHome(container, updateChrome);
      } catch (err) {
        toast(err.message);
        btn.disabled = false;
        btn.innerHTML = '<i data-lucide="refresh-cw"></i><span>Update data</span>';
        refreshIcons();
      }
    });

    refreshIcons();
    // Gently warm the other main tabs in the background so first tab clicks are instant.
    setTimeout(() => api.prefetchCoreTabs(), 400);
  } catch (err) {
    if (seq !== state.renderSeq) return;
    renderError(container, err.message, () => renderHome(container, updateChrome));
  }
}
