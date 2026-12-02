// Checks Sapphire Reserve's (and Sapphire Reserve for Business's) DoorDash groceries & retail credit split into its
// two $10 promos (from index.html) against a small fake page and a fake clock: the credit table, ticks saved for the
// old $20 credit moving to the two (a month used, dollars used, its mark and days, not tracked), for a second copy of
// the card, for each person, from an old backup or send link, and from a copy of the app that hasn't updated yet;
// the checklist, Card credits, the text summary and the totals.
// Usage: node tests/run-fixes-doordash-tests.mjs  — exits non-zero if any check fails.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = fileURLToPath(new URL('..', import.meta.url));
const html = readFileSync(process.env.HTML_PATH || `${root}index.html`, 'utf8');
const js = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].pop()[1];
const lines = js.split('\n');
const loadAt = lines.findIndex((l) => l.includes('const state = load();'));
const head = lines.slice(2, loadAt).join('\n');
const piece = (from, to) => {
  const at = js.indexOf(from);
  if (at < 0) throw new Error(`not found: ${from}`);
  const end = js.indexOf(to, at);
  if (end < 0) throw new Error(`end not found: ${to}`);
  return js.slice(at, end);
};

let failed = 0;
let total = 0;
const check = (name, got, want) => {
  total++;
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`${ok ? '✓' : '✗'} ${name}${ok ? '' : `: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`}`);
};

