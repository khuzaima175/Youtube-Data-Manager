// make-video.js — Warm Obsidian Make a Video flow (1. Title · 2. Title Checker · 3. Video Outline) + Live Mobile Preview.

import { api } from './api.js';
import { navigate, state } from './state.js';
import { esc, fmtNum, refreshIcons, renderDropdown, thumbFallback, toast, wireDropdown } from './ui.js';

const OUTLINE_FORMAT_ITEMS = [
  { value: 'tutorial', label: 'Beginner guide / Tutorial', hint: 'Step-by-step walkthrough', group: 'Video Style' },
  { value: 'story', label: 'Challenge / Story', hint: 'Hook, tension, test & payoff', group: 'Video Style' },
  { value: 'short', label: 'Short (under 60s)', hint: 'Fast vertical pacing', group: 'Video Style' },
];

function shortThumbWord(title, ideaName) {
  const src = (title || ideaName || '').trim();
  if (!src) return 'YOUR CONCEPT';
  const words = src
    .replace(/[^\w\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !['the', 'and', 'for', 'with', 'how', 'why', 'what', 'your', 'that', 'this', 'from', 'into'].includes(w.toLowerCase()));
  if (!words.length) return src.slice(0, 18).toUpperCase();
  return words.slice(0, 2).join(' ').toUpperCase();
}

export function renderMakeVideo(container, updateChrome) {
  const draft = state.draftVideo || {
    ideaId: null,
    ideaName: '',
    title: '',
    titleIdeas: [],
    proofVideos: [],
    videoStyle: 'Beginner guide',
  };
  state.draftVideo = draft;

  let activeStep = 1;
  let format = draft.format || 'tutorial';
  let outlineData = draft.outline || null;
  let checkTimer = null;

  function render() {
    container.innerHTML = `
      <!-- Cinema Lens Hero Header (keeps the exact cfc7581 Studio vibe) -->
      <section class="cinema-hero hero-make">
        <div>
          <div class="cinema-eyebrow">
            <span class="live-dot"></span>
            <span>${draft.ideaName ? `Working on: ${esc(draft.ideaName)}` : 'Title, Check & Outline'}</span>
          </div>
          <h1 class="cinema-title">Make a <em>Video</em></h1>
          <p class="cinema-sub">Pick a clear title, check how it looks on phones, draft an outline, and save it to My Plan.</p>
        </div>
        <div class="cinema-actions">
          <button type="button" class="btn" id="btnMakeBack">
            <i data-lucide="arrow-left"></i>
            <span>${draft.ideaId ? 'Back to idea' : 'Back to ideas'}</span>
          </button>
          <button type="button" class="btn btn-primary" id="btnSavePlan">
            <i data-lucide="bookmark-plus"></i>
            <span>Save to My Plan</span>
          </button>
        </div>
      </section>

      <!-- 3-Step Visual Bar -->
      <div class="stepper-strip">
        <button type="button" class="step-card-btn ${activeStep === 1 ? 'active' : ''}" data-step="1">
          <span class="step-pill-tag s1">1. Title</span>
          <span class="step-desc">Write your title or pick from suggestions</span>
        </button>
        <button type="button" class="step-card-btn ${activeStep === 2 ? 'active' : ''}" data-step="2">
          <span class="step-pill-tag s2">2. Check</span>
          <span class="step-desc">Honest checklist & phone preview</span>
        </button>
        <button type="button" class="step-card-btn ${activeStep === 3 ? 'active' : ''}" data-step="3">
          <span class="step-pill-tag s3">3. Outline</span>
          <span class="step-desc">Opening line, chapters & thumbnail idea</span>
        </button>
      </div>

      <div class="studio-split">
        <div id="makeStepBody"></div>
        <aside class="yt-preview-card" aria-label="Approximate phone feed preview">
          <div class="yt-preview-head">
            <span class="row" style="gap:7px">
              <i data-lucide="smartphone" style="width:14px;height:14px;color:var(--accent)"></i>
              <span>YouTube Phone Preview</span>
            </span>
            <span class="muted" style="font-size:12px">Approximate</span>
          </div>
          <div class="yt-mock-thumb">
            <div class="yt-mock-thumb-text" id="mockThumbText">${esc(shortThumbWord(draft.title, draft.ideaName))}</div>
            <span class="yt-mock-duration">${format === 'short' ? '0:58' : '12:45'}</span>
          </div>
          <div class="yt-mock-meta">
            ${state.myChannel?.logo_url
              ? `<img class="yt-mock-avatar" src="${esc(state.myChannel.logo_url)}" alt="" />`
              : `<div class="yt-mock-avatar"></div>`}
            <div style="min-width:0;flex:1">
              <div class="yt-mock-title" id="mockPreviewTitle">${esc(draft.title || 'Your video title will appear here')}</div>
              <div class="muted" style="font-size:12px;margin-top:2px">${esc(state.myChannel?.name || 'Your Channel')} · Preview</div>
            </div>
          </div>
          <div class="yt-fold-banner ok" id="mockFoldBanner">
            <i data-lucide="check-circle-2" style="width:14px;height:14px;flex-shrink:0"></i>
            <span>Full title fits cleanly on phone screens.</span>
          </div>
        </aside>
      </div>
    `;

    container.querySelector('#btnMakeBack')?.addEventListener('click', () => {
      if (draft.ideaId) navigate('idea', { id: draft.ideaId });
      else navigate('ideas');
    });

    container.querySelectorAll('[data-step]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeStep = Number(btn.dataset.step);
        renderStep();
      });
    });

    container.querySelector('#btnSavePlan')?.addEventListener('click', async (e) => {
      const title = (draft.title || draft.ideaName || '').trim();
      if (!title) {
        toast('Write a title first.');
        activeStep = 1;
        renderStep();
        return;
      }
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        await api.createPlanItem({
          idea_id: draft.ideaId,
          idea_name: draft.ideaName || title,
          title,
          stage: 'ideas',
          format,
          outline: outlineData || {},
        });
        toast('Saved to My Plan.');
        if (updateChrome) updateChrome({ planDelta: 1 });
        navigate('plan');
      } catch (err) {
        toast(err.message);
        btn.disabled = false;
      }
    });

    updatePreview();
    renderStep();
    refreshIcons();
  }

  function updatePreview() {
    const thumbText = container.querySelector('#mockThumbText');
    const prevTitle = container.querySelector('#mockPreviewTitle');
    const fold = container.querySelector('#mockFoldBanner');
    const t = (draft.title || '').trim();

    if (thumbText) thumbText.textContent = shortThumbWord(t, draft.ideaName);
    if (prevTitle) {
      if (!t) {
        prevTitle.textContent = 'Your video title will appear here';
      } else if (t.length > 55) {
        prevTitle.innerHTML = `${esc(t.slice(0, 55))}<span class="phone-preview-cut">${esc(t.slice(55))}</span>`;
      } else {
        prevTitle.textContent = t;
      }
    }
    if (fold) {
      if (t.length > 55) {
        fold.className = 'yt-fold-banner warn';
        fold.innerHTML = `<i data-lucide="alert-circle" style="width:14px;height:14px;flex-shrink:0"></i><span>${t.length} chars — the greyed-out end may get cut off on phones.</span>`;
      } else {
        fold.className = 'yt-fold-banner ok';
        fold.innerHTML = `<i data-lucide="check-circle-2" style="width:14px;height:14px;flex-shrink:0"></i><span>${t ? `${t.length} chars — fits cleanly on phone screens.` : 'Aim for under 55–60 characters so phones show the full title.'}</span>`;
      }
      refreshIcons();
    }
  }

  function renderStep() {
    container.querySelectorAll('[data-step]').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.step) === activeStep);
    });
    const body = container.querySelector('#makeStepBody');
    if (activeStep === 1) renderStepTitle(body);
    else if (activeStep === 2) renderStepCheck(body);
    else renderStepOutline(body);
    refreshIcons();
  }

  function renderStepTitle(body) {
    body.innerHTML = `
      <div class="card stack" style="gap:16px">
        <div class="field">
          <div class="row-between">
            <label for="draftTitleInput">Your video title</label>
            <span class="muted tabular" id="titleCharCount">${(draft.title || '').length} / 60 chars</span>
          </div>
          <input id="draftTitleInput" class="input" value="${esc(draft.title)}" placeholder="e.g. SolidWorks Sheet Metal for Beginners" />
        </div>

        <div class="stack" style="gap:10px">
          <div class="row-between">
            <span class="muted">${draft.titleIdeas?.length ? 'Title ideas (click any to use)' : 'Need help wording it?'}</span>
            <button type="button" class="btn btn-sm" id="btnMoreTitles">
              <i data-lucide="sparkles"></i>
              <span>Suggest titles</span>
            </button>
          </div>
          ${draft.titleIdeas?.length ? `
            <div class="title-list">
              ${draft.titleIdeas.map((t) => `
                <button type="button" class="title-option ${draft.title === t ? 'selected' : ''}" data-use-title="${esc(t)}">
                  <span>${esc(t)}</span>
                </button>
              `).join('')}
            </div>
          ` : ''}
        </div>

        <div class="row-between" style="padding-top:10px;border-top:1px solid var(--border)">
          <span class="muted">Live preview updates on the right</span>
          <button type="button" class="btn" id="btnNextToCheck">Next: Check title →</button>
        </div>
      </div>
    `;

    const input = body.querySelector('#draftTitleInput');
    const countEl = body.querySelector('#titleCharCount');
    input?.addEventListener('input', () => {
      draft.title = input.value;
      if (countEl) countEl.textContent = `${draft.title.length} / 60 chars`;
      updatePreview();
    });

    body.querySelectorAll('[data-use-title]').forEach((btn) => {
      btn.addEventListener('click', () => {
        draft.title = btn.dataset.useTitle;
        updatePreview();
        renderStepTitle(body);
      });
    });

    body.querySelector('#btnMoreTitles')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        const res = await api.suggestTitles({
          idea_id: draft.ideaId || '',
          idea_name: draft.ideaName || draft.title || 'YouTube video',
          winning_angle: draft.videoStyle || '',
          proof_titles: (draft.proofVideos || []).map((v) => v.title),
        });
        if (res.titles?.length) {
          draft.titleIdeas = res.titles;
          toast(res.powered_by === 'gemini' ? 'New titles written with Gemini AI.' : 'Starter title ideas ready.');
          renderStepTitle(body);
        }
      } catch (err) {
        toast(err.message);
      } finally {
        btn.disabled = false;
      }
    });

    body.querySelector('#btnNextToCheck')?.addEventListener('click', () => {
      activeStep = 2;
      renderStep();
    });
  }

  function renderStepCheck(body) {
    body.innerHTML = `
      <div class="stack" style="gap:16px">
        <div class="card stack" style="gap:14px">
          <div>
            <h2 class="section-title">Title Checker</h2>
            <p class="muted" style="margin-top:3px">Plain honesty — no fake 0–100 score. Just the real checks that help viewers click.</p>
          </div>
          <div class="field">
            <label for="checkTitleInput">Edit title</label>
            <input id="checkTitleInput" class="input" value="${esc(draft.title)}" placeholder="Type your title to check it…" />
          </div>
          <div class="checklist" id="checklistMount">
            <p class="muted">Checking…</p>
          </div>
          <div class="row-between" style="padding-top:10px;border-top:1px solid var(--border)">
            <button type="button" class="btn btn-text btn-sm" id="btnBackTo1">← Edit title</button>
            <button type="button" class="btn" id="btnNextToOutline">Next: Write outline →</button>
          </div>
        </div>

        ${draft.proofVideos?.length ? `
          <div class="card stack" style="gap:10px">
            <h3 class="section-title">Titles that worked on this topic</h3>
            <p class="muted">Real hit videos from channels you follow.</p>
            <div class="proof-list">
              ${draft.proofVideos.slice(0, 3).map((v) => `
                <a class="proof-row" href="${esc(v.url)}" target="_blank" rel="noopener">
                  <img class="proof-thumb" src="${esc(v.thumb || thumbFallback(v.id))}" alt="" loading="lazy" />
                  <div class="proof-info">
                    <div class="proof-title">${esc(v.title)}</div>
                    <div class="proof-meta">${esc(v.channel_name)} · ${fmtNum(v.views)} views</div>
                  </div>
                  <div class="proof-mult">${v.multiplier}× usual</div>
                </a>
              `).join('')}
            </div>
          </div>
        ` : ''}
      </div>
    `;

    async function runCheck() {
      const mount = body.querySelector('#checklistMount');
      if (!mount) return;
      try {
        const res = await api.checkTitle(draft.title, draft.ideaName || '');
        mount.innerHTML = (res.checks || []).map((c) => {
          const st = c.status === 'pass' ? 'pass' : (c.status === 'warn' ? 'warn' : 'info');
          const icon = st === 'pass' ? 'check' : (st === 'warn' ? 'alert-triangle' : 'info');
          const matchesHtml = (c.matches || []).length
            ? `<div style="margin-top:5px">${c.matches.map((m) => `<a href="${esc(m.url)}" target="_blank" rel="noopener" class="muted" style="display:block;color:var(--info)">→ ${esc(m.title)}</a>`).join('')}</div>`
            : '';
          return `
            <div class="check-row">
              <span class="check-icon-wrap ${st}"><i data-lucide="${icon}"></i></span>
              <div>
                <div class="check-title">${esc(c.label)}</div>
                <div class="check-msg">${esc(c.message)}</div>
                ${matchesHtml}
              </div>
            </div>
          `;
        }).join('');
        refreshIcons();
      } catch (err) {
        mount.innerHTML = `<p class="muted">${esc(err.message)}</p>`;
      }
    }

    const input = body.querySelector('#checkTitleInput');
    input?.addEventListener('input', () => {
      draft.title = input.value;
      updatePreview();
      clearTimeout(checkTimer);
      checkTimer = setTimeout(runCheck, 220);
    });
    body.querySelector('#btnBackTo1')?.addEventListener('click', () => {
      activeStep = 1;
      renderStep();
    });
    body.querySelector('#btnNextToOutline')?.addEventListener('click', () => {
      activeStep = 3;
      renderStep();
    });

    runCheck();
  }

  function renderStepOutline(body) {
    body.innerHTML = `
      <div class="card stack" style="gap:16px">
        <div class="row-between">
          <div>
            <h2 class="section-title">Video Outline</h2>
            <p class="muted" style="margin-top:2px">${draft.title ? esc(draft.title) : 'Add a title in step 1 first.'}</p>
          </div>
          <div class="row" style="gap:8px;flex-wrap:wrap">
            ${renderDropdown({ id: 'ddOutlineFormat', prefix: 'Format:', icon: 'film', value: format, items: OUTLINE_FORMAT_ITEMS })}
            <button type="button" class="btn btn-primary" id="btnWriteOutline">
              <i data-lucide="file-text"></i>
              <span>Write outline</span>
            </button>
          </div>
        </div>

        <div id="outlineMount"></div>

        <div class="row-between" style="padding-top:10px;border-top:1px solid var(--border)">
          <button type="button" class="btn btn-text btn-sm" id="btnBackTo2">← Back to check</button>
          <span class="muted">Click "Save to My Plan" above when ready.</span>
        </div>
      </div>
    `;

    function drawOutline() {
      const mount = body.querySelector('#outlineMount');
      if (!outlineData || !outlineData.opening_line) {
        mount.innerHTML = `<div class="notice">Click <strong>Write outline</strong> to draft your opening 15 seconds, video chapters, thumbnail idea, description, and tags.</div>`;
        return;
      }
      const badge = outlineData.powered_by === 'gemini'
        ? `<span class="badge badge-gap"><i data-lucide="sparkles"></i>Written with Gemini AI</span>`
        : `<div class="notice">Starter template — add a free Gemini key in Settings for custom AI outlines.</div>`;
      mount.innerHTML = `
        <div class="stack" style="gap:14px">
          <div>${badge}</div>
          <div>
            <div class="muted" style="margin-bottom:5px">Opening line (first 15 seconds)</div>
            <div class="outline-section">"${esc(outlineData.opening_line)}"</div>
          </div>
          <div class="stack" style="gap:8px">
            <div class="muted">Chapters</div>
            ${(outlineData.sections || []).map((s) => `
              <div class="outline-section">
                <div class="outline-head">
                  <span class="outline-time">${esc(s.time)}</span>
                  <span>${esc(s.heading)}</span>
                </div>
                <p class="muted" style="margin-top:4px">${esc(s.notes)}</p>
              </div>
            `).join('')}
          </div>
          ${outlineData.thumbnail_idea?.scene ? `
            <div>
              <div class="muted" style="margin-bottom:5px">Thumbnail idea</div>
              <div class="outline-section">
                <div>${esc(outlineData.thumbnail_idea.scene)}</div>
                ${outlineData.thumbnail_idea.text ? `<div class="muted" style="margin-top:5px">Text on thumbnail: <strong style="color:var(--text)">${esc(outlineData.thumbnail_idea.text)}</strong></div>` : ''}
              </div>
            </div>
          ` : ''}
          <div>
            <div class="muted" style="margin-bottom:5px">Description</div>
            <div class="outline-section">${esc(outlineData.description || '')}</div>
          </div>
          ${(outlineData.tags || []).length ? `
            <div>
              <div class="muted" style="margin-bottom:5px">Tags</div>
              <div class="row" style="gap:6px">
                ${outlineData.tags.map((t) => `<span class="badge">${esc(t)}</span>`).join('')}
              </div>
            </div>
          ` : ''}
        </div>
      `;
      refreshIcons();
    }

    wireDropdown(body, 'ddOutlineFormat', (val) => {
      format = val;
      draft.format = format;
      updatePreview();
    });
    body.querySelector('#btnBackTo2')?.addEventListener('click', () => {
      activeStep = 2;
      renderStep();
    });
    body.querySelector('#btnWriteOutline')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.innerHTML = '<i data-lucide="file-text"></i><span>Writing…</span>';
      refreshIcons();
      try {
        outlineData = await api.writeOutline({
          idea_id: draft.ideaId || '',
          title: draft.title || draft.ideaName || 'My next video',
          idea_name: draft.ideaName || draft.title || 'My next video',
          format,
          proof_titles: (draft.proofVideos || []).map((v) => v.title),
        });
        draft.outline = outlineData;
        drawOutline();
      } catch (err) {
        toast(err.message);
      } finally {
        btn.disabled = false;
        btn.innerHTML = '<i data-lucide="file-text"></i><span>Write outline</span>';
        refreshIcons();
      }
    });

    drawOutline();
  }

  render();
}
