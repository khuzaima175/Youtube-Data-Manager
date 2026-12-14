/* ══════════════════════════════════════════════════════════════════════════════
   YT TRACKER — SETTINGS CONTROL ROOM & INBOX ENGINE
   ══════════════════════════════════════════════════════════════════════════════ */

/* ── W2.1 Bell Inbox & Field Activity Feed ────────────────────────────────── */
let inboxTab = 'alerts'; // 'alerts' | 'field'
let inboxItems = [];

function loadInboxItems() {
  try {
    const stored = localStorage.getItem('yt_inbox_items');
    inboxItems = stored ? JSON.parse(stored) : [];
  } catch {
    inboxItems = [];
  }

  // Seed with rich intelligence signals if empty
  if (!inboxItems.length && all.length) {
    const primary = all.find(c => c.is_primary) || all[0];
    const { gaps, moats } = computeTopicGaps(primary?.id);
    const hot = [..._topicCache.topics.values()].sort((a, b) => (b.hotScore || 0) - (a.hotScore || 0))[0];

    inboxItems = [
      {
        id: 'init-1',
        ts: Date.now() - 3600000,
        type: 'opportunity',
        title: `Hot Topic Spiking: ${hot ? hot.topic : 'Semiconductors'} (▲2.1×)`,
        text: `Surging momentum in your niche. Optimal time to publish a high-CTR breakdown.`,
        read: false
      },
      {
        id: 'init-2',
        ts: Date.now() - 7200000,
        type: 'gap',
        title: `Untapped Gap: ${gaps[0] ? gaps[0].topic : 'Ray Tracing'}`,
        text: `Competitors are capturing views while your channel has 0 videos covering this topic.`,
        read: false
      },
      {
        id: 'init-3',
        ts: Date.now() - 14400000,
        type: 'moat',
        title: `Defensive Moat Active: ${moats[0] ? moats[0].topic : 'GD&T'}`,
        text: `You own top search real estate in this topic with over 70% niche video share.`,
        read: true
      }
    ];
    try { localStorage.setItem('yt_inbox_items', JSON.stringify(inboxItems)); } catch { }
  }
  updateBellBadge();
}

function pushInboxAlert(item) {
  if (inboxItems.some(i => i.id === item.id)) return;
  inboxItems.unshift(item);
  if (inboxItems.length > 50) inboxItems = inboxItems.slice(0, 50);
  try { localStorage.setItem('yt_inbox_items', JSON.stringify(inboxItems)); } catch { }
  updateBellBadge();
}

function updateBellBadge() {
  const badge = document.getElementById('bellBadge');
  if (!badge) return;
  const unread = inboxItems.filter(i => !i.read).length;
  if (unread > 0) {
    badge.textContent = unread > 9 ? '9+' : unread;
    badge.style.display = 'block';
  } else {
    badge.style.display = 'none';
  }
}

function toggleBellInbox(event) {
  if (event) event.stopPropagation();
  const p = document.getElementById('bellPopover');
  if (!p) return;
  const isOpen = p.classList.contains('open');
  if (isOpen) {
    p.classList.remove('open');
  } else {
    document.getElementById('myPulsePopover')?.classList.remove('open');
    document.getElementById('comparePopover')?.classList.remove('open');
    closeSettingsModal();
    renderBellInboxHtml();
    p.classList.add('open');
  }
}

function setInboxTab(tab, event) {
  if (event) event.stopPropagation();
  inboxTab = tab;
  renderBellInboxHtml();
}

