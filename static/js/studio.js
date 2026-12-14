/* ══════════════════════════════════════════════════════════════════════════════
   YT TRACKER — CREATOR STUDIO & CONTENT PIPELINE ENGINE
   ══════════════════════════════════════════════════════════════════════════════ */

function savePipelineCards() {
  try { localStorage.setItem('yt_pipeline_cards', JSON.stringify(pipelineCards)); } catch { }
  const tabCountEl = document.getElementById('studioPipelineTabCount');
  if (tabCountEl) tabCountEl.textContent = pipelineCards.filter(c => c.stage !== 'published').length;
}

let _blueprintState = { topic: '', title: '', format: 'tutorial', loading: false, result: null };

function renderStudio() {
  const el = document.getElementById('studioMain');
  if (!el) return;

  buildTopicCache();

  el.innerHTML = `
    <div style="max-width:1320px;margin:0 auto">
      <section class="cinema-hero cinema-hero-compact">
        <img class="cinema-hero-bg" src="static/img/studio-lens-bg.jpg" alt="" />
        <div class="cinema-hero-content">
          <div class="cinema-kicker"><span class="live-dot"></span> Packaging & Production</div>
          <h1 class="cinema-title">Creator <span class="serif-em">Studio</span></h1>
          <p class="cinema-sub scroll-fill-text">Sharpen your title before the 50-character mobile cutoff, generate complete video blueprints, and track every upload to publish.</p>
        </div>
        <div class="cinema-hero-actions">
          <div class="vid-seg" role="tablist" aria-label="Studio workspace tabs">
            <button type="button" class="vid-seg-btn ${studioSubTab === 'lab' ? 'on' : ''}" data-studio-tab="lab" onclick="setStudioSubTab('lab')">
              <i data-lucide="pen-tool" style="width:13px;height:13px"></i> Title Sculptor
            </button>
            <button type="button" class="vid-seg-btn ${studioSubTab === 'blueprint' ? 'on' : ''}" data-studio-tab="blueprint" onclick="setStudioSubTab('blueprint')">
              <i data-lucide="file-text" style="width:13px;height:13px"></i> Video Blueprint
            </button>
            <button type="button" class="vid-seg-btn ${studioSubTab === 'pipeline' ? 'on' : ''}" data-studio-tab="pipeline" onclick="setStudioSubTab('pipeline')">
              <i data-lucide="kanban" style="width:13px;height:13px"></i> My Pipeline (<span id="studioPipelineTabCount">${pipelineCards.filter(c => c.stage !== 'published').length}</span>)
            </button>
          </div>
        </div>
      </section>

      <div id="studioSubPanel" class="studio-panel-anim">
        ${studioSubTab === 'blueprint' ? renderStudioBlueprintHtml() : studioSubTab === 'pipeline' ? renderStudioPipelineHtml() : renderStudioLabHtml()}
      </div>
    </div>`;

  if (window.lucide) window.lucide.createIcons();
  if (window.Reveal && typeof window.Reveal.init === 'function') {
    window.Reveal.init();
  }
}

function setStudioSubTab(tab) {
  studioSubTab = tab;
  document.querySelectorAll('#studioMain .vid-seg-btn').forEach(b => {
    b.classList.toggle('on', b.dataset.studioTab === tab);
  });
  const p = document.getElementById('studioSubPanel');
  if (p) {
    p.classList.remove('studio-panel-anim');
    void p.offsetWidth;
    p.classList.add('studio-panel-anim');
    p.innerHTML = tab === 'blueprint' ? renderStudioBlueprintHtml() : tab === 'pipeline' ? renderStudioPipelineHtml() : renderStudioLabHtml();
    if (window.lucide) window.lucide.createIcons();
    if (window.Reveal && typeof window.Reveal.init === 'function') {
      window.Reveal.init();
    }
  }
}

function openBlueprintWithTopic(topic, title = '') {
  _blueprintState.topic = String(topic || '').trim();
  _blueprintState.title = String(title || '').trim();
  studioSubTab = 'blueprint';
  if (typeof sp === 'function') sp('studio');
  setTimeout(() => generateVideoBlueprint(), 80);
}

/* ── S1. Title Lab Scorer ─────────────────────────────────────────────────── */
function scoreTitle(title) {
  const t = (title || '').trim();
  const len = t.length;

  // 1. Length (25 pts)
  let lenScore = 0;
  let lenFeedback = '';
  if (len >= 40 && len <= 60) {
    lenScore = 25;
    lenFeedback = 'Optimal character length (40–60 chars for mobile + search)';
  } else if ((len >= 30 && len < 40) || (len > 60 && len <= 70)) {
    lenScore = 18;
    lenFeedback = len < 40 ? 'Slightly short (consider adding power context)' : 'Slightly long (may truncate on mobile)';
  } else if (len > 0 && len < 30) {
    lenScore = 10;
    lenFeedback = 'Too short: missing context or keywords';
  } else if (len > 70) {
    lenScore = 8;
    lenFeedback = 'Too long: title will truncate in YouTube browse feeds';
  } else {
    lenScore = 0;
    lenFeedback = 'Enter a title to score';
  }

  // 2. Topic Match (35 pts)
  const toks = topicTokens(t);
  let matchedTopics = [];
  let topicBonus = 0;
  toks.forEach(tok => {
    const stat = _topicCache.topics.get(tok);
    if (stat) {
      matchedTopics.push({ topic: tok, momentum: stat.momentum || 1, hotScore: stat.hotScore || 0 });
      topicBonus += Math.min(18, 10 * Math.max(1, stat.momentum || 1));
    }
  });
  const topicScore = Math.min(35, Math.round(topicBonus));

  // 3. Hook & Power Words (25 pts)
  let hookScore = 0;
  const hasNum = /\b\d+\b/.test(t);
  const hasBrackets = /(\[|\(|\)|\])/.test(t);
  const hasPowerWord = /\b(how|why|secret|secrets|never|ultimate|masterclass|explained|truth|stop|fast|guide|pro|mistakes|best|worst|vs|real|built|build|break|making|first|full|revolution|future|revealed)\b/i.test(t);

  if (hasNum) hookScore += 8;
  if (hasBrackets) hookScore += 8;
  if (hasPowerWord) hookScore += 9;

  // 4. Structure & Word Count (15 pts)
  const words = t.split(/\s+/).filter(Boolean);
  let structScore = 0;
  if (words.length >= 5 && words.length <= 12) structScore += 10;
  else if (words.length >= 3) structScore += 5;
  if (/^[A-Z0-9]/.test(t)) structScore += 5;

  const totalScore = Math.min(100, lenScore + topicScore + hookScore + structScore);

  // Suggested niche keywords (always surface best relevant tokens from tracked niche)
  const titleToks = new Set(toks);
  const missingHotTokens = [..._topicCache.topics.values()]
    .filter(stat => stat.topic && stat.topic.length >= 3 && !titleToks.has(stat.topic) && !t.toLowerCase().includes(stat.topic.toLowerCase()))
    .sort((a, b) => (b.n >= 2 ? 1 : 0) - (a.n >= 2 ? 1 : 0) || ((b.momentum || 0) >= 1.1 ? 1 : 0) - ((a.momentum || 0) >= 1.1 ? 1 : 0) || (b.blueOceanScore || 0) - (a.blueOceanScore || 0) || (b.avgViews || 0) - (a.avgViews || 0))
    .slice(0, 6);

  // Mobile Fold & Hook Position Analysis (Phase 2)
  let hookIndex = -1;
  const powerMatch = t.match(/\b(how|why|secret|secrets|never|ultimate|masterclass|explained|truth|stop|fast|guide|pro|mistakes|best|worst|vs|real|built|build|break|making|first|full|revolution|future|revealed)\b/i);
  if (powerMatch && powerMatch.index !== undefined) {
    hookIndex = powerMatch.index;
  } else {
    const numMatch = t.match(/\b\d+\b/);
    if (numMatch && numMatch.index !== undefined) hookIndex = numMatch.index;
    else {
      const bMatch = t.match(/(\[|\(|\)|\])/);
      if (bMatch && bMatch.index !== undefined) hookIndex = bMatch.index;
    }
  }

  const isHookBeforeFold = hookIndex === -1 || hookIndex <= 48;
  const visibleTitle = t.slice(0, 50);
  const truncatedTitle = t.length > 50 ? t.slice(50) : '';
  const hasTruncation = t.length > 50;

  return {
    score: totalScore,
    len,
    lenScore,
    lenFeedback,
    topicScore,
    matchedTopics,
    hookScore,
    hasNum,
    hasBrackets,
    hasPowerWord,
    structScore,
    wordCount: words.length,
    missingHotTokens,
    hookIndex,
    isHookBeforeFold,
    visibleTitle,
    truncatedTitle,
    hasTruncation
  };
}

let _titleLabAbortCtrl = null;

async function syncTitleIntelligenceAsync(title) {
  if (!title || !title.trim()) return;
  if (_titleLabAbortCtrl) {
    try { _titleLabAbortCtrl.abort(); } catch { }
  }
  _titleLabAbortCtrl = new AbortController();
  const signal = _titleLabAbortCtrl.signal;

  try {
    const res = await fetch('/api/intelligence/score-title', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: title.trim() }),
      signal
    });
    if (!res.ok) return;
    const data = await res.json();
    if (data && data.success && titleLabDraft === title) {
      const scoreNumEl = document.getElementById('tlScoreNum');
      if (scoreNumEl && data.score) {
        // Smoothly blend AI verified score
        scoreNumEl.title = `AI Verified Score: ${data.score}/100`;
      }
    }
  } catch (err) {
    if (err.name === 'AbortError') return;
  }
}

