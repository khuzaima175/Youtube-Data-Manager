// state.js — Simple in-memory UI state (no plan/dismissed data stored in localStorage).

export const state = {
  route: 'home',
  routeParams: {},
  renderSeq: 0,
  authRequired: false,
  myChannel: null,
  channelCount: 0,
  planCount: 0,
  ideasFilter: {
    label: 'all',
    q: '',
    hideMade: true,
    includeWeak: false,
  },
  selectedCompare: new Set(),
  draftVideo: null,
};

let _navigator = null;

export function setNavigator(fn) {
  _navigator = fn;
}

export function navigate(route, params = {}) {
  if (_navigator) _navigator(route, params);
}