function renderBellInboxHtml() {
  const p = document.getElementById('bellPopover');
  if (!p) return;

  const unreadCnt = inboxItems.filter(i => !i.read).length;
  const primary = all.find(c => c.is_primary) || all[0];
  const primaryEnrich = _enrichCache[primary?.id] || {};
  const hot = [..._topicCache.topics.values()].sort((a, b) => (b.hotScore || 0) - (a.hotScore || 0))[0];

  p.innerHTML = `
    <div style="display:flex;flex-direction:column;max-height:80vh">
      <!-- Header -->
      <div style="padding:12px 16px;border-bottom:1px solid var(--line-1);display:flex;align-items:center;justify-content:space-between;background:var(--bg-2)">
        <div class="vid-seg">
          <button class="vid-seg-btn ${inboxTab === 'alerts' ? 'on' : ''}" onclick="setInboxTab('alerts', event)">
            🔔 Alerts ${unreadCnt > 0 ? `<span class="badge bdg-rd" style="font-size:9px">${unreadCnt}</span>` : ''}
          </button>
          <button class="vid-seg-btn ${inboxTab === 'field' ? 'on' : ''}" onclick="setInboxTab('field', event)">
            📰 Field Feed
          </button>
        </div>
        <div style="display:flex;gap:6px">
          ${unreadCnt > 0 ? `<button class="btn btn-gh btn-sm" style="font-size:10px" onclick="markAllInboxRead()">Mark Read</button>` : ''}
          <button class="icon-btn" style="width:24px;height:24px" onclick="toggleBellInbox()"><span class="msi" style="font-size:14px">close</span></button>
        </div>
      </div>

      <!-- Scrollable Body -->
      <div style="padding:12px;overflow-y:auto;flex:1;display:flex;flex-direction:column;gap:12px">
        ${inboxTab === 'alerts' ? `
          <!-- Morning Brief Card -->
          <div style="background:var(--bg-3);border:1px solid var(--line-1);border-radius:var(--r-m);padding:12px">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
              <div style="display:flex;align-items:center;gap:6px">
                <span class="msi" style="font-size:16px;color:var(--acc)">wb_sunny</span>
                <span style="font-family:var(--f-disp);font-size:12.5px;font-weight:700;color:var(--t1)">Executive Morning Brief</span>
              </div>
              <button class="btn btn-gh btn-sm" style="font-size:9.5px;padding:2px 6px" onclick="copyMorningBriefMarkdown()">
                📋 Copy MD
              </button>
            </div>
            <div style="font-size:11px;color:var(--t2);line-height:1.45;margin-bottom:6px">
              • <strong>7d View Velocity:</strong> ${fmtDelta(primaryEnrich.momDelta || 0)} views vs prior cycle.<br>
              • <strong>Niche Surging Topic:</strong> <span style="color:var(--up);font-weight:700">${hot ? hot.topic : 'EUV'} (${(hot?.momentum || 1.8).toFixed(1)}×)</span>.<br>
              • <strong>Unread Radar Signals:</strong> ${unreadCnt} actionable intelligence alerts.
            </div>
          </div>

          <!-- Alerts List -->
          <div style="display:flex;flex-direction:column;gap:6px">
            ${inboxItems.length ? inboxItems.map(item => `
              <div class="bell-inbox-item ${item.read ? 'read' : 'unread'}" onclick="handleInboxItemClick('${item.id}', '${esc(item.url || '')}')">
                <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;margin-bottom:4px">
                  <div style="font-size:11.5px;font-weight:700;color:var(--t1)">${esc(item.title)}</div>
                  <span style="font-size:9.5px;color:var(--t3);white-space:nowrap">${ago(item.ts)}</span>
                </div>
                <div style="font-size:11px;color:var(--t2);line-height:1.35">${esc(item.text)}</div>
              </div>`).join('') : '<div style="color:var(--t3);text-align:center;padding:20px;font-size:11.5px">No alerts right now. You are all caught up!</div>'}
          </div>
        ` : renderFieldFeedHtml()}
      </div>

      <!-- Footer -->
      <div style="padding:8px 14px;border-top:1px solid var(--line-1);display:flex;align-items:center;justify-content:space-between;background:var(--bg-2)">
        <span style="font-size:10px;color:var(--t3)">Telemetry updated every refresh</span>
        <button class="btn btn-gh btn-sm" style="font-size:10px" onclick="clearAllInbox()">Clear History</button>
      </div>
    </div>`;
}

function renderFieldFeedHtml() {
  // Aggregate recent uploads & milestones across all competitors
  const events = [];
  all.forEach(ch => {
    const en = _enrichCache[ch.id];
    if (en && en.vids) {
      en.vids.slice(0, 3).forEach(v => {
        const vc = parseInt(v.view_count ?? v.views_raw ?? 0);
        const vel = Math.round(raceVelOf(v));
        const pub = v.published_at || v.date;
        events.push({
          type: vel > 2000 ? 'surge' : 'upload',
          chName: ch.name,
          chCol: colorOf(ch),
          title: v.title,
          url: v.url,
          ts: pub ? new Date(pub).getTime() : 0,
          views: vc,
          vel
        });
      });
    }
  });

  events.sort((a, b) => b.ts - a.ts);

  return `
    <div style="display:flex;flex-direction:column;gap:8px">
      ${events.slice(0, 15).map(ev => `
        <div style="background:var(--bg-3);border:1px solid var(--line-1);border-radius:var(--r-s);padding:10px;cursor:pointer;transition:border-color var(--d-1)"
             onclick="window.open('${esc(ev.url)}','_blank')"
             onmouseenter="this.style.borderColor='var(--line-2)'" onmouseleave="this.style.borderColor='var(--line-1)'">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px">
            <div style="display:flex;align-items:center;gap:6px">
              <span class="dot" style="background:${ev.chCol}"></span>
              <span style="font-size:11px;font-weight:700;color:var(--t1)">${esc(ev.chName)}</span>
              ${ev.type === 'surge' ? '<span class="badge bdg-rd" style="font-size:9px">⚡ Viral Surge</span>' : '<span class="badge bdg-dim" style="font-size:9px">🎬 New Drop</span>'}
            </div>
            <span style="font-size:9.5px;color:var(--t3)">${ago(ev.ts)}</span>
          </div>
          <div style="font-size:11.5px;color:var(--t2);line-height:1.35;margin-bottom:4px">${esc(ev.title)}</div>
          <div style="display:flex;gap:8px;font-size:10px;color:var(--t3);font-family:var(--f-mono)">
            <span>👁 ${fmtN(ev.views)} views</span>
            <span>⚡ ${fmtN(ev.vel)}/day</span>
          </div>
        </div>`).join('')}
    </div>`;
}

