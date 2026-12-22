// plan.js — Warm Obsidian My Plan: 3 columns (Ideas → Making → Published), saved in Supabase.

import { api } from './api.js';
import { navigate, state } from './state.js';
import { closeModal, esc, fmtDateShort, fmtNum, openModal, refreshIcons, renderError, renderLoading, toast } from './ui.js';

const COLUMNS = [
  { key: 'ideas', label: 'Ideas', dot: '#a78bfa' },
  { key: 'making', label: 'Making', dot: '#f59e0b' },
  { key: 'published', label: 'Published', dot: '#10b981' },
];

export async function renderPlan(container, updateChrome) {
  renderLoading(container, 'Loading your plan…');
  try {
    const data = await api.plan();
    const items = data.items || [];
    const recentUploads = data.recent_uploads || [];

    if (updateChrome) updateChrome({ planCount: items.length });

    container.innerHTML = `
      <section class="cinema-hero hero-plan">
        <div>
          <div class="cinema-eyebrow">
            <span class="live-dot"></span>
            <span>${items.length} video${items.length === 1 ? '' : 's'} tracked</span>
          </div>
          <h1 class="cinema-title">My <em>Plan</em></h1>
          <p class="cinema-sub">Saved to your database so it stays synced across phone and laptop. Link published videos to see how they perform after 7 days.</p>
        </div>
        <div class="cinema-actions">
          <button type="button" class="btn btn-primary" id="btnNewPlanItem">
            <i data-lucide="plus"></i>
            <span>New video idea</span>
          </button>
        </div>
      </section>

      ${data.storage === 'memory' ? `
        <div class="notice notice-warn" style="margin-bottom:18px">
          Run <code>scripts/migration_simplify.sql</code> in Supabase so My Plan saves permanently across restarts.
        </div>
      ` : ''}

      <form class="card row" id="quickAddPlanForm" style="margin-bottom:18px;padding:12px 14px;flex-wrap:nowrap">
        <input class="input" id="quickAddPlanInput" style="flex:1;min-width:0" placeholder="Quick-add a video idea straight into Ideas… (press Enter)" />
        <button type="submit" class="btn">
          <i data-lucide="plus"></i>
          <span>Quick add</span>
        </button>
      </form>

      <div class="plan-board">
        ${COLUMNS.map((col) => {
          const colItems = items.filter((it) => it.stage === col.key);
          return `
            <div class="plan-col">
              <div class="plan-col-head">
                <span><span class="plan-col-dot" style="background:${col.dot}"></span>${col.label}</span>
                <span class="nav-count">${colItems.length}</span>
              </div>
              ${colItems.length ? colItems.map((it) => {
                let resultHtml = '';
                if (it.result) {
                  if (it.result.too_new) {
                    resultHtml = `<div class="plan-card-result">Linked: ${esc(it.result.title)} · Too new to judge (${fmtNum(it.result.views)} views)</div>`;
                  } else if (it.result.multiplier != null) {
                    const color = it.result.multiplier >= 1.5 ? '#34d399' : 'var(--text)';
                    resultHtml = `<div class="plan-card-result">Got <strong style="color:${color}">${it.result.multiplier}× your usual views</strong> (${fmtNum(it.result.views)} views)</div>`;
                  } else {
                    resultHtml = `<div class="plan-card-result">Linked: ${fmtNum(it.result.views)} views</div>`;
                  }
                }
                const showStart = col.key === 'ideas';
                const showLink = col.key === 'making' || (col.key === 'published' && !it.linked_video_id);
                return `
                  <div class="plan-card" data-plan-id="${esc(it.id)}">
                    <div class="plan-card-title">${esc(it.title)}</div>
                    ${it.idea_name && it.idea_name !== it.title ? `<div class="muted" style="font-size:12px">${esc(it.idea_name)}</div>` : ''}
                    ${resultHtml}
                    <div class="row-between" style="padding-top:6px;border-top:1px solid var(--border)">
                      <button type="button" class="btn btn-text btn-sm" data-open-make="${esc(it.id)}">Edit</button>
                      <div class="row" style="gap:4px">
                        ${showStart ? `<button type="button" class="btn btn-sm" data-move-stage="${esc(it.id)}" data-stage="making">Start →</button>` : ''}
                        ${showLink ? `<button type="button" class="btn btn-sm" data-link-video="${esc(it.id)}">Link video</button>` : ''}
                        <button type="button" class="btn btn-text btn-sm" data-delete-plan="${esc(it.id)}" aria-label="Remove">Remove</button>
                      </div>
                    </div>
                  </div>
                `;
              }).join('') : `<p class="muted" style="padding:14px 4px;text-align:center">Nothing here yet.</p>`}
            </div>
          `;
        }).join('')}
      </div>
    `;

    container.querySelector('#quickAddPlanForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = container.querySelector('#quickAddPlanInput');
      const title = (input?.value || '').trim();
      if (!title) return;
      try {
        await api.createPlanItem({ title, idea_name: title, stage: 'ideas', format: 'tutorial' });
        toast('Added to My Plan.');
        renderPlan(container, updateChrome);
      } catch (err) {
        toast(err.message);
      }
    });

    container.querySelector('#btnNewPlanItem')?.addEventListener('click', () => {
      state.draftVideo = { ideaId: null, ideaName: '', title: '', titleIdeas: [], proofVideos: [], videoStyle: 'Beginner guide' };
      navigate('make');
    });

    container.querySelectorAll('[data-open-make]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const it = items.find((x) => x.id === btn.dataset.openMake);
        if (!it) return;
        state.draftVideo = {
          ideaId: it.idea_id,
          ideaName: it.idea_name || it.title,
          title: it.title,
          format: it.format || 'tutorial',
          outline: it.outline || null,
          titleIdeas: [],
          proofVideos: [],
        };
        navigate('make');
      });
    });

    container.querySelectorAll('[data-move-stage]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await api.updatePlanItem(btn.dataset.moveStage, { stage: btn.dataset.stage });
          toast('Moved to Making.');
          renderPlan(container, updateChrome);
        } catch (err) {
          toast(err.message);
        }
      });
    });

    container.querySelectorAll('[data-delete-plan]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await api.deletePlanItem(btn.dataset.deletePlan);
          toast('Removed from My Plan.');
          renderPlan(container, updateChrome);
        } catch (err) {
          toast(err.message);
        }
      });
    });

    container.querySelectorAll('[data-link-video]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const itemId = btn.dataset.linkVideo;
        const body = openModal('Link your published video', `
          <p class="muted">Pick from your last 10 uploads. After 7 days we show how it performed compared to your usual views.</p>
          ${recentUploads.length ? `
            <div class="stack" style="gap:8px">
              ${recentUploads.map((v) => `
                <button type="button" class="suggest-row" style="width:100%;text-align:left" data-pick-upload="${esc(v.id)}">
                  <div class="suggest-left">
                    <img src="${esc(v.thumb)}" alt="" style="border-radius:6px;width:72px;height:40px" />
                    <div style="min-width:0">
                      <div class="ch-cell-name">${esc(v.title)}</div>
                      <div class="ch-cell-sub">${esc(fmtDateShort(v.date))} · ${fmtNum(v.views)} views</div>
                    </div>
                  </div>
                </button>
              `).join('')}
            </div>
          ` : `<p class="notice">No uploads found yet. Click Update data on Home first.</p>`}
        `);
        body?.querySelectorAll('[data-pick-upload]').forEach((pick) => {
          pick.addEventListener('click', async () => {
            try {
              await api.linkPlanVideo(itemId, pick.dataset.pickUpload);
              closeModal();
              toast('Video linked. Check back after 7 days for results.');
              renderPlan(container, updateChrome);
            } catch (err) {
              toast(err.message);
            }
          });
        });
      });
    });

    refreshIcons();
  } catch (err) {
    renderError(container, err.message, () => renderPlan(container, updateChrome));
  }
}