// A small DOM: elements with attributes, simple selectors ("#id", ".class", "tag", "[data-x]", "[data-x=\"y\"]" and
// descendants), events that bubble, focus, and a location and history the page's #credits route can use.
const fakeDom = `
  class El {
    constructor(tag) {
      this.tagName = tag.toUpperCase(); this.children = []; this.parentNode = null; this.listeners = []; this.attrs = {};
      this.hidden = false; this.className = ''; this.textContent = ''; this.dataset = {}; this.id = ''; this.value = ''; this.checked = false; this.disabled = false;
      this.style = { setProperty() {} };
      const cl = () => this.className.split(' ').filter(Boolean);
      this.classList = { add: (...n) => { this.className = [...new Set([...cl(), ...n])].join(' '); }, remove: (...n) => { this.className = cl().filter((c) => !n.includes(c)).join(' '); },
        toggle: (n, on) => { const has = cl().includes(n); if (on ?? !has) this.classList.add(n); else this.classList.remove(n); return on ?? !has; }, contains: (n) => cl().includes(n) };
    }
    setAttribute(k, v) {
      v = String(v); this.attrs[k] = v;
      if (k === 'id') this.id = v; if (k === 'class') this.className = v; if (k === 'checked') this.checked = true; if (k === 'disabled') this.disabled = true;
      if (k === 'value') this.value = v;
      if (k.startsWith('data-')) this.dataset[k.slice(5).replace(/-(.)/g, (m, c) => c.toUpperCase())] = v;
    }
    getAttribute(k) { return k === 'id' ? (this.id || null) : k === 'class' ? this.className : (k in this.attrs ? this.attrs[k] : null); }
    removeAttribute(k) { delete this.attrs[k]; }
    append(...kids) { for (const k of kids) { if (k == null) continue; if (typeof k === 'string') { const t = new El('#text'); t.textContent = k; t.parentNode = this; this.children.push(t); continue; } if (k.parentNode) k.parentNode.children = k.parentNode.children.filter((c) => c !== k); k.parentNode = this; this.children.push(k); } }
    replaceChildren(...kids) { for (const c of this.children) c.parentNode = null; this.children = []; this.append(...kids); }
    get parentElement() { return this.parentNode; }
    get isConnected() { for (let n = this; n; n = n.parentNode) if (n === body) return true; return false; }
    get text() { return this.tagName === '#TEXT' ? this.textContent : [this.textContent, ...this.children.map((c) => c.text)].join(''); }
    contains(el) { for (let n = el; n; n = n.parentNode) if (n === this) return true; return false; }
    addEventListener(type, fn) { this.listeners.push({ type, fn }); }
    dispatch(type) { const e = { type, target: this, preventDefault() {} }; for (let n = this; n; n = n.parentNode) for (const l of [...n.listeners]) if (l.type === type) l.fn(e); }
    matches(sel) {
      if (this.tagName === '#TEXT') return false;
      if (sel.includes(',')) return sel.split(',').some((one) => this.matches(one.trim()));
      const m = /^([a-z]+)?((?:[#.][\\w-]+)*)((?:\\[[^\\]]+\\])*)$/i.exec(sel);
      if (!m) throw new Error('selector not supported here: ' + sel);
      if (m[1] && this.tagName !== m[1].toUpperCase()) return false;
      for (const t of m[2].match(/[#.][\\w-]+/g) || []) if (t[0] === '#' ? this.id !== t.slice(1) : !this.classList.contains(t.slice(1))) return false;
      for (const a of m[3].match(/\\[[^\\]]+\\]/g) || []) {
        const [, name, want] = /^\\[([\\w-]+)(?:="(.*)")?\\]$/.exec(a);
        const got = this.getAttribute(name);
        if (got == null || (want !== undefined && got !== want)) return false;
      }
      return true;
    }
    closest(sel) { for (let n = this; n; n = n.parentNode) if (n.matches && n.matches(sel)) return n; return null; }
    querySelectorAll(sel) {
      const parts = sel.trim().split(/\\s+(?![^\\[]*\\])/);
      let found = [this];
      for (const part of parts) {
        const next = [];
        for (const root of found) { const walk = (el) => { for (const c of el.children) { if (c.matches(part) && !next.includes(c)) next.push(c); walk(c); } }; walk(root); }
        found = next;
      }
      return found;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    focus() { document.activeElement = this; } blur() {} scrollIntoView() { shown.scrolled.push(this); }
    get offsetWidth() { return 0; }
    getBoundingClientRect() { return { top: 0 }; }
  }
  const body = new El('body');
  const shown = { toasts: [], scrolled: [], cardsOpened: 0, scrollTo: [] };
  const document = {
    body, title: 'Points & Status Tracker', activeElement: null, documentElement: new El('html'),
    createElement: (tag) => new El(tag),
    querySelector(sel) {
      const found = body.querySelector(sel);
      if (found || !/^#[\\w-]+$/.test(sel)) return found;
      const el = new El('div'); el.setAttribute('id', sel.slice(1)); body.append(el); return el; // anything else the app looks up
    },
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    addEventListener() {},
  };
  const tracker = new El('main'); body.append(tracker);
  const page = new El('main'); page.setAttribute('id', 'credits-page'); page.hidden = true; body.append(page);
  const windowListeners = {};
  const addEventListener = (type, fn) => { (windowListeners[type] || (windowListeners[type] = [])).push(fn); };
  const fire = (type) => { for (const fn of windowListeners[type] || []) fn({ type }); };
  const location = { hash: '', pathname: '/', search: '' };
  const pages = [''];
  const history = {
    pushState(s, t, url) { pages.push(url); location.hash = url; },
    replaceState(s, t, url) { pages[pages.length - 1] = url.startsWith('#') ? url : ''; location.hash = url.startsWith('#') ? url : ''; },
    back() { pages.pop(); location.hash = pages[pages.length - 1] || ''; fire('popstate'); fire('hashchange'); },
  };
  let scrollY = 0;
  const scrollTo = (x, y) => { shown.scrollTo.push(y); scrollY = y; };
  const matchMedia = () => ({ matches: false, addEventListener() {} });
  const navigator = {};
  const stored = new Map();
  const localStorage = { getItem: (k) => (stored.has(k) ? stored.get(k) : null), setItem: (k, v) => { stored.set(k, String(v)); }, removeItem: (k) => { stored.delete(k); }, key: () => null, length: 0 };
  const CSS = { escape: (s) => s };
  const setTimeout = () => 0; const clearTimeout = () => {};
  const requestAnimationFrame = (fn) => fn();
`;

let now = new Date(2026, 11, 1, 12); // Tue Dec 1, 2026
class FakeDate extends Date {
  constructor(...args) { if (args.length) super(...args); else super(now); }
  static now() { return now.getTime(); }
}
const ctx = vm.createContext({ console, Intl, Math, Date: FakeDate, Number, String, Object, Array, Set, Map, RegExp, JSON, TypeError, Error, Promise,
  atob, btoa, TextEncoder, TextDecoder, Blob, Response, CompressionStream, DecompressionStream });
