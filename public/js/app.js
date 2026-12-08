// Application shell: first-run check, layout, navigation and hash router.
import { api, brand, fmt, h, icon, installTips, monthEndIso, proofLine, state, guard } from './lib.js';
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
// Brand feature icons for each screen; screens reached from another share its icon.
const ICONS = {
  dashboard: 'family', update: 'update-values', goals: 'goals', allocations: 'allocate', accounts: 'accounts', commitments: 'commitments',
  journey: 'journey', snapshot: 'journey', compare: 'journey', reviews: 'reviews', import: 'import', settings: 'settings',
};
const PHONE_TABS = [['dashboard', 'Home'], ['update', 'Update'], ['goals', 'Goals'], ['journey', 'Journey']];

const ROUTES = {
  dashboard: renderDashboard, update: renderUpdate, goals: (el, [id]) => (id ? renderGoalDetail(el, id) : renderGoals(el)),
  allocations: renderAllocations, accounts: renderAccounts, commitments: renderCommitments,
  journey: renderJourney, snapshot: (el, [id]) => renderSnapshot(el, id), compare: renderCompare,
  reviews: (el, [id]) => (id ? renderReview(el, id) : renderReviews(el)), settings: renderSettings,
  import: (el, [id]) => (id ? renderImportReview(el, id) : renderImport(el)),
};

let content;
let monthPicker;
let months = null;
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
  syncMonthPicker();
  const token = ++renderToken;
  const holder = h('div', {});
  // Views append conditional parts and lists directly; empty ones must not print as text.
  holder.append = (...nodes) => Element.prototype.append.apply(holder, nodes.flat(Infinity).filter((n) => n !== null && n !== undefined && n !== false));
  await guard(() => view(holder, args));
  if (token === renderToken) {
    // Each screen's heading carries its menu icon, so the two are easy to match up.
    holder.querySelector(':scope > h1')?.prepend(icon(ICONS[name] ?? 'family', 'icon-title'));
    content.replaceChildren(holder);
    window.scrollTo(0, 0);
    document.dispatchEvent(new Event('view-mounted'));
  }
}

export const rerender = route;

/** Months from the first value (at least a year back) to now, newest first. */
function monthOptions() {
  const out = [];
  const [cy, cm] = months.current.split('-').map(Number);
  for (let i = 0; ; i++) {
    const d = new Date(cy, cm - 1 - i, 1);
    const m = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    out.push(m);
    if (i >= 11 && m <= months.first) break;
  }
  return out;
}

/** Screens can move to another date (Update Values does), so the picker follows the current as-of date. */
function syncMonthPicker() {
  if (!monthPicker) return;
  const month = state.asOf.slice(0, 7);
  if (![...monthPicker.options].some((o) => o.value === month)) monthPicker.append(h('option', { value: month }, fmt.month(month)));
  monthPicker.value = month;
}

function navAnchor(id, label, cls) {
  const a = h('a', { href: `#/${id}`, class: cls, 'data-route': id }, icon(ICONS[id]), h('span', {}, label));
  navLinks.push(a);
  return a;
}

function moreMenu() {
  const others = NAV.filter(([id]) => !PHONE_TABS.some(([t]) => t === id));
  const dialog = h('dialog', {}, h('h2', {}, 'More'),
    others.map(([id, label]) => h('a', { class: 'nav-link', href: `#/${id}`, onclick: () => dialog.close() }, icon(ICONS[id]), h('span', {}, label))),
    h('div', { class: 'actions' }, h('button', { onclick: () => dialog.close() }, 'Close')));
  document.body.append(dialog);
  return () => dialog.showModal();
}

// The header shows the household name; Settings announces a rename so it changes without a restart.
const householdName = h('span', { class: 'household-name' });
const showHouseholdName = () => { householdName.textContent = state.household?.name ?? ''; };
window.addEventListener('household-changed', showHouseholdName);

function renderShell(root) {
  navLinks = [];
  showHouseholdName();
  const openMore = moreMenu();
  // The current month runs to today; an earlier month is shown as at its last day.
  monthPicker = h('select', { 'aria-label': 'Month', onchange: (e) => {
    state.asOf = e.target.value === months.current ? months.today : monthEndIso(e.target.value);
    route();
  } }, monthOptions().map((m) => h('option', { value: m }, fmt.month(m))));
  content = h('main', { class: 'content' });
  root.replaceChildren(h('div', { class: 'layout' },
    h('nav', { class: 'side', 'aria-label': 'Main' }, brand(), NAV.map(([id, label]) => navAnchor(id, label, 'nav-link')), proofLine()),
    h('div', { class: 'main' },
      h('header', { class: 'topbar' },
        h('div', { class: 'title' }, householdName, state.demo ? h('span', { class: 'demo' }, 'Demo data') : null),
        h('label', {}, 'Month', monthPicker)),
      content),
    h('nav', { class: 'tabbar', 'aria-label': 'Phone' }, PHONE_TABS.map(([id, label]) => navAnchor(id, label)), h('button', { onclick: openMore }, icon('more'), h('span', {}, 'More')))));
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
  months = await api('/snapshots/months');
  state.asOf = months.today;
  renderShell(root);
  await route();
}

installTips();
window.addEventListener('hashchange', route);
window.addEventListener('auth-required', () => renderLogin(document.getElementById('app'), start));
start().catch((err) => {
  document.getElementById('app').replaceChildren(h('p', { class: 'notice bad' }, `The app could not start: ${err.message}`));
});