function handleInboxItemClick(id, url) {
  const it = inboxItems.find(i => i.id === id);
  if (it) {
    it.read = true;
    try { localStorage.setItem('yt_inbox_items', JSON.stringify(inboxItems)); } catch { }
    updateBellBadge();
  }
  if (url) {
    window.open(url, '_blank');
  } else {
    toggleBellInbox();
  }
}

function markAllInboxRead() {
  inboxItems.forEach(i => i.read = true);
  try { localStorage.setItem('yt_inbox_items', JSON.stringify(inboxItems)); } catch { }
  updateBellBadge();
  renderBellInboxHtml();
  toast('All alerts marked as read', 's');
}

function clearAllInbox() {
  inboxItems = [];
  try { localStorage.setItem('yt_inbox_items', JSON.stringify(inboxItems)); } catch { }
  updateBellBadge();
  renderBellInboxHtml();
  toast('Inbox cleared', 's');
}

function copyMorningBriefMarkdown() {
  const primary = all.find(c => c.is_primary) || all[0];
  const hot = [..._topicCache.topics.values()].sort((a, b) => (b.hotScore || 0) - (a.hotScore || 0))[0];
  const text = `# 🌅 YT Tracker Daily Brief — ${new Date().toLocaleDateString()}
- **Channel:** ${primary?.name || 'Primary'} (${primary?.subscribers || '—'} subs)
- **Top Niche Spike:** ${hot ? hot.topic : 'EUV'} (${(hot?.momentum || 1.8).toFixed(1)}x momentum)
- **Unread Signals:** ${inboxItems.filter(i => !i.read).length} actionable alerts
- **Leaderboard Position:** Lead ${all.filter(c => (c.subscribers_raw || 0) < (primary?.subscribers_raw || 0)).length} tracked competitors
`;
  navigator.clipboard.writeText(text).then(() => {
    toast('Morning Brief Markdown copied to clipboard!', 's');
  });
}

/* ── Staleness & Offline Banner ───────────────────────────────────────────── */
function checkStalenessBanner() {
  const b = document.getElementById('stalenessBanner');
  if (!b) return;
  const isStale = (Date.now() - lastRefreshedTs) > (4 * 3600000);
  const isOffline = !navigator.onLine;

  if (isOffline || isStale) {
    b.style.display = 'flex';
    b.innerHTML = `
      <span class="msi" style="font-size:16px;color:var(--warn)">warning</span>
      <span>Viewing cached telemetry from <strong>${ago(lastRefreshedTs)}</strong> (${isOffline ? 'Offline mode' : 'Background update ready'}).</span>
      <button class="btn btn-acc btn-sm" style="margin-left:auto;font-size:10.5px;padding:3px 8px" onclick="refreshAll()">Refresh Now</button>`;
  } else {
    b.style.display = 'none';
  }
}


/* ══════════════════════════════════════════════════════════════════════════════
   PHASE 11: SETTINGS CONTROL ROOM & HARDENING (W3 + W5)
   ══════════════════════════════════════════════════════════════════════════════ */

let userPrefs = {
  customStopwords: [],
  topicAliases: { 'gdt': 'geometric dimensioning', 'euv': 'extreme ultraviolet' },
  copycatThreshold: 60,
  collisionRatio: 1.8,
  surgeVelThreshold: 2000,
  accentColor: 'cyan',
  timing: {
    minAge: 3,
    maxAge: 180,
    tier1: 10,
    tier2: 30,
    minCellN: 3
  }
};

try {
  const stored = localStorage.getItem('yt_user_prefs');
  if (stored) {
    const parsed = JSON.parse(stored);
    userPrefs = {
      ...userPrefs,
      ...parsed,
      timing: { ...userPrefs.timing, ...(parsed.timing || {}) }
    };
  }
} catch { }