vm.runInContext(`${fakeDom}
  ${head}
  svgIcon = () => null; // no <template> here
  let state = normalize({ programs: [], cards: [] });
  let saves = 0;
  const showToast = (message, onUndo) => shown.toasts.push({ message, undo: onUndo || null });
  const scheduleSave = () => { saves++; }; const saveNow = () => {};
  const renderPrograms = () => {}; const renderCertSuggest = () => {};
  const bonusShort = () => null; const bonusProgress = () => null; const bonuses = () => ({}); const bonusBox = () => null;
  const openCards = () => { shown.cardsOpened++; };
  const jumpTo = (el) => { if (el) el.scrollIntoView(); };
  ${piece('  function parseISODate', '  function expiryLine')}
  ${piece('  function isoOf', '  // Phones: hand the file')}
  ${piece('  // The next time a card', '  const perksLine')}
  ${piece('  function renewalText', '  /* ---------- Welcome bonuses')}
  ${piece('  // Puts a card on your list', "  $('#cards-picker').addEventListener('click'")}
  ${piece('  const MONTH_NAMES', '  /* ---------- Certificates from your cards')}
  ${piece('  // One "Coming up" item as a line', '  // "alex-" in file names')}
  const lineExpired = () => false; const entryOnly = () => false; const mergedLines = () => []; const hasStatus = () => false; const dependsOn = () => '';
  const medallionProgram = () => null; const medallionFor = () => ({ current: null }); const effectiveMedallion = () => null;
  const backupDue = () => null; const renderBackupStatus = () => {}; const updateBadge = () => {};
  const openDetail = () => {}; const addAllToCalendar = () => {}; const backUp = () => {}; let bonusReturn = null;
  ${piece('  function statusItem', '  // Number on the home-screen icon')}
  ${piece("  $('#upcoming').addEventListener('click'", "  $('#cal-btn').addEventListener")}
  let saveTimer = 0; let editMode = false; let filter = 'all'; let planOpen = false; let planMqd = 0; let planSpend = 0; let intro = false; let renaming = null;
  const picked = new Set(); const pickedCards = new Set();
  const stopScanning = () => {}; const dropTyped = () => {}; const hideTrackerToast = () => { shown.toasts.length = 0; }; const showNote = () => {}; const renderPeople = () => {};
  const rollOver = () => false;
  const renderSafely = (prepare) => { if (prepare) prepare(); renderUpcoming(); renderCredits(); return true; };
  ${piece('  function switchPerson', '  function saveRename')}
  const detail = { open: false }; const renderDetail = () => {}; const renderVouchers = () => {}; const openFresh = (err) => { throw err; };
  ${piece('  function renderToday', '  function renderAll')}
  ${piece('  let drawnDay', '  // Just after each midnight')}
  ${piece('  const toB64url', '  const sendSheet')}
  globalThis.ui = { shown, stored, storageKey, people, switchPerson, renderUpcoming, normalize, document, page, location, heldCredits, creditBoxes, cardCreditDefs, creditsPageModel,
    setCreditBox, skipCredit, renderCredits, openCreditsPage, closeCreditsPage: () => { resetCreditsView(); }, summaryText, trackerLink, readTrackerLink, tooNew, DATA_V, CREDITS, KEY,
    savedText: () => JSON.stringify({ ...state, dataV: DATA_V }), getState: () => state, setState: (s) => { state = s; } };`, ctx);
const app = ctx.ui;
const { page } = app;

const SR = 'sapphire-reserve';
const SR2 = 'sapphire-reserve~2';
const SRB = 'sapphire-reserve-business';
const OLD = 'doordash-grocery';
const G1 = 'doordash-grocery-1';
const G2 = 'doordash-grocery-2';
const plain = (x) => JSON.parse(JSON.stringify(x));
const setup = (fields = {}) => { app.setState(app.normalize(plain({ programs: [], ...fields }))); app.shown.toasts.length = 0; };
const state = () => app.getState();
const openPage = () => { app.closeCreditsPage(); app.location.hash = ''; app.renderCredits(); app.openCreditsPage(); };
const pageBox = (key, period) => page.querySelector(`[data-cp-box="${key}"][data-cp-period="${period}"]`);
const rowsOn = (cardId) => page.querySelector(`[data-cp-card="${cardId}"]`).querySelectorAll('[data-cp-row]').map((r) => r.dataset.cpRow);
const ticked = (key) => ['2026-7', '2026-8', '2026-9', '2026-10', '2026-11', '2026-12'].map((p) => { const b = pageBox(key, p); return b ? (b.checked ? 'on' : b.closest('label').classList.contains('part') ? 'part' : '-') : 'none'; });
// Everything stored per credit, for one key: what's in each place it can be kept.
const kept = (s, key) => [s.creditsLog[key] || null, s.creditsUsed[key] || null, s.creditsUsedOn[key] || null, s.creditsPartOn[key] || null, !!s.creditsSkipped[key]];
const anyOld = (s) => [s.creditsLog, s.creditsUsed, s.creditsUsedOn, s.creditsPartOn, s.creditsSkipped].some((map) => Object.keys(map).some((k) => k.endsWith(`:${OLD}`)));

