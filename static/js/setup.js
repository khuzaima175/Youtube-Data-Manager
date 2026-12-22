// setup.js — Warm Obsidian 3-step Welcome Setup wizard.

import { api } from './api.js';
import { navigate } from './state.js';
import { esc, fmtNum, refreshIcons, toast } from './ui.js';

export function renderSetup(container, updateChrome) {
  let step = 1;
  let myChannel = null;
  let competitors = [];

  function render() {
    if (step === 1) {
      container.innerHTML = `
        <div class="card setup-card stack" style="gap:16px">
          <div class="cinema-eyebrow" style="margin-bottom:0">
            <span class="live-dot"></span>
            <span>Step 1 of 3</span>
          </div>
          <h1 class="cinema-title" style="font-size:30px">Paste your <em>channel</em></h1>
          <p class="text-2">We'll read your uploads first so we never suggest topics you've already covered.</p>
          <form class="stack" id="setupMyForm">
            <input class="input" id="setupMyInput" placeholder="e.g. youtube.com/@yourchannel" required />
            <div class="row-between">
              <span class="muted" id="setupMyStatus"></span>
              <button type="submit" class="btn btn-primary" id="setupMyBtn">Read my channel</button>
            </div>
          </form>
        </div>
      `;
      container.querySelector('#setupMyForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const q = container.querySelector('#setupMyInput').value.trim();
        const btn = container.querySelector('#setupMyBtn');
        const status = container.querySelector('#setupMyStatus');
        btn.disabled = true;
        status.textContent = 'Reading your videos… about 15 seconds';
        try {
          const res = await api.addChannel({ query: q, is_mine: true, fetch_videos: true });
          myChannel = res.channel;
          step = 2;
          render();
        } catch (err) {
          status.textContent = err.message;
          btn.disabled = false;
        }
      });
    } else if (step === 2) {
      container.innerHTML = `
        <div class="card setup-card stack" style="gap:16px">
          <div class="cinema-eyebrow" style="margin-bottom:0">
            <span class="live-dot"></span>
            <span>Step 2 of 3</span>
          </div>
          <h1 class="cinema-title" style="font-size:30px">Add channels like <em>yours</em></h1>
          <p class="text-2">Added <strong style="color:var(--text)">${esc(myChannel?.name || 'your channel')}</strong>. Now pick 3 to 5 similar channels to watch for hit videos.</p>
          <form class="row" id="setupSearchForm" style="flex-wrap:nowrap">
            <input class="input" style="flex:1" id="setupSearchInput" placeholder="Search topic or paste channel link…" />
            <button type="submit" class="btn">Find</button>
          </form>
          <div id="setupSearchResults" class="suggest-list"></div>
          <div id="setupAddedList" class="stack" style="gap:6px">
            ${competitors.map((c) => `<div class="notice">${esc(c.name)} added</div>`).join('')}
          </div>
          <div class="row-between" style="padding-top:10px;border-top:1px solid var(--border)">
            <span class="muted">${competitors.length} added</span>
            <button type="button" class="btn btn-primary" id="btnFinishSetup" ${competitors.length >= 1 ? '' : 'disabled'}>
              Show my ideas →
            </button>
          </div>
        </div>
      `;

      container.querySelector('#setupSearchForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const q = container.querySelector('#setupSearchInput').value.trim();
        const results = container.querySelector('#setupSearchResults');
        if (!q) return;
        results.innerHTML = '<p class="muted">Searching…</p>';
        try {
          const data = await api.searchChannels(q);
          const list = (data.results || []).filter((c) => c.id !== myChannel?.id);
          if (!list.length) {
            results.innerHTML = '<p class="muted">No channels found. Try another search.</p>';
            return;
          }
          results.innerHTML = list.map((c) => `
            <div class="suggest-row">
              <div class="suggest-left">
                <img src="${esc(c.logo_url)}" alt="" />
                <div>
                  <div class="ch-cell-name">${esc(c.name)}</div>
                  <div class="ch-cell-sub">${fmtNum(c.subscribers_raw)} subscribers</div>
                </div>
              </div>
              <button type="button" class="btn btn-sm" data-add-comp="${esc(c.id)}">Add</button>
            </div>
          `).join('');
          results.querySelectorAll('[data-add-comp]').forEach((btn) => {
            btn.addEventListener('click', async () => {
              btn.disabled = true;
              btn.textContent = 'Reading…';
              try {
                const res = await api.addChannel({ channel_id: btn.dataset.addComp, is_mine: false, fetch_videos: true });
                competitors.push(res.channel);
                render();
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

      container.querySelector('#btnFinishSetup')?.addEventListener('click', async () => {
        step = 3;
        render();
        try {
          await api.saveSettings({ setup_done: true });
          await api.ideas({ refresh: true });
          if (updateChrome) updateChrome({});
          navigate('home');
        } catch (err) {
          toast(err.message);
          navigate('home');
        }
      });
    } else {
      container.innerHTML = `
        <div class="card setup-card stack" style="text-align:center;gap:14px">
          <h1 class="cinema-title" style="font-size:28px">Finding your first <em>ideas</em>…</h1>
          <p class="muted">Reading videos from ${competitors.length + 1} channels. Almost ready.</p>
          <div class="progress-track"><div class="progress-fill" style="width:75%"></div></div>
        </div>
      `;
    }
    refreshIcons();
  }

  render();
}
