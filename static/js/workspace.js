/* Task-first views. Legacy inspectors remain available through explicit analysis actions. */
(function () {
  'use strict';
  const D = window.CreatorData, S = D.state;
  const e = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const count = value => Format.count(value);
  const time = value => Format.timeAgo(value);
  const date = value => {try{return new Intl.DateTimeFormat('en',{dateStyle:'medium',timeStyle:'short',timeZone:S.preferences.timezone||Intl.DateTimeFormat().resolvedOptions().timeZone}).format(new Date(value));}catch{return 'Date unavailable';}};
  const icons = () => window.lucide?.createIcons();
  const icon = name => `<i data-lucide="${name}" aria-hidden="true"></i>`;
  const labels = { idea:'Ideas', preparing:'Preparing', making:'Making', ready:'Ready', published:'Published' };
  const pageTitles = { dash:'Home', radar:'Find ideas', studio:'My plan', channels:'Competitors', brief:'Video brief', updates:'Updates', settings:'Settings', help:'Help' };
  let page = 'dash', brief = null, saveMessage = '', draftTimer = null, titleTimer = null, reviewController = null, dirtyBrief = false;
  let generation = { loading:false, titles:[], source:'', error:'' }, generationTicket=0, questions = { loading:false, results:[], error:'' };
  let lastRemoved = null, lastFocus = null, renderScheduled = false, inspectorFormat = 'all';
  function button(text, action, values = {}, primary = false) {
    return `<button type="button" class="btn ${primary?'btn-acc':'btn-gh'}" data-cw-action="${action}" ${'pressed' in values?`aria-pressed="${values.pressed}"`:''} ${Object.entries(values).map(([k,v]) => `data-${k}="${e(v)}"`).join(' ')}>${text}</button>`;
  }
  function heading(title, text, actions='') { return `<div class="cw-page-head"><div><h1>${title}</h1><p>${text}</p></div><div class="cw-actions">${actions}</div></div>`; }
  function empty(title, text, actions='') { return `<div class="cw-empty"><div class="cw-empty-symbol">${icon('lightbulb')}</div><h2>${title}</h2><p>${text}</p><div class="cw-actions">${actions}</div></div>`; }
  function topic() { return S.analysis?.topics.find(t => t.topic_id === S.selectedTopic) || null; }
  function status() {
    if (S.channelError) return `<div class="cw-notice cw-error" role="alert">${e(S.channelError)} ${button('Retry','reload')}</div>`;
    if (S.loading) return `<div class="cw-notice" role="status">${icon('loader-circle')} Loading your workspace…</div>`;
    return `${S.analyzing?'<div class="cw-notice" role="status">Analyzing uploads. You can continue editing your plan.</div>':''}${S.analysisError?`<div class="cw-notice cw-error" role="alert">${e(S.analysisError)} ${button('Retry analysis','calculate')}</div>`:''}${S.partialErrors.length?`<details class="cw-notice"><summary>Some channels could not be updated. Existing evidence is preserved.</summary><ul>${S.partialErrors.map(v=>`<li>${e(v)}</li>`).join('')}</ul></details>`:''}${S.storageError?`<div class="cw-notice cw-error" role="alert">${e(S.storageError)} ${button('Export my work','backup')}</div>`:''}`;
  }
  function scope() {
    const a = S.analysis;
    return a ? `${a.catalog.video_count} analyzed ${a.format==='longform'?'long-form':a.format==='shorts'?'Shorts':''} uploads · ${a.catalog.channel_count} channels · past ${a.days} days` : 'Update analysis to collect evidence from your tracked channels.';
  }
  function metric(label, value, detail) { return `<div class="cw-metric"><span>${label}</span><strong>${value}</strong><small>${detail}</small></div>`; }
  function coverage(t) {
    const c = t.creator_coverage;
    if (!D.primary()) return 'Choose your channel to compare your coverage.';
    if (c.status === 'unknown') return 'Your channel history has not been analyzed.';
    if (c.count) return `${c.count} of your analyzed videos cover this topic.`;
    return `Not found in ${c.analyzed_count} of your uploads analyzed for this period${c.complete?'':'; your history is partial'}.`;
  }
  function topicRow(t, hero = false) {
    return `<article class="${hero?'cw-recommendation':'cw-idea-row'}"><div><div class="cw-kicker">${e(t.label)} <span>· ${e(t.evidence_quality.label)}</span></div><h${hero?'2':'3'}>${e(t.topic_label)}</h${hero?'2':'3'}><p>${e(t.reason)}</p><div class="cw-meta">${t.competitor_video_count} example videos · ${t.competitor_channel_count} tracked channels · ${t.recent_supply} uploads in 14 days</div></div><div class="cw-actions">${button(`Explore idea ${icon('arrow-right')}`,'explore',{topic:t.topic_id},hero)}</div></article>`;
  }
  function home() {
    const ch = D.primary(), choices = (S.analysis?.topics || []).filter(t=>t.eligible).slice(0,3);
    if (!S.channels.length && !S.loading && !S.channelError) return heading('Your next video starts here','A clear place to research ideas and turn them into a plan.') + empty('Set up your comparison group','Add your channel and a few creators who make videos for a similar audience.',button('Add my channel','navigate',{page:'channels'},true));
    const draft = D.savedDraft(), ideas = D.visibleIdeas().filter(c=>c.stage!=='published');
    const views = D.thirtyDayViews();
    const ownVideos = D.sources().filter(v=>v.channel_id===ch?.id).sort((a,b)=>String(b.published_at||b.date).localeCompare(String(a.published_at||a.date)));
    return heading('What will you make next?',ch?`Research ideas for ${e(ch.name)}, then make them your own.`:'Research mode · choose your channel to personalize your coverage.',button('Update analysis','analyze',{},true)) +
      (!ch?`<div class="cw-notice">Choose which tracked channel is yours. ${button('Choose my channel','navigate',{page:'channels'})}</div>`:'') +
      `<div class="cw-home-grid"><section>${choices.length?topicRow(choices[0],true):empty(S.loading?'Loading your research':'No strong recommendation yet',S.analysis?.catalog.video_count?'The current sample does not support a strong recommendation. Explore the evidence or analyze more videos.':'Analyze recent uploads to find topics worth exploring.',button('Find ideas','navigate',{page:'radar'},true))}${choices.slice(1).map(t=>topicRow(t)).join('')}</section><aside class="cw-panel"><div class="cw-kicker">Your next step</div><h2>Continue your work</h2>${draft?`<p>${e(draft.title || 'Untitled video brief')}</p>${button('Continue draft','resume',{},true)}`:ideas.length?`<p>${e(ideas[0].title)}</p>${button('Open brief','edit',{id:ideas[0].id},true)}`:`<p>Save an idea with its evidence, angle, and production notes.</p>${button('Start a video brief','new-brief',{},true)}`}<hr><div class="cw-meta">${ideas.length} ideas in progress</div>${button('View My plan','navigate',{page:'studio'})}<hr><h3>Research coverage</h3><p class="cw-meta">${e(scope())}</p><p class="cw-meta">${S.analysis?.analyzed_at?'Analysis calculated '+e(time(S.analysis.analyzed_at)):''}</p></aside></div>` +
      (ch?`<section class="cw-section"><h2>Your channel at a glance</h2><div class="cw-metrics">${metric('Subscribers',count(ch.subscribers_raw),'Current channel total')}${metric('Views gained in about 30 days',views?count(views.value):'—',views?`${e(views.from)} to ${e(views.to)}`:'More snapshot history needed')}${metric('Lifetime views',count(ch.total_views_raw),'Across all channel videos')}</div></section><section class="cw-section"><div class="cw-section-head"><h2>Recent uploads</h2>${button('All videos','inspect',{channel:ch.id,tab:'videos'})}</div>${ownVideos.slice(0,4).map(v=>`<div class="cw-video-row"><div><a href="https://www.youtube.com/watch?v=${e(v.video_id||v.id)}" target="_blank" rel="noopener noreferrer">${e(v.title)}</a><div class="cw-meta">${count(v.view_count??v.views_raw)} recorded views · ${e(time(v.published_at||v.date))}</div></div></div>`).join('')||'<p class="cw-meta">No uploads analyzed yet.</p>'}</section>`:'');
  }
  function evidence(t) {
    const source=v=>`<article class="cw-source"><a href="${e(v.url)}" target="_blank" rel="noopener noreferrer">${e(v.title)} ${icon('external-link')}</a><div class="cw-meta">${e(v.channel_name)} · ${e(date(v.published_at))}</div><div class="cw-meta">${count(v.view_count)} recorded views${v.performance_ratio!==null?' · '+Number(v.performance_ratio).toFixed(1)+'× channel catalog median':''}</div></article>`;
    const examples=t.supporting_videos.slice(0,3).map(source).join('');
    const more=t.supporting_videos.length>3?`<details class="cw-method"><summary>${t.supporting_videos.length-3} more examples</summary>${t.supporting_videos.slice(3).map(source).join('')}</details>`:'';
    return `<div class="cw-kicker">${e(t.evidence_quality.label)}</div><h2>${e(t.topic_label)}</h2><p>${e(t.reason)}</p><div class="cw-evidence-stats">${metric('Example videos',t.competitor_video_count,'In the selected period')}${metric('Tracked channels',t.competitor_channel_count,'Distinct creators')}${metric('Catalog comparison',t.performance.value!==null?Number(t.performance.value).toFixed(1)+'×':'—',t.performance.value!==null?'Adjusted vs typical uploads':'Insufficient baseline data')}</div><h3>Your coverage</h3><p>${e(coverage(t))}</p><h3>Examples behind this idea</h3>${examples}${more}<details class="cw-method"><summary>What this evidence can tell you</summary><ul>${t.evidence_quality.reasons.map(v=>`<li>${e(v)}</li>`).join('')}</ul><p>Topics are grouped using keywords and phrases. This is observed catalog performance, not measured search volume or predicted results.</p><p>Adjusted performance = n / (n + 15) × average relative views + 15 / (n + 15). Ranking divides this by 1 + competitor uploads in 14 days. The prior is a heuristic, not a calibrated probability.</p></details>`;
  }
  function matrix(topics) {
    const points=topics.filter(t=>t.performance.value!==null).slice(0,25);if(!points.length)return '';
    const maxX=Math.max(4,...points.map(t=>t.recent_supply+1)),maxY=Math.max(2.5,...points.map(t=>t.performance.value*1.2));
    const x=v=>60+v/maxX*490,y=v=>245-v/maxY*195;
    const marks=points.map((t,i)=>`<circle cx="${x(t.recent_supply)}" cy="${y(t.performance.value)}" r="6" fill="var(--accent)"><title>${e(t.topic_label)}: ${t.recent_supply} recent uploads, ${t.performance.value.toFixed(1)} times typical views</title></circle>`).join('');
    return `<details class="cw-research-tools"><summary>Compare performance and competition</summary><p>This view uses the same topic observations as the idea list. Recent supply counts tracked competitor uploads, not all videos on YouTube.</p><div class="cw-matrix"><svg viewBox="0 0 600 310" role="img" aria-label="Topic catalog performance versus recent competitor upload counts"><path d="M60 40V245H550" fill="none" stroke="currentColor"/><path d="M${x(2)} 40V245 M60 ${y(1.25)}H550" fill="none" stroke="var(--border-strong)" stroke-dasharray="4 4"/>${marks}<text x="300" y="285" text-anchor="middle" fill="currentColor" font-size="16">Competitor uploads in 14 days</text><text transform="translate(20 140) rotate(-90)" text-anchor="middle" fill="currentColor" font-size="16">Catalog comparison (×)</text><text x="55" y="266" fill="currentColor" font-size="14">0</text><text x="550" y="266" text-anchor="end" fill="currentColor" font-size="14">${maxX}</text><text x="48" y="${y(1.25)+5}" text-anchor="end" fill="currentColor" font-size="14">1.25</text></svg></div><div class="cw-matrix-table"><table><thead><tr><th>Topic</th><th>Comparison</th><th>Recent uploads</th></tr></thead><tbody>${points.map(t=>`<tr><td>${button(e(t.topic_label),'select-topic',{topic:t.topic_id})}</td><td>${t.performance.value.toFixed(1)}×</td><td>${t.recent_supply}</td></tr>`).join('')}</tbody></table></div></details>`;
  }
  function ideas() {
    return heading('Find your next video idea','Choose a topic, inspect the evidence, then develop a video brief.',button('Update analysis','analyze')+button('Export evidence','export-research')) +
      `<div class="cw-toolbar"><label class="cw-search-label">Search topics<input id="cwTopicSearch" class="cw-input" value="${e(S.query)}" placeholder="Search your analyzed topics…" data-cw-field="topic-query" type="search"></label><label>History<select class="cw-input" data-cw-field="range"><option value="30" ${S.range===30?'selected':''}>30 days</option><option value="90" ${S.range===90?'selected':''}>90 days</option><option value="180" ${S.range===180?'selected':''}>180 days</option><option value="365" ${S.range===365?'selected':''}>1 year</option></select></label><label>Format<select class="cw-input" data-cw-field="format"><option value="longform" ${S.format==='longform'?'selected':''}>Long-form</option><option value="shorts" ${S.format==='shorts'?'selected':''}>Shorts</option></select></label></div><div class="cw-filter-row">${[['all','All ideas'],['new','New topics'],['proven','Proven topics'],['watch','Watchlist']].map(([key,text])=>button(text,'filter',{filter:key,'pressed':S.filter===key})).join('')}</div><p class="cw-meta">${e(scope())}</p><div id="cwIdeasResults">${ideaResults()}</div><details class="cw-research-tools"><summary>Research search questions</summary><p>Find suggested searches with few matching titles in your tracked sample. Suggestions do not measure search volume or global competition.</p><form data-cw-form="questions" class="cw-inline-form"><label>Topic or viewer question<input class="cw-input" name="query" placeholder="e.g. precision machining" required></label><button class="btn btn-gh" ${questions.loading?'disabled':''}>${questions.loading?'Searching…':'Find questions'}</button></form><div id="cwQuestionResults" aria-live="polite">${questionResults()}</div></details>`;
  }
  function ideaResults() {
    const matches = (S.analysis?.topics || []).filter(t=>(S.filter==='all'||t.recommendation_type===S.filter)&&t.topic_label.toLowerCase().includes(S.query.toLowerCase()));
    if (!matches.length) return empty(S.query?'No matching topics':'No topics in this view',S.query?'Try a different search or filter.':'Add related competitors or analyze uploads to collect more evidence.',button('Analyze recent uploads','analyze',{},true));
    const selected = matches.find(t=>t.topic_id===S.selectedTopic) || matches[0]; S.selectedTopic=selected.topic_id;
    return `<div class="cw-research-layout"><section class="cw-topic-list" aria-label="Topic ideas">${matches.slice(0,S.topicLimit).map(t=>`<button type="button" class="cw-topic-option ${t.topic_id===selected.topic_id?'selected':''}" aria-pressed="${t.topic_id===selected.topic_id}" data-cw-action="select-topic" data-topic="${t.topic_id}"><span class="cw-kicker">${e(t.label)}</span><strong>${e(t.topic_label)}</strong><span class="cw-meta">${t.competitor_video_count} videos · ${t.competitor_channel_count} channels · ${e(t.evidence_quality.label)}</span></button>`).join('')}${matches.length>S.topicLimit?button('Show more topics','more-topics'):''}</section><section class="cw-evidence cw-panel" aria-label="Topic evidence"><div id="cwEvidence">${evidence(selected)}</div><div class="cw-sticky-action">${button('Develop this idea '+icon('arrow-right'),'develop',{topic:selected.topic_id},true)}</div></section></div>${matrix(matches)}`;
  }
  function questionResults() {
    if (questions.error) return `<p role="alert">${e(questions.error)}</p>`;
    return questions.results.slice(0,10).map(q=>`<div class="cw-idea-row"><div><h3>${e(q.query||q.suggestion)}</h3><div class="cw-meta">${q.competitor_coverage} matching titles in the tracked sample</div></div>${button('Develop question','question-brief',{question:q.query||q.suggestion})}</div>`).join('');
  }
  function openBrief(t = null, record = null) {
    if (!beforeNavigate()) return;
    clearTimeout(draftTimer); saveMessage='';generationTicket++; generation={loading:false,titles:[],source:'',error:''};
    brief = record ? JSON.parse(JSON.stringify(record)) : { id:null,title:'',topic:t?.topic||'',topicId:t?.topic_id||null,
      channelId:D.primary()?.id||null,angle:'',audience:'',outline:'',notes:'',thumbnailConcept:'',targetDate:'',nextTask:'Choose an original angle',
      stage:'idea',evidence:t?JSON.parse(JSON.stringify(t)):null };
    dirtyBrief = false;
    sp('brief');
  }
  function briefView() {
    if (!brief) { brief=D.savedDraft(); if(!brief) openBrief(); }
    if (!brief) return '';
    const input = (label,name,type='text') => `<label class="cw-field">${label}<input class="cw-input" type="${type}" name="${name}" data-cw-field="brief" value="${e(brief[name]||'')}" ${name==='title'?'maxlength="500" required':''}></label>`;
    const area = (label,name) => `<label class="cw-field">${label}<textarea class="cw-input" name="${name}" data-cw-field="brief">${e(brief[name]||'')}</textarea></label>`;
    return heading('Make the idea your own','Keep your audience, angle, and supporting sources together.',button(icon('arrow-left')+' Back to ideas','navigate',{page:'radar'})) +
      `<div class="cw-brief-layout"><section class="cw-panel"><form data-cw-form="brief"><div class="cw-kicker">Video brief ${brief.topic?'· '+e(brief.topic):''}</div>${input('Draft title','title')}${input('Who is this video for?','audience')}${area('What question will you answer? Your original angle','angle')}<div class="cw-inline-form"><label>Title format<select id="cwTitleFormat" class="cw-input"><option value="zero_to_mastery">Practical guide</option><option value="head_to_head">Comparison</option><option value="stress_test">Test or experiment</option><option value="all">Explore several formats</option></select></label>${button(generation.loading?'Generating…':'Generate title options','generate',{},false)}</div><div id="cwTitleOptions" aria-live="polite">${titleOptions()}</div><div id="cwTitleChecks" class="cw-title-checks" aria-live="polite">Editorial checks · ${brief.title.length} characters · no predicted click rate</div>${area('Outline','outline')}${area('Thumbnail concept','thumbnailConcept')}<div class="cw-preview" aria-label="Approximate browse preview"><div class="cw-preview-thumb">${icon('image')}<span id="cwPreviewConcept">${e(brief.thumbnailConcept||'Your thumbnail concept')}</span></div><div><strong id="cwPreviewTitle">${e(brief.title||'Your draft title')}</strong><small>${e(D.primary()?.name||'Your channel')} · approximate preview</small></div></div>${input('Next production task','nextTask')}${input('Target date (optional)','targetDate','date')}${area('Research and production notes','notes')}<details class="cw-method"><summary>Link a published video</summary><p>Link the exact video yourself. Similar titles will never automatically publish this idea.</p><label class="cw-field">YouTube video URL<input class="cw-input" name="publishedUrl" data-cw-field="brief" value="${e(brief.publishedUrl||'')}" placeholder="https://www.youtube.com/watch?v=…" type="url"></label></details><div class="cw-save-bar"><button type="submit" class="btn btn-acc">${icon('check')} Save to My plan</button>${button('Open My plan','navigate',{page:'studio'})}<span id="cwBriefStatus" role="status">${e(saveMessage||'Drafts are kept on this device.')}</span></div></form></section><aside class="cw-evidence cw-panel">${brief.evidence?evidence(brief.evidence):'<h2>Start with your own idea</h2><p>You can write a brief directly, or choose a topic in Find ideas to attach supporting evidence.</p>'+button('Explore topic evidence','navigate',{page:'radar'})}</aside></div>`;
  }
  function titleOptions() {
    if (generation.error) return `<p class="cw-error" role="alert">${e(generation.error)} Your draft is preserved.</p>`;
    return generation.titles.length?`<p class="cw-meta">${generation.source==='ai'?'AI drafts':'Template drafts'} · check claims before using them</p>${generation.titles.map((t,i)=>`<div class="cw-title-option"><span>${e(t.title)}</span>${button('Use title','use-title',{index:i})}</div>`).join('')}`:'';
  }
  function card(c) {
    return `<article class="cw-plan-card" draggable="true" data-card-id="${e(c.id)}"><div class="cw-kicker">${e(c.topic||'Your idea')}</div><h3>${e(c.title)}</h3><p>${e(c.nextTask||c.angle||c.notes||'Set the next production task in your brief.')}</p><div class="cw-meta">${c.targetDate?'Target '+e(c.targetDate)+' · ':''}${c.evidence?'Evidence attached':'Personal idea'}${c.publishedVideoId?' · Linked to YouTube':''}</div><div class="cw-card-actions">${button('Edit brief','edit',{id:c.id})}<label class="cw-stage-label">Stage<select class="cw-input" data-cw-field="stage" data-id="${e(c.id)}" aria-label="Stage for ${e(c.title)}">${D.stages.map(stage=>`<option value="${stage}" ${c.stage===stage?'selected':''}>${labels[stage]}</option>`).join('')}</select></label>${button('Remove','remove',{id:c.id})}</div></article>`;
  }
  function plan() {
    const records = D.visibleIdeas();
    return heading('My plan','Your ideas, sources, and next steps in one place.',button('New video brief','new-brief',{},true)) +
      `<div class="cw-toolbar"><div class="cw-actions">${button('List','plan-view',{view:'list',pressed:S.planView==='list'})}${button('Board','plan-view',{view:'board',pressed:S.planView==='board'})}</div><span class="cw-meta">${S.cloud==='synced'?'Saved on this device and synced to your private workspace.':'Saved on this device. Cloud sync is currently unavailable.'}</span>${button('Export backup','backup')}</div>${lastRemoved?`<div class="cw-notice" role="status">Idea removed. ${button('Undo','undo-remove')}</div>`:''}${!records.length?empty('Your next video starts with an idea','Explore a topic or create a brief of your own.',button('Find an idea','navigate',{page:'radar'},true)):S.planView==='board'?`<div class="cw-board">${D.stages.map(stage=>`<section class="cw-board-column" data-drop-stage="${stage}" aria-label="${labels[stage]}"><h2>${labels[stage]} <span>${records.filter(c=>c.stage===stage).length}</span></h2>${records.filter(c=>c.stage===stage).map(card).join('')||'<p class="cw-meta">No ideas in this stage.</p>'}</section>`).join('')}</div>`:`<div class="cw-plan-list">${records.map(card).join('')}</div>`}${records.length&&D.ideas().length>records.length?'<p class="cw-meta">Other channel plans remain saved. Switch your primary channel to view them.</p>':''}`;
  }
  function competitors() {
    const own=D.primary(), matches=S.channels.filter(c=>!S.competitorQuery||(c.name+' '+c.handle).toLowerCase().includes(S.competitorQuery.toLowerCase()));
    return heading('Your comparison group','Track creators who serve a similar audience. Choose your channel explicitly.',button('Compare selected','compare')) +
      `<form data-cw-form="add-channel" class="cw-panel cw-add-channel"><label>Channel name, @handle, or URL<input name="query" class="cw-input" placeholder="Find a YouTube channel…" required></label><label>Track as<select name="role" class="cw-input"><option value="competitor">Competitor</option><option value="primary" ${!own?'selected':''}>My channel</option></select></label><button class="btn btn-acc" type="submit">${icon('plus')} Add channel</button><div id="cwAddStatus" role="status"></div></form><div class="cw-toolbar"><label class="cw-search-label">Filter channels<input class="cw-input" type="search" data-cw-field="competitor-query" value="${e(S.competitorQuery)}" placeholder="Filter tracked channels…"></label><span class="cw-meta">${S.channels.filter(c=>!c.is_primary).length} competitors tracked</span></div><div id="cwCompetitorResults">${competitorRows(matches)}</div>`;
  }
  function competitorRows(matches) {
    return matches.length?matches.map(ch=>{
      const baseline=S.analysis?.baselines[ch.id];
      const logo=/^https:\/\//.test(ch.logo_url||'')?`<img src="${e(proxyImg(ch.logo_url))}" alt="" loading="lazy">`:`<span class="cw-avatar">${e(ch.name?.[0]||'?')}</span>`;
      return `<article class="cw-competitor"><div class="cw-channel-name">${logo}<div><div class="cw-kicker">${ch.is_primary?'Your channel':'Tracked competitor'}</div><h2>${e(ch.name)}</h2><span class="cw-meta">${e(ch.handle||'')}</span></div></div><div class="cw-competitor-numbers">${metric('Subscribers',count(ch.subscribers_raw),'Channel total')}${metric('Typical recent views',count(baseline?.median),baseline?.median!==null&&baseline?.median!==undefined?`${baseline.count} long-form uploads`:'More analysis needed')}</div><div class="cw-actions">${button('View channel','inspect',{channel:ch.id})}${!ch.is_primary?button('Set as mine','set-primary',{channel:ch.id}):''}${button(compareSet.includes(ch.id)?'Selected for comparison':'Add to comparison','toggle-compare',{channel:ch.id})}${button('Analyze more uploads','deep-scan',{channel:ch.id})}${!ch.is_primary?button('Stop tracking','stop-tracking',{channel:ch.id}):''}</div></article>`;
    }).join(''):empty('No channels in this view','Add your channel and related creators, or change the filter.');
  }
  function updates() {
    const actual = (typeof inboxItems==='undefined'?[]:inboxItems).filter(v=>!/^init-\d+$/.test(v.id));
    return heading('Updates','Changes from your tracked channels, with a clear path back to the evidence.',button('Mark all read','read-updates')) +
      (actual.length?actual.map(v=>`<article class="cw-idea-row"><div><div class="cw-kicker">${v.read?'Read':'New'} · ${e(time(v.ts))}</div><h3>${e(v.title)}</h3><p>${e(v.text||v.body||'')}</p><div class="cw-actions">${v.topicId?button('Explore evidence','explore',{topic:v.topicId}):''}${/^https:\/\/(www\.)?(youtube\.com|youtu\.be)\//.test(v.url||'')?`<a class="btn btn-gh" href="${e(v.url)}" target="_blank" rel="noopener noreferrer">View video</a>`:''}</div></div>${button('Dismiss','dismiss-update',{id:v.id})}</article>`).join(''):empty('No new updates','Updates appear when collected evidence changes. You can research ideas at any time.',button('Find ideas','navigate',{page:'radar'})));
  }
  function settings() {
    const prefs=S.preferences;
    return heading('Settings','Simple defaults for your workspace, with analysis controls available when you need them.') +
      `<section class="cw-panel"><h2>Your workspace</h2><form data-cw-form="preferences">${`<label class="cw-field">Appearance<select class="cw-input" name="appearance">${[['system','Follow system'],['dark','Dark'],['light','Light']].map(([v,l])=>`<option value="${v}" ${(prefs.appearance||'system')===v?'selected':''}>${l}</option>`).join('')}</select></label>`}<label class="cw-field">Timezone<input class="cw-input" name="timezone" value="${e(prefs.timezone||Intl.DateTimeFormat().resolvedOptions().timeZone)}" placeholder="Asia/Karachi"></label><p class="cw-meta">Video timestamps use your selected timezone. Target dates are calendar dates. Timing research is observational.</p><label class="cw-field">Research updates<select class="cw-input" name="updates"><option value="enabled" ${prefs.updates!==false?'selected':''}>Enabled</option><option value="disabled" ${prefs.updates===false?'selected':''}>Disabled</option></select></label><button class="btn btn-acc" type="submit">Save preferences</button><span id="cwPreferencesStatus" role="status"></span></form><hr><h3>Data and saved work</h3><p>${S.cloud==='synced'?'Your plan is saved locally and synced to your private browser workspace.':'Your plan is saved locally. Optional cloud sync is unavailable; device backups still work.'}</p><div class="cw-actions">${button('Export backup','backup')}${button('Retry cloud sync','sync-cloud')}<label class="btn btn-gh cw-file-label">Import backup<input type="file" accept="application/json,.json" data-cw-field="import"></label></div><p id="cwImportStatus" role="status"></p></section><details class="cw-research-tools"><summary>Advanced analysis settings</summary><p>These controls change topic grouping and alert thresholds. They are optional.</p><label>Analysis tool<select class="cw-input" data-cw-field="advanced"><option value="topics">Topic names and ignored words</option><option value="alerts">Notifications and external alerts</option><option value="timing">Publishing history analysis</option><option value="data">Caches and legacy backups</option></select></label><div id="settingsPanelBody" class="cw-advanced-body"></div>${button('Apply to current research','calculate')}</details>`;
  }
  function help() {
    return heading('A clearer way to plan your next video','Four places to work, with evidence behind every suggestion.') +
      `<div class="cw-help-grid">${[['Home','Start with a supported idea or continue your last draft.','dash'],['Find ideas','Select a topic, read the examples and limitations, then develop an original angle.','radar'],['My plan','Keep your brief, sources, next task, and production stage together.','studio'],['Competitors','Choose your channel and track creators with a related audience.','channels']].map(([h,p,r])=>`<section class="cw-panel"><h2>${h}</h2><p>${p}</p>${button('Open '+h,'navigate',{page:r})}</section>`).join('')}</div><section class="cw-section"><h2>How to read the evidence</h2><p>Catalog comparisons use recorded views relative to each channel's typical recent uploads. Video age affects this comparison. A strong result is a research signal, not a prediction.</p><p>“Not found” means a topic was absent from the uploads analyzed for the selected period. Your full history may contain other examples.</p><p>Title checks are editorial guidance. Search suggestions do not measure search volume. Publishing history does not measure when your audience is online.</p><p>Keyboard: 1 Home · 2 Competitors · 3 Find ideas · 4 My plan · Ctrl/Cmd K command menu · Escape close.</p></section>`;
  }
  function target() { return document.getElementById({dash:'dashMain',radar:'radarMain',studio:'studioMain',channels:'chTbl',brief:'briefMain',updates:'updatesMain',settings:'settingsMain',help:'helpMain'}[page]); }
  function applyAppearance() {
    const choice=S.preferences.appearance||'system';
    document.documentElement.dataset.appearance=choice==='system'?(matchMedia('(prefers-color-scheme: light)').matches?'light':'dark'):choice;
    document.documentElement.style.removeProperty('--acc');
  }
  function render(which=page) {
    page=which; const host=target(); if(!host)return Promise.resolve();
    if(page==='brief'&&!brief) brief=D.savedDraft()||{title:'',angle:'',stage:'idea',channelId:D.primary()?.id||null};
    const views={dash:home,radar:ideas,studio:plan,channels:competitors,brief:briefView,updates,settings,help};
    host.className='creator-workspace'; host.innerHTML='<div data-cw-status>'+status()+'</div>'+(views[page]||home)();
    if(page==='settings'){settingsTab='topics';renderSettingsBody();}
    document.getElementById('sbBadge').textContent=S.channels.filter(c=>!c.is_primary).length;
    const sync=document.getElementById('sbLastUpdated'); if(sync)sync.textContent=S.analyzing?'Updating analysis…':'Update analysis';
    const pill=document.getElementById('sbChName'), sub=document.getElementById('sbChSubs');
    if(pill)pill.textContent=D.primary()?.name||'Choose your channel';
    if(sub)sub.textContent=D.primary()?'Your channel':'Research mode';
    updateSidebarChannelPill();applyAppearance();icons();return Promise.resolve();
  }
  function setBriefStatus(message,error=false) { saveMessage=message; const el=document.getElementById('cwBriefStatus');if(el){el.textContent=message;el.classList.toggle('cw-error',error);} }
  function queueDraft() {
    dirtyBrief = true;
    clearTimeout(draftTimer); draftTimer=setTimeout(()=>{draftTimer=null;try{D.storeDraft(brief);setBriefStatus('Draft kept on this device.');}catch{setBriefStatus('Draft could not be saved. Keep this page open and export a backup.',true);}},300);
  }
  function beforeNavigate() {
    if(page==='brief'&&brief&&dirtyBrief){clearTimeout(draftTimer);draftTimer=null;try{D.storeDraft(brief);}catch{setBriefStatus('Your draft could not be saved. Export a backup before leaving.',true);return false;}}
    return true;
  }
  async function reviewTitle() {
    if(!brief?.title.trim())return;
    reviewController?.abort();reviewController=new AbortController();const value=brief.title;
    try{const {data}=await D.request('/api/intelligence/score-title',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({title:value,topic:brief.topic}),signal:reviewController.signal});
      if(page==='brief'&&brief.title===value){const el=document.getElementById('cwTitleChecks');if(el)el.innerHTML=`<strong>Editorial checks</strong> · ${data.length} characters${data.checks.map(c=>`<p>${e(c.label)}: ${e(c.message)}</p>`).join('')}`;}
    }catch{/* Keep the local character count if verification is unavailable. */}
  }
  function download(value,name,type='application/json') {const url=URL.createObjectURL(new Blob([value],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  async function act(action,b) {
    const id=b.dataset.id,channel=b.dataset.channel;
    if(action==='navigate'){if(page==='brief'&&brief){clearTimeout(draftTimer);try{D.storeDraft(brief);}catch{setBriefStatus('Draft has not been saved on this device.',true);return;}}sp(b.dataset.page);}
    if(action==='reload'){await D.load(true);render();}
    if(action==='calculate'){if(!D.sources().length){await D.analyze();render();}else{await D.calculate().catch(err=>{S.analysisError=err.message;render();});}}
    if(action==='analyze'){b.disabled=true;await D.analyze();render();}
    if(action==='explore'){S.selectedTopic=b.dataset.topic;S.filter='all';S.query='';sp('radar');}
    if(action==='select-topic'){S.selectedTopic=b.dataset.topic;document.getElementById('cwIdeasResults').innerHTML=ideaResults();serializeStateToHash();icons();if(innerWidth<=800)document.querySelector('#cwIdeasResults .cw-evidence')?.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});}
    if(action==='more-topics'){S.topicLimit+=8;document.getElementById('cwIdeasResults').innerHTML=ideaResults();icons();}
    if(action==='export-research'){openReportModal();}
    if(action==='filter'){S.filter=b.dataset.filter;render();}
    if(action==='develop'){openBrief(S.analysis?.topics.find(t=>t.topic_id===b.dataset.topic));}
    if(action==='new-brief'){openBrief();}
    if(action==='resume'){openBrief(null,D.savedDraft());}
    if(action==='edit'){openBrief(null,D.ideas().find(c=>c.id===id));}
    if(action==='plan-view'){S.planView=b.dataset.view;render();}
    if(action==='remove'){lastRemoved=D.remove(id);render();}
    if(action==='undo-remove'){D.restore(lastRemoved);lastRemoved=null;render();}
    if(action==='backup'){const value=D.exportBackup();if(brief)value.drafts[brief.channelId||'research']=brief;download(JSON.stringify(value,null,2),'yt-tracker-plan-backup.json');}
    if(action==='sync-cloud'){await D.loadCloud();render();}
    if(action==='inspect'){lastFocus=b;openDeepDive(channel,b.dataset.tab||'overview');}
    if(action==='set-primary'){await setPrimary(channel);}
    if(action==='toggle-compare'){toggleCompare(channel);render();}
    if(action==='compare'){const ch=D.primary()||S.channels.find(c=>compareSet.includes(c.id));if(ch)openDeepDive(ch.id,'compare');else toast('Select channels to compare first','e');}
    if(action==='deep-scan'){b.disabled=true;b.textContent='Analyzing up to 200 uploads…';await D.analyze(channel,true);render();}
    if(action==='stop-tracking'){await deleteChannel(channel);}
    if(action==='read-updates'){markAllInboxRead();render();}
    if(action==='dismiss-update'){inboxItems=inboxItems.filter(v=>v.id!==id);localStorage.setItem('yt_inbox_items',JSON.stringify(inboxItems));render();}
    if(action==='question-brief'){openBrief();brief.title=b.dataset.question;brief.topic=b.dataset.question;brief.angle='Answer this viewer question with a useful original example.';render('brief');}
    if(action==='generate'){
      if(!brief.topic&&!brief.title.trim()){setBriefStatus('Enter a topic or a draft title first.',true);return;}
      const ticket=++generationTicket;
      generation.loading=true;generation.error='';b.disabled=true;b.textContent='Generating…';
      try{const {data}=await D.request('/api/llm/generate-titles',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({topic:brief.topic||brief.title,current_title:brief.title,angle:brief.angle,audience:brief.audience,archetype:document.getElementById('cwTitleFormat').value,count:3})});if(ticket!==generationTicket)return;generation.titles=(data.titles||[]).filter(t=>t&&typeof t.title==='string');generation.source=data.source||'template';if(!generation.titles.length)generation.error='No title drafts were returned. Try again.';}
      catch(err){if(ticket===generationTicket)generation.error=err.message;}finally{if(ticket!==generationTicket)return;generation.loading=false;if(document.contains(b)){b.disabled=false;b.textContent='Generate title options';}const el=document.getElementById('cwTitleOptions');if(el)el.innerHTML=titleOptions();}
    }
    if(action==='use-title'){const t=generation.titles[Number(b.dataset.index)];if(t){brief.title=t.title;const input=document.querySelector('[name="title"]');input.value=t.title;document.getElementById('cwPreviewTitle').textContent=t.title;queueDraft();reviewTitle();}}
  }
  document.addEventListener('click',event=>{const b=event.target.closest('[data-cw-action]');if(!b)return;act(b.dataset.cwAction,b).catch(err=>{if(page==='brief')setBriefStatus(err.message,true);else toast(err.message,'e');});});
  document.addEventListener('input',event=>{
    const el=event.target,field=el.dataset.cwField;
    if(field==='topic-query'){S.query=el.value;document.getElementById('cwIdeasResults').innerHTML=ideaResults();icons();}
    if(field==='competitor-query'){S.competitorQuery=el.value;document.getElementById('cwCompetitorResults').innerHTML=competitorRows(S.channels.filter(c=>(c.name+' '+c.handle).toLowerCase().includes(el.value.toLowerCase())));icons();}
    if(field==='brief'){brief[el.name]=el.value;queueDraft();if(el.name==='title'){document.getElementById('cwPreviewTitle').textContent=el.value||'Your draft title';document.getElementById('cwTitleChecks').textContent=`Editorial checks · ${el.value.length} characters · no predicted click rate`;clearTimeout(titleTimer);titleTimer=setTimeout(reviewTitle,350);}if(el.name==='thumbnailConcept')document.getElementById('cwPreviewConcept').textContent=el.value||'Your thumbnail concept';}
  });
  document.addEventListener('change',async event=>{
    const el=event.target,field=el.dataset.cwField;
    try{
      if(field==='range'||field==='format'){S[field]=field==='range'?Number(el.value):el.value;await D.calculate();}
      if(field==='stage'){D.move(el.dataset.id,el.value);render();}
      if(field==='advanced'){settingsTab=el.value;renderSettingsBody();}
      if(field==='inspector-format'){inspectorFormat=el.value;const ch=all.find(c=>c.id===ddChannelId);if(ch)renderDDVideos(ch);}
      if(field==='import'&&el.files[0]){const file=el.files[0];if(file.size>5*1024*1024)throw new Error('Choose a backup smaller than 5 MB.');const n=D.importBackup(JSON.parse(await file.text()));document.getElementById('cwImportStatus').textContent=`Imported ${n} ideas. Existing work is preserved.`;}
    }catch(err){if(field==='stage')render();toast(err.message,'e');}
  });
  document.addEventListener('submit',async event=>{
    const form=event.target,kind=form.dataset.cwForm;if(!kind)return;event.preventDefault();
    const submit=form.querySelector('[type="submit"]')||form.querySelector('button');
    try{
      if(kind==='brief'){
        clearTimeout(draftTimer);draftTimer=null;
        if(brief.publishedUrl){const url=new URL(brief.publishedUrl),allowed=['youtube.com','www.youtube.com','m.youtube.com','youtu.be'];if(!allowed.includes(url.hostname)||url.protocol!=='https:')throw new Error('Use an HTTPS YouTube video URL.');const vid=url.hostname==='youtu.be'?url.pathname.slice(1):url.searchParams.get('v')||url.pathname.match(/\/(?:shorts|live)\/([^/]+)/)?.[1];if(!/^[a-zA-Z0-9_-]{11}$/.test(vid||''))throw new Error('Enter a URL for one published YouTube video.');brief.publishedVideoId=vid;brief.publishedUrl='https://www.youtube.com/watch?v='+vid;brief.stage='published';}
        else{delete brief.publishedVideoId;if(brief.stage==='published')brief.stage='ready';}
        brief=D.saveIdea(brief);dirtyBrief=false;serializeStateToHash();setBriefStatus(S.cloud==='synced'?'Saved. Cloud sync is updating.':'Saved on this device.');
      }
      if(kind==='add-channel'){
        submit.disabled=true;document.getElementById('cwAddStatus').textContent='Adding channel…';
        const values=new FormData(form);const {data}=await D.request('/api/channels/add',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({q:values.get('query'),is_primary:values.get('role')==='primary'})});
        await D.load(true);S.selectedTopic=null;render('channels');toast(`Tracking ${data.channel.name}`,'s');
      }
      if(kind==='preferences'){
        const values=new FormData(form),tz=String(values.get('timezone'));try{new Intl.DateTimeFormat('en',{timeZone:tz});}catch{throw new Error('Enter a valid timezone, such as Asia/Karachi.');}
        D.preferences({appearance:values.get('appearance'),timezone:tz,updates:values.get('updates')!=='disabled'});applyAppearance();document.getElementById('cwPreferencesStatus').textContent='Preferences saved.';
      }
      if(kind==='questions'){
        questions.loading=true;questions.error='';submit.disabled=true;const {data}=await D.request('/api/autocomplete-voids?q='+encodeURIComponent(new FormData(form).get('query')));questions.results=data.voids||[];document.getElementById('cwQuestionResults').innerHTML=questionResults()||'<p>No suggestions were returned. Try a more specific question.</p>';
      }
    }catch(err){if(kind==='brief')setBriefStatus(err.message,true);else{const el=document.getElementById(kind==='add-channel'?'cwAddStatus':kind==='preferences'?'cwPreferencesStatus':'cwQuestionResults');if(el){el.textContent=err.message;el.setAttribute('role','alert');}}}
    finally{if(submit&&document.contains(submit))submit.disabled=false;questions.loading=false;}
  });
  document.addEventListener('dragstart',event=>{const card=event.target.closest('[data-card-id]');if(card)event.dataTransfer.setData('text/plain',card.dataset.cardId);});
  document.addEventListener('dragover',event=>{if(event.target.closest('[data-drop-stage]'))event.preventDefault();});
  document.addEventListener('drop',event=>{const target=event.target.closest('[data-drop-stage]');if(!target)return;event.preventDefault();try{D.move(event.dataTransfer.getData('text/plain'),target.dataset.dropStage);render();}catch(err){toast(err.message,'e');}});
  window.addEventListener('creator:data',()=>{
    if(ddChannelId){const ch=all.find(c=>c.id===ddChannelId);if(ch){if(ddActiveTab==='overview')renderDDOverview(ch);if(ddActiveTab==='topics')renderDDTopics(ch);if(ddActiveTab==='videos')renderDDVideos(ch);if(ddActiveTab==='growth')renderDDGrowth(ch);if(ddActiveTab==='compare')renderDDCompare(ch);}}
    if(page==='settings')return;
    if(page==='brief'){const el=document.getElementById('cwBriefStatus');if(el&&!saveMessage)el.textContent='Draft kept on this device.';return;}
    if(document.activeElement?.matches('.creator-workspace input,.creator-workspace textarea,.creator-workspace select')){const stateHost=target()?.querySelector('[data-cw-status]');if(stateHost)stateHost.innerHTML=status();if(page==='radar'&&document.getElementById('cwIdeasResults')){document.getElementById('cwIdeasResults').innerHTML=ideaResults();icons();}return;}
    if(!renderScheduled){renderScheduled=true;requestAnimationFrame(()=>{renderScheduled=false;render();});}
  });
  window.addEventListener('beforeunload',event=>{if(page==='brief'&&draftTimer){clearTimeout(draftTimer);try{D.storeDraft(brief);draftTimer=null;}catch{event.preventDefault();event.returnValue='';}}});
  async function start(){const params=new URLSearchParams(location.hash.slice(1));S.query=params.get('query')||'';S.selectedTopic=params.get('cw_topic');S.range=[30,90,180,365].includes(Number(params.get('range')))?Number(params.get('range')):90;S.format=params.get('format')==='shorts'?'shorts':'longform';applyAppearance();await D.load();const edit=params.get('brief_id');if(edit){const record=D.ideas().find(c=>c.id===edit);brief=record?JSON.parse(JSON.stringify(record)):null;}loadInboxItems();await render();D.loadCloud();deserializeStateFromHash();}
  window.CreatorWorkspace={render,start,pageTitles,openBrief,beforeNavigate,restoreFocus:()=>lastFocus?.focus(),get page(){return page;},get briefId(){return brief?.id||null;}};
  // Compatibility commands keep existing deep-dive links and imported bookmarks useful.
  renderDash=()=>render('dash');renderTopicRadarPage=()=>render('radar');renderStudio=()=>render('studio');renderChannels=()=>render('channels');
  openTitleLabWithTopic=name=>openBrief(S.analysis?.topics.find(t=>t.topic===name)||{topic:name});
  openAiTitleSynthesizer=(name,title)=>{openTitleLabWithTopic(name);if(title){brief.title=title;render('brief');}};
  window.createPipelineCard=record=>D.saveIdea({title:record.title,topic:record.topic||record.tag,notes:record.notes,stage:record.stage||'idea'});
  setPrimary=async id=>{await D.request(`/api/channels/${encodeURIComponent(id)}/set-primary`,{method:'POST'});await D.load(true);brief=null;render(page);};
  deleteChannel=async id=>{await D.request(`/api/channels/${encodeURIComponent(id)}`,{method:'DELETE'});compareSet=compareSet.filter(v=>v!==id);localStorage.setItem('yt_compare_set',JSON.stringify(compareSet));delete _enrichCache[id];await D.load(true);render(page);};
  refreshAll=()=>D.analyze();refreshOne=async id=>{await D.request(`/api/channels/${encodeURIComponent(id)}/refresh`,{method:'POST'});delete _enrichCache[id];await D.load(true);await D.analyze(id);};
  openSettingsModal=()=>sp('settings');openShortcutsModal=()=>sp('help');window.startSpotlightTour=()=>sp('help');
  syncPipelineWithPublishedVideos=()=>{};
  fetchAll=async()=>{await D.load();return S.channels;};
  exportDataBackup=()=>download(JSON.stringify(D.exportBackup(),null,2),'yt-tracker-plan-backup.json');
  importDataBackup=async event=>{try{const file=event.target.files?.[0];if(file)D.importBackup(JSON.parse(await file.text()));}catch(err){toast(err.message,'e');}};
  const originalOpen=openDeepDive, originalClose=closeDeepDive;
  openDeepDive=async(...args)=>{lastFocus=document.activeElement;await originalOpen(...args);const panel=document.getElementById('page-channel');if(panel?.classList.contains('open')){panel.setAttribute('aria-hidden','false');document.querySelector('.app-layout').inert=true;panel.querySelector('button')?.focus();}};
  closeDeepDive=()=>{originalClose();document.getElementById('page-channel')?.setAttribute('aria-hidden','true');document.querySelector('.app-layout').inert=false;lastFocus?.focus?.();};
  toggleComparePopover=event=>{event?.stopPropagation();renderCompareTray();const pop=document.getElementById('comparePopover');pop.classList.toggle('open');if(pop.classList.contains('open')){const rect=document.getElementById('sidebarComparePill').getBoundingClientRect();pop.style.position='fixed';pop.style.left=Math.min(innerWidth-pop.offsetWidth-12,Math.max(12,rect.right+8))+'px';pop.style.top=Math.max(12,Math.min(innerHeight-pop.offsetHeight-12,rect.top-pop.offsetHeight-8))+'px';pop.querySelector('input')?.focus();}};
  document.addEventListener('keydown',event=>{if(!ddChannelId)return;const panel=document.getElementById('page-channel');if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();closeDeepDive();}if(event.key==='Tab'){const controls=[...panel.querySelectorAll('button,a[href],input,select,textarea')].filter(el=>!el.disabled&&el.getClientRects().length);if(!controls.length)return;const first=controls[0],last=controls.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}}},true);
  const originalSidebar=toggleSidebar;
  toggleSidebar=force=>{originalSidebar(force);const open=document.querySelector('.sidebar').classList.contains('open');document.getElementById('mobileMenuBtn').setAttribute('aria-expanded',String(open));document.querySelector('.main-canvas').inert=open&&innerWidth<=768;if(open)document.querySelector('.sidebar button')?.focus();};
  window.toggleSidebar=toggleSidebar;
  const originalCommand = openCommandPalette;
  openCommandPalette = () => { toggleSidebar(false); originalCommand(); };

  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&document.querySelector('.sidebar.open')){event.preventDefault();event.stopImmediatePropagation();toggleSidebar(false);document.getElementById('mobileMenuBtn').focus();}},true);
  window.addEventListener('resize',()=>{if(innerWidth>768&&document.querySelector('.sidebar.open'))toggleSidebar(false);});
  function inspector(tab,content){const panel=document.getElementById('ddPanel-'+tab);if(panel){panel.innerHTML='<div class="creator-workspace">'+content+'</div>';icons();}}
  renderDDOverview=async ch=>{
    const baseline=S.analysis?.baselines[ch.id],vids=D.sources().filter(v=>v.channel_id===ch.id).sort((a,b)=>String(b.published_at||b.date).localeCompare(String(a.published_at||a.date)));
    inspector('overview',heading('Channel overview','Measured channel totals and the upload sample available for research.')+`<div class="cw-metrics">${metric('Subscribers',count(ch.subscribers_raw),'Current channel total')}${metric('Lifetime views',count(ch.total_views_raw),'Across all videos')}${metric('Typical recent views',count(baseline?.median),baseline?.median!=null?baseline.count+' long-form uploads':'More analysis needed')}</div><section class="cw-panel"><h2>Available evidence</h2><p>${vids.length} uploads currently available for this channel. Research recommendations use the selected history and format.</p><div class="cw-actions">${button('Analyze more uploads','deep-scan',{channel:ch.id})}${button('Find related ideas','navigate',{page:'radar'})}</div></section><section class="cw-section"><h2>Latest analyzed uploads</h2>${vids.slice(0,5).map(v=>`<div class="cw-video-row"><a href="https://www.youtube.com/watch?v=${e(v.video_id||v.id)}" target="_blank" rel="noopener noreferrer">${e(v.title)}</a><div class="cw-meta">${count(v.view_count??v.views_raw)} recorded views · ${e(time(v.published_at||v.date))}</div></div>`).join('')||'<p>No uploads analyzed yet.</p>'}</section>`);
  };
  renderDDVideos=async ch=>{
    const vids=D.sources().filter(v=>v.channel_id===ch.id&&(inspectorFormat==='all'||(inspectorFormat==='longform'?v.is_short===false:v.is_short===true))).sort((a,b)=>String(b.published_at||b.date).localeCompare(String(a.published_at||a.date)));
    inspector('videos',heading('Analyzed uploads',`${vids.length} uploads in this catalog sample. Recorded views are cumulative totals from the last collection.`,button('Analyze more uploads','deep-scan',{channel:ch.id}))+`<label class="cw-field">Format<select class="cw-input" data-cw-field="inspector-format">${[['all','All known uploads'],['longform','Long-form'],['shorts','Shorts']].map(([v,l])=>`<option value="${v}" ${inspectorFormat===v?'selected':''}>${l}</option>`).join('')}</select></label>${vids.map(v=>`<article class="cw-video-row"><a href="https://www.youtube.com/watch?v=${e(v.video_id||v.id)}" target="_blank" rel="noopener noreferrer">${e(v.title)} ${icon('external-link')}</a><div class="cw-meta">${count(v.view_count??v.views_raw)} recorded views · ${e(time(v.published_at||v.date))} · ${v.is_short===true?'Short':v.is_short===false?'Long-form':'Format unknown'}</div></article>`).join('')||empty('No uploads in this view','Analyze more uploads or choose a different format.')}`);
  };
  renderDDTopics=ch=>{
    const topics=(S.analysis?.topics||[]).filter(t=>t.channel_ids.includes(ch.id)||(ch.is_primary&&t.creator_coverage.count>0));
    inspector('topics',heading('Topics in this sample','These topics use the same evidence as Find ideas.',button('Analyze more uploads','deep-scan',{channel:ch.id}))+topics.map(t=>topicRow(t)).join('')+(topics.length?'':empty('No related topic groups yet','Analyze more history to collect repeated examples.')));
  };
  renderDDGrowth=async ch=>{
    const rows=(S.snapshots[ch.id]||[]).slice().sort((a,b)=>String(b.date).localeCompare(String(a.date)));
    inspector('growth',heading('Recorded channel history','Snapshots show observed cumulative totals. Missing periods are not estimated.')+(rows.length?`<div class="scroll-x"><table class="data-table"><thead><tr><th>Date</th><th>Subscribers</th><th>Lifetime views</th></tr></thead><tbody>${rows.slice(0,90).map(v=>`<tr><td>${e(v.date)}</td><td>${count(v.subscribers)}</td><td>${count(v.views)}</td></tr>`).join('')}</tbody></table></div>`:empty('More history is needed','Refresh channel data over time to collect snapshots.'))+`<section class="cw-section"><h2>Publishing patterns</h2><p>Historical publish times describe when creators uploaded. They do not measure viewer activity or establish a best time to publish. Select your preferred timezone in Settings.</p></section>`);
  };
  renderDDCompare=ch=>{
    const selected=all.filter(c=>c.id===ch.id||c.is_primary||compareSet.includes(c.id)).slice(0,5);
    inspector('compare',heading('Compare channels','Compare measured totals and typical long-form catalog views.')+`<div class="cw-actions">${button('Choose channels','navigate',{page:'channels'})}</div><div class="scroll-x"><table class="data-table"><thead><tr><th>Channel</th><th>Subscribers</th><th>Typical recent views</th><th>Lifetime views</th></tr></thead><tbody>${selected.map(c=>`<tr><td>${e(c.name)}${c.is_primary?' (You)':''}</td><td>${count(c.subscribers_raw)}</td><td>${count(S.analysis?.baselines[c.id]?.median)}</td><td>${count(c.total_views_raw)}</td></tr>`).join('')}</tbody></table></div>`);
  };
  openReportModal=()=>{
    const a=S.analysis;const lines=['# YT Tracker research',`Analyzed period: ${S.range} days. Format: ${S.format}.`,a?`Calculated: ${a.analyzed_at}. Formula: ${a.formula_version}.`:'No topic analysis available.','Catalog comparisons are descriptive, not predictions.',''];
    (a?.topics||[]).forEach(t=>{lines.push(`## ${t.topic_label}`,t.reason,coverage(t),`Evidence: ${t.evidence_quality.label}.`,...t.supporting_videos.map(v=>`- ${v.title} — ${v.channel_name}: ${v.url}`),'');});
    download(lines.join('\n'),'yt-tracker-research.md','text/markdown');
  };
})();
