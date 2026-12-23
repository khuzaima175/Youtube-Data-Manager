// main.js — App boot, smooth router, breadcrumbs, ⌘K search shortcut, and concise Help dialog.

import { api } from './api.js';
import { renderChannelPage, renderChannels } from './channels.js';
import { renderHome } from './home.js';
import { renderIdeaPage } from './idea-page.js';
import { renderIdeas } from './ideas.js';
import { renderMakeVideo } from './make-video.js';
import { renderPlan } from './plan.js';
import { renderSettings } from './settings.js';
import { renderSetup } from './setup.js';
import { setNavigator, state } from './state.js';
import { closeModal, esc, fmtNum, openModal, refreshIcons } from './ui.js';

const mainView = document.getElementById('mainView');

const CRUMB_LABELS = {
  home: 'Home',
  ideas: 'Ideas',
  idea: 'Ideas / Proof',
  make: 'Make a Video',
  plan: 'My Plan',
  channels: 'Channels',
  channel: 'Channels / Channel Page',
  settings: 'Settings',
  setup: 'Welcome Setup',
};

function updateChrome({ myChannel, channelCount, planCount, planDelta } = {}) {
  if (myChannel !== undefined) state.myChannel = myChannel;
  if (channelCount !== undefined) state.channelCount = channelCount;
  if (planCount !== undefined) state.planCount = planCount;
  if (planDelta) state.planCount = Math.max(0, state.planCount + planDelta);

  const chBadge = document.getElementById('navChannelCount');
  if (chBadge) {
    chBadge.textContent = String(state.channelCount);
    chBadge.hidden = state.channelCount <= 0;
  }
  const plBadge = document.getElementById('navPlanCount');
  if (plBadge) {
    plBadge.textContent = String(state.planCount);
    plBadge.hidden = state.planCount <= 0;
  }
  const chip = document.getElementById('sidebarMyChannel');
  if (chip && state.myChannel) {
    chip.hidden = false;
    chip.innerHTML = `
      <img src="${esc(state.myChannel.logo_url || '')}" alt="" />
      <div class="my-channel-chip-info">
        <div class="my-channel-chip-name">${esc(state.myChannel.name || '')}</div>
        <div class="my-channel-chip-sub">${fmtNum(state.myChannel.subscribers_raw || 0)} subs</div>
      </div>
    `;
  }
}

function setActiveNav(route) {
  const navRoute = route === 'idea' ? 'ideas' : (route === 'channel' ? 'channels' : route);
  document.querySelectorAll('[data-nav]').forEach((el) => {
    el.classList.toggle('active', el.dataset.nav === navRoute);
  });
  document.getElementById('btnSidebarMake')?.classList.toggle('active', route === 'make');
  const crumb = document.getElementById('crumbCurrent');
  if (crumb) crumb.textContent = CRUMB_LABELS[route] || 'Home';
}

function closeMobileSidebar() {
  document.getElementById('sidebar')?.classList.remove('open');
  document.getElementById('sidebarBackdrop')?.classList.remove('open');
}

function routeTo(route, params = {}) {
  state.route = route;
  state.routeParams = params;
  state.renderSeq = (state.renderSeq || 0) + 1;
  setActiveNav(route);
  closeMobileSidebar();
  window.scrollTo({ top: 0, behavior: 'auto' });

  const render = () => {
    mainView.classList.remove('view-enter');
    void mainView.offsetWidth;
    mainView.classList.add('view-enter');

    if (route === 'home') renderHome(mainView, updateChrome);
    else if (route === 'ideas') renderIdeas(mainView);
    else if (route === 'idea') renderIdeaPage(mainView, params.id);
    else if (route === 'make') renderMakeVideo(mainView, updateChrome);
    else if (route === 'plan') renderPlan(mainView, updateChrome);
    else if (route === 'channels') renderChannels(mainView, updateChrome);
    else if (route === 'channel') renderChannelPage(mainView, params.id);
    else if (route === 'settings') renderSettings(mainView, updateChrome);
    else if (route === 'setup') renderSetup(mainView, updateChrome);
    else renderHome(mainView, updateChrome);
  };

  render();
}