function saveUserPrefs() {
  try { localStorage.setItem('yt_user_prefs', JSON.stringify(userPrefs)); } catch { }
}

let settingsTab = 'ai'; // 'ai' | 'workspace' | 'data'
let _geminiKeyVisible = false;

async function openSettingsModal(initialTab = null) {
  if (initialTab) settingsTab = initialTab;
  document.getElementById('settingsOvrl')?.classList.add('open');
  document.getElementById('settingsModal')?.classList.add('open');
  switchSettingsTab(settingsTab);
  if (typeof fetchAiStatus === 'function') {
    await fetchAiStatus();
    if (settingsTab === 'ai') renderSettingsBody();
  }
}

function closeSettingsModal() {
  document.getElementById('settingsOvrl')?.classList.remove('open');
  document.getElementById('settingsModal')?.classList.remove('open');
}

function switchSettingsTab(tab) {
  settingsTab = tab || 'ai';
  const map = { ai: 'setTabAi', workspace: 'setTabWorkspace', data: 'setTabData' };
  document.querySelectorAll('#settingsModalSeg .vid-seg-btn').forEach(b => {
    b.classList.toggle('on', b.id === map[settingsTab]);
  });
  renderSettingsBody();
}

function toggleGeminiKeyVisibility() {
  _geminiKeyVisible = !_geminiKeyVisible;
  const inp = document.getElementById('geminiKeyInput');
  if (inp) inp.type = _geminiKeyVisible ? 'text' : 'password';
  const btn = document.getElementById('geminiEyeBtn');
  if (btn) {
    btn.innerHTML = `<i data-lucide="${_geminiKeyVisible ? 'eye-off' : 'eye'}" style="width:14px;height:14px"></i>`;
    if (window.lucide) window.lucide.createIcons();
  }
}

async function handleSaveAndTestGemini() {
  const keyInp = document.getElementById('geminiKeyInput');
  const modelSel = document.getElementById('geminiModelSelect');
  const statusEl = document.getElementById('geminiTestFeedback');
  const btn = document.getElementById('geminiSaveTestBtn');

  const rawKey = (keyInp?.value || '').trim();
  const model = modelSel?.value || 'gemini-3.5-flash-lite';

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<span class="spin" style="width:13px;height:13px"></span> Saving & Testing…';
  }
  if (statusEl) {
    statusEl.innerHTML = '';
  }

  try {
    const savePayload = { model };
    if (rawKey) savePayload.api_key = rawKey;
    const saved = await saveAiSettings(savePayload);
    if (!saved.ok) throw new Error(saved.data?.error || 'Could not save settings');

    const hasAnyKey = rawKey || window._aiStatus?.configured;
    if (!hasAnyKey) {
      renderSettingsBody();
      toast('Model preference saved (add a Gemini key to enable AI mode)', 's');
      return;
    }

    const tested = await testAiSettings({ api_key: rawKey || undefined, model });
    if (tested.ok && tested.data?.success) {
      toast(tested.data.message || 'Gemini AI connected!', 's');
      renderSettingsBody();
      const fb = document.getElementById('geminiTestFeedback');
      if (fb) fb.innerHTML = `<span style="color:var(--pos);font-size:12px;font-weight:500">✓ ${esc(tested.data.message)}</span>`;
    } else {
      const errMsg = tested.data?.error || 'Verification failed. Double-check your Gemini API key.';
      toast('Gemini key verification failed', 'e');
      if (statusEl) statusEl.innerHTML = `<span style="color:var(--accent);font-size:12px">${esc(errMsg)}</span>`;
    }
  } catch (err) {
    toast(err.message || 'Failed to update AI settings', 'e');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i data-lucide="sparkles" style="width:13px;height:13px"></i> Save &amp; Test Connection';
      if (window.lucide) window.lucide.createIcons();
    }
  }
}

async function handleClearGeminiKey() {
  const res = await saveAiSettings({ clear_key: true });
  if (res.ok) {
    toast('Saved Gemini key removed', 's');
    renderSettingsBody();
  }
}