function onTitleLabInput(val) {
  titleLabDraft = val;
  const res = scoreTitle(val);

  // Update Score Badge & Dial
  const scoreNumEl = document.getElementById('tlScoreNum');
  const scoreRatingEl = document.getElementById('tlScoreRating');
  const lenCountEl = document.getElementById('tlLenCount');
  const lenFillEl = document.getElementById('tlLenFill');
  const meterTopicEl = document.getElementById('tlMeterTopic');
  const meterHookEl = document.getElementById('tlMeterHook');
  const meterLenEl = document.getElementById('tlMeterLen');
  const meterStructEl = document.getElementById('tlMeterStruct');
  const labelTopicEl = document.getElementById('tlLabelTopic');
  const labelHookEl = document.getElementById('tlLabelHook');
  const labelLenEl = document.getElementById('tlLabelLen');
  const labelStructEl = document.getElementById('tlLabelStruct');
  const feedbackEl = document.getElementById('tlFeedback');
  const tokensWrapEl = document.getElementById('tlMissingTokensWrap');

  if (scoreNumEl) scoreNumEl.textContent = res.score;
  if (scoreRatingEl) {
    const ratingText = res.score >= 85 ? 'Strong' : res.score >= 65 ? 'Good' : res.score >= 45 ? 'Fair' : 'Needs Work';
    const ratingColor = res.score >= 65 ? 'var(--pos)' : res.score >= 45 ? 'var(--warn)' : 'var(--text-3)';
    scoreRatingEl.textContent = ratingText;
    scoreRatingEl.style.color = ratingColor;
  }
  if (lenCountEl) lenCountEl.textContent = `${res.len} / 60 chars`;
  if (lenFillEl) {
    const pct = Math.min(100, Math.round((res.len / 80) * 100));
    lenFillEl.style.width = pct + '%';
    lenFillEl.style.background = (res.len >= 40 && res.len <= 60) ? 'var(--pos)' : (res.len >= 30 && res.len <= 70) ? 'var(--warn)' : 'var(--accent)';
  }
  if (meterTopicEl) meterTopicEl.style.width = Math.round((res.topicScore / 35) * 100) + '%';
  if (meterHookEl) meterHookEl.style.width = Math.round((res.hookScore / 25) * 100) + '%';
  if (meterLenEl) meterLenEl.style.width = Math.round((res.lenScore / 25) * 100) + '%';
  if (meterStructEl) meterStructEl.style.width = Math.round((res.structScore / 15) * 100) + '%';
  if (labelLenEl) labelLenEl.textContent = `Length (${res.lenScore}/25)`;
  if (labelTopicEl) labelTopicEl.textContent = `Niche Fit (${res.topicScore}/35)`;
  if (labelHookEl) labelHookEl.textContent = `Curiosity Hook (${res.hookScore}/25)`;
  if (labelStructEl) labelStructEl.textContent = `Clarity (${res.structScore}/15)`;
  if (feedbackEl) feedbackEl.textContent = res.lenFeedback;
  if (tokensWrapEl) {
    tokensWrapEl.innerHTML = res.missingHotTokens.length
      ? res.missingHotTokens.map(tok => `<button type="button" class="btn btn-gh btn-sm" style="padding:4px 9px;font-size:11.5px" onclick="appendTokenToTitle('${esc(tok.topic)}')">+ ${esc(tok.topic)}</button>`).join('')
      : '<span style="font-size:12px;color:var(--text-3)">Track competitor videos in Competitors to see niche keywords here.</span>';
  }

  // Real-time Mobile Feed Simulator updates
  const mobileThumbTextEl = document.getElementById('ytMobileThumbText');
  const mobileTitlePrevEl = document.getElementById('ytMobileTitlePreview');
  const mobileHookDiagEl = document.getElementById('ytMobileHookDiag');

  if (mobileThumbTextEl) {
    const topTok = res.matchedTopics[0]?.topic || (res.wordCount > 0 ? val.trim().split(/\s+/)[0] : 'YOUR CONCEPT');
    mobileThumbTextEl.textContent = topTok.toUpperCase();
  }

  if (mobileTitlePrevEl) {
    mobileTitlePrevEl.innerHTML = `
      <span class="yt-mobile-title-visible">${esc(res.visibleTitle || 'Draft Video Title')}</span>${res.hasTruncation ? `<span class="yt-mobile-title-fold-marker">✂️ fold</span><span class="yt-mobile-title-truncated">${esc(res.truncatedTitle)}</span>` : ''}`;
  }

  if (mobileHookDiagEl) {
    const isPass = !res.hasTruncation || res.isHookBeforeFold;
    mobileHookDiagEl.className = `yt-mobile-hook-diag ${isPass ? 'pass' : 'warn'}`;
    const iconName = isPass ? 'check-circle-2' : 'alert-triangle';
    const msg = !res.hasTruncation
      ? 'Full title is visible on mobile feeds without truncation.'
      : res.isHookBeforeFold
        ? 'Your main hook lands before the 50-character mobile cutoff.'
        : 'Your main hook appears after character 50 — consider front-loading it.';
    mobileHookDiagEl.innerHTML = `<i data-lucide="${iconName}" style="width:14px;height:14px;flex-shrink:0"></i><span id="ytMobileHookDiagText">${msg}</span>`;
    if (window.lucide) window.lucide.createIcons();
  }

  // Trigger non-blocking async backend verification with network cancellation
  syncTitleIntelligenceAsync(val);
}

function appendTokenToTitle(token) {
  const input = document.getElementById('titleLabInput');
  if (!input) return;
  const cur = input.value.trim();
  const next = cur ? `${cur} ${token}` : token;
  input.value = next;
  input.focus();
  onTitleLabInput(next);
}

function copyTitleLabText() {
  const input = document.getElementById('titleLabInput');
  if (!input || !input.value.trim()) return;
  navigator.clipboard.writeText(input.value.trim()).then(() => {
    toast('Title copied to clipboard', 's');
  });
}

function sendTitleLabToPipeline() {
  const input = document.getElementById('titleLabInput');
  const title = input ? input.value.trim() : titleLabDraft.trim();
  if (!title) { toast('Please enter a title first', 'e'); return; }

  const res = scoreTitle(title);
  const matchedTopic = res.matchedTopics[0]?.topic || 'general';

  const newCard = {
    id: 'card-' + Date.now(),
    title,
    topic: matchedTopic,
    stage: 'idea',
    score: res.score,
    notes: 'Generated from Title Lab',
    createdAt: Date.now()
  };

  pipelineCards.unshift(newCard);
  savePipelineCards();
  toast('Added to pipeline', 's');
  setStudioSubTab('pipeline');
}

/* ── S2. Idea Generator ──────────────────────────────────────────────────── */
function generateStudioIdeas() {
  const primary = all.find(c => c.is_primary) || all[0];
  const { moats, gaps } = computeTopicGaps(primary?.id);
  const validName = s => s && s.length >= 3 && !/^\d+$/.test(s);
  const cleanGaps = gaps.filter(g => validName(g.topic));
  const cleanMoats = moats.filter(m => validName(m.topic));
  const hotTopics = [..._topicCache.topics.values()]
    .filter(t => validName(t.topic))
    .sort((a, b) => (b.blueOceanScore || 0) - (a.blueOceanScore || 0) || (b.hotScore || 0) - (a.hotScore || 0))
    .slice(0, 8);

  const ideas = [];

  if (cleanGaps.length) {
    const g = cleanGaps[0].topic;
    ideas.push({
      id: 'idea-gap-att',
      type: 'gap_attack',
      formula: 'Untapped Angle',
      tag: 'Not on your channel yet',
      title: `${capWords(g)}: Common Mistakes & How to Fix Them`,
      topic: g,
      reason: `Tracked creators average ${fmtN(cleanGaps[0].fieldAvg)} views on "${g}" while you haven't covered it yet.`
    });
  }

  if (cleanMoats.length && hotTopics.length) {
    const m = cleanMoats[0].topic;
    const h = hotTopics.find(t => t.topic !== m);
    if (h) {
      ideas.push({
        id: 'idea-moat-conv',
        type: 'moat_conv',
        formula: 'Crossover Comparison',
        tag: 'Builds on your strengths',
        title: `${capWords(m)} vs ${capWords(h.topic)}: Which Workflow Actually Fits?`,
        topic: m,
        reason: `Pairs one of your strongest topics ("${m}") with active niche interest in "${h.topic}".`
      });
    }
  }

  const primaryEnrich = _enrichCache[primary?.id] || {};
  const myTop = primaryEnrich.vids ? [...primaryEnrich.vids].sort((a, b) => (parseInt(b.view_count ?? b.views_raw ?? 0) || 0) - (parseInt(a.view_count ?? a.views_raw ?? 0) || 0))[0] : null;
  if (myTop) {
    const myTok = (topicTokens(myTop.title || '').find(validName)) || 'Workflow';
    ideas.push({
      id: 'idea-franchise',
      type: 'franchise',
      formula: 'Follow-Up',
      tag: 'Proven with your audience',
      title: `Going Deeper on ${capWords(myTok)}: Practical Walkthrough`,
      topic: myTok,
      reason: `Follows up on your highest-viewed recent video (${fmtN(myTop.view_count ?? myTop.views_raw)} views).`
    });
  }

  if (hotTopics.length >= 1) {
    const ht = hotTopics[0].topic;
    ideas.push({
      id: 'idea-contrarian',
      type: 'contrarian',
      formula: 'Myth vs Reality',
      tag: 'Strong curiosity hook',
      title: `What Most Creators Get Wrong About ${capWords(ht)}`,
      topic: ht,
      reason: `Reframes "${ht}" around a specific lesson viewers rarely hear.`
    });
  }

  if (cleanGaps.length > 1) {
    const g2 = cleanGaps[1].topic;
    ideas.push({
      id: 'idea-mastery',
      type: 'mastery',
      formula: 'Step-by-Step Guide',
      tag: 'Evergreen search potential',
      title: `A Practical Guide to ${capWords(g2)} (Step by Step)`,
      topic: g2,
      reason: `Clear evergreen framing for an uncovered topic in your niche.`
    });
  }

  return ideas;
}

