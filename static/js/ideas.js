// ideas.js — Warm Obsidian Ideas Gallery backed strictly by real hit videos.

import { api } from './api.js';
import { navigate, state } from './state.js';
import { esc, refreshIcons, renderError, renderIdeaCard, renderLoading, toast } from './ui.js';

const FILTERS = [
  { key: 'all', icon: 'layers', label: 'All Ideas' },
  { key: 'gap', icon: 'target', label: 'Gaps' },
  { key: 'repeat', icon: 'star', label: 'Do it again' },
  { key: 'popular', icon: 'repeat', label: 'Always popular' },
  { key: 'rising', icon: 'trending-up', label: 'Trending up' },
];

export async function renderIdeas(container) {
  const seq = state.renderSeq;
  const f = state.ideasFilter;
  const params = {
    label: f.label,
    q: f.q,
    hideMade: f.hideMade,
    includeWeak: f.includeWeak,
  };
  if (!api.hasCached(api.ideasUrl(params))) {
    renderLoading(container, 'Finding ideas from hit videos…');
  }
  try {
    const data = await api.ideas(params);
    if (seq !== state.renderSeq) return;

    container.innerHTML = `
      <!-- Cinema Hero Header -->
      <section class="cinema-hero hero-ideas">
        <div>
          <div class="cinema-eyebrow">
            <span class="live-dot"></span>
            <span>${data.ideas.length} idea${data.ideas.length === 1 ? '' : 's'} shown · ${data.my_loaded_videos || 0} of your videos checked · ${data.engine_mode === 'semantic' ? 'Semantic AI Brain (Gemini Embedding 2)' : 'Smart Math + Tags Mode'}</span>
          </div>
          <h1 class="cinema-title">Ideas Worth <em>Making</em></h1>
          <p class="cinema-sub">Ranked by age-adjusted breakout lift, true hit win rate (hits vs. flops), and cross-channel validation. Your own channel is never counted as competitor proof.</p>
        </div>
        <div class="cinema-actions">
          ${data.ai_configured ? `
            <button type="button" class="btn" id="btnSyncAiBrain" title="Embed new videos with Gemini Embedding 2 and tag winning angles with 3.5 Flash-Lite">
              <i data-lucide="sparkles"></i>
              <span>Sync AI Brain</span>
            </button>
          ` : ''}
          <button type="button" class="btn btn-primary" id="btnRefreshIdeas">
            <i data-lucide="refresh-cw"></i>
            <span>Refresh ideas</span>
          </button>
        </div>
      </section>

      <!-- Plain-English Quick Guide Strip -->
      <div class="guide-strip">
        <div class="guide-item">
          <span class="badge badge-gap"><i data-lucide="target"></i>Gap</span>
          <span>2+ other channels (or 3+ competitor hits) proved it, and you have 0 videos on it.</span>
        </div>
        <div class="guide-item">
          <span class="badge badge-popular"><i data-lucide="repeat"></i>Always popular</span>
          <span>Evergreen hits across 3+ channels or spanning 6+ months.</span>
        </div>
        <div class="guide-item">
          <span class="badge badge-rising"><i data-lucide="trending-up"></i>Trending up</span>
          <span>Accelerating hit pace in the last 30–90 days or live velocity spike.</span>
        </div>
      </div>

      <!-- Unified Studio Filter Toolbar -->
      <div class="studio-toolbar">
        <div class="toolbar-left">
          <div class="seg-group" role="tablist" aria-label="Filter ideas">
            ${FILTERS.map((fl) => {
              const cnt = fl.key === 'all' ? (data.counts?.total ?? '') : (data.counts?.[fl.key] ?? '');
              return `
                <button type="button" class="seg-btn ${f.label === fl.key ? 'active' : ''}" data-filter-label="${fl.key}">
                  <i data-lucide="${fl.icon}" style="width:13px;height:13px"></i>
                  <span>${fl.label}</span>
                  ${cnt !== '' ? `<span class="seg-count">${cnt}</span>` : ''}
                </button>
              `;
            }).join('')}
          </div>
        </div>
        <div class="toolbar-right">
          <label class="toggle-label" style="margin-left:0">
            <input type="checkbox" id="chkHideMade" ${f.hideMade ? 'checked' : ''} />
            <span>Hide ideas I already made</span>
          </label>
        </div>
      </div>

      ${f.q ? `
        <div class="row-between notice" style="margin-bottom:16px">
          <span>Showing ideas matching "<strong>${esc(f.q)}</strong>"</span>
          <button type="button" class="btn btn-text btn-sm" id="btnClearIdeaSearch">Clear search</button>
        </div>
      ` : ''}

      ${data.ideas.length ? `
        <div class="ideas-grid">
          ${data.ideas.map((idea) => renderIdeaCard(idea)).join('')}
        </div>
      ` : `
        <div class="card empty-state">
          <p>No ideas match this filter right now.</p>
          <button type="button" class="btn" id="btnResetFilters">Show all ideas</button>
        </div>
      `}

      ${data.hidden_weak_count > 0 ? `
        <div style="margin-top:22px;text-align:center">
          <button type="button" class="btn" id="btnShowWeak">
            <i data-lucide="plus"></i>
            <span>Show ${data.hidden_weak_count} early signal${data.hidden_weak_count === 1 ? '' : 's'} (1 hit video)</span>
          </button>
        </div>
      ` : ''}
    `;

    container.querySelectorAll('[data-open-idea]').forEach((btn) => {
      btn.addEventListener('click', () => navigate('idea', { id: btn.dataset.openIdea }));
    });
    container.querySelectorAll('[data-filter-label]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.ideasFilter.label = btn.dataset.filterLabel;
        renderIdeas(container);
      });
    });
    container.querySelector('#chkHideMade')?.addEventListener('change', (e) => {
      state.ideasFilter.hideMade = e.target.checked;
      renderIdeas(container);
    });
    container.querySelector('#btnShowWeak')?.addEventListener('click', () => {
      state.ideasFilter.includeWeak = true;
      renderIdeas(container);
    });
    container.querySelector('#btnClearIdeaSearch')?.addEventListener('click', () => {
      state.ideasFilter.q = '';
      const input = document.getElementById('globalSearchInput');
      if (input) input.value = '';
      renderIdeas(container);
    });
    container.querySelector('#btnResetFilters')?.addEventListener('click', () => {
      state.ideasFilter = { label: 'all', q: '', hideMade: false, includeWeak: false };
      renderIdeas(container);
    });
    container.querySelector('#btnSyncAiBrain')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.innerHTML = '<i data-lucide="sparkles"></i><span>Syncing AI…</span>';
      refreshIcons();
      try {
        const res = await api.enrichIdeas();
        toast(`AI Brain synced: ${res.embedded || 0} vectors, ${res.tagged || 0} hits tagged.`);
        renderIdeas(container);
      } catch (err) {
        toast(err.message);
        btn.disabled = false;
        btn.innerHTML = '<i data-lucide="sparkles"></i><span>Sync AI Brain</span>';
        refreshIcons();
      }
    });
    container.querySelector('#btnRefreshIdeas')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        await api.ideas({ refresh: true });
        toast('Ideas refreshed.');
        renderIdeas(container);
      } catch (err) {
        toast(err.message);
        btn.disabled = false;
      }
    });

    refreshIcons();
  } catch (err) {
    if (seq !== state.renderSeq) return;
    renderError(container, err.message, () => renderIdeas(container));
  }
}