// A tracker saved before the split: the old $20 a month credit ticked, part used, marked and not tracked.
const OLD_DATA = {
  programs: [], cards: [SR, SRB], cardCopies: { [SR]: { name: '' } },
  creditsLog: {
    [`${SR}:${OLD}`]: { '2026-7': 20, '2026-8': 6, '2026-9': true, '2026-10': 10, '2026-11': 15 },
    [`${SR}:doordash`]: { '2026-11': true },
    [`${SR2}:${OLD}`]: { '2026-11': true, '2026-12': 15 },
    [`${SRB}:${OLD}`]: { '2026-10': true, '2026-11': 4 },
  },
  creditsUsed: { [`${SR}:${OLD}`]: '2026-12', [`${SRB}:${OLD}`]: '2026-10' },
  creditsUsedOn: { [`${SR}:${OLD}`]: '2026-12-01', [`${SRB}:${OLD}`]: '2026-10-05' },
  creditsPartOn: { [`${SR2}:${OLD}`]: '2026-12-01', [`${SRB}:${OLD}`]: '2026-11-03' },
  creditsSkipped: { [`${SRB}:${OLD}`]: true },
};

/* ---------- 1. The credit table: three DoorDash credits on each Sapphire Reserve ---------- */

const row = (cardId, id) => app.CREDITS[cardId].find((c) => c[0] === id) || null;
check('Sapphire Reserve: DoorDash unchanged ($15 a month, its note as it was)', row(SR, 'doordash'),
  ['doordash', 'DoorDash', 15, 'month', 'calendar', 'any order with DashPass, taken off at checkout ($5 restaurant-only before Oct 2026)']);
check('…and two $10 a month groceries & retail promos, each its own credit, right after it', app.CREDITS[SR].map((c) => c[0]).slice(5, 8), ['doordash', G1, G2]);
check('…named plainly, 1st and 2nd order', [row(SR, G1).slice(1, 5), row(SR, G2).slice(1, 5)],
  [['DoorDash groceries & retail (1st order)', 10, 'month', 'calendar'], ['DoorDash groceries & retail (2nd order)', 10, 'month', 'calendar']]);
check('…the old $20 credit is gone', row(SR, OLD), null);
check('Sapphire Reserve for Business: DoorDash unchanged ($5, one restaurant order)', row(SRB, 'doordash'), ['doordash', 'DoorDash', 5, 'month', 'calendar', 'one restaurant order; with DashPass']);
check('…the same two $10 promos, on separate non-restaurant orders', [row(SRB, G1).slice(1, 4), row(SRB, G2).slice(1, 4), /separate non-restaurant orders/.test(row(SRB, G2)[5]), row(SRB, OLD)],
  [['DoorDash groceries & retail (1st order)', 10, 'month'], ['DoorDash groceries & retail (2nd order)', 10, 'month'], true, null]);
check('…$20 a month either way, as before', [row(SR, G1)[2] + row(SR, G2)[2], row(SRB, G1)[2] + row(SRB, G2)[2]], [20, 20]);
check('no other card changed: Sapphire Preferred still one $10 DoorDash', app.CREDITS['sapphire-preferred'].map((c) => [c[0], c[2]]), [['hotel', 100], ['doordash', 10]]);

/* ---------- 2. Old ticks move to the two promos ---------- */

