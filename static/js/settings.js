// settings.js — Warm Obsidian 3-section Settings: My channel, AI (optional), Advanced.

import { api } from './api.js';
import { navigate } from './state.js';
import { esc, refreshIcons, renderError, renderLoading, toast } from './ui.js';

export async function renderSettings(container, updateChrome) {
  renderLoading(container, 'Loading settings…');
  try {
    const data = await api.settings();
    const ai = data.ai || {};
    const channels = data.channels || [];

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Settings</h1>
          <p class="page-subtitle">Keep things simple. You only need to set these once.</p>
        </div>
      </div>

      <div class="stack" style="gap:16px;max-width:740px">
        ${!data.password_protected ? `
          <div class="notice notice-warn">
            No login password is set yet. Add <code>APP_PASSWORD</code> in Railway so only you can edit channels and settings.
          </div>
        ` : ''}

        <section class="card stack">
          <h2 class="section-title">1. My channel</h2>
          <p class="muted">Your own channel is never counted as competitor proof for ideas.</p>
          <div class="row">
            <select class="select" id="selMyChannel" style="flex:1">
              ${channels.length
                ? channels.map((c) => `<option value="${esc(c.id)}" ${c.is_mine ? 'selected' : ''}>${esc(c.name)}</option>`).join('')
                : '<option value="">No channels added yet</option>'}
            </select>
            <button type="button" class="btn" id="btnSaveMyChannel" ${channels.length ? '' : 'disabled'}>Save</button>
          </div>
        </section>

        <section class="card stack">
          <h2 class="section-title">2. AI Assistant (optional)</h2>
          <p class="muted">With a free Gemini key, the app unlocks <strong>Gemini Embedding 2</strong> semantic clustering, winning-angle tagging, multimodal thumbnail &amp; comment teardowns, and custom titles/outlines. Without one, it runs our upgraded math &amp; tags engine cleanly.</p>
          <div class="field">
            <label for="aiKeyInput">Gemini API key ${ai.configured ? `<span class="badge badge-gap" style="margin-left:6px">Connected (${esc(ai.source === 'env' ? 'from server' : ai.masked_key)})</span>` : ''}</label>
            <input class="input" id="aiKeyInput" type="password" placeholder="${ai.configured ? 'Leave blank to keep current key' : 'Paste your Gemini API key'}" />
          </div>
          <div class="field">
            <label for="aiModelSelect">Model</label>
            <select class="select" id="aiModelSelect">
              ${(ai.models || []).map((m) => `<option value="${esc(m.id)}" ${ai.model === m.id ? 'selected' : ''}>${esc(m.label)}</option>`).join('')}
            </select>
          </div>
          <div class="row">
            <button type="button" class="btn" id="btnTestAi">Test key</button>
            <button type="button" class="btn btn-primary" id="btnSaveAi">Save AI settings</button>
            ${ai.source === 'db' ? '<button type="button" class="btn btn-text" id="btnClearAiKey">Remove key</button>' : ''}
          </div>
          <div id="aiTestResult" class="muted" hidden></div>
        </section>

        <details class="card">
          <summary style="cursor:pointer;font-weight:700;font-size:15px">3. Advanced</summary>
          <div class="stack" style="margin-top:16px">
            <div class="field">
              <label for="ignoredWordsInput">Words to ignore (comma-separated)</label>
              <input class="input" id="ignoredWordsInput" value="${esc((data.ignored_words || []).join(', '))}" placeholder="e.g. vlog, episode, livestream" />
            </div>
            <div class="row-between">
              <button type="button" class="btn" id="btnSaveIgnored">Save words</button>
              <a class="btn" href="/api/export/csv">Export channels (CSV)</a>
            </div>
            <div class="row-between" style="padding-top:12px;border-top:1px solid var(--border)">
              <span class="muted tabular">YouTube API units used today: ${data.quota_used_today || 0} / 10,000</span>
              <button type="button" class="btn btn-text" id="btnRerunSetup">Run welcome setup again</button>
            </div>
          </div>
        </details>
      </div>
    `;

    container.querySelector('#btnSaveMyChannel')?.addEventListener('click', async () => {
      const id = container.querySelector('#selMyChannel').value;
      if (!id) return;
      if (!window.confirm('Change which channel is marked as yours? Ideas will update right away.')) return;
      try {
        await api.setMineChannel(id);
        toast('Your channel has been updated.');
        if (updateChrome) updateChrome({});
        navigate('home');
      } catch (err) {
        toast(err.message);
      }
    });

    container.querySelector('#btnSaveAi')?.addEventListener('click', async () => {
      const key = container.querySelector('#aiKeyInput').value.trim();
      const model = container.querySelector('#aiModelSelect').value;
      try {
        const res = await api.saveSettings({
          gemini_model: model,
          ...(key ? { gemini_api_key: key } : {}),
        });
        toast(res.storage === 'db' ? 'AI settings saved.' : 'Saved in memory. Run migration SQL for permanent storage.');
        renderSettings(container, updateChrome);
      } catch (err) {
        toast(err.message);
      }
    });

    container.querySelector('#btnClearAiKey')?.addEventListener('click', async () => {
      try {
        await api.saveSettings({ clear_gemini_key: true });
        toast('Gemini key removed.');
        renderSettings(container, updateChrome);
      } catch (err) {
        toast(err.message);
      }
    });

    container.querySelector('#btnTestAi')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const out = container.querySelector('#aiTestResult');
      btn.disabled = true;
      out.hidden = false;
      out.textContent = 'Testing connection…';
      try {
        const res = await api.testAi({
          api_key: container.querySelector('#aiKeyInput').value.trim(),
          model: container.querySelector('#aiModelSelect').value,
        });
        out.textContent = res.message;
      } catch (err) {
        out.textContent = err.message;
      } finally {
        btn.disabled = false;
      }
    });

    container.querySelector('#btnSaveIgnored')?.addEventListener('click', async () => {
      try {
        await api.saveSettings({ ignored_words: container.querySelector('#ignoredWordsInput').value });
        toast('Ignored words saved.');
      } catch (err) {
        toast(err.message);
      }
    });

    container.querySelector('#btnRerunSetup')?.addEventListener('click', async () => {
      await api.resetData({ reset_setup: true });
      navigate('setup');
    });

    refreshIcons();
  } catch (err) {
    renderError(container, err.message, () => renderSettings(container, updateChrome));
  }
}