function capWords(str) {
  return (str || '').split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

function useIdeaInTitleLab(title) {
  titleLabDraft = title;
  studioSubTab = 'lab';
  const input = document.getElementById('titleLabInput');
  if (input) {
    input.value = title;
    onTitleLabInput(title);
    input.scrollIntoView({ behavior: 'smooth', block: 'center' });
    input.focus();
  } else {
    renderStudio();
  }
}

function sendIdeaToPipeline(title, topic, score) {
  const newCard = {
    id: 'card-' + Date.now(),
    title,
    topic: topic || 'general',
    stage: 'idea',
    score: score || 90,
    notes: 'Generated from Idea Generator',
    createdAt: Date.now()
  };
  pipelineCards.unshift(newCard);
  savePipelineCards();
  toast('Idea sent to Content Pipeline!', 's');
  setStudioSubTab('pipeline');
}

/* ── S3. Unmet Demand Miner (Void Miner P3) ──────────────────────────────── */
async function runVoidMiner(customQuery = null) {
  const input = document.getElementById('voidMinerInput');
  const q = customQuery !== null ? customQuery : (input ? input.value.trim() : _voidMinerQuery);
  if (!q) {
    toast('Please enter a seed query or topic', 'e');
    return;
  }
  _voidMinerQuery = q;
  _voidMinerLoading = true;
  const container = document.getElementById('voidMinerResultsWrap');
  if (container) {
    container.innerHTML = `
      <div style="padding:32px 16px;text-align:center;color:var(--t3);display:flex;flex-direction:column;align-items:center;gap:10px">
        <div class="spin" style="width:24px;height:24px"></div>
        <div style="font-size:12.5px;font-weight:600;color:var(--t1)">Mining YouTube autocomplete search queries for "${esc(q)}"…</div>
        <div style="font-size:11px">Scanning competitor catalogs to calculate Jaccard title coverage gaps</div>
      </div>`;
  }
  const btn = document.getElementById('voidMinerBtn');
  if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spin" style="width:14px;height:14px"></span> Mining…'; }

  try {
    const res = await fetchAutocompleteVoids(q);
    _voidMinerResults = res.voids || [];
  } catch (err) {
    toast('Void miner failed', 'e');
  } finally {
    _voidMinerLoading = false;
    if (btn) { btn.disabled = false; btn.innerHTML = '<span class="msi">search</span> Mine Autocomplete Voids'; }
    const c = document.getElementById('voidMinerResultsWrap');
    if (c) c.innerHTML = renderVoidMinerResultsHtml();
  }
}

function renderVoidMinerResultsHtml() {
  if (_voidMinerLoading) {
    return `
      <div style="padding:32px 16px;text-align:center;color:var(--t3);display:flex;flex-direction:column;align-items:center;gap:10px">
        <div class="spin" style="width:24px;height:24px"></div>
        <div style="font-size:12.5px;font-weight:600;color:var(--t1)">Mining YouTube autocomplete search voids…</div>
      </div>`;
  }

  if (!_voidMinerResults.length) {
    return `
      <div style="padding:28px 16px;text-align:center;color:var(--t3);font-size:12px;border:1.5px dashed var(--line-1);border-radius:var(--r-m)">
        <span class="msi" style="font-size:28px;color:var(--t4);display:block;margin-bottom:6px">radar</span>
        No search voids mined yet. Enter a seed keyword or click a recommended Blue Ocean topic above!
      </div>`;
  }

  const voidsOnly = _voidMinerResults.filter(v => v.is_void);
  const coveredOnly = _voidMinerResults.filter(v => !v.is_void);

  return `
    <div style="display:flex;flex-direction:column;gap:14px">
      <!-- Voids Count Summary Banner -->
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;padding:10px 14px;background:var(--bg-3);border:1px solid var(--line-1);border-radius:var(--r-s)">
        <div style="font-size:12px;color:var(--t1);font-weight:600">
          Discovered <strong style="color:var(--up)">${voidsOnly.length} Unmet Search Voids</strong> and <strong style="color:var(--t3)">${coveredOnly.length} Competitor Covered Queries</strong> for "${esc(_voidMinerQuery)}"
        </div>
        <button class="btn btn-gh btn-sm" onclick="runVoidMiner('${esc(_voidMinerQuery)}')">
          <span class="msi">refresh</span> Refresh Scraping
        </button>
      </div>

      <!-- Results Grid -->
      <div style="display:grid;grid-template-columns:repeat(auto-fill, minmax(320px, 1fr));gap:12px">
        ${_voidMinerResults.map(item => {
    const isVoid = item.is_void;
    const simPct = Math.round((item.overlap || 0) * 100);
    return `
            <div class="card" style="padding:14px;background:var(--bg-3);border:1.5px solid ${isVoid ? 'rgba(0, 229, 255, 0.35)' : 'var(--line-1)'};border-radius:var(--r-m);display:flex;flex-direction:column;justify-content:space-between;box-shadow:${isVoid ? '0 0 16px rgba(0, 229, 255, 0.08)' : 'none'}">
              <div>
                <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
                  <span class="badge ${isVoid ? 'bdg-gr' : 'bdg-dim'}" style="font-size:9.5px;padding:2px 8px">
                    ${isVoid ? '💎 Unmet Search Void' : '⚔️ Covered by Rival'}
                  </span>
                  <span class="badge bdg-dim" style="font-size:9px">
                    ${item.level === 0 ? 'Seed' : 'Deep L' + item.level}
                  </span>
                </div>
                <div style="font-size:13.5px;font-weight:700;color:var(--t1);line-height:1.35;margin-bottom:6px">
                  "${esc(item.query)}"
                </div>
                ${!isVoid && item.matched_title ? `
                  <div style="font-size:10px;color:var(--t3);margin-bottom:10px;line-height:1.3">
                    Rival Title: <span style="color:var(--t2)">"${esc(item.matched_title.length > 55 ? item.matched_title.slice(0, 55) + '…' : item.matched_title)}"</span> (${simPct}% overlap)
                  </div>` : `
                  <div style="font-size:10px;color:var(--up);margin-bottom:10px;line-height:1.3">
                    ✨ High search autocomplete demand with &lt;40% competitor catalog coverage!
                  </div>`}
              </div>
              <div style="display:flex;align-items:center;gap:6px;padding-top:10px;border-top:1px solid var(--line-1)">
                <button class="btn btn-acc btn-sm" style="flex:1" onclick="openAiTitleSynthesizer('${esc(item.query)}', '${esc(item.query)}')">
                  <span class="msi" style="font-size:14px">auto_awesome</span> ✨ Synthesize Title
                </button>
                <button class="icon-btn" onclick="sendIdeaToPipeline('${esc(item.query)}', '${esc(_voidMinerQuery || 'search_void')}', 92)" title="Add to Content Pipeline">
                  <span class="msi" style="font-size:14px">playlist_add</span>
                </button>
                <button class="icon-btn" onclick="useIdeaInTitleLab('${esc(item.query)}')" title="Test in Title Lab">
                  <span class="msi" style="font-size:14px">science</span>
                </button>
              </div>
            </div>`;
  }).join('')}
      </div>
    </div>`;
}

/* ── S4. AI Title & Packaging Synthesizer Engine (P4) ─────────────────────── */
function renderAiSynthesizerModal() {
  const modal = document.getElementById('aiSynthModal');
  const ovrl = document.getElementById('aiSynthOvrl');
  const content = document.getElementById('aiSynthModalContent');
  if (!modal || !ovrl || !content) return;

  const archetypes = [
    { id: 'all', label: 'All 5 Archetypes', tip: 'packaging_archetypes' },
    { id: 'impossible_feat', label: 'Impossible Feat', tip: 'impossible_feat' },
    { id: 'hidden_flaw', label: 'Hidden Flaw', tip: 'hidden_flaw' },
    { id: 'head_to_head', label: 'Head-to-Head', tip: 'head_to_head' },
    { id: 'zero_to_mastery', label: 'Zero-to-Mastery', tip: 'zero_to_mastery' },
    { id: 'stress_test', label: 'Stress Test', tip: 'stress_test' }
  ];

  content.innerHTML = `
    <div style="padding:22px;background:var(--surface-1);border-radius:var(--r-md);color:var(--text-1)">
      <!-- Modal Header -->
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:18px;border-bottom:1px solid var(--border);padding-bottom:14px">
        <div style="display:flex;align-items:center;gap:10px">
          <div style="width:32px;height:32px;border-radius:var(--r-sm);background:var(--accent-soft);color:var(--accent);border:1px solid rgba(255,59,48,0.28);display:flex;align-items:center;justify-content:center">
            <i data-lucide="sparkles" style="width:18px;height:18px"></i>
          </div>
          <div>
            <div style="font-size:16px;font-weight:600;color:var(--text-1);display:flex;align-items:center;gap:6px" data-tip="ai_synthesizer">
              <span>AI Title & Packaging Synthesizer</span>
            </div>
            <div style="font-size:12px;color:var(--text-3);margin-top:2px">Generates 5 viral packaging archetypes with thumbnail concept blueprints. Zero quota consumption.</div>
          </div>
        </div>
        <button class="icon-btn" aria-label="Close synthesizer" onclick="closeAiSynthesizerModal()"><i data-lucide="x" style="width:16px;height:16px"></i></button>
      </div>

      <!-- Controls Row -->
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:14px">
        <div>
          <label style="font-size:11.5px;font-weight:500;color:var(--text-2);margin-bottom:6px;display:block">Target topic or niche:</label>
          <input type="text" id="aiSynthTopicInput" value="${esc(_aiSynthState.topic)}" placeholder="e.g. Next.js 15, DaVinci Resolve, AutoCAD 3D Rib…"
            style="width:100%;padding:8px 12px;font-size:13px;background:var(--surface-2);border:1px solid var(--border);border-radius:var(--r-sm);color:var(--text-1);outline:none"
            onchange="_aiSynthState.topic = this.value" />
        </div>
        <div>
          <label style="font-size:11.5px;font-weight:500;color:var(--text-2);margin-bottom:6px;display:block">Modifier / angle (optional):</label>
          <input type="text" id="aiSynthAngleInput" value="${esc(_aiSynthState.angle)}" placeholder="e.g. for beginners, after 100 days, $0 budget…"
            style="width:100%;padding:8px 12px;font-size:13px;background:var(--surface-2);border:1px solid var(--border);border-radius:var(--r-sm);color:var(--text-1);outline:none"
            onchange="_aiSynthState.angle = this.value" />
        </div>
      </div>

      <!-- Archetype Segments & Generate Button -->
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:18px">
        <div style="display:flex;align-items:center;gap:6px;overflow-x:auto;max-width:100%;padding-bottom:2px">
          ${archetypes.map(a => `
            <button class="btn btn-gh btn-sm ${_aiSynthState.archetype === a.id ? 'active' : ''}" style="${_aiSynthState.archetype === a.id ? 'background:var(--surface-3);color:var(--text-1);border-color:var(--accent)' : ''}" onclick="setAiSynthArchetype('${a.id}')" data-tip="${a.tip}">
              ${a.label}
            </button>`).join('')}
        </div>
        <button class="btn btn-acc btn-sm" id="aiSynthRunBtn" onclick="executeAiSynthesis()">
          <i data-lucide="sparkles" style="width:13px;height:13px"></i> Synthesize Archetypes
        </button>
      </div>

      <!-- Results Body -->
      <div id="aiSynthResultsWrap" style="max-height:55vh;overflow-y:auto;padding-right:4px">
        ${renderAiSynthResultsBodyHtml()}
      </div>
    </div>`;

  ovrl.classList.add('open');
  modal.classList.add('open');

  if (window.lucide) window.lucide.createIcons();
  if (window.Tooltip && typeof window.Tooltip.init === 'function') {
    window.Tooltip.init();
  }

  if (!_aiSynthState.results.length && !_aiSynthState.loading && _aiSynthState.topic) {
    executeAiSynthesis();
  }
}

function setAiSynthArchetype(arch) {
  _aiSynthState.archetype = arch;
  const topicInp = document.getElementById('aiSynthTopicInput');
  const angleInp = document.getElementById('aiSynthAngleInput');
  if (topicInp) _aiSynthState.topic = topicInp.value;
  if (angleInp) _aiSynthState.angle = angleInp.value;
  renderAiSynthesizerModal();
  executeAiSynthesis();
}

function closeAiSynthesizerModal() {
  _aiSynthState.open = false;
  document.getElementById('aiSynthOvrl')?.classList.remove('open');
  document.getElementById('aiSynthModal')?.classList.remove('open');
}

async function executeAiSynthesis() {
  const topicInp = document.getElementById('aiSynthTopicInput');
  const angleInp = document.getElementById('aiSynthAngleInput');
  if (topicInp) _aiSynthState.topic = topicInp.value.trim();
  if (angleInp) _aiSynthState.angle = angleInp.value.trim();

  const topic = _aiSynthState.topic || 'Video Engineering';
  _aiSynthState.loading = true;

  const resWrap = document.getElementById('aiSynthResultsWrap');
  if (resWrap) {
    resWrap.innerHTML = `
      <div style="padding:48px 16px;text-align:center;color:var(--text-3);display:flex;flex-direction:column;align-items:center;gap:12px">
        <div class="spin" style="width:24px;height:24px"></div>
        <div style="font-size:14px;font-weight:600;color:var(--text-1)">Synthesizing viral packaging archetypes for "${esc(topic)}"…</div>
        <div style="font-size:12px">Assembling curiosity hooks, CTR scoring, and thumbnail blueprints</div>
      </div>`;
  }

  const btn = document.getElementById('aiSynthRunBtn');
  if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spin" style="width:13px;height:13px"></span> Generating…'; }

  try {
    const res = await generateTitlesAI(topic, _aiSynthState.angle, _aiSynthState.title, _aiSynthState.archetype);
    _aiSynthState.results = res.titles || [];
  } catch (err) {
    toast('Synthesis failed', 'e');
  } finally {
    _aiSynthState.loading = false;
    if (btn) { btn.disabled = false; btn.innerHTML = '<i data-lucide="sparkles" style="width:13px;height:13px"></i> Synthesize Archetypes'; }
    const w = document.getElementById('aiSynthResultsWrap');
    if (w) w.innerHTML = renderAiSynthResultsBodyHtml();
    if (window.lucide) window.lucide.createIcons();
    if (window.Tooltip && typeof window.Tooltip.init === 'function') {
      window.Tooltip.init();
    }
  }
}

function renderAiSynthResultsBodyHtml() {
  if (_aiSynthState.loading) {
    return `
      <div style="padding:48px 16px;text-align:center;color:var(--text-3);display:flex;flex-direction:column;align-items:center;gap:12px">
        <div class="spin" style="width:24px;height:24px"></div>
        <div style="font-size:14px;font-weight:600;color:var(--text-1)">Synthesizing viral packaging archetypes…</div>
      </div>`;
  }

  if (!_aiSynthState.results.length) {
    return `
      <div style="padding:36px 16px;text-align:center;color:var(--text-3);font-size:12px;border:1px dashed var(--border);border-radius:var(--r-md)">
        <i data-lucide="sparkles" style="width:28px;height:28px;color:var(--text-3);display:block;margin:0 auto 8px"></i>
        Enter a topic or niche above and click "Synthesize Archetypes" to generate packaging concepts.
      </div>`;
  }

  return `
    <div style="display:flex;flex-direction:column;gap:14px">
      ${_aiSynthState.results.map((item, idx) => {
    const sc = scoreTitle(item.title);
    const score = Math.max(item.estimated_score || 85, sc.score);
    const thumb = item.thumbnail_concept || {};
    const archKey = item.archetype ? item.archetype.replace(/^archetype_/, '') : 'packaging_archetypes';
    return `
          <div class="card" style="padding:16px;background:var(--surface-2);border:1px solid var(--border);border-radius:var(--r-md);display:flex;flex-direction:column;gap:12px">
            <!-- Top Bar: Archetype and Score -->
            <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
              <span class="badge" style="background:var(--accent-soft);color:var(--accent);border:1px solid rgba(255,59,48,0.28);font-size:11px;font-weight:500;display:flex;align-items:center;gap:4px" data-tip="${archKey}">
                <i data-lucide="sparkles" style="width:12px;height:12px"></i> ${esc(item.archetype_label || item.archetype)}
              </span>
              <div style="display:flex;align-items:center;gap:8px">
                <span class="badge" style="background:rgba(78,164,99,0.12);color:var(--pos);border:1px solid rgba(78,164,99,0.25);font-size:11px;font-weight:500" data-tip="title_score">
                  ${score}/100 Title Lab Score
                </span>
                <span style="font-size:11.5px;color:var(--text-3)" data-tip="title_length">(${item.title.length} chars)</span>
              </div>
            </div>

            <!-- Title Header -->
            <div style="font-size:15px;font-weight:600;color:var(--text-1);line-height:1.4">
              "${esc(item.title)}"
            </div>

            <!-- Thumbnail Blueprint Concept Card -->
            <div style="background:var(--surface-1);border:1px solid var(--border);border-radius:var(--r-sm);padding:12px;display:grid;grid-template-columns:140px 1fr;gap:14px;align-items:center" data-tip="thumbnail_blueprint">
              <!-- Visual Mockup Box -->
              <div style="height:76px;background:var(--surface-3);border:1px dashed var(--border);border-radius:var(--r-sm);display:flex;flex-direction:column;align-items:center;justify-content:center;padding:6px;text-align:center">
                <i data-lucide="image" style="width:18px;height:18px;color:var(--accent)"></i>
                <span style="font-size:10px;font-weight:600;color:var(--text-1);margin-top:4px;letter-spacing:0.02em">
                  "${esc(thumb.text_overlay || 'REVEALED')}"
                </span>
                <span style="font-size:8.5px;color:var(--text-3);margin-top:2px">16:9 Concept</span>
              </div>

              <!-- Blueprint Instructions -->
              <div style="font-size:12px;line-height:1.5;color:var(--text-2)">
                <div><strong style="color:var(--text-1)">Layout:</strong> ${esc(thumb.layout || 'Split-screen contrast')}</div>
                <div><strong style="color:var(--text-1)">Focal Subject:</strong> ${esc(thumb.focal_element || 'Extreme close-up with emotional expression')}</div>
                <div><strong style="color:var(--text-1)">Contrast:</strong> ${esc(thumb.contrast_colors || 'Deep dark slate background with neon cyan accents')}</div>
              </div>
            </div>

            <!-- Card Action Buttons -->
            <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;padding-top:8px;border-top:1px solid var(--border)">
              <div style="font-size:11.5px;color:var(--text-3)" data-tip="curiosity_gap">${esc(item.explanation || '')}</div>
              <div style="display:flex;gap:6px">
                <button class="btn btn-gh btn-sm" onclick="navigator.clipboard.writeText('${esc(item.title)}');toast('Title copied', 's')">
                  <i data-lucide="copy" style="width:12px;height:12px"></i> Copy
                </button>
                <button class="btn btn-gh btn-sm" onclick="closeAiSynthesizerModal();useIdeaInTitleLab('${esc(item.title)}')">
                  <i data-lucide="flask-conical" style="width:12px;height:12px"></i> Test in Lab
                </button>
                <button class="btn btn-acc btn-sm" onclick="closeAiSynthesizerModal();sendIdeaToPipeline('${esc(item.title)}', '${esc(_aiSynthState.topic || 'ai_synthesized')}', ${score})">
                  <i data-lucide="plus" style="width:12px;height:12px"></i> + Pipeline
                </button>
              </div>
            </div>
          </div>`;
  }).join('')}
    </div>`;
}

/* ── Render Studio Lab HTML ───────────────────────────────────────────────── */
function renderStudioLabHtml() {
  const res = scoreTitle(titleLabDraft);
  const ideas = generateStudioIdeas();
  const filteredIdeas = pipelineIdeaFilter === 'all' ? ideas : ideas.filter(i => i.type === pipelineIdeaFilter);
  const primary = all.find(c => c.is_primary) || all[0];

  const ratingText = res.score >= 85 ? 'Strong' : res.score >= 65 ? 'Good' : res.score >= 45 ? 'Fair' : 'Needs Work';
  const ratingColor = res.score >= 65 ? 'var(--pos)' : res.score >= 45 ? 'var(--warn)' : 'var(--text-3)';

  return `
    <div style="display:flex;flex-direction:column;gap:22px">
      <div class="guide-strip guide-strip-3">
        <div class="guide-item">
          <span class="idea-badge rising" style="flex-shrink:0">1. Draft</span>
          <span>Type a title below or click a <strong>Concept Starter</strong> to auto-fill it.</span>
        </div>
        <div class="guide-item">
          <span class="idea-badge proven" style="flex-shrink:0">2. Sharpen</span>
          <span>Aim for <strong>70+</strong> score and keep your main hook before the 50-character mobile fold.</span>
        </div>
        <div class="guide-item">
          <span class="idea-badge gem" style="flex-shrink:0">3. Produce</span>
          <span>Turn your winning title into a <strong>Video Blueprint</strong> or save it straight to <strong>My Pipeline</strong>.</span>
        </div>
      </div>

      <div class="studio-sculptor-grid">
        <!-- Left: Tactile Title Sculptor -->
        <div class="card spot-card reveal-card" style="--i: 0;padding:22px">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;gap:12px;flex-wrap:wrap">
            <div>
              <div style="font-size:15px;font-weight:700;color:var(--text-1)">Title Sculptor</div>
              <div style="font-size:12px;color:var(--text-3);margin-top:2px">Check readability, niche keyword match, and 50-character mobile fit.</div>
            </div>
            <div style="display:flex;align-items:baseline;gap:6px">
              <span class="mono" style="font-size:26px;font-weight:700;color:var(--text-1)" id="tlScoreNum">${res.score}</span>
              <span class="mono" style="font-size:12px;color:var(--text-3)">/100</span>
              <span id="tlScoreRating" style="font-size:12px;font-weight:600;margin-left:4px;color:${ratingColor}">${ratingText}</span>
            </div>
          </div>

          <input type="text" id="titleLabInput" class="studio-title-input" value="${esc(titleLabDraft)}"
            placeholder="Type your video title draft (e.g. Why Most SolidWorks Assemblies Break)…"
            oninput="onTitleLabInput(this.value)" />

          <div style="display:flex;align-items:center;justify-content:space-between;margin:10px 0 6px;font-size:12px;color:var(--text-3)">
            <span id="tlFeedback">${res.lenFeedback}</span>
            <span id="tlLenCount" class="mono">${res.len} / 60 chars</span>
          </div>
          <div style="width:100%;height:4px;background:var(--surface-3);border-radius:2px;overflow:hidden;margin-bottom:16px">
            <div id="tlLenFill" style="height:100%;width:${Math.min(100, Math.round((res.len / 80) * 100))}%;background:${res.len >= 40 && res.len <= 60 ? 'var(--pos)' : res.len >= 30 && res.len <= 70 ? 'var(--warn)' : 'var(--accent)'};transition:width .2s"></div>
          </div>

          <!-- 4 Clean Checklist Bars -->
          <div class="tl-factors-grid" style="margin-bottom:16px">
            <div style="background:var(--surface-2);border:1px solid var(--border);border-radius:10px;padding:10px;cursor:help" data-tip="title_length_score">
              <div id="tlLabelLen" style="font-size:11px;color:var(--text-3);margin-bottom:6px">Length (${res.lenScore}/25)</div>
              <div style="width:100%;height:3px;background:var(--surface-3);border-radius:2px;overflow:hidden"><div id="tlMeterLen" style="height:100%;width:${Math.round((res.lenScore / 25) * 100)}%;background:var(--accent);transition:width .2s"></div></div>
            </div>
            <div style="background:var(--surface-2);border:1px solid var(--border);border-radius:10px;padding:10px;cursor:help" data-tip="title_niche_score">
              <div id="tlLabelTopic" style="font-size:11px;color:var(--text-3);margin-bottom:6px">Niche Fit (${res.topicScore}/35)</div>
              <div style="width:100%;height:3px;background:var(--surface-3);border-radius:2px;overflow:hidden"><div id="tlMeterTopic" style="height:100%;width:${Math.round((res.topicScore / 35) * 100)}%;background:var(--accent);transition:width .2s"></div></div>
            </div>
            <div style="background:var(--surface-2);border:1px solid var(--border);border-radius:10px;padding:10px;cursor:help" data-tip="title_hook_score">
              <div id="tlLabelHook" style="font-size:11px;color:var(--text-3);margin-bottom:6px">Curiosity Hook (${res.hookScore}/25)</div>
              <div style="width:100%;height:3px;background:var(--surface-3);border-radius:2px;overflow:hidden"><div id="tlMeterHook" style="height:100%;width:${Math.round((res.hookScore / 25) * 100)}%;background:var(--accent);transition:width .2s"></div></div>
            </div>
            <div style="background:var(--surface-2);border:1px solid var(--border);border-radius:10px;padding:10px;cursor:help" data-tip="title_clarity_score">
              <div id="tlLabelStruct" style="font-size:11px;color:var(--text-3);margin-bottom:6px">Clarity (${res.structScore}/15)</div>
              <div style="width:100%;height:3px;background:var(--surface-3);border-radius:2px;overflow:hidden"><div id="tlMeterStruct" style="height:100%;width:${Math.round((res.structScore / 15) * 100)}%;background:var(--accent);transition:width .2s"></div></div>
            </div>
          </div>

          <div style="margin-bottom:16px">
            <div style="font-size:11.5px;color:var(--text-3);margin-bottom:8px">Click to insert proven niche keywords:</div>
            <div id="tlMissingTokensWrap" style="display:flex;gap:6px;flex-wrap:wrap">
              ${res.missingHotTokens.length ? res.missingHotTokens.map(tok => `
                <button type="button" class="btn btn-gh btn-sm" style="padding:4px 9px;font-size:11.5px" onclick="appendTokenToTitle('${esc(tok.topic)}')">
                  + ${esc(tok.topic)}
                </button>`).join('') : '<span style="font-size:12px;color:var(--text-3)">Track competitor videos in Competitors to see niche keywords here.</span>'}
            </div>
          </div>

          <div style="display:flex;gap:8px;padding-top:14px;border-top:1px solid var(--border);flex-wrap:wrap">
            <button type="button" class="btn btn-acc btn-sm" onclick="sendTitleLabToPipeline()">
              <i data-lucide="plus" style="width:13px;height:13px"></i> Save to Pipeline
            </button>
            <button type="button" class="btn btn-gh btn-sm" onclick="openBlueprintWithTopic('', titleLabDraft)">
              <i data-lucide="file-text" style="width:13px;height:13px"></i> Build Blueprint →
            </button>
            <button type="button" class="btn btn-gh btn-sm" onclick="openAiTitleSynthesizer('', titleLabDraft)">
              <i data-lucide="sparkles" style="width:13px;height:13px"></i> AI Title Ideas
            </button>
            <button type="button" class="btn btn-gh btn-sm" onclick="copyTitleLabText()">
              <i data-lucide="copy" style="width:13px;height:13px"></i> Copy Title
            </button>
          </div>
        </div>

        <!-- Right: Live YouTube Feed Preview -->
        <div class="card spot-card reveal-card" style="--i: 1;padding:22px">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px">
            <div style="display:flex;align-items:center;gap:8px">
              <i data-lucide="smartphone" style="width:15px;height:15px;color:var(--accent)"></i>
              <span style="font-size:14px;font-weight:700;color:var(--text-1)">YouTube Mobile Feed Preview</span>
            </div>
            <span class="mono" style="font-size:11px;color:var(--text-3);cursor:help" data-tip="mobile_fold_50">50-char fold</span>
          </div>

          <div style="background:#0c0c0f;border:1px solid var(--border);border-radius:14px;overflow:hidden;margin-bottom:14px">
            <div style="aspect-ratio:16/9;background:radial-gradient(circle at 70% 30%, rgba(255,59,48,0.22), #121216 65%);position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:16px;text-align:center">
              <div class="yt-mobile-thumb-overlay-text" id="ytMobileThumbText" style="font-size:16px;line-height:1.25;font-weight:800;letter-spacing:0.04em;color:#fff;max-width:92%;white-space:normal;overflow-wrap:break-word;text-overflow:clip;overflow:visible">${esc((res.matchedTopics[0]?.topic || (res.wordCount > 0 ? titleLabDraft.trim().split(/\s+/)[0] : 'YOUR CONCEPT')).toUpperCase())}</div>
              <span class="vid-dur-pill">12:45</span>
            </div>
            <div style="padding:14px;display:flex;gap:12px;align-items:flex-start">
              ${primary?.logo_url
                ? `<img src="${esc(proxyImg(primary.logo_url))}" style="width:34px;height:34px;border-radius:50%;object-fit:cover;flex-shrink:0" alt="">`
                : `<div class="yt-mobile-avatar" style="width:34px;height:34px;font-size:13px">${(primary?.name || 'Y')[0]}</div>`}
              <div style="min-width:0;flex:1">
                <div class="yt-mobile-title-preview" id="ytMobileTitlePreview" style="font-size:14px;line-height:1.35;color:var(--text-1);font-weight:600">
                  <span class="yt-mobile-title-visible">${esc(res.visibleTitle || 'Draft Video Title')}</span>${res.hasTruncation ? `<span class="yt-mobile-title-fold-marker">✂️ fold</span><span class="yt-mobile-title-truncated">${esc(res.truncatedTitle)}</span>` : ''}
                </div>
                <div style="font-size:11.5px;color:var(--text-3);margin-top:4px">
                  ${esc(primary?.name || 'Your Channel')} · Preview
                </div>
              </div>
            </div>
          </div>

          <div id="ytMobileHookDiag" class="yt-mobile-hook-diag ${(!res.hasTruncation || res.isHookBeforeFold) ? 'pass' : 'warn'}">
            <i data-lucide="${(!res.hasTruncation || res.isHookBeforeFold) ? 'check-circle-2' : 'alert-triangle'}" style="width:14px;height:14px;flex-shrink:0"></i>
            <span id="ytMobileHookDiagText">
              ${!res.hasTruncation
                ? 'Full title is visible on mobile feeds without truncation.'
                : res.isHookBeforeFold
                  ? 'Your main hook lands before the 50-character mobile cutoff.'
                  : 'Your main hook appears after character 50 — consider front-loading it.'}
            </span>
          </div>
        </div>
      </div>

      <!-- Smart Concept Starters -->
      <div class="section-head" style="margin-top:10px;margin-bottom:0">
        <div>
          <h2 class="section-title scroll-text">Concept <span class="serif-em">Starters</span></h2>
          <p class="section-sub scroll-fill-text">Title angles built from your tracked niche topics and channel strengths.</p>
        </div>
      </div>

      <div class="ideas-grid">
        ${filteredIdeas.length ? filteredIdeas.map((idea, idx) => `
          <article class="card spot-card reveal-card" style="--i: ${idx};padding:18px;display:flex;flex-direction:column;justify-content:space-between;gap:14px">
            <div>
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px">
                <span class="idea-badge proven">${esc(idea.formula)}</span>
                <span style="font-size:11px;color:var(--text-3)">${esc(idea.tag)}</span>
              </div>
              <div style="font-size:15px;font-weight:600;color:var(--text-1);line-height:1.4;margin-bottom:8px">${esc(idea.title)}</div>
              <div style="font-size:12.5px;color:var(--text-2);line-height:1.5">${esc(idea.reason)}</div>
            </div>
            <div style="display:flex;align-items:center;gap:8px;padding-top:10px;border-top:1px solid var(--border)">
              <button type="button" class="btn btn-acc btn-sm" style="flex:1" onclick="sendIdeaToPipeline('${esc(idea.title)}', '${esc(idea.topic)}', 85)">
                <i data-lucide="plus" style="width:12px;height:12px"></i> Save to Pipeline
              </button>
              <button type="button" class="btn btn-gh btn-sm" onclick="useIdeaInTitleLab('${esc(idea.title)}')">
                Edit in Sculptor
              </button>
            </div>
          </article>`).join('') : `
          <div class="card" style="padding:24px;color:var(--text-3);font-size:13px;grid-column:1/-1">
            Add or refresh competitors to unlock personalized concept starters.
          </div>`}
      </div>
    </div>`;
}

/* ── S2b. Video Blueprint Generator (New-Creator Co-Pilot) ──────────────── */
function setBlueprintFormat(fmt) {
  _blueprintState.format = fmt;
  const p = document.getElementById('studioSubPanel');
  if (p && studioSubTab === 'blueprint') {
    p.innerHTML = renderStudioBlueprintHtml();
    if (window.lucide) window.lucide.createIcons();
  }
}

async function generateVideoBlueprint() {
  const inp = document.getElementById('bpTopicInput');
  if (inp) _blueprintState.topic = inp.value.trim();
  const seedTopic = _blueprintState.topic || _blueprintState.title || ([..._topicCache.topics.values()][0]?.topic || '');
  if (!seedTopic) {
    toast('Type a video topic or idea first', 'e');
    inp?.focus();
    return;
  }
  _blueprintState.topic = seedTopic;
  _blueprintState.loading = true;
  const p = document.getElementById('studioSubPanel');
  if (p && studioSubTab === 'blueprint') {
    p.innerHTML = renderStudioBlueprintHtml();
    if (window.lucide) window.lucide.createIcons();
  }

  try {
    const primary = all.find(c => c.is_primary) || all[0];
    const exTitles = [];
    for (const t of _topicCache.topics.values()) {
      if (t.topic.toLowerCase().includes(seedTopic.toLowerCase()) && t.examples?.length) {
        t.examples.slice(0, 3).forEach(ex => exTitles.push(ex.title));
        break;
      }
    }
    const res = await requestVideoBlueprint({
      topic: seedTopic,
      title: _blueprintState.title || '',
      format: _blueprintState.format,
      channel_name: primary?.name || '',
      niche_examples: exTitles
    });
    _blueprintState.result = res;
  } catch (err) {
    toast('Could not generate blueprint', 'e');
  } finally {
    _blueprintState.loading = false;
    const panel = document.getElementById('studioSubPanel');
    if (panel && studioSubTab === 'blueprint') {
      panel.innerHTML = renderStudioBlueprintHtml();
      if (window.lucide) window.lucide.createIcons();
      if (window.Reveal && typeof window.Reveal.init === 'function') window.Reveal.init();
    }
  }
}

function useBlueprintTitle(idx) {
  const t = _blueprintState.result?.titles?.[idx];
  if (!t) return;
  titleLabDraft = t;
  studioSubTab = 'lab';
  renderStudio();
  toast('Loaded title into Title Sculptor', 's');
}

function saveBlueprintToPipeline() {
  const r = _blueprintState.result;
  if (!r) return;
  const title = r.titles?.[0] || r.topic || _blueprintState.topic;
  const notes = `Hook: ${r.hook_script || ''}`;
  createPipelineCard({ title, topic: r.topic || _blueprintState.topic, stage: 'idea', score: 90, notes });
  toast('Blueprint saved to My Pipeline!', 's');
}

function copyBlueprintFullBrief() {
  const r = _blueprintState.result;
  if (!r) return;
  const text = [
    `VIDEO BLUEPRINT: ${r.topic} (${r.format})`,
    '',
    'TITLE OPTIONS:',
    ...(r.titles || []).map((t, i) => `${i + 1}. ${t}`),
    '',
    'FIRST 15-SECOND HOOK:',
    r.hook_script || '',
    '',
    'THUMBNAIL BRIEF:',
    `- Scene: ${r.thumbnail_brief?.visual_scene || ''}`,
    `- Text Overlay: ${r.thumbnail_brief?.overlay_text || ''}`,
    `- Contrast: ${r.thumbnail_brief?.color_contrast || ''}`,
    '',
    'RETENTION OUTLINE:',
    ...(r.outline || []).map(o => `[${o.timestamp}] ${o.beat} — ${o.notes}`),
    '',
    'SEO PACK:',
    r.seo_pack?.description_opener || '',
    `Tags: ${(r.seo_pack?.tags || []).join(', ')}`
  ].join('\n');
  navigator.clipboard?.writeText(text);
  toast('Full blueprint copied to clipboard!', 's');
}

function renderStudioBlueprintHtml() {
  const aiReady = Boolean(window._aiStatus?.configured);
  const r = _blueprintState.result;
  const formats = [
    { id: 'tutorial', label: 'Long-Form Tutorial', icon: 'book-open' },
    { id: 'story', label: 'Story / Challenge', icon: 'flame' },
    { id: 'short', label: 'YouTube Short (≤60s)', icon: 'zap' }
  ];

  return `
    <div style="display:flex;flex-direction:column;gap:20px">
      <div class="comp-search-shell">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:12px">
          <div>
            <div style="font-size:15px;font-weight:700;color:var(--text-1)">1-Click Video Production Blueprint</div>
            <div style="font-size:12.5px;color:var(--text-3)">Turn any topic into 3 titles, a 15-second spoken hook, thumbnail visual brief, chapter outline, and SEO tags.</div>
          </div>
          <button type="button" class="btn btn-gh btn-sm" onclick="openSettingsModal('ai')">
            <span class="${aiReady ? 'live-dot' : ''}" style="${aiReady ? '' : 'width:7px;height:7px;border-radius:50%;background:var(--amber)'}"></span>
            ${aiReady ? 'Gemini AI Active' : 'Built-In Mode · Add Free Gemini Key'}
          </button>
        </div>

        <form onsubmit="event.preventDefault();generateVideoBlueprint()" style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:12px">
          <input id="bpTopicInput" type="text" value="${esc(_blueprintState.topic || _blueprintState.title)}"
            placeholder="What video do you want to make? (e.g. Fix Slow Blender Renders, First 100 Subscribers)…"
            style="flex:2;min-width:240px;padding:11px 14px;background:var(--surface-2);border:1px solid var(--border-strong);border-radius:10px;color:var(--text-1);font-size:13.5px;outline:none" />
          <button type="submit" id="bpGenerateBtn" class="btn btn-acc" ${_blueprintState.loading ? 'disabled' : ''}>
            <i data-lucide="sparkles" style="width:14px;height:14px"></i>
            ${_blueprintState.loading ? 'Building Blueprint…' : 'Generate Blueprint'}
          </button>
        </form>

        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <span style="font-size:12px;color:var(--text-3)">Format:</span>
          ${formats.map(f => `
            <button type="button" class="btn ${_blueprintState.format === f.id ? 'btn-acc' : 'btn-gh'} btn-sm" onclick="setBlueprintFormat('${f.id}')">
              <i data-lucide="${f.icon}" style="width:12px;height:12px"></i> ${f.label}
            </button>`).join('')}
        </div>
      </div>

      ${_blueprintState.loading ? `
        <div class="card" style="padding:48px 24px;text-align:center;display:flex;flex-direction:column;align-items:center;gap:12px">
          <div class="spin" style="width:26px;height:26px"></div>
          <div style="font-size:15px;font-weight:600;color:var(--text-1)">Crafting your production brief for "${esc(_blueprintState.topic)}"…</div>
          <div style="font-size:12.5px;color:var(--text-3)">Generating high-CTR titles, spoken intro hook, thumbnail concept, and retention beats</div>
        </div>` : r ? `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
          <div style="display:flex;align-items:center;gap:8px">
            <span class="idea-badge ${r.powered_by === 'gemini' ? 'gem' : 'proven'}">${r.powered_by === 'gemini' ? 'Gemini AI' : 'Built-In Studio Brief'}</span>
            <span style="font-size:13px;color:var(--text-2)">Topic: <strong style="color:var(--text-1)">${esc(r.topic)}</strong></span>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="btn btn-gh btn-sm" onclick="copyBlueprintFullBrief()">
              <i data-lucide="copy" style="width:13px;height:13px"></i> Copy Full Brief
            </button>
            <button type="button" class="btn btn-acc btn-sm" onclick="saveBlueprintToPipeline()">
              <i data-lucide="plus" style="width:13px;height:13px"></i> Save to Pipeline
            </button>
          </div>
        </div>

        <div class="blueprint-grid">
          <div class="card spot-card reveal-card is-visible" style="padding:20px">
            <div style="font-size:13px;font-weight:700;color:var(--text-1);margin-bottom:12px;display:flex;align-items:center;gap:7px">
              <i data-lucide="type" style="width:15px;height:15px;color:var(--accent)"></i> 3 Title Options
            </div>
            <div style="display:flex;flex-direction:column;gap:8px">
              ${(r.titles || []).map((t, i) => `
                <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;background:var(--surface-2);border:1px solid var(--border);border-radius:10px">
                  <span style="font-size:13px;font-weight:600;color:var(--text-1);line-height:1.35">${esc(t)}</span>
                  <button type="button" class="btn btn-gh btn-sm" style="flex-shrink:0" onclick="useBlueprintTitle(${i})">Sculpt →</button>
                </div>`).join('')}
            </div>

            <div style="font-size:13px;font-weight:700;color:var(--text-1);margin:18px 0 8px;display:flex;align-items:center;gap:7px">
              <i data-lucide="mic" style="width:15px;height:15px;color:var(--pos)"></i> First 15-Second Spoken Hook
            </div>
            <div class="bp-hook-box">
              <p style="font-size:13.5px;line-height:1.55;color:var(--text-1);margin:0">${esc(r.hook_script)}</p>
            </div>
          </div>

          <div class="card spot-card reveal-card is-visible" style="padding:20px">
            <div style="font-size:13px;font-weight:700;color:var(--text-1);margin-bottom:12px;display:flex;align-items:center;gap:7px">
              <i data-lucide="image" style="width:15px;height:15px;color:var(--amber)"></i> Thumbnail Visual Brief
            </div>
            <div style="aspect-ratio:16/9;background:radial-gradient(circle at 75% 25%, rgba(255,59,48,0.22), #111116 68%);border:1px solid var(--border-strong);border-radius:12px;display:flex;align-items:center;justify-content:center;padding:16px;text-align:center;margin-bottom:12px">
              <div>
                <div style="font-size:20px;font-weight:800;letter-spacing:0.05em;color:#fff;text-shadow:0 4px 16px rgba(0,0,0,0.6)">${esc(r.thumbnail_brief?.overlay_text || 'FOCUS')}</div>
                <div style="font-size:11px;color:var(--text-2);margin-top:6px">Bold 2–3 word overlay concept</div>
              </div>
            </div>
            <div style="display:flex;flex-direction:column;gap:8px;font-size:12.5px;color:var(--text-2);line-height:1.5">
              <div><strong style="color:var(--text-1)">Scene:</strong> ${esc(r.thumbnail_brief?.visual_scene || '')}</div>
              <div><strong style="color:var(--text-1)">Colors:</strong> ${esc(r.thumbnail_brief?.color_contrast || '')}</div>
            </div>
          </div>
        </div>

        <div class="blueprint-grid">
          <div class="card spot-card reveal-card is-visible" style="padding:20px">
            <div style="font-size:13px;font-weight:700;color:var(--text-1);margin-bottom:12px;display:flex;align-items:center;gap:7px">
              <i data-lucide="list-ordered" style="width:15px;height:15px;color:var(--accent)"></i> Retention Chapter Outline
            </div>
            <div class="bp-timeline">
              ${(r.outline || []).map(o => `
                <div class="bp-beat">
                  <span class="mono" style="font-size:11px;color:var(--amber);font-weight:600;min-width:74px">${esc(o.timestamp)}</span>
                  <div>
                    <div style="font-size:13px;font-weight:600;color:var(--text-1)">${esc(o.beat)}</div>
                    <div style="font-size:12px;color:var(--text-3);margin-top:2px;line-height:1.45">${esc(o.notes)}</div>
                  </div>
                </div>`).join('')}
            </div>
          </div>

          <div class="card spot-card reveal-card is-visible" style="padding:20px">
            <div style="font-size:13px;font-weight:700;color:var(--text-1);margin-bottom:12px;display:flex;align-items:center;gap:7px">
              <i data-lucide="search" style="width:15px;height:15px;color:var(--pos)"></i> SEO Description &amp; Tags
            </div>
            <p style="font-size:12.5px;color:var(--text-2);line-height:1.55;margin-bottom:12px">${esc(r.seo_pack?.description_opener || '')}</p>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              ${(r.seo_pack?.tags || []).map(tag => `<span class="chip">${esc(tag)}</span>`).join('')}
            </div>
          </div>
        </div>` : `
        <div class="card" style="padding:40px 24px;text-align:center;color:var(--text-3)">
          <i data-lucide="clapperboard" style="width:28px;height:28px;color:var(--accent);display:block;margin:0 auto 10px"></i>
          <div style="font-size:15px;font-weight:600;color:var(--text-1);margin-bottom:6px">Ready when you are</div>
          <div style="font-size:13px;max-width:460px;margin:0 auto">Pick a format above and enter a video topic, or click <strong>Blueprint</strong> on any card in <strong>Ideas</strong>.</div>
        </div>`}
    </div>`;
}

/* ── S3. Content Pipeline Kanban ─────────────────────────────────────────── */
function renderStudioPipelineHtml() {
  const stages = [
    { key: 'idea', label: 'Ideas', icon: 'lightbulb' },
    { key: 'making', label: 'Production', icon: 'hammer' },
    { key: 'scheduled', label: 'Scheduled', icon: 'clock' },
    { key: 'published', label: 'Published', icon: 'check-circle-2' }
  ];

  return `
    <div>
      <form onsubmit="event.preventDefault();addQuickPipelineCard()" class="comp-search-shell" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:18px">
        <input id="quickIdeaTitle" type="text" placeholder="Add a new video title or concept to your pipeline…" style="flex:2;min-width:220px;padding:10px 14px;background:var(--surface-2);border:1px solid var(--border-strong);border-radius:10px;color:var(--text-1);font-size:13px;outline:none" required />
        <input id="quickIdeaTopic" type="text" placeholder="Topic tag (optional)" style="flex:1;min-width:140px;padding:10px 14px;background:var(--surface-2);border:1px solid var(--border);border-radius:10px;color:var(--text-1);font-size:13px;outline:none" />
        <button type="submit" class="btn btn-acc btn-sm"><i data-lucide="plus" style="width:13px;height:13px"></i> Add Idea</button>
      </form>

      <div class="studio-kanban-board">
        ${stages.map(st => {
          const cardsInStage = pipelineCards.filter(c => c.stage === st.key);
          return `
            <div class="studio-kanban-col"
                 ondragover="event.preventDefault()"
                 ondrop="pipelineDrop(event, '${st.key}')">
              <div class="studio-kanban-col-hdr">
                <div class="studio-col-title">
                  <i data-lucide="${st.icon}" style="width:13px;height:13px"></i>
                  <span>${st.label}</span>
                </div>
                <span class="badge bdg-dim" style="font-family:var(--f-mono);font-size:10px;font-weight:700">${cardsInStage.length}</span>
              </div>

              <div class="pipeline-cards-list">
                ${cardsInStage.length ? cardsInStage.map(card => renderPipelineCardHtml(card)).join('') : `
                  <div style="padding:28px 10px;text-align:center;color:var(--text-3);font-size:12px;border:1px dashed var(--border);border-radius:10px">
                    No cards in ${st.label}
                  </div>`}
              </div>
            </div>`;
        }).join('')}
      </div>
    </div>`;
}

function addQuickPipelineCard() {
  const titleEl = document.getElementById('quickIdeaTitle');
  const topicEl = document.getElementById('quickIdeaTopic');
  const title = titleEl?.value.trim();
  if (!title) return;
  const topic = topicEl?.value.trim() || 'general';
  createPipelineCard({ title, topic, stage: 'idea' });
  const p = document.getElementById('studioSubPanel');
  if (p) {
    p.innerHTML = renderStudioPipelineHtml();
    if (window.lucide) window.lucide.createIcons();
  }
  toast('Added to pipeline!', 's');
}

function renderPipelineCardHtml(card) {
  const isPublished = card.stage === 'published';
  let slotChip = '';
  if (card.stage === 'scheduled') {
    const suggestedSlot = suggestSlotForCard(card);
    if (suggestedSlot) {
      slotChip = `<div class="chip chip-acc" style="font-size:10px;margin-bottom:6px;display:inline-flex;align-items:center;gap:4px"><i data-lucide="clock" style="width:11px;height:11px"></i> Best Slot: ${esc(suggestedSlot)}</div>`;
    }
  }

  return `
    <div class="pipeline-card" draggable="true"
         ondragstart="pipelineDragStart(event, '${card.id}')">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
        <span class="badge bdg-dim" style="font-size:9.5px">${esc(card.topic || 'General')}</span>
        <span class="badge ${card.score >= 90 ? 'bdg-gr' : 'bdg-gd'}" style="font-family:var(--f-mono);font-size:9.5px;font-weight:700">${card.score || 85}% Score</span>
      </div>
      <div style="font-size:12.5px;font-weight:600;color:var(--t1);line-height:1.35;margin-bottom:6px">${esc(card.title)}</div>
      ${card.notes ? `<div style="font-size:10.5px;color:var(--t3);margin-bottom:6px;line-height:1.3">${esc(card.notes)}</div>` : ''}
      ${card.targetDate ? `<div style="font-size:10px;color:var(--acc);margin-bottom:6px"><i data-lucide="calendar" style="width:11px;height:11px"></i> Target: ${card.targetDate}</div>` : ''}
      ${slotChip}
      ${isPublished && card.actualViews ? `<div style="font-size:10.5px;color:var(--up);font-weight:700;margin-bottom:6px">${fmtN(card.actualViews)} views logged</div>` : ''}

      <!-- Shift and Delete Bar -->
      <div style="display:flex;align-items:center;justify-content:space-between;padding-top:8px;border-top:1px solid var(--line-1);margin-top:4px">
        <div style="display:flex;gap:4px">
          <button class="icon-btn" style="width:22px;height:22px" onclick="shiftPipelineCard('${card.id}', -1)" title="Move Left">
            <i data-lucide="chevron-left" style="width:12px;height:12px"></i>
          </button>
          <button class="icon-btn" style="width:22px;height:22px" onclick="shiftPipelineCard('${card.id}', 1)" title="Move Right">
            <i data-lucide="chevron-right" style="width:12px;height:12px"></i>
          </button>
        </div>
        <button class="icon-btn" style="width:22px;height:22px;color:var(--down)" onclick="deletePipelineCard('${card.id}')" title="Delete Card">
          <i data-lucide="trash-2" style="width:12px;height:12px"></i>
        </button>
      </div>
    </div>`;
}

let draggedCardId = null;

function pipelineDragStart(e, id) {
  draggedCardId = id;
  e.dataTransfer.setData('text/plain', id);
}

function pipelineDrop(e, targetStage) {
  e.preventDefault();
  const cardId = draggedCardId || e.dataTransfer.getData('text/plain');
  if (!cardId) return;

  const card = pipelineCards.find(c => c.id === cardId);
  if (card && card.stage !== targetStage) {
    card.stage = targetStage;
    savePipelineCards();
    const p = document.getElementById('studioSubPanel');
    if (p) {
      p.innerHTML = renderStudioPipelineHtml();
      if (window.lucide) window.lucide.createIcons();
    }
    toast(`Moved to ${targetStage.toUpperCase()}`, 's');
  }
  draggedCardId = null;
}

function shiftPipelineCard(id, delta) {
  const order = ['idea', 'making', 'scheduled', 'published'];
  const card = pipelineCards.find(c => c.id === id);
  if (!card) return;
  const curIdx = order.indexOf(card.stage);
  const nextIdx = Math.max(0, Math.min(order.length - 1, curIdx + delta));
  if (curIdx !== nextIdx) {
    card.stage = order[nextIdx];
    savePipelineCards();
    const p = document.getElementById('studioSubPanel');
    if (p) {
      p.innerHTML = renderStudioPipelineHtml();
      if (window.lucide) window.lucide.createIcons();
    }
  }
}

function deletePipelineCard(id) {
  pipelineCards = pipelineCards.filter(c => c.id !== id);
  savePipelineCards();
  const p = document.getElementById('studioSubPanel');
  if (p) {
    p.innerHTML = renderStudioPipelineHtml();
    if (window.lucide) window.lucide.createIcons();
  }
  toast('Card deleted', 'e');
}

function openAddPipelineCardModal() {
  const title = prompt('Enter Video Title:');
  if (!title || !title.trim()) return;
  const topic = prompt('Enter Topic Tag (e.g. EUV, Shaders):', 'general') || 'general';
  const newCard = {
    id: 'card-' + Date.now(),
    title: title.trim(),
    topic: topic.trim(),
    stage: 'idea',
    score: 85,
    createdAt: Date.now()
  };
  pipelineCards.unshift(newCard);
  savePipelineCards();
  const p = document.getElementById('studioSubPanel');
  if (p) p.innerHTML = renderStudioPipelineHtml();
  toast('New card created!', 's');
}

/* ── Auto-Publish Synchronizer ────────────────────────────────────────────── */
function syncPipelineWithPublishedVideos() {
  const primary = all.find(c => c.is_primary) || all[0];
  if (!primary) return;
  const en = _enrichCache[primary.id];
  if (!en || !en.vids || !en.vids.length) return;

  const now = Date.now();
  let updated = false;

  pipelineCards.forEach(card => {
    if (card.stage === 'published') return;
    const cardToks = new Set(topicTokens(card.title || ''));
    if (!cardToks.size) return;

    for (const v of en.vids) {
      const vToks = new Set(topicTokens(v.title || ''));
      let matches = 0;
      cardToks.forEach(t => { if (vToks.has(t)) matches++; });
      const ratio = matches / cardToks.size;

      // Overlap >= 50%
      if (ratio >= 0.5) {
        card.stage = 'published';
        card.actualViews = parseInt(v.view_count ?? v.views_raw ?? 0);
        card.publishedUrl = v.url;
        updated = true;
        toast(`🚀 Pipeline Auto-Updated: '${esc(card.title)}' detected as published!`, 's');
        break;
      }
    }
  });

  if (updated) {
    savePipelineCards();
    if (studioSubTab === 'pipeline') {
      const p = document.getElementById('studioSubPanel');
      if (p) p.innerHTML = renderStudioPipelineHtml();
    }
  }
}


/* ══════════════════════════════════════════════════════════════════════════════
   PHASE 10: WAYFINDING, INBOX & ALWAYS-ON INTELLIGENCE (W1 + W2)
   ══════════════════════════════════════════════════════════════════════════════ */