setup(OLD_DATA);
let s = state();
check('a month used ($20 or ticked) → both promos used that month', [s.creditsLog[`${SR}:${G1}`]['2026-7'], s.creditsLog[`${SR}:${G2}`]['2026-7'], s.creditsLog[`${SR}:${G1}`]['2026-9'], s.creditsLog[`${SR}:${G2}`]['2026-9']], [true, true, true, true]);
check('a part-used $6 → the first promo $6, the second nothing', [s.creditsLog[`${SR}:${G1}`]['2026-8'], s.creditsLog[`${SR}:${G2}`]['2026-8'] ?? null], [6, null]);
check('$10 used → the first promo used, the second nothing', [s.creditsLog[`${SR}:${G1}`]['2026-10'], s.creditsLog[`${SR}:${G2}`]['2026-10'] ?? null], [true, null]);
check('$15 used → the first promo used, $5 on the second', [s.creditsLog[`${SR}:${G1}`]['2026-11'], s.creditsLog[`${SR}:${G2}`]['2026-11']], [true, 5]);
check('Mark used (December, Dec 1) → both promos marked used that month, on the same day', [kept(s, `${SR}:${G1}`).slice(1, 3), kept(s, `${SR}:${G2}`).slice(1, 3), s.creditsLog[`${SR}:${G1}`]['2026-12'], s.creditsLog[`${SR}:${G2}`]['2026-12']],
  [['2026-12', '2026-12-01'], ['2026-12', '2026-12-01'], true, true]);
check('the second Sapphire Reserve’s own ticks move to its own promos: November used → both', [s.creditsLog[`${SR2}:${G1}`]['2026-11'], s.creditsLog[`${SR2}:${G2}`]['2026-11']], [true, true]);
check('…its $15 this month → $10 and $5, the day it was typed kept with the part-used one only', [kept(s, `${SR2}:${G1}`), kept(s, `${SR2}:${G2}`)],
  [[{ '2026-11': true, '2026-12': true }, null, null, null, false], [{ '2026-11': true, '2026-12': 5 }, null, null, '2026-12-01', false]]);
check('…and the first card’s promos are untouched by it', s.creditsLog[`${SR}:${G2}`], { '2026-7': true, '2026-9': true, '2026-11': 5, '2026-12': true });
check('Sapphire Reserve for Business not tracked → neither promo tracked; its ticks, mark and part day move too', [kept(s, `${SRB}:${G1}`), kept(s, `${SRB}:${G2}`)],
  [[{ '2026-10': true, '2026-11': 4 }, '2026-10', '2026-10-05', '2026-11-03', true], [{ '2026-10': true }, '2026-10', '2026-10-05', null, true]]);
check('nothing is left under the old credit anywhere', anyOld(s), false);
check('DoorDash itself keeps its own tick', s.creditsLog[`${SR}:doordash`], { '2026-11': true });
check('loading it again changes nothing', plain(app.normalize(plain(s))), plain(s));
check('the saved data’s shape number is 2 now, written with every save', [app.DATA_V, JSON.parse(app.savedText()).dataV], [2, 2]);
// The app before this change (DATA_V 1, the same tooNew) must see the new data as a newer version's: it shows it but
// never saves over it, and asks for a Reload, so its one $20 credit can't untrack or over-count the two promos.
const tooNewAt = (v) => new Function('DATA_V', `return ${piece('(raw) => !!raw', ';\n')}`)(v);
check('…so the older app (shape number 1) treats a tracker saved now as too new, and this one doesn’t', [tooNewAt(1)(JSON.parse(app.savedText())), app.tooNew(JSON.parse(app.savedText()))], [true, false]);
check('…data with no number, or number 1, is not too new here: it loads (and moves its ticks)', [app.tooNew(OLD_DATA), app.tooNew({ ...OLD_DATA, dataV: 1 }), anyOld(app.normalize({ ...OLD_DATA, dataV: 1 }))], [false, false, false]);

/* ---------- 3. The checklist, Card credits, the text summary and the totals ---------- */

openPage();
const names = (cardId) => rowsOn(cardId).filter((k) => /doordash/.test(k));
check('the checklist: three DoorDash credits on each Sapphire Reserve, the old one gone (Business: DoorDash only, its promos not tracked)', [names(SR), names(SR2), names(SRB)],
  [[`${SR}:doordash`, `${SR}:${G1}`, `${SR}:${G2}`], [`${SR2}:doordash`, `${SR2}:${G1}`, `${SR2}:${G2}`], [`${SRB}:doordash`]]);
