// idea-page.js — Idea Detail: "Why should I believe this?"

import { api } from './api.js';
import { navigate, state } from './state.js';
import {
  esc, fmtAgo, fmtNum, labelBadge, proofBadge,
  refreshIcons, renderError, renderLoading, thumbFallback, toast,
} from './ui.js';

export async function renderIdeaPage(container, ideaId) {
  renderLoading(container, 'Loading proof videos for this idea…');
  try {
    const data = await api.idea(ideaId);
    const idea = data.idea;
    const cov = idea.coverage || {};
    let titles = [...(idea.title_ideas || [])];

    let coverageHtml = '';
    if (cov.status === 'made') {
      coverageHtml = `
        <div class="stack">
          <p class="text-2" style="font-size:13.5px">You made <strong style="color:var(--text)">${cov.count}</strong> similar video${cov.count === 1 ? '' : 's'} (checked ${cov.total_checked} of your videos):</p>
          ${(cov.matches || []).map((m) => `
            <a class="proof-row" href="${esc(m.url)}" target="_blank" rel="noopener">
              <img class="proof-thumb" src="${esc(m.thumb || thumbFallback(m.id))}" alt="" loading="lazy" />
              <div class="proof-info">
                <div class="proof-title">${esc(m.title)}</div>
                <div class="proof-meta">${fmtNum(m.views)} views · ${esc(fmtAgo(m.date))}</div>
              </div>
            </a>
          `).join('')}
        </div>
      `;
    } else if (cov.status === 'not_found') {
      coverageHtml = `<p class="text-2" style="font-size:13.5px">No matching video found across all <strong style="color:var(--text)">${cov.total_checked}</strong> of your loaded videos.</p>`;
    } else {
      coverageHtml = `<p class="notice notice-warn">Not sure yet — your full video list hasn't loaded yet. Click Update data on Home first.</p>`;
    }

    container.innerHTML = `
      <div style="margin-bottom:14px">
        <button type="button" class="btn btn-text btn-sm" id="btnBackIdeas">← Back to ideas</button>
      </div>

      <div class="card" style="margin-bottom:22px;padding:24px 26px">
        <div class="row-between" style="align-items:flex-start;gap:20px">
          <div style="max-width:680px">
            <div class="row" style="margin-bottom:10px;gap:8px">
              ${labelBadge(idea)}
              ${proofBadge(idea.proof_strength)}
              <span class="badge">Video style: ${esc(idea.video_style || 'Beginner guide')}</span>
            </div>
            <h1 class="page-title">${esc(idea.name)}</h1>
            <p class="page-subtitle">${esc(idea.reason)}</p>
          </div>
          <div class="row">
            <button type="button" class="btn btn-text" id="btnDismissIdea">Not interested</button>
            <button type="button" class="btn btn-primary" id="btnMakeThisVideo">
              <span>Make this video</span>
              <i data-lucide="arrow-right"></i>
            </button>
          </div>
        </div>
      </div>

      <section class="section" style="margin-top:0">
        <div class="section-header">
          <h2 class="section-title">Proof Videos</h2>
          <span class="section-note">Click any video to watch it on YouTube</span>
        </div>
        <div class="proof-list">
          ${(idea.proof_videos || []).map((v) => `
            <a class="proof-row" href="${esc(v.url)}" target="_blank" rel="noopener">
              <img class="proof-thumb" src="${esc(v.thumb || thumbFallback(v.id))}" alt="${esc(v.title)}" loading="lazy" />
              <div class="proof-info">
                <div class="proof-title">${esc(v.title)}</div>
                <div class="proof-meta">
                  ${esc(v.channel_name)} · ${fmtNum(v.views)} views (usual ${fmtNum(v.usual_views)}) · ${esc(fmtAgo(v.date))}
                </div>
              </div>
              <div class="proof-mult">${v.multiplier}× usual</div>
            </a>
          `).join('')}
        </div>
      </section>

      <section class="home-split">
        <div class="card">
          <div class="section-header" style="margin-bottom:10px">
            <h2 class="section-title">Title Ideas</h2>
            <button type="button" class="btn btn-sm" id="btnSuggestTitles">
              <i data-lucide="sparkles"></i>
              <span>Suggest titles</span>
            </button>
          </div>
          <div class="title-list" id="ideaTitlesList"></div>
          <p class="muted" id="ideaTitlesNote" style="margin-top:10px">Click any title to open Make a Video with it pre-filled.</p>
        </div>

        <div class="stack" style="gap:16px">
          <div class="card">
            <div class="section-header" style="margin-bottom:8px">
              <h2 class="section-title">Your Closest Videos</h2>
            </div>
            ${coverageHtml}
          </div>

          <div class="card stack">
            <h2 class="section-title">Ask AI about this idea</h2>
            <form class="row" id="askIdeaForm" style="flex-wrap:nowrap">
              <input class="input" style="flex:1;min-width:0" id="askIdeaInput" placeholder="e.g. Best angle for beginners?" />
              <button type="submit" class="btn">Ask</button>
            </form>
            <div id="askIdeaAnswer" class="text-2" hidden></div>
          </div>
        </div>
      </section>
    `;

    function renderTitlesList() {
      const list = container.querySelector('#ideaTitlesList');
      list.innerHTML = titles.map((t) => `
        <button type="button" class="title-option" data-pick-title="${esc(t)}">
          <span>${esc(t)}</span>
          <span class="muted">Use →</span>
        </button>
      `).join('');
      list.querySelectorAll('[data-pick-title]').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.draftVideo = {
            ideaId: idea.id,
            ideaName: idea.name,
            title: btn.dataset.pickTitle,
            titleIdeas: titles,
            proofVideos: idea.proof_videos || [],
            videoStyle: idea.video_style || 'Beginner guide',
          };
          navigate('make');
        });
      });
    }
    renderTitlesList();

    container.querySelector('#btnBackIdeas')?.addEventListener('click', () => navigate('ideas'));
    container.querySelector('#btnMakeThisVideo')?.addEventListener('click', () => {
      state.draftVideo = {
        ideaId: idea.id,
        ideaName: idea.name,
        title: titles[0] || idea.name,
        titleIdeas: titles,
        proofVideos: idea.proof_videos || [],
        videoStyle: idea.video_style || 'Beginner guide',
      };
      navigate('make');
    });

    container.querySelector('#btnDismissIdea')?.addEventListener('click', async () => {
      try {
        await api.dismissIdea(idea.id, idea.name);
        toast('Hidden. We will not show this idea again.');
        navigate('ideas');
      } catch (err) {
        toast(err.message);
      }
    });

    container.querySelector('#btnSuggestTitles')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      const note = container.querySelector('#ideaTitlesNote');
      try {
        const res = await api.suggestTitles({
          idea_name: idea.name,
          proof_titles: (idea.proof_videos || []).map((v) => v.title),
          is_repeat: idea.is_repeat,
        });
        titles = res.titles || titles;
        renderTitlesList();
        note.textContent = res.powered_by === 'gemini'
          ? 'Written with Gemini AI.'
          : 'Starter template suggestions — add a free Gemini key in Settings for custom titles.';
      } catch (err) {
        toast(err.message);
      } finally {
        btn.disabled = false;
      }
    });

    container.querySelector('#askIdeaForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = container.querySelector('#askIdeaInput');
      const ansEl = container.querySelector('#askIdeaAnswer');
      const question = input.value.trim();
      if (!question) return;
      ansEl.hidden = false;
      ansEl.textContent = 'Thinking…';
      try {
        const res = await api.askAboutIdea({
          question,
          idea_name: idea.name,
          proof_titles: (idea.proof_videos || []).map((v) => v.title),
          own_titles: (cov.matches || []).map((m) => m.title),
        });
        ansEl.innerHTML = `<div class="notice">${esc(res.answer)}</div>`;
      } catch (err) {
        ansEl.textContent = err.message;
      }
    });

    refreshIcons();
  } catch (err) {
    renderError(container, err.message, () => navigate('ideas'));
  }
}