function openHelpModal() {
  openModal('How YT Tracker works', `
    <div class="stack" style="gap:10px;font-size:13.5px;color:var(--text-2);line-height:1.55">
      <p><strong style="color:var(--text)">Usual views:</strong> the middle view count (median) of a channel's last 30 long videos that are at least 7 days old.</p>
      <p><strong style="color:var(--text)">Hit video:</strong> any video that earned at least <strong style="color:var(--text)">2×</strong> its own channel's usual views. Fair to small and big channels alike.</p>
      <p><strong style="color:var(--text)">Gap:</strong> 2 or more other channels had a hit on this topic, and you have 0 videos on it.</p>
      <p><strong style="color:var(--text)">Do it again:</strong> one of your own videos got 2× your usual views — worth making a part 2.</p>
      <p><strong style="color:var(--text)">Always popular:</strong> hits on 3 or more other channels over the last 6 months.</p>
      <p><strong style="color:var(--text)">Trending up:</strong> more hits in the last 30 days than in the 60 days before. Never used as a default label.</p>
      <p><strong style="color:var(--text)">Proof strength:</strong> Strong = 3+ hits from 2+ channels · Some = 2 hits · Early signal = 1 hit (hidden by default).</p>
      <p><strong style="color:var(--text)">Too new:</strong> videos younger than 7 days are marked honestly so brand-new uploads never look like flops.</p>
    </div>
  `);
}

function bindChrome() {
  document.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => routeTo(btn.dataset.nav));
  });

  document.getElementById('btnSidebarMake')?.addEventListener('click', () => {
    state.draftVideo = { ideaId: null, ideaName: '', title: '', titleIdeas: [], proofVideos: [], videoStyle: 'Beginner guide' };
    routeTo('make');
  });

  const focusSearch = () => {
    const input = document.getElementById('globalSearchInput');
    if (input) {
      input.focus();
      input.select();
    }
  };

  document.getElementById('btnSidebarSearch')?.addEventListener('click', () => {
    closeMobileSidebar();
    focusSearch();
  });

  document.getElementById('btnOpenHelp')?.addEventListener('click', openHelpModal);
  document.getElementById('btnOpenSettings')?.addEventListener('click', () => routeTo('settings'));

  document.getElementById('btnMobileMenu')?.addEventListener('click', () => {
    document.getElementById('sidebar')?.classList.toggle('open');
    document.getElementById('sidebarBackdrop')?.classList.toggle('open');
  });
  document.getElementById('sidebarBackdrop')?.addEventListener('click', closeMobileSidebar);

  document.getElementById('modalCloseBtn')?.addEventListener('click', closeModal);
  document.getElementById('modalBackdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'modalBackdrop') closeModal();
  });

  document.getElementById('globalSearchForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = document.getElementById('globalSearchInput')?.value.trim() || '';
    state.ideasFilter.q = q;
    state.ideasFilter.label = 'all';
    routeTo('ideas');
  });

  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      focusSearch();
    } else if (e.key === 'Escape') {
      closeModal();
      closeMobileSidebar();
    }
  });

  document.getElementById('btnSignOut')?.addEventListener('click', async () => {
    await api.logout().catch(() => {});
    window.location.href = '/login';
  });
}

function boot() {
  setNavigator(routeTo);
  bindChrome();
  refreshIcons();

  // Run auth status check in parallel with /api/home to eliminate the startup waterfall.
  api.authStatus()
    .then((auth) => {
      state.authRequired = Boolean(auth.auth_required);
      const signOutBtn = document.getElementById('btnSignOut');
      if (signOutBtn) signOutBtn.hidden = !state.authRequired;
    })
    .catch(() => {
      // Ignore and let /api/home handle auth redirect
    });

  routeTo('home');
}

boot();