check('…Sapphire Reserve for Business’s two are under Not tracking', page.querySelector(`[data-cp-card="${SRB}"]`).text.includes('DoorDash groceries & retail (1st order)'), true);
check('…each with its own month boxes: 1st order Jul–Dec', ticked(`${SR}:${G1}`), ['on', 'part', 'on', 'on', 'on', 'on']);
check('…2nd order Jul–Dec', ticked(`${SR}:${G2}`), ['on', '-', 'on', '-', 'part', 'on']);
check('…DoorDash’s own boxes as before', ticked(`${SR}:doordash`), ['-', '-', '-', '-', 'on', '-']);
check('…its name shows on the row', page.querySelector(`[data-cp-row="${SR}:${G1}"] .cp-name`).text, 'DoorDash groceries & retail (1st order)');
check('…a box’s label names the copy, month and $10', pageBox(`${SR2}:${G2}`, '2026-11').getAttribute('aria-label'), 'DoorDash groceries & retail (2nd order) on Sapphire Reserve 2, November, $10');
const model = app.creditsPageModel();
const cardOf = (id) => model.cards.find((c) => c.card.id === id);
const pair = (cardId, p) => [G1, G2].map((id) => app.creditBoxes(cardId, app.cardCreditDefs(cardId).find((c) => c.id === id), 2026).find((b) => b.key === p));
check('each month: $10 + $10 = $20, as the one credit was', ['2026-1', '2026-6', '2026-12'].map((p) => pair(SR, p).reduce((n, b) => n + b.amount, 0)), [20, 20, 20]);
check('…used per month the same as before: Jul $20, Aug $6, Sep $20, Oct $10, Nov $15, Dec $20',
  ['2026-7', '2026-8', '2026-9', '2026-10', '2026-11', '2026-12'].map((p) => pair(SR, p).reduce((n, b) => n + b.used, 0)), [20, 6, 20, 10, 15, 20]);
check('Sapphire Reserve’s 2026 totals as before the split: $2,220 offered, $106 used (DoorDash $15 + groceries $91)', [cardOf(SR).total, cardOf(SR).used], [2220, 106]);
check('…the second copy’s: $2,220 offered, $35 used', [cardOf(SR2).total, cardOf(SR2).used], [2220, 35]);
// The same tracker on the version before the split: every card's offered, used and missed, and the page's top line.
check('every total as before the split (per card: offered, used, missed; the top: used, available now, missed)',
  [model.cards.map((c) => [c.card.id, c.total, c.used, c.missed]), [model.used, model.available, model.missed]],
  [[[SR, 2220, 106, 729], [SR2, 2220, 35, 795], [SRB, 1930, 0, 415]], [141, 4290, 1939]]);
check('…and Card credits’ “unused right now”', app.heldCredits().filter((x) => !x.used && !x.skipped).reduce((n, x) => n + x.left, 0), 4290);
check('…Sapphire Reserve for Business: the promos not tracked are out of its total, as the $20 was', cardOf(SRB).rows.some((r) => /grocery/.test(r.key)), false);
const held = (key) => { const x = app.heldCredits().find((c) => c.key === key); return x && [x.credit.name, x.credit.amount, x.used, x.left, x.skipped]; };
check('Card credits (main page), December: both promos $10, used', [held(`${SR}:${G1}`), held(`${SR}:${G2}`)],
  [['DoorDash groceries & retail (1st order)', 10, true, 0, false], ['DoorDash groceries & retail (2nd order)', 10, true, 0, false]]);
check('…second copy: the first used, $5 left of the second', [held(`${SR2}:${G1}`), held(`${SR2}:${G2}`)],
  [['DoorDash groceries & retail (1st order)', 10, true, 0, false], ['DoorDash groceries & retail (2nd order)', 10, false, 5, false]]);
check('…Business: both not tracked', [held(`${SRB}:${G1}`)[4], held(`${SRB}:${G2}`)[4]], [true, true]);
const ddLines = app.summaryText().split('\n').filter((l) => /DoorDash/.test(l));
check('text summary: each promo on its own line, for each copy', ddLines, [
  '  - DoorDash: $15 a month — not used yet (December)',
  '  - DoorDash groceries & retail (1st order): $10 a month — used (December)',
  '  - DoorDash groceries & retail (2nd order): $10 a month — used (December)',
  '  - DoorDash: $15 a month — not used yet (December)',
  '  - DoorDash groceries & retail (1st order): $10 a month — used (December)',
  '  - DoorDash groceries & retail (2nd order): $10 a month — $5 of $10 used (December)',
  '  - DoorDash: $5 a month — not used yet (December)']);
