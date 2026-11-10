// Application shell: first-run check, layout, navigation and hash router.
import { api, h, state, guard } from './lib.js';
import { renderSetup } from './views/setup.js';
import { renderLogin } from './views/login.js';
import { renderDashboard } from './views/dashboard.js';
import { renderUpdate } from './views/update.js';
import { renderGoals, renderGoalDetail } from './views/goals.js';
import { renderAllocations } from './views/allocations.js';
import { renderAccounts } from './views/accounts.js';
import { renderCommitments } from './views/commitments.js';
import { renderJourney } from './views/journey.js';
import { renderSnapshot, renderCompare } from './views/snapshot.js';
import { renderReviews, renderReview } from './views/reviews.js';
import { renderSettings } from './views/settings.js';
import { renderImport } from './views/import.js';
import { renderImportReview } from './views/importReview.js';

const NAV = [
  ['dashboard', 'Dashboard'], ['update', 'Update Values'], ['goals', 'Goals'], ['allocations', 'Allocations'],
  ['accounts', 'Accounts'], ['commitments', 'Cash Commitments'], ['journey', 'Journey'], ['reviews', 'Reviews'],
  ['import', 'Import'], ['settings', 'Settings'],
];
const PHONE_TABS = [['dashboard', 'Home'], ['update', 'Update'], ['goals', 'Goals'], ['journey', 'Journey']];

const ROUTES = {
  dashboard: renderDashboard, update: renderUpdate, goals: (el, [id]) => (id ? renderGoalDetail(el, id) : renderGoals(el)),
  allocations: renderAllocations, accounts: renderAccounts, commitments: renderCommitments,
  journey: renderJourney, snapshot: (el, [id]) => renderSnapshot(el, id), compare: renderCompare,
  reviews: (el, [id]) => (id ? renderReview(el, id) : renderReviews(el)), settings: renderSettings,
  import: (el, [id]) => (id ? renderImportReview(el, id) : renderImport(el)),
};

let content;
let navLinks = [];
let renderToken = 0;

const parseRoute = () => {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  return { name: parts[0] ?? 'dashboard', args: parts.slice(1) };
};

async function route() {
  const { name, args } = parseRoute();
  const view = ROUTES[name] ?? ROUTES.dashboard;
  navLinks.forEach((a) => {
    if (a.dataset.route === name) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  const token = ++renderToken;
  const holder = h('div', {});
  // Views append conditional parts and lists directly; empty ones must not print as text.
  holder.append = (...nodes) => Element.prototype.append.apply(holder, nodes.flat(Infinity).filter((n) => n !== null && n !== undefined && n !== false));
  await guard(() => view(holder, args));
  if (token === renderToken) {
    content.replaceChildren(holder);
    window.scrollTo(0, 0);
    document.dispatchEvent(new Event('view-mounted'));
  }
}

export const rerender = route;

function navAnchor(id, label, cls) {
  const a = h('a', { href: `#/${id}`, class: cls, 'data-route': id }, label);
  navLinks.push(a);
  return a;
}

function moreMenu() {
  const others = NAV.filter(([id]) => !PHONE_TABS.some(([t]) => t === id));
  const dialog = h('dialog', {}, h('h2', {}, 'More'),
    others.map(([id, label]) => h('a', { class: 'nav-link', href: `#/${id}`, onclick: () => dialog.close() }, label)),
    h('div', { class: 'actions' }, h('button', { onclick: () => dialog.close() }, 'Close')));
  document.body.append(dialog);
  return () => dialog.showModal();
}

function renderShell(root) {
  navLinks = [];
  const openMore = moreMenu();
  const datePicker = h('input', { type: 'date', 'aria-label': 'As-of date', value: state.asOf, onchange: (e) => {
    if (e.target.value) { state.asOf = e.target.value; route(); }
  } });
  content = h('main', { class: 'content' });
  root.replaceChildren(h('div', { class: 'layout' },
    h('nav', { class: 'side', 'aria-label': 'Main' }, h('div', { class: 'brand' }, 'Family Portfolio'), NAV.map(([id, label]) => navAnchor(id, label, 'nav-link'))),
    h('div', { class: 'main' },
      h('header', { class: 'topbar' },
        h('div', { class: 'title' }, state.household?.name ?? '', state.demo ? h('span', { class: 'demo' }, 'Demo data') : null),
        h('label', {}, 'As of', datePicker)),
      content),
    h('nav', { class: 'tabbar', 'aria-label': 'Phone' }, PHONE_TABS.map(([id, label]) => navAnchor(id, label)), h('button', { onclick: openMore }, 'More'))));
}

async function start() {
  const root = document.getElementById('app');
  const auth = await api('/auth/status');
  if (!auth.authenticated) {
    renderLogin(root, start);
    return;
  }
  const setup = await api('/setup/status');
  state.demo = setup.demo;
  if (setup.needsSetup) {
    renderSetup(root, start);
    return;
  }
  state.household = await api('/household');
  renderShell(root);
  await route();
}

window.addEventListener('hashchange', route);
window.addEventListener('auth-required', () => renderLogin(document.getElementById('app'), start));
start().catch((err) => {
  document.getElementById('app').replaceChildren(h('p', { class: 'notice bad' }, `The app could not start: ${err.message}`));
});