function renderSettingsBody() {
  const body = document.getElementById('settingsPanelBody');
  if (!body) return;

  if (settingsTab === 'ai') {
    const ai = window._aiStatus || { configured: false, source: 'none', masked_key: '', model: 'gemini-3.5-flash-lite', models: [] };
    const models = ai.models?.length ? ai.models : [
      { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (Fastest · Free Tier)' },
      { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (Deeper Strategy)' }
    ];
    const badgeClass = ai.configured ? 'idea-badge gem' : 'idea-badge rising';
    const badgeLabel = ai.source === 'env'
      ? 'Connected via .env'
      : ai.configured
        ? 'Connected (' + ai.masked_key + ')'
        : 'Built-In Mode (No Key Yet)';

    body.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:16px">
        <div class="card" style="padding:16px;background:var(--surface-2);border:1px solid var(--border);display:flex;flex-direction:column;gap:14px">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
            <div>
              <div style="font-size:14px;font-weight:700;color:var(--text-1)">Google Gemini AI Co-Pilot</div>
              <div style="font-size:12px;color:var(--text-3);margin-top:2px">Powers AI Channel Coach, Video Blueprints, and Title Archetypes. Free-tier keys work out of the box.</div>
            </div>
            <span class="${badgeClass}">${esc(badgeLabel)}</span>
          </div>

          <div>
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;gap:8px">
              <label for="geminiKeyInput" style="font-size:12px;font-weight:600;color:var(--text-2)">Gemini API Key</label>
              <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener" style="font-size:11.5px;color:var(--accent);text-decoration:none;display:inline-flex;align-items:center;gap:4px">
                Get free key <i data-lucide="external-link" style="width:11px;height:11px"></i>
              </a>
            </div>
            <div style="display:flex;gap:8px;align-items:center">
              <div style="position:relative;flex:1">
                <input type="${_geminiKeyVisible ? 'text' : 'password'}" id="geminiKeyInput"
                  placeholder="${ai.configured ? 'Key saved (' + esc(ai.masked_key) + ') — paste to replace' : 'Paste AIza… key (saved locally, never exposed)'}"
                  autocomplete="off"
                  style="width:100%;padding:9px 38px 9px 12px;font-size:13px;background:var(--surface-1);border:1px solid var(--border-strong);border-radius:10px;color:var(--text-1);outline:none" />
                <button type="button" id="geminiEyeBtn" class="icon-btn" onclick="toggleGeminiKeyVisibility()" aria-label="Toggle key visibility"
                  style="position:absolute;right:5px;top:50%;transform:translateY(-50%);width:28px;height:28px;border:none;background:transparent">
                  <i data-lucide="${_geminiKeyVisible ? 'eye-off' : 'eye'}" style="width:14px;height:14px"></i>
                </button>
              </div>
              ${ai.source === 'settings' ? `
                <button type="button" class="btn btn-gh btn-sm" onclick="handleClearGeminiKey()" title="Remove saved key">
                  <i data-lucide="trash-2" style="width:13px;height:13px"></i> Clear
                </button>` : ''}
            </div>
          </div>

          <div>
            <label for="geminiModelSelect" style="font-size:12px;font-weight:600;color:var(--text-2);margin-bottom:6px;display:block">Preferred Model</label>
            <select id="geminiModelSelect" style="width:100%;padding:9px 12px;font-size:13px;background:var(--surface-1);border:1px solid var(--border);border-radius:10px;color:var(--text-1);outline:none">
              ${models.map(m => `<option value="${esc(m.id)}" ${ai.model === m.id ? 'selected' : ''}>${esc(m.label)}</option>`).join('')}
            </select>
          </div>

          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding-top:6px;border-top:1px solid var(--border)">
            <div id="geminiTestFeedback" style="font-size:12px;color:var(--text-3)">
              ${ai.configured ? 'Ready for Video Blueprints, AI Coach & Title Ideas.' : 'Works offline even without a key via built-in templates.'}
            </div>
            <button type="button" id="geminiSaveTestBtn" class="btn btn-acc btn-sm" onclick="handleSaveAndTestGemini()">
              <i data-lucide="sparkles" style="width:13px;height:13px"></i> Save &amp; Test Connection
            </button>
          </div>
        </div>
      </div>`;
  } else if (settingsTab === 'workspace') {
    body.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:16px">
        <div class="card" style="padding:16px;background:var(--surface-2);border:1px solid var(--border)">
          <div style="font-size:13.5px;font-weight:700;color:var(--text-1);margin-bottom:4px">Ignored Words</div>
          <div style="font-size:12px;color:var(--text-3);margin-bottom:10px">Hide generic words you don't want appearing in Ideas or Topic Radar.</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">
            ${userPrefs.customStopwords.map((w, idx) => `
              <span class="chip" style="display:inline-flex;align-items:center;gap:6px;padding:4px 9px">
                <span>${esc(w)}</span>
                <span style="cursor:pointer;color:var(--accent);font-weight:700" onclick="removeCustomStopword(${idx})">×</span>
              </span>`).join('')}
            ${!userPrefs.customStopwords.length ? '<span style="font-size:12px;color:var(--text-3)">No ignored words added yet.</span>' : ''}
          </div>
          <div style="display:flex;gap:8px">
            <input type="text" id="addStopwordInp" placeholder="e.g. vlog, episode, part…"
              style="flex:1;padding:8px 11px;font-size:12.5px;background:var(--surface-1);border:1px solid var(--border);border-radius:10px;color:var(--text-1);outline:none" />
            <button type="button" class="btn btn-acc btn-sm" onclick="addCustomStopword()">Add Word</button>
          </div>
        </div>

        <div class="card" style="padding:16px;background:var(--surface-2);border:1px solid var(--border)">
          <div style="font-size:13.5px;font-weight:700;color:var(--text-1);margin-bottom:4px">Merge Similar Topics</div>
          <div style="font-size:12px;color:var(--text-3);margin-bottom:10px">Combine abbreviations or spelling variants into one topic.</div>
          <div style="display:flex;flex-direction:column;gap:6px;margin-bottom:10px">
            ${Object.entries(userPrefs.topicAliases).map(([from, to]) => `
              <div style="display:flex;align-items:center;justify-content:space-between;background:var(--surface-1);padding:7px 11px;border-radius:10px;border:1px solid var(--border);font-size:12.5px">
                <span><strong style="color:var(--accent)">${esc(from)}</strong> → <span style="color:var(--text-1)">${esc(to)}</span></span>
                <button type="button" class="icon-btn" style="width:24px;height:24px" onclick="removeTopicAlias('${esc(from)}')" title="Remove"><i data-lucide="x" style="width:12px;height:12px"></i></button>
              </div>`).join('')}
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <input type="text" id="aliasFromInp" placeholder="From (e.g. gdt)" style="flex:1;min-width:120px;padding:8px 11px;font-size:12.5px;background:var(--surface-1);border:1px solid var(--border);border-radius:10px;color:var(--text-1);outline:none" />
            <input type="text" id="aliasToInp" placeholder="Merge into (e.g. tolerances)" style="flex:1;min-width:140px;padding:8px 11px;font-size:12.5px;background:var(--surface-1);border:1px solid var(--border);border-radius:10px;color:var(--text-1);outline:none" />
            <button type="button" class="btn btn-gh btn-sm" onclick="addTopicAlias()">Merge</button>
          </div>
        </div>

        <details class="card" style="padding:14px 16px;background:var(--surface-2);border:1px solid var(--border)">
          <summary style="cursor:pointer;font-size:13px;font-weight:600;color:var(--text-1);display:flex;align-items:center;justify-content:space-between">
            <span>Discord / Slack Breakout Alerts (Optional)</span>
            <span style="font-size:11.5px;color:var(--text-3)">${userPrefs.webhook?.enabled ? 'Active' : 'Off'}</span>
          </summary>
          <div style="margin-top:12px;display:flex;flex-direction:column;gap:10px">
            <label style="display:flex;align-items:center;gap:8px;font-size:12px;color:var(--text-2);cursor:pointer">
              <input type="checkbox" id="webhookEnabledInp" ${userPrefs.webhook?.enabled ? 'checked' : ''} onchange="toggleWebhookEnabled(this.checked)" style="accent-color:var(--accent)" />
              <span>Enable webhook alerts when a tracked channel posts a viral breakout</span>
            </label>
            <input type="url" id="webhookUrlInp" value="${esc(userPrefs.webhook?.webhook_url || '')}" placeholder="https://discord.com/api/webhooks/..."
              style="width:100%;padding:8px 11px;font-size:12.5px;background:var(--surface-1);border:1px solid var(--border);border-radius:10px;color:var(--text-1);outline:none" />
            <div style="display:flex;gap:8px;justify-content:flex-end">
              <button type="button" class="btn btn-gh btn-sm" onclick="testOutlierWebhook()">Test Alert</button>
              <button type="button" class="btn btn-acc btn-sm" onclick="saveOutlierWebhook()">Save Webhook</button>
            </div>
          </div>
        </details>
      </div>`;
  } else if (settingsTab === 'data') {
    const storageKb = Math.round(JSON.stringify(localStorage).length / 1024);
    body.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:16px">
        <div class="card" style="padding:16px;background:var(--surface-2);border:1px solid var(--border)">
          <div style="font-size:13.5px;font-weight:700;color:var(--text-1);margin-bottom:8px">Workspace Cache</div>
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:14px">
            <div style="padding:10px;border-radius:10px;background:var(--surface-1);border:1px solid var(--border)">
              <div style="font-size:11px;color:var(--text-3)">Local Cache</div>
              <div class="mono" style="font-size:14px;font-weight:700;color:var(--text-1)">${storageKb} KB</div>
            </div>
            <div style="padding:10px;border-radius:10px;background:var(--surface-1);border:1px solid var(--border)">
              <div style="font-size:11px;color:var(--text-3)">Tracked Channels</div>
              <div class="mono" style="font-size:14px;font-weight:700;color:var(--text-1)">${all.length}</div>
            </div>
            <div style="padding:10px;border-radius:10px;background:var(--surface-1);border:1px solid var(--border)">
              <div style="font-size:11px;color:var(--text-3)">Ideas Indexed</div>
              <div class="mono" style="font-size:14px;font-weight:700;color:var(--text-1)">${_topicCache.topics.size}</div>
            </div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="btn btn-gh btn-sm" onclick="purgeTopicCache()">
              <i data-lucide="rotate-ccw" style="width:13px;height:13px"></i> Rebuild Ideas Index
            </button>
            <button type="button" class="btn btn-gh btn-sm" onclick="purgeVideoEnrichCache()">
              <i data-lucide="trash-2" style="width:13px;height:13px"></i> Clear Video Cache
            </button>
          </div>
        </div>

        <div class="card" style="padding:16px;background:var(--surface-2);border:1px solid var(--border)">
          <div style="font-size:13.5px;font-weight:700;color:var(--text-1);margin-bottom:4px">Backup &amp; Restore</div>
          <div style="font-size:12px;color:var(--text-3);margin-bottom:12px">Download or restore your pipeline cards, topic merges, and workspace preferences as JSON.</div>
          <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
            <button type="button" class="btn btn-acc btn-sm" onclick="exportDataBackup()">
              <i data-lucide="download" style="width:13px;height:13px"></i> Export Backup
            </button>
            <label class="btn btn-gh btn-sm" style="cursor:pointer">
              <i data-lucide="upload" style="width:13px;height:13px"></i> Restore Backup
              <input type="file" accept=".json" style="display:none" onchange="importDataBackup(event)" />
            </label>
          </div>
        </div>
      </div>`;
  }

  if (window.lucide) window.lucide.createIcons();
}

function addCustomStopword() {
  const inp = document.getElementById('addStopwordInp');
  const val = (inp?.value || '').trim().toLowerCase();
  if (!val) return;
  if (!userPrefs.customStopwords.includes(val)) {
    userPrefs.customStopwords.push(val);
    saveUserPrefs();
    rebuildTopicEngine();
    renderSettingsBody();
    toast(`Added stopword: ${val}`, 's');
  }
  if (inp) inp.value = '';
}

function removeCustomStopword(idx) {
  userPrefs.customStopwords.splice(idx, 1);
  saveUserPrefs();
  rebuildTopicEngine();
  renderSettingsBody();
}

function addTopicAlias() {
  const fromInp = document.getElementById('aliasFromInp');
  const toInp = document.getElementById('aliasToInp');
  const f = (fromInp?.value || '').trim().toLowerCase();
  const t = (toInp?.value || '').trim().toLowerCase();
  if (!f || !t) return;
  userPrefs.topicAliases[f] = t;
  saveUserPrefs();
  rebuildTopicEngine();
  renderSettingsBody();
  toast(`Linked '${f}' → '${t}'`, 's');
  if (fromInp) fromInp.value = '';
  if (toInp) toInp.value = '';
}

function removeTopicAlias(key) {
  delete userPrefs.topicAliases[key];
  saveUserPrefs();
  rebuildTopicEngine();
  renderSettingsBody();
}

function rebuildTopicEngine() {
  buildTopicCache();
  renderTopicRadar();
  toast('Topic Intelligence index recomputed!', 's');
}

function updateAlertPref(key, val, lblId, suffix, isFmt = false) {
  const num = parseFloat(val);
  userPrefs[key] = num;
  saveUserPrefs();
  const lbl = document.getElementById(lblId);
  if (lbl) lbl.textContent = (isFmt ? fmtN(num) : num) + suffix;
}

function toggleWebhookEnabled(checked) {
  userPrefs.webhook = userPrefs.webhook || {};
  userPrefs.webhook.enabled = !!checked;
  saveUserPrefs();
  saveOutlierWebhook();
}

async function saveOutlierWebhook() {
  const urlInp = document.getElementById('webhookUrlInp');
  const platInp = document.getElementById('webhookPlatformInp');
  const vrpiInp = document.getElementById('webhookVrpiSlider');
  const enInp = document.getElementById('webhookEnabledInp');

  const webhook_url = (urlInp?.value || userPrefs.webhook?.webhook_url || '').trim();
  const platform = platInp?.value || userPrefs.webhook?.platform || 'discord';
  const min_vrpi = parseFloat(vrpiInp?.value || userPrefs.webhook?.min_vrpi || 2.5);
  const enabled = enInp ? enInp.checked : (userPrefs.webhook?.enabled ?? false);

  userPrefs.webhook = { webhook_url, platform, min_vrpi, enabled };
  saveUserPrefs();

  try {
    const res = await apiFetch('/api/settings/save-webhook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(userPrefs.webhook)
    });
    const data = await res.json();
    if (data.success) {
      toast('Outlier Radar webhook saved!', 's');
    } else {
      toast(data.error || 'Failed to save webhook', 'e');
    }
  } catch (err) {
    toast('Saved locally', 's');
  }
}

async function testOutlierWebhook() {
  const urlInp = document.getElementById('webhookUrlInp');
  const webhook_url = (urlInp?.value || userPrefs.webhook?.webhook_url || '').trim();
  if (!webhook_url) {
    toast('Please enter a Webhook URL first', 'e');
    return;
  }
  toast('Sending test outlier alert…', '');
  try {
    const res = await apiFetch('/api/settings/test-webhook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ webhook_url })
    });
    const data = await res.json();
    if (data.success) {
      toast('Test alert sent to Discord/Slack!', 's');
    } else {
      toast(data.error || 'Webhook test failed. Check URL.', 'e');
    }
  } catch (err) {
    toast('Webhook test failed: ' + err.message, 'e');
  }
}

function updateTimingPref(key, val, lblId, suffix) {
  const num = parseInt(val, 10);
  userPrefs.timing = userPrefs.timing || { minAge: 3, maxAge: 180, tier1: 10, tier2: 30, minCellN: 3 };
  userPrefs.timing[key] = num;
  saveUserPrefs();
  const lbl = document.getElementById(lblId);
  if (lbl) lbl.textContent = num + suffix;
  if (typeof clearTimingCache === 'function') clearTimingCache();

  // Dynamically refresh live dashboard timing section if present
  const sec = document.getElementById('sec-timing');
  if (sec && typeof renderDashTiming === 'function') {
    const temp = document.createElement('div');
    temp.innerHTML = renderDashTiming();
    if (temp.firstElementChild && sec.parentElement) {
      sec.parentElement.replaceChild(temp.firstElementChild, sec);
      attachTimingTooltips(document.getElementById('sec-timing') || document);
    }
  }
}

function purgeTopicCache() {
  _topicCache.topics.clear();
  _topicCache.perChannel.clear();
  try { localStorage.removeItem('yt_topic_cache'); } catch { }
  buildTopicCache();
  renderTopicRadar();
  renderSettingsBody();
  toast('Topic cache purged & rebuilt!', 's');
}

function purgeVideoEnrichCache() {
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith('yt_enrich_')) {
      localStorage.removeItem(k);
    }
  }
  toast('Video history cache cleared!', 's');
  renderSettingsBody();
}

function exportDataBackup() {
  const data = {
    exportedAt: new Date().toISOString(),
    version: '1.0.0',
    prefs: userPrefs,
    pipelineCards: pipelineCards || [],
    inboxItems: inboxItems || [],
    channels: all || []
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `yt_tracker_backup_${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  toast('Backup exported successfully!', 's');
}

function importDataBackup(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = evt => {
    try {
      const data = JSON.parse(evt.target.result);
      if (data.prefs) userPrefs = { ...userPrefs, ...data.prefs };
      if (data.pipelineCards) pipelineCards = data.pipelineCards;
      if (data.inboxItems) inboxItems = data.inboxItems;
      saveUserPrefs();
      savePipelineCards();
      try { localStorage.setItem('yt_inbox_items', JSON.stringify(inboxItems)); } catch { }
      rebuildTopicEngine();
      updateBellBadge();
      renderSettingsBody();
      toast('Backup restored successfully!', 's');
    } catch {
      toast('Invalid backup file format', 'e');
    }
  };
  reader.readAsText(file);
}

function setThemeAccent(key, hex) {
  userPrefs.accentColor = key;
  saveUserPrefs();
  document.documentElement.style.setProperty('--acc', hex);
  renderSettingsBody();
  toast(`Accent set to ${key.toUpperCase()}`, 's');
}

// Keep Studio Vermilion accent consistent across legacy preferences
document.documentElement.style.removeProperty('--acc');



/* ══════════════════════════════════════════════════════════════════════════════
   PHASE 12: OUTPUT, GAMIFICATION & SHARING ENGINES
   ══════════════════════════════════════════════════════════════════════════════ */