app.renderUpcoming();
check('Coming up: monthly promos aren’t listed there (as the $20 wasn’t)', app.document.querySelector('#up-list').querySelectorAll('[data-credit-row]').some((b) => /grocery/.test(b.dataset.creditRow)), false);

/* ---------- 4. Each promo is ticked on its own ---------- */

tick: {
  const box = pageBox(`${SR2}:${G2}`, '2026-12');
  box.checked = true; box.dispatch('change');
  check('ticking the second copy’s 2nd order for December: used, the first untouched', [state().creditsLog[`${SR2}:${G2}`]['2026-12'], state().creditsLog[`${SR2}:${G1}`]['2026-12'], held(`${SR2}:${G2}`)[2]], [true, true, true]);
  const box2 = pageBox(`${SR}:${G1}`, '2026-12');
  box2.checked = false; box2.dispatch('change');
  check('clearing Sapphire Reserve’s 1st order for December: only it clears, the 2nd stays used', [state().creditsLog[`${SR}:${G1}`]['2026-12'] ?? null, state().creditsUsed[`${SR}:${G1}`] ?? null, state().creditsLog[`${SR}:${G2}`]['2026-12'], state().creditsUsed[`${SR}:${G2}`]],
    [null, null, true, '2026-12']);
  app.skipCredit(`${SR}:${G2}`);
  check('not tracking just the 2nd order: the 1st stays on the list', [state().creditsSkipped[`${SR}:${G2}`], !!state().creditsSkipped[`${SR}:${G1}`]], [true, false]);
}

/* ---------- 5. Old data arriving later: a backup, a send link, another person, an older copy of the app ---------- */

const migrated = (s2) => [kept(s2, `${SR}:${G1}`), kept(s2, `${SR}:${G2}`), kept(s2, `${SR2}:${G2}`), kept(s2, `${SRB}:${G1}`), anyOld(s2)];
setup(OLD_DATA);
const want = migrated(state());
// A backup file from an older version: { app, exportedAt, data } with no shape number.
const backupFile = JSON.parse(JSON.stringify({ app: 'points-status-tracker', exportedAt: '2026-10-01T10:00:00.000Z', data: { ...OLD_DATA, backedUp: '2026-10-01' } }));
check('an old backup: restored the same way', [app.tooNew(backupFile.data), migrated(app.normalize(backupFile.data))], [false, want]);
check('a backup made now carries the two promos and restores them as they are', migrated(app.normalize(JSON.parse(app.savedText()))), want);
const backupV1 = plain({ app: 'points-status-tracker', exportedAt: '2026-10-01T10:00:00.000Z', data: { ...OLD_DATA, dataV: 1 } });
check('an old backup with shape number 1: not too new, restored the same way', [app.tooNew(backupV1.data), migrated(app.normalize(backupV1.data))], [false, want]);
const linkOf = async (payload, zip) => {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const b64 = (u8) => btoa(String.fromCharCode(...u8)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  if (!zip) return `j${b64(bytes)}`;
  return `z${b64(new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()))}`;
};
const oldLink = { app: 'points-status-tracker', v: 1, name: 'Pat Example', data: OLD_DATA };
const fromLinkZ = await app.readTrackerLink(await linkOf(oldLink, true));
const fromLinkJ = await app.readTrackerLink(await linkOf(oldLink, false));
check('an old #import= send link (compressed): the ticks move to the two promos', migrated(fromLinkZ.data), want);
check('…and a plain one', migrated(fromLinkJ.data), want);
const nowLink = (await app.trackerLink()).split('#import=')[1];
check('a send link made now opens with the two promos as they are', migrated((await app.readTrackerLink(nowLink)).data), want);
const nowPayload = JSON.parse(new TextDecoder().decode(new Uint8Array(await new Response(new Blob([Uint8Array.from(atob(nowLink.slice(1).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer())));
check('…and carries shape number 2 (an older app asks for a Reload instead of opening it)', [nowPayload.data.dataV, tooNewAt(1)(nowPayload.data)], [2, true]);
check('an old send link with shape number 1 opens and moves its ticks', migrated((await app.readTrackerLink(await linkOf({ ...oldLink, data: { ...OLD_DATA, dataV: 1 } }, true))).data), want);
// Another person on this device, saved by the old version: switching to them moves their ticks too.
app.people.list.splice(0, app.people.list.length, { id: 'me', name: 'Sam Sample' }, { id: 'p2', name: 'Pat Example' });
app.stored.set(app.storageKey('me'), app.savedText());
app.stored.set(app.storageKey('p2'), JSON.stringify({ ...OLD_DATA, dataV: 1, cardCopies: {}, creditsLog: { [`${SR}:${OLD}`]: { '2026-11': 12 } }, creditsUsed: {}, creditsUsedOn: {}, creditsPartOn: { [`${SR}:${OLD}`]: '2026-11-20' }, creditsSkipped: {} }));
app.switchPerson('p2');
check('another person saved before the split (shape number 1): their $12 → $10 and $2, their own day kept', [kept(state(), `${SR}:${G1}`), kept(state(), `${SR}:${G2}`), anyOld(state())],
  [[{ '2026-11': true }, null, null, null, false], [{ '2026-11': 2 }, null, null, '2026-11-20', false], false]);
app.switchPerson('me');
check('…switching back: the first person’s own, unchanged', migrated(state()), want);
app.people.list.splice(0, app.people.list.length, { id: 'me', name: '' });
// A copy of the app that hasn't updated yet saved a tick on the old credit over data the new version saved.
const mixed = plain(state());
mixed.creditsLog[`${SR}:${G1}`] = { '2026-11': 4 };
mixed.creditsLog[`${SR}:${G2}`] = { '2026-10': true };
mixed.creditsUsed[`${SR}:${G2}`] = '2026-10'; mixed.creditsUsedOn[`${SR}:${G2}`] = '2026-10-02';
delete mixed.creditsUsed[`${SR}:${G1}`]; delete mixed.creditsUsedOn[`${SR}:${G1}`];
mixed.creditsLog[`${SR}:${OLD}`] = { '2026-11': true, '2026-10': 3 };
mixed.creditsUsed[`${SR}:${OLD}`] = '2026-11'; mixed.creditsUsedOn[`${SR}:${OLD}`] = '2026-11-28';
const merged = app.normalize(mixed);
check('an older copy ticked the old credit over the new data: both promos used that month, nothing lost', [merged.creditsLog[`${SR}:${G1}`], merged.creditsLog[`${SR}:${G2}`]],
  [{ '2026-11': true, '2026-10': 3 }, { '2026-10': true, '2026-11': true }]);
check('…a promo’s own mark stays; the other takes the old one', [kept(merged, `${SR}:${G1}`).slice(1, 3), kept(merged, `${SR}:${G2}`).slice(1, 3), anyOld(merged)], [['2026-11', '2026-11-28'], ['2026-10', '2026-10-02'], false]);
// What an older copy does with the new ids: credits it doesn't know are kept (only the card is checked), so it
// shows the data without losing the promos' ticks, and the next update moves anything it ticked.
check('credits a copy doesn’t know are kept through loading, as an older copy keeps the promos', app.normalize({ programs: [], cards: [SR],
  creditsLog: { [`${SR}:some-later-credit`]: { '2026-11': true } }, creditsSkipped: { [`${SR2}:some-later-credit`]: true }, creditsUsed: { [`${SR}:some-later-credit`]: '2026-11' } }).creditsLog, { [`${SR}:some-later-credit`]: { '2026-11': true } });
check('a person without the card keeps (and moves) its old ticks, like a removed card’s', kept(app.normalize({ programs: [], cards: [], creditsLog: { [`${SRB}:${OLD}`]: { '2026-11': 20 } } }), `${SRB}:${G2}`)[0], { '2026-11': true });
check('a credit of the same name on another card is left alone', app.normalize({ programs: [], cards: ['amex-gold'], creditsLog: { [`amex-gold:${OLD}`]: { '2026-11': true } } }).creditsLog, { [`amex-gold:${OLD}`]: { '2026-11': true } });

console.log(`\n${total - failed}/${total} passed`);
if (failed) process.exit(1);
