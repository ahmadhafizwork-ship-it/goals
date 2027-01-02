import * as store from './store.js';
import {
  PRIORITIES, IMPACTS, COLORS, DEFAULT_SECTIONS, PERSONAL_SECTIONS, MAIN_BRANCH, MAIN_TREE,
  todayKey, dayAfter, daysUntil, dueText, dueEnd, countdown, leftText, SOON_DAYS, buildTree, descendants, progress, alerts, parseBackup, calendarUrl, readLog, monthWeeks, extended, matrix,
  turns, waiting, idleDays, workedToday, agoText, clockText, isLater, IDLE_DAYS,
} from './logic.js';

const root = document.getElementById('app');
const sheet = document.getElementById('sheet');
const confirmBox = document.getElementById('confirm');
const toastBox = document.getElementById('toast');

let state = null;
let tree = null;
let pendingSince = 0;
let closed = new Set(readClosed());

function readClosed() {
  try { return JSON.parse(localStorage.getItem('goals.closed')) || []; } catch { return []; }
}

// ينشئ عناصر الصفحة. النصوص تُضاف كنص دائمًا، لا كـ HTML.
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'style') for (const [k, v] of Object.entries(value)) el.style.setProperty(k, v);
    else if (key === 'value') el.value = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat().filter((c) => c != null && c !== false));
  return el;
}

// عين للظاهر، وعين عليها خط للمخفي.
function eye(open) {
  const el = h('span', { class: open ? 'eye' : 'eye off', 'aria-hidden': 'true' });
  el.innerHTML = `<svg viewBox="0 0 24 24"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>${open ? '' : '<path d="M4 3l16 18"/>'}</svg>`;
  return el;
}

function pen() {
  const el = h('span', { class: 'pen', 'aria-hidden': 'true' });
  el.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 20l1-4.5L16.5 4a2 2 0 0 1 2.8 0l.7.7a2 2 0 0 1 0 2.8L8.5 19 4 20ZM14.5 6l3.5 3.5"/></svg>';
  return el;
}

function bin() {
  const el = h('span', { class: 'bin', 'aria-hidden': 'true' });
  el.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/></svg>';
  return el;
}

function icon(paths) {
  const el = h('span', { class: 'sign', 'aria-hidden': 'true' });
  el.innerHTML = `<svg viewBox="0 0 24 24"><path d="${paths}"/></svg>`;
  return el;
}
const HOUSE = 'M3.5 11.5 12 4l8.5 7.5M6 9.5V20h12V9.5M10 20v-5.5h4V20';
const CLOCK = 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17ZM12 7.5V12l3 2';
const TREE = 'M9 3.5h6v5H9zM3.5 15.5h6v5h-6zM14.5 15.5h6v5h-6zM12 8.5V12M6.5 15.5V12h11v3.5';
const DATES = 'M4 6h16v14H4zM4 10.5h16M8 3v4M16 3v4M8 14h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01';

const dateText = (key, more) => new Date(`${key}T00:00`).toLocaleDateString('ar-u-ca-gregory-nu-latn', { day: 'numeric', month: 'long', ...more });

let toastTimer;
function toast(message, action, run) {
  toastBox.replaceChildren(message, ...(action ? [h('button', { type: 'button', onclick: () => { toastBox.classList.remove('show'); run(); } }, action)] : []));
  toastBox.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastBox.classList.remove('show'), action ? 9000 : 4500);
}

function ask(title, detail, action) {
  return new Promise((resolve) => {
    let answer = false;
    confirmBox.replaceChildren(
      h('h2', {}, title),
      detail && h('p', {}, detail),
      h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'btn danger', onclick: () => { answer = true; confirmBox.close(); } }, action),
        h('button', { type: 'button', class: 'btn', onclick: () => confirmBox.close() }, 'إلغاء')),
    );
    confirmBox.addEventListener('close', () => resolve(answer), { once: true });
    confirmBox.showModal();
  });
}

/* ---------- الشاشات ---------- */

function screen(title, text, ...rest) {
  root.replaceChildren(h('main', { class: 'gate' },
    h('img', { src: 'icons/icon-192.png', alt: '', width: 88, height: 88 }),
    h('h1', {}, title), h('p', {}, text), ...rest));
}

function showLogin() {
  const button = h('button', { class: 'btn primary', onclick: async () => {
    button.disabled = true;
    try { await store.signIn(); } catch (error) {
      if (error.code === 'auth/network-request-failed') toast('أول دخول يحتاج نت. تأكد من الاتصال وجرّب مرة ثانية.');
      else if (error.code === 'auth/popup-blocked') toast('المتصفح منع نافذة الدخول. اسمح بالنوافذ المنبثقة وجرّب.');
      else if (!['auth/popup-closed-by-user', 'auth/cancelled-popup-request'].includes(error.code)) toast(`تعذر الدخول (${error.code || 'خطأ'}).`);
    }
    button.disabled = false;
  } }, 'الدخول بحساب جوجل');
  screen('أهدافي', 'لوحة خاصة. سجّل الدخول للمتابعة.', button);
}

function showDenied() {
  screen('هذا الحساب غير مصرّح له', 'إذا كنت صاحب اللوحة، فهذا رقم حسابك لإضافته في قواعد Firebase:',
    h('code', { class: 'uid' }, state.user.uid),
    h('button', { class: 'btn primary', onclick: async () => {
      try { await navigator.clipboard.writeText(state.user.uid); toast('نُسخ الرقم.'); } catch { toast('حدد الرقم وانسخه يدويًا.'); }
    } }, 'نسخ الرقم'),
    h('button', { class: 'btn', onclick: () => store.leave() }, 'الخروج'));
}

function statusInfo() {
  if (state.pending) {
    const waiting = !navigator.onLine || Date.now() - pendingSince > 4000;
    return waiting ? ['wait', 'بانتظار النت'] : ['busy', 'جارٍ الحفظ…'];
  }
  return navigator.onLine ? ['ok', 'تم الحفظ ✓'] : ['wait', 'بدون نت'];
}

const isLight = () => document.documentElement.dataset.theme === 'light';
function toggleTheme() {
  const theme = isLight() ? 'dark' : 'light';
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name=theme-color]').content = theme === 'light' ? '#ebe8e1' : '#121416';
  try { localStorage.setItem('goals.theme', theme); } catch { /* التخزين غير متاح */ }
  // بدون إعادة رسم، حتى تنزلق الدائرة.
  part('switch')?.setAttribute('aria-checked', String(theme === 'dark'));
}

function setGrid(kind) {
  document.documentElement.dataset.grid = kind;
  try { localStorage.setItem('goals.grid', kind); } catch { /* التخزين غير متاح */ }
}

// شكل العرض: شجرة على لوحة حرة، أو قائمة عادية تنزل بالتمرير. البيانات والإخفاء واحد في الاثنين.
let asList = false;
try { asList = localStorage.getItem('goals.layout') === 'list'; } catch { /* التخزين غير متاح */ }
function setLayout(list) {
  if (list === asList) return;
  asList = list;
  moved = false;
  try { localStorage.setItem('goals.layout', list ? 'list' : 'tree'); } catch { /* التخزين غير متاح */ }
  render();
  scrollTo(0, 0);
}

const byOrder = (a, b) => a.order - b.order || a.id.localeCompare(b.id);
const everyBranch = () => [state.branches.find((b) => b.id === MAIN_BRANCH.id) || MAIN_BRANCH, ...state.branches.filter((b) => b.id !== MAIN_BRANCH.id).sort(byOrder)];
const allTrees = () => [state.trees.find((t) => t.id === MAIN_TREE.id) || MAIN_TREE, ...state.trees.filter((t) => t.id !== MAIN_TREE.id).sort(byOrder)];
const treeOf = (branch) => (branch.id !== MAIN_BRANCH.id && state.trees.some((t) => t.id === branch.tree) ? branch.tree : MAIN_TREE.id);
// الشجرة المفتوحة على هذا الجهاز. إذا حُذفت نرجع للأولى.
let here = MAIN_TREE.id;
try { here = localStorage.getItem('goals.tree') || here; } catch { /* التخزين غير متاح */ }
const nowTree = () => allTrees().find((t) => t.id === here) ?? allTrees()[0];
const allBranches = (treeId = nowTree().id) => everyBranch().filter((b) => treeOf(b) === treeId);
const branchOf = (project) => (state.branches.some((b) => b.id === project.branch) ? project.branch : MAIN_BRANCH.id);
const everyProject = () => [...state.projects].sort(byOrder);
const treeOfProject = (project) => treeOf(everyBranch().find((b) => b.id === branchOf(project)));
const allProjects = () => everyProject().filter((p) => treeOfProject(p) === nowTree().id);
// في الشجرة الأولى نسمي ما تحت «مشاريعي» مشروعًا، وما تحت غيره قسمًا. وفي غيرها كله مشاريع.
const kindOf = (branchId) => (branchId === MAIN_BRANCH.id || treeOf(everyBranch().find((b) => b.id === branchId) ?? { tree: here }) !== MAIN_TREE.id ? 'مشروع' : 'قسم');
// اسم المشروع، ومعه اسم شجرته إذا كانت أكثر من شجرة.
const whereText = (project) => [h('bdi', {}, project.name), ...(allTrees().length > 1 ? [' · ', h('bdi', {}, allTrees().find((t) => t.id === treeOfProject(project)).name)] : [])];

function setTree(id) {
  here = id;
  view = 'width';
  moved = false;
  try { localStorage.setItem('goals.tree', id); } catch { /* التخزين غير متاح */ }
}

// ينتقل بين الأشجار: 1 للتالية و -1 للسابقة، وبعد الأخيرة يرجع للأولى.
function turnTree(step) {
  const trees = allTrees();
  openTree(trees[(trees.indexOf(nowTree()) + step + trees.length) % trees.length].id, step);
}

function openTree(id, step = 1) {
  if (id === nowTree().id) return;
  setTree(id);
  render();
  if (!atHome) return scrollTo(0, 0);
  // الشجرة التالية تدخل من اليسار.
  if (!calm()) for (const name of ['hello', 'adder', 'tiles']) part(name).animate([{ opacity: 0, transform: `translateX(${step * -48}px)` }, { opacity: 1, transform: 'none' }], { duration: TIME, easing: EASE });
}

// المتصفح يعكس اتجاه السهم في الصفحة العربية.
const arrow = (step) => allTrees().length > 1 && h('button', { type: 'button', class: 'icon turn', 'aria-label': step > 0 ? 'الشجرة التالية' : 'الشجرة السابقة', title: step > 0 ? 'الشجرة التالية' : 'الشجرة السابقة', 'data-key': step > 0 ? 'tree-next' : 'tree-back', onclick: () => turnTree(step) }, step > 0 ? '›' : '‹');
const treeTitle = (cls) => h('h1', { class: cls }, arrow(-1), h('bdi', {}, nowTree().name), arrow(1));

function render() {
  if (!state) return;
  if (lift) { redraw = true; return; } // لا نعيد الرسم والمربع في يد المستخدم
  if (!state.user) { quick = null; return showLogin(); }
  if (state.denied) return showDenied();
  if (!state.ready) { root.replaceChildren(h('p', { class: 'loading' }, 'جارٍ تحميل أهدافك…')); return; }

  const focusKey = root.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  tree = buildTree(state.goals);
  const branches = allBranches();
  const projects = allProjects();
  if (atHome) return renderHome(projects, focusKey);
  const rows = branches.map((b) => renderBranch(b, projects.filter((p) => branchOf(p) === b.id)));
  const layout = (list, name) => h('button', { 'aria-pressed': String(asList === list), 'data-key': list ? 'as-list' : 'as-tree', onclick: () => setLayout(list) }, name);
  const layouts = h('div', { class: 'layout', role: 'group', 'aria-label': 'شكل العرض' }, layout(false, 'شجرة'), layout(true, 'قائمة'));
  const scrolled = scrollY;
  const was = snapshot();

  root.replaceChildren(
    h('header', { class: 'top' },
      layouts,
      ...controls(),
      h('div', { class: 'under' },
        !asList && h('div', { class: 'zoom', role: 'group', 'aria-label': 'حجم الشجرة' },
          h('button', { class: 'icon', 'aria-label': 'تكبير الشجرة', 'data-key': 'zoom-in', onclick: () => zoomStep(1.3) }, '＋'),
          h('button', { class: 'icon', 'aria-label': 'تصغير الشجرة', 'data-key': 'zoom-out', onclick: () => zoomStep(1 / 1.3) }, '－'),
          h('button', { class: 'all', 'aria-label': 'عرض الشجرة كلها', 'data-key': 'zoom-all', onclick: showAll }, 'الكل')),
        alertsButton(state.projects),
        !asList && placed().length > 0 && h('button', { class: 'arrange', 'aria-label': 'ترتيب: إرجاع المربعات لمكانها الافتراضي', 'data-key': 'arrange', onclick: arrange }, '↺ ترتيب'))),
    asList
      ? h('main', { class: 'list' }, treeTitle(), h('ul', {}, rows))
      : h('main', { class: 'canvas' }, h('div', { class: 'tree' }, treeTitle('node owner'), h('ul', { class: 'row' }, rows))),
    h('nav', { class: 'bar', 'aria-label': 'إضافة' },
      projects.length > 0 && h('button', { class: 'btn primary', 'data-key': 'add-goal', onclick: openSteps }, '＋ هدف'),
      branches.length > 0 && h('button', { class: projects.length ? 'btn' : 'btn primary', 'data-key': 'add-project', onclick: () => openProject() }, '＋ مشروع'),
      h('button', { class: 'btn', 'data-key': 'add-branch', onclick: () => openBranch() }, '＋ فرع')),
    calendarButton(),
    state.projects.length > 0 && matrixButton(),
    h('button', { class: 'corner house', title: 'الواجهة', 'aria-label': 'الواجهة', 'data-key': 'to-home', onclick: showHome }, icon(HOUSE)),
  );
  measure();
  if (asList) scrollTo(0, scrolled);
  flow(was);
  if (focusKey) root.querySelector(`[data-key="${CSS.escape(focusKey)}"]`)?.focus({ preventScroll: true });
}

// الحالة والوضع الليلي والإعدادات، في شريط الواجهة وشريط اللوحة.
function controls() {
  const [kind, label] = statusInfo();
  return [
    h('span', { class: `status ${kind}`, role: 'status' }, label),
    h('button', { class: 'switch', role: 'switch', title: 'الوضع الليلي', 'aria-label': 'الوضع الليلي', 'aria-checked': String(!isLight()), 'data-key': 'theme', onclick: toggleTheme },
      h('span', { class: 'track' }, h('span', { class: 'knob' }, h('span', { class: 'sun' }, '☀️'), h('span', { class: 'moon' }, '🌙')))),
    h('button', { class: 'icon', title: 'الإعدادات', 'aria-label': 'الإعدادات', 'data-key': 'menu', onclick: openMenu }, '⋯'),
  ];
}

/* ---------- الواجهة ---------- */

// أول شاشة عند الدخول: إضافة هدف خطوة خطوة، ومربعات لباقي الشاشات. وزر الرجوع في الجوال يرجع من اللوحة إليها.
let atHome = true;
let quick = null; // خانة الإضافة في الواجهة. تبقى نفسها مع كل رسم، حتى لا يضيع المكتوب
try {
  // تحديث النسخة يعيد فتح الصفحة، فنبقى حيث كنا. وأي دخول غيره يبدأ من الواجهة.
  if (history.state?.board && sessionStorage.getItem('goals.stay')) atHome = false;
  else if (history.state?.board) history.replaceState(null, '');
  sessionStorage.removeItem('goals.stay');
} catch { /* التخزين غير متاح */ }

function showBoard() {
  if (!atHome) return;
  atHome = false;
  moved = false;
  history.pushState({ board: true }, '');
  render();
  scrollTo(0, 0);
}

function showHome() {
  if (history.state?.board) return history.back();
  atHome = true;
  render();
}

addEventListener('popstate', () => {
  const home = !history.state?.board;
  if (home === atHome) return;
  atHome = home;
  moved = false;
  if (!hasForm()) sheet.close();
  render();
  scrollTo(0, 0);
});

function renderHome(projects, focusKey) {
  const today = todayKey();
  const first = !part('home');
  if (first) {
    root.replaceChildren(h('header', { class: 'top' }), h('main', { class: 'home' },
      hello(), h('p', { class: 'turns-tip' }, 'حاول تنجز مهمتين أو 3 في اليوم، عشان ما تتلخبط.'), h('section', { class: 'turns', 'aria-label': 'دور اليوم' }), h('div', { class: 'adder' }), h('nav', { class: 'tiles', 'aria-label': 'الشاشات' })));
    if (!calm()) part('home').animate([{ opacity: 0 }, { opacity: 1 }], { duration: TIME, easing: EASE });
  }
  part('home').dataset.day = today;
  part('top').replaceChildren(...controls());
  part('day-name').textContent = dateText(today, { weekday: 'long' });
  renderTrees();
  renderTurns();

  const adder = part('adder');
  if (!projects.length) {
    adder.replaceChildren(allBranches().length
      ? h('button', { class: 'btn primary', 'data-key': 'add-project', onclick: () => openProject() }, '＋ أضف أول مشروع')
      : h('button', { class: 'btn primary', 'data-key': 'add-branch', onclick: () => openBranch() }, '＋ أضف أول فرع'));
  } else {
    quick ??= composer();
    if (quick.form.parentElement !== adder) adder.replaceChildren(quick.form);
    quick.refresh();
  }

  const nodes = [...tree.nodes.values()];
  const { late, soon, later } = alerts(state.projects, nodes); // المواعيد والأولويات من كل الأشجار
  const all = progress(tree.roots.filter((g) => projects.some((p) => p.id === g.projectId)));
  const now = soon.filter((x) => x.days === 0).length;
  const tile = (key, sign, name, info, onclick) => h('button', { class: 'tile', 'data-key': key, onclick }, sign, h('span', { class: 'name' }, name), h('span', { class: 'info' }, info));
  part('tiles').replaceChildren(
    tile('to-board', icon(TREE), 'الرئيسية', all.total ? `${all.percent}%، ${all.done} من ${all.total}` : 'لا توجد أهداف', showBoard),
    tile('home-near', icon(CLOCK), 'قرب موعدها', late.length || soon.length
      ? [late.length > 0 && h('b', { class: 'late' }, `متأخرة: ${late.length}`), soon.length > 0 && h('b', { class: 'soon' }, `قريبة: ${soon.length}`)]
      : later.length ? `مواعيد أبعد: ${later.length}` : 'لا توجد مواعيد',
    showNear),
    tile('home-matrix', h('span', { class: 'sign' }, h('span', { class: 'squares', 'aria-hidden': 'true' }, PRIORITIES.map((p) => h('i', { class: `q${p.id}` })))), 'جدول الأولويات',
      matrix(state.projects, nodes).map((q) => h('b', { class: `q${q.id}`, role: 'img', 'aria-label': `${q.name}: ${q.goals.length}` }, String(q.goals.length))), openMatrix),
    tile('home-calendar', icon(DATES), 'التقويم', now ? `مواعيد اليوم: ${now}` : 'لا مواعيد اليوم', openCalendar),
  );
  if (focusKey) part('home').parentElement.querySelector(`[data-key="${CSS.escape(focusKey)}"]`)?.focus({ preventScroll: true });
  else if (first && projects.length && matchMedia('(pointer: fine)').matches) quick.focus(); // في الجوال لا نفتح لوحة المفاتيح وحدها
}

// اسم الشجرة وما تحته. السحب عليه يمين أو يسار ينقل بين الأشجار، وبعد الأخيرة يفتح شجرة جديدة.
function hello() {
  const box = h('div', { class: 'hello' }, h('div', { class: 'tree-name' }), h('p', { class: 'day-name' }), h('div', { class: 'which', role: 'group', 'aria-label': 'الأشجار' }));
  let from = null;
  const pull = (x) => { box.firstChild.style.transform = x ? `translateX(${x}px)` : ''; };
  const end = (event) => {
    if (from?.id !== event.pointerId) return;
    const dx = event.clientX - from.x;
    from = null;
    pull(0);
    if (event.type !== 'pointerup' || Math.abs(dx) < 44) return;
    const trees = allTrees();
    const next = trees.indexOf(nowTree()) + (dx > 0 ? 1 : -1); // التالية على اليسار، فتجي مع السحب لليمين
    if (trees[next]) openTree(trees[next].id, Math.sign(dx));
    else if (next > 0) editTree();
  };
  box.addEventListener('pointerdown', (event) => {
    if (from || event.button || event.target.closest('button')) return;
    from = { id: event.pointerId, x: event.clientX };
    box.setPointerCapture(event.pointerId);
  });
  box.addEventListener('pointermove', (event) => { if (from?.id === event.pointerId) pull(clamp((event.clientX - from.x) * 0.6, -90, 90)); });
  box.addEventListener('pointerup', end);
  box.addEventListener('pointercancel', end);
  return box;
}

function renderTrees() {
  const trees = allTrees();
  const now = nowTree();
  const many = trees.length > 1;
  part('tree-name').replaceChildren(...[arrow(-1), h('h1', {}, h('bdi', {}, now.name)),
    h('button', { type: 'button', class: 'icon', title: 'تعديل اسم الشجرة', 'aria-label': `تعديل اسم ${now.name}`, 'data-key': 'tree-edit', onclick: () => editTree(now) }, pen()), arrow(1)].filter(Boolean));
  part('which').replaceChildren(
    ...(many ? trees.map((t, i) => h('button', { type: 'button', class: 'spot-dot', title: t.name, 'aria-label': t.name, 'aria-pressed': String(t === now), 'data-key': `tree-${t.id}`, onclick: () => openTree(t.id, Math.sign(i - trees.indexOf(now))) })) : []),
    h('button', { type: 'button', class: 'new-tree', 'data-key': 'tree-new', onclick: () => editTree() }, '＋ شجرة جديدة'));
}

function editTree(old) {
  const name = h('input', { name: 'name', maxlength: 80, required: true, autocomplete: 'off', placeholder: 'مثال: العائلة', value: old?.name || '' });
  const form = h('form', { onsubmit: (event) => {
    event.preventDefault();
    if (!name.value.trim()) { name.value = ''; name.reportValidity(); return; }
    const id = store.saveTree({ id: old?.id, name: name.value.trim() });
    sheet.close();
    if (!old) { setTree(id); render(); }
  } },
    h('label', { class: 'field' }, 'اسم الشجرة', name),
    !old && h('p', { class: 'note' }, 'لها فروعها ومشاريعها وأهدافها لحالها. والمواعيد وجدول الأولويات تجمع كل الأشجار.'),
    h('div', { class: 'actions' },
      h('button', { class: 'btn primary' }, old ? 'حفظ التعديل' : 'إضافة الشجرة'),
      old && old.id !== MAIN_TREE.id && h('button', { type: 'button', class: 'btn danger', onclick: async () => {
        const branches = allBranches(old.id);
        if (state.projects.some((p) => treeOfProject(p) === old.id)) return toast('في هذه الشجرة مشاريع. انقلها أو احذفها أولًا.');
        if (await ask(`حذف شجرة «${old.name}»؟`, 'ما فيها مشاريع ولا أهداف. تُحذف هي وفروعها الفارغة.', 'حذف الشجرة')) { store.deleteTree(old.id, branches); sheet.close(); }
      } }, 'حذف')));
  openSheet(old ? 'تعديل الشجرة' : 'شجرة جديدة', form);
  if (!old) name.focus();
}

/* ---------- دور اليوم والجلسات ---------- */

const recall = (key) => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
const remember = (key, value) => { try { if (value == null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(value)); } catch { /* التخزين غير متاح */ } };

let perDay = Math.min(5, Math.max(1, Math.round(Number(recall('goals.turns'))) || 3));
// «هدف زيادة» لليوم فقط.
const extra = () => { const e = recall('goals.extra'); return e?.day === todayKey() ? e.n : 0; };
const slotCount = () => perDay + extra();
const everyNode = () => [...tree.nodes.values()];
const todayTurns = () => turns(state.projects, everyNode(), slotCount());
const settled = (goal) => goal.done || workedToday(goal);
const many = (n) => (n === 1 ? 'هدف واحد' : n === 2 ? 'هدفان' : `${n} ${n <= 10 ? 'أهداف' : 'هدفًا'}`);

// يثبّت أهداف اليوم في أماكنها مع أول تبديل أو جلسة، ومعها التغيير المطلوب.
function pinTurns(list, changes = {}) {
  const day = todayKey();
  const all = Object.fromEntries(list.map((g, slot) => [g.id, { turn: { day, slot } }]));
  for (const [id, data] of Object.entries(changes)) all[id] = { ...all[id], ...data };
  store.updateGoals(Object.entries(all).map(([id, data]) => ({ id, data })));
}

function renderTurns() {
  const box = part('turns');
  const list = todayTurns();
  box.hidden = part('turns-tip').hidden = !list.length;
  if (!list.length) return box.replaceChildren();
  const left = list.filter((g) => !settled(g)).length;
  const more = turns(state.projects, everyNode(), slotCount() + 1).length > list.length;
  const row = (goal) => {
    const over = settled(goal);
    const live = solo?.id === goal.id;
    const project = state.projects.find((p) => p.id === goal.projectId);
    const days = goal.dueDate ? daysUntil(goal.dueDate) : null;
    const why = over ? (goal.done ? 'خلّصته' : 'اشتغلت عليه اليوم')
      : days !== null && days <= SOON_DAYS ? dueText(days)
        : idleDays(goal) ? `ما انلمس ${agoText(idleDays(goal))}` : null;
    return h('li', { class: over ? 'turn-row over' : 'turn-row' },
      over && h('span', { class: 'check', 'aria-hidden': 'true' }, '✓'),
      h('span', { class: 'turn-text' }, h('bdi', { class: 'title' }, goal.title),
        !over && goal.stop ? h('small', {}, 'الخطوة الجاية: ', h('bdi', {}, goal.stop)) : h('small', {}, whereText(project)),
        why && h('small', { class: !over && days !== null && days < 0 ? 'overdue' : '' }, why)),
      !over && !live && h('button', { type: 'button', class: 'btn', 'aria-label': `تأجيل أو تبديل: ${goal.title}`, 'data-key': `swap-${goal.id}`, onclick: () => openSwap(goal) }, 'أجّل'),
      !over && h('button', { type: 'button', class: 'btn primary', 'aria-label': `${live ? 'ارجع للجلسة' : 'ابدأ'}: ${goal.title}`, 'data-key': `go-${goal.id}`, onclick: () => openSolo(goal) },
        live ? (soloLeft() ? h('span', { class: 'solo-clock', dir: 'ltr' }, clockText(soloLeft())) : 'انتهى') : 'ابدأ'));
  };
  // جلسة على هدف خرج من القائمة: يبقى لها طريق.
  const away = solo && !list.some((g) => g.id === solo.id) && tree.nodes.get(solo.id);
  box.replaceChildren(...[
    h('div', { class: 'turns-head' }, h('h2', {}, 'دور اليوم'),
      h('button', { type: 'button', class: 'per-day', 'data-key': 'per-day', 'aria-label': `عدد أهداف اليوم: ${perDay}`, onclick: openPerDay }, `${many(perDay)} في اليوم`, pen())),
    h('ul', {}, away && row(away), list.map(row)),
    !left && h('div', { class: 'turns-end' }, h('p', {}, 'خلصت دور اليوم.'),
      more && h('button', { type: 'button', class: 'btn small', 'data-key': 'one-more', onclick: () => {
        remember('goals.extra', { day: todayKey(), n: extra() + 1 });
        render();
      } }, '＋ هدف زيادة')),
  ].filter(Boolean));
}

function openPerDay() {
  const pace = h('p', { class: 'note', role: 'status' });
  const draw = () => {
    const open = waiting(state.projects, everyNode()).length;
    const days = Math.ceil(open / perDay);
    pace.textContent = `عندك ${many(open)} مفتوحة في كل الأشجار. ${days <= 1 ? 'كلها يجيها الدور كل يوم.' : `يعني كل هدف يجيه الدور تقريبًا كل ${days === 2 ? 'يومين' : `${days} ${days <= 10 ? 'أيام' : 'يومًا'}`}.`}`;
  };
  const pick = choices('في اليوم', 'per', [1, 2, 3, 4, 5].map((n) => ({ id: n, name: String(n) })), perDay);
  pick.addEventListener('change', (event) => {
    perDay = Number(event.target.value);
    remember('goals.turns', perDay);
    draw();
    render();
  });
  draw();
  openSheet('كم هدف في اليوم؟', h('div', { class: 'menu' }, pick, pace));
}

const PUT_OFF = [[1, 'يوم'], [2, 'يومين'], [3, '3 أيام'], [4, '4 أيام'], [5, '5 أيام'], [6, '6 أيام'], [7, 'أسبوع'], [14, 'أسبوعين']];

// يغيب عن الدور n يوم، وإذا له موعد يتمدد معه. والمكان الفاضي يأخذه الهدف اللي بعده.
function putOff(goal, n) {
  const later = dayAfter(n);
  const { dueDate = null, turn = null } = goal;
  const old = { dueDate, turn, later: goal.later ?? null };
  const day = todayKey();
  store.updateGoals(todayTurns().map((g, slot) => (g.id === goal.id
    ? { id: g.id, data: { later, turn: null, ...(dueDate && { dueDate: extended(dueDate, n) }) } }
    : { id: g.id, data: { turn: { day, slot } } })));
  sheet.close();
  toast(`تأجّل. يرجع لدورك ${dateText(later, { weekday: 'long' })}.`, 'تراجع', () => store.updateGoals([{ id: goal.id, data: old }]));
}

function openSwap(goal) {
  const list = todayTurns();
  const nodes = everyNode();
  const known = new Set(state.projects.map((p) => p.id));
  const others = [...waiting(state.projects, nodes), ...nodes.filter((g) => known.has(g.projectId) && !g.children.length && !g.done && isLater(g))]
    .filter((g) => !list.some((t) => t.id === g.id) && !workedToday(g));
  openSheet('أجّله أو بدّله',
    h('p', { class: 'swap-name' }, h('bdi', {}, goal.title)),
    h('div', { class: 'put-off', role: 'group', 'aria-label': 'أجّله' }, PUT_OFF.map(([n, name]) => h('button', { type: 'button', class: 'btn small', 'data-key': `off-${n}`, onclick: () => putOff(goal, n) }, name))),
    h('p', { class: 'note' }, goal.dueDate ? `موعده الحين: ${dueText(daysUntil(goal.dueDate))}. إذا أجّلته يتمدد موعده معه.` : 'يغيب عن دور اليوم، ويرجع لك بعد المدة.'),
    h('h3', { class: 'swap-head' }, 'أو بدّله بهدف ثاني'),
    others.length
    ? h('ul', { class: 'swaps' }, others.map((g) => h('li', {}, h('button', { type: 'button', class: 'alert-row', 'data-key': `in-${g.id}`, onclick: () => {
      pinTurns(list.map((t) => (t.id === goal.id ? g : t)), { [goal.id]: { turn: { day: todayKey(), slot: -1 } }, ...(isLater(g) && { [g.id]: { later: null } }) });
      sheet.close();
    } },
      h('span', {}, h('bdi', {}, g.title), h('small', {}, whereText(state.projects.find((p) => p.id === g.projectId)))),
      h('b', {}, isLater(g) ? 'مؤجل' : g.dueDate && daysUntil(g.dueDate) <= SOON_DAYS ? dueText(daysUntil(g.dueDate)) : idleDays(g) ? agoText(idleDays(g)) : '')))))
    : h('p', { class: 'note' }, 'ما فيه هدف ثاني يأخذ مكانه.'));
}

// الجلسة الشغالة: هدف واحد، ومدتها بالثواني، و end وقت نهايتها أو left الباقي وهي موقوفة. محفوظة في الجهاز، فلا تضيع إذا انقفلت الصفحة.
let solo = recall('goals.solo');
if (solo && !(typeof solo.id === 'string' && Number.isFinite(solo.total))) solo = null;
function setSolo(next) { solo = next; remember('goals.solo', next); }
const soloLeft = () => (solo.end ? Math.max(0, Math.ceil((solo.end - Date.now()) / 1000)) : solo.left);

// شاشة الهاتف تبقى مفتوحة أثناء الجلسة، إذا كان المتصفح يسمح.
let awake = null;
async function keepAwake(on) {
  try {
    if (!on) { const lock = awake; awake = null; await lock?.release(); } else if (!awake || awake.released) awake = await navigator.wakeLock.request('screen');
  } catch { /* غير متاح */ }
}

// المتصفح لا يسمح بصوت إلا بعد ضغطة، فنجهّزه مع زر البداية.
let sound = null;
function readySound() { try { sound ??= new AudioContext(); sound.resume(); } catch { /* غير متاح */ } }
function ring() {
  navigator.vibrate?.([200, 120, 200]);
  if (!sound) return;
  [0, 0.35].forEach((wait) => {
    const tone = sound.createOscillator();
    const loud = sound.createGain();
    const from = sound.currentTime + wait;
    tone.frequency.value = 660;
    loud.gain.setValueAtTime(0.15, from);
    loud.gain.exponentialRampToValueAtTime(0.001, from + 0.3);
    tone.connect(loud).connect(sound.destination);
    tone.start(from);
    tone.stop(from + 0.3);
  });
}

function startSolo(goal, minutes) {
  readySound();
  setSolo({ id: goal.id, total: minutes * 60, end: Date.now() + minutes * 60000, left: null, rung: false });
  render();
  drawSolo(goal);
}

function openSolo(goal) {
  if (solo && solo.id !== goal.id) {
    const other = tree.nodes.get(solo.id);
    if (other && !other.done) {
      toast('عندك جلسة شغالة. خلّصها أول.');
      goal = other;
    } else setSolo(null);
  }
  drawSolo(goal);
}

function drawSolo(goal) {
  const project = state.projects.find((p) => p.id === goal.projectId);
  const head = [
    h('p', { class: 'solo-where' }, whereText(project)),
    h('h3', { class: 'solo-title' }, h('bdi', {}, goal.title)),
    goal.stop && h('p', { class: 'solo-stop' }, h('small', {}, 'آخر مرة وقفت هنا، والخطوة الجاية'), h('bdi', {}, goal.stop)),
  ].filter(Boolean);
  if (!solo) {
    const go = (minutes, name, cls) => h('button', { type: 'button', class: `btn ${cls}`, 'data-key': `min-${minutes}`, onclick: () => startSolo(goal, minutes) }, name);
    openSheet('جلسة لهدف واحد', ...head, h('div', { class: 'solo-go' }, go(5, 'ابدأ 5 دقايق', 'primary'), go(25, 'ابدأ 25 دقيقة', '')),
      h('p', { class: 'note' }, 'ما لك نفس؟ ابدأ 5 دقايق بس.'));
  } else {
    const ended = soloLeft() === 0;
    openSheet(ended ? 'انتهى الوقت' : solo.end ? 'الجلسة شغالة' : 'الجلسة موقوفة', ...head,
      h('p', { class: 'solo-clock', role: 'timer', dir: 'ltr' }, clockText(soloLeft())),
      h('div', { class: 'solo-bar', 'aria-hidden': 'true' }, h('i', { style: { '--done': String(1 - soloLeft() / solo.total) } })),
      h('div', { class: 'solo-go' },
        h('button', { type: 'button', class: 'btn primary', 'data-key': 'solo-stop', onclick: () => stopSolo(goal) }, 'خلصت الجلسة'),
        ended
          ? h('button', { type: 'button', class: 'btn', 'data-key': 'solo-more', onclick: () => startSolo(goal, 5) }, 'كمّل 5 دقايق')
          : h('button', { type: 'button', class: 'btn', 'data-key': 'solo-pause', onclick: () => {
            if (!solo.end) readySound();
            setSolo(solo.end ? { ...solo, left: soloLeft(), end: null } : { ...solo, end: Date.now() + solo.left * 1000, left: null });
            render();
            drawSolo(goal);
          } }, solo.end ? 'وقفة قصيرة' : 'كمّل الوقت')));
  }
  sheet.classList.add('solo');
  sheet.dataset.solo = goal.id;
  keepAwake(Boolean(solo?.end));
}

// نهاية الجلسة: سطر واحد يرجع له المرة الجاية.
function stopSolo(goal) {
  if (solo?.end) setSolo({ ...solo, left: soloLeft(), end: null, rung: true });
  const stop = h('textarea', { name: 'stop', rows: 3, maxlength: 300, placeholder: 'مثال: خلصت المقدمة، والجاي أكتب أول فقرة' });
  const finish = (more) => {
    const list = todayTurns();
    const text = stop.value.trim();
    setSolo(null);
    pinTurns(list, { [goal.id]: { workedAt: Date.now(), later: null, ...(text && { stop: text }), ...more } });
    sheet.close();
    const next = todayTurns().find((g) => !settled(g) && g.id !== goal.id);
    if (next) toast(more ? 'مبروك، خلّصت الهدف.' : 'انحفظ وين وقفت.', 'ابدأ اللي بعده', () => { const now = tree.nodes.get(next.id); if (now) openSolo(now); });
    else toast('خلصت دور اليوم.');
  };
  const form = h('form', { onsubmit: (event) => { event.preventDefault(); finish(); } },
    h('label', { class: 'field' }, 'وقفت هنا، والخطوة الجاية', stop),
    goal.stop && h('p', { class: 'note' }, 'إذا تركتها فاضية تبقى القديمة: ', h('bdi', {}, goal.stop)),
    h('div', { class: 'actions' },
      h('button', { class: 'btn primary', 'data-key': 'solo-save' }, 'حفظ'),
      h('button', { type: 'button', class: 'btn', 'data-key': 'solo-done', onclick: () => finish({ done: true, doneAt: Date.now(), stop: null }) }, '✓ خلّصت الهدف')),
    h('button', { type: 'button', class: 'solo-drop', 'data-key': 'solo-drop', onclick: () => { setSolo(null); sheet.close(); render(); } }, 'إلغاء الجلسة بدون تسجيل'));
  openSheet('وين وقفت؟', h('h3', { class: 'solo-title' }, h('bdi', {}, goal.title)), form);
  sheet.classList.add('solo');
  stop.focus();
  keepAwake(false);
  render();
}

// كل ثانية: الساعة في الجلسة وفي الواجهة، والتنبيه مرة واحدة عند النهاية.
function tickSolo() {
  if (!solo?.end || !state?.ready || !tree) return;
  const goal = tree.nodes.get(solo.id);
  if (!goal || goal.done) { setSolo(null); keepAwake(false); if (sheet.classList.contains('solo')) sheet.close(); return render(); }
  const left = soloLeft();
  for (const clock of document.querySelectorAll('.solo-clock')) clock.textContent = clockText(left);
  sheet.querySelector('.solo-bar i')?.style.setProperty('--done', String(1 - left / solo.total));
  if (left || solo.rung) return;
  setSolo({ ...solo, rung: true });
  ring();
  render();
  const watching = sheet.open && sheet.classList.contains('solo');
  if (watching) drawSolo(goal);
  else toast(`انتهى وقت «${goal.title}».`, 'افتح', () => openSolo(tree.nodes.get(goal.id) ?? goal));
}
sheet.addEventListener('close', () => keepAwake(false));
document.addEventListener('visibilitychange', () => { if (!document.hidden && solo?.end && sheet.open && sheet.classList.contains('solo')) keepAwake(true); });

/* ---------- إضافة هدف خطوة خطوة ---------- */

const WHEN = [{ id: 'none', name: 'بدون موعد' }, { id: 0, name: 'اليوم' }, { id: 1, name: 'بكرة' }, { id: 3, name: '3 أيام' }, { id: 7, name: 'أسبوع' }, { id: 'date', name: 'تاريخ' }];

// يكتب الهدف، فيظهر تحته سؤال واحد كل مرة: الفرع، ثم المشروع، ثم ما تحته إن وُجد، ثم الأولوية والموعد.
// وفي كل خطوة يقدر يضيف الناقص باسمه. الجديد لا يُحفظ إلا مع الهدف، فلا يبقى فرع فارغ إذا تراجع.
function composer(done = () => {}) {
  let branch;
  let project;
  let above; // الأهداف المختارة تحت المشروع، من الأعلى
  let settled; // اختار «هنا مباشرة»
  let mark; // ما رُسم آخر مرة
  let adding; // نوع الجديد الذي يكتب اسمه الآن: b فرع، p مشروع، g تحت المشروع
  let made = { branches: [], projects: [], goals: [] }; // الجديد الذي لم يُحفظ بعد
  const reset = () => { branch = null; project = null; above = []; settled = false; adding = null; };
  reset();
  const branchList = () => [...allBranches(), ...made.branches.filter((b) => b.tree === nowTree().id)];
  const projectList = () => [...allProjects(), ...made.projects];
  const nodeOf = (id) => tree.nodes.get(id) ?? made.goals.find((g) => g.id === id);
  const used = () => ({ branches: made.branches.filter((b) => b.id === branch), projects: made.projects.filter((p) => p.id === project), goals: made.goals.filter((g) => above.includes(g.id)) });
  const fresh = () => Object.values(used()).some((list) => list.length);

  const title = h('textarea', { name: 'title', rows: 1, maxlength: 300, placeholder: 'هدف جديد…', 'aria-label': 'الهدف الجديد', enterkeyhint: 'next', 'data-key': 'new-title' });
  const steps = h('div', { class: 'steps' });
  const due = h('input', { type: 'date', name: 'dueDate', 'aria-label': 'التاريخ' });
  const last = h('div', { class: 'last' });
  const more = h('button', { type: 'button', class: 'btn', 'data-key': 'new-more', onclick: () => openGoal({ ...read(), title: title.value.trim() }, clear) }, 'خيارات أكثر');
  const drawLast = () => {
    const when = choices('الموعد', 'when', WHEN, 'none', 'dates');
    const pick = () => when.querySelector('input:checked').value;
    const field = h('label', { class: 'field' }, 'التاريخ', due);
    const show = () => { field.hidden = due.disabled = pick() !== 'date'; due.required = pick() === 'date'; };
    due.value = '';
    when.addEventListener('change', () => { show(); if (pick() === 'date') due.focus({ preventScroll: true }); });
    show();
    last.replaceChildren(
      choices('الأولوية', 'priority', PRIORITIES.map((p) => ({ id: p.id, name: `${p.icon} ${p.name}` })), 2, 'wide'), when, field,
      h('div', { class: 'actions' }, h('button', { class: 'btn primary', 'data-key': 'new-save' }, 'إضافة الهدف'), more));
  };
  const read = () => {
    const when = form.querySelector('[name=when]:checked')?.value ?? 'none';
    const parent = above.at(-1);
    return {
      projectId: project, parentId: parent ?? null, title: title.value.trim(),
      section: parent ? nodeOf(parent).section : projectList().find((p) => p.id === project).sections[0].id,
      priority: Number(form.querySelector('[name=priority]:checked')?.value ?? 2), impact: 2,
      dueDate: when === 'none' ? null : when === 'date' ? due.value || null : dayAfter(Number(when)), hideDate: false,
    };
  };

  const own = (id) => projectList().filter((p) => (made.projects.includes(p) ? p.branch : branchOf(p)) === id);
  const inside = () => {
    const up = above.at(-1);
    const list = up ? tree.nodes.get(up)?.children ?? [] : tree.roots.filter((g) => g.projectId === project);
    return [...list.filter((g) => g.children.length && !g.done), ...made.goals.filter((g) => g.projectId === project && g.parentId === (up ?? null))];
  };
  // الخطوة الحالية وخياراتها، أو null إذا اكتمل المكان.
  const ask = () => {
    if (!branchList().some((b) => b.id === branch)) { const key = adding; reset(); if (key === 'b') adding = key; }
    if (!branch) return { text: 'في أي فرع؟', key: 'b', add: 'فرع جديد', options: branchList().map((b) => ({ id: b.id, name: b.name, color: '#1f7a5c', pick: () => { branch = b.id; } })) };
    const projects = own(branch);
    if (!projects.some((p) => p.id === project)) { project = null; above = []; settled = false; }
    if (!project) return { text: `أي ${kindOf(branch)}؟`, key: 'p', add: `${kindOf(branch)} جديد`, options: projects.map((p) => ({ id: p.id, name: p.name, color: p.color, pick: () => { project = p.id; } })) };
    const lost = above.findIndex((id) => nodeOf(id)?.projectId !== project);
    if (lost >= 0) { above = above.slice(0, lost); settled = false; }
    const list = inside();
    if (settled || !list.length) return null;
    const { color } = projects.find((p) => p.id === project);
    return { text: 'تحت أي فرع منه؟', key: 'g', add: 'فرع جديد', options: [{ id: 'here', name: 'هنا مباشرة', color, pick: () => { settled = true; } }, ...list.map((g) => ({ id: g.id, name: g.title, color, pick: () => { above.push(g.id); } }))] };
  };
  // المسار المختار. الضغط على أي جزء منه يرجع لخطوته.
  const trail = () => {
    const project0 = projectList().find((p) => p.id === project);
    const back = (run) => () => { run(); settled = false; adding = null; draw(true); };
    const list = [];
    if (branch) list.push([branchList().find((b) => b.id === branch).name, '#1f7a5c', back(reset)]);
    if (project0) list.push([project0.name, project0.color, back(() => { project = null; above = []; })]);
    above.forEach((id, i) => list.push([nodeOf(id).title, project0.color, back(() => { above = above.slice(0, i); })]));
    return list;
  };

  // خانة اسم الجديد، مكان زر «＋».
  const nameBox = h('input', { maxlength: 80, autocomplete: 'off', enterkeyhint: 'done', 'data-key': 'new-name' });
  const create = () => {
    const name = nameBox.value.trim();
    if (!name) { nameBox.focus(); return false; }
    const id = store.newId();
    const same = (list, field) => list.find((x) => x[field].trim() === name)?.id; // الاسم موجود: نختاره بدل تكراره
    if (adding === 'b') {
      branch = same(branchList(), 'name') ?? id;
      if (branch === id) made.branches.push({ id, name, tree: nowTree().id });
    } else if (adding === 'p') {
      project = same(own(branch), 'name') ?? id;
      if (project === id) made.projects.push({ id, branch, name, color: COLORS[projectList().length % COLORS.length], sections: (kindOf(branch) === 'مشروع' ? DEFAULT_SECTIONS : PERSONAL_SECTIONS).map((n) => ({ id: store.newId(), name: n })) });
    } else {
      const up = above.at(-1) ?? null;
      const found = same(inside(), 'title') ?? id;
      if (found === id) made.goals.push({ id, projectId: project, parentId: up, title: name, section: up ? nodeOf(up).section : projectList().find((p) => p.id === project).sections[0].id, priority: 2, impact: 2, dueDate: null, hideDate: false });
      above.push(found);
      settled = false;
    }
    adding = null;
    nameBox.value = '';
    return true;
  };
  nameBox.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); if (create()) draw(true); }
  });
  const adder = (key, label) => (adding === key
    ? h('div', { class: 'namer' }, nameBox, h('button', { type: 'button', class: 'btn primary', 'data-key': 'new-name-ok', onclick: () => { if (create()) draw(true); } }, 'تم'),
      h('button', { type: 'button', class: 'close', 'aria-label': 'إلغاء الجديد', 'data-key': 'new-name-no', onclick: () => { adding = null; draw(true); } }, '✕'))
    : h('button', { type: 'button', class: 'pill fresh', 'data-key': `new-${key}-add`, onclick: () => {
      adding = key;
      nameBox.value = '';
      nameBox.placeholder = `اسم ال${label.replace(' ', ' ال')}`;
      nameBox.setAttribute('aria-label', nameBox.placeholder);
      draw();
      nameBox.focus({ preventScroll: true });
      nameBox.scrollIntoView({ block: 'nearest' });
    } }, `＋ ${label}`));
  const pill = (name, color, key, onclick) => h('button', { type: 'button', class: 'pill spot d0', style: { '--c': color }, 'data-key': key, onclick }, h('bdi', {}, name));

  let wasLast = false;
  const draw = (move) => {
    const from = steps.offsetHeight;
    const written = Boolean(title.value.trim());
    const naming = document.activeElement === nameBox;
    const step = ask();
    const path = trail();
    form.classList.toggle('open', written);
    if (!written) { steps.replaceChildren(); wasLast = false; } else {
      if (!step && !wasLast) drawLast();
      wasLast = !step;
      steps.replaceChildren(...[
        path.length > 0 && h('div', { class: 'trail', role: 'group', 'aria-label': 'المكان، اضغط لتغييره' }, path.map(([name, color, run], i) => pill(name, color, `trail-${i}`, run)), !step && adder('g', 'فرع جديد')),
        step ? h('div', { class: 'step', role: 'group', 'aria-label': step.text }, h('p', {}, step.text),
          h('div', { class: 'pills' }, step.options.map((o) => pill(o.name, o.color, `new-${step.key}-${o.id}`, () => { adding = null; o.pick(); draw(true); })), adder(step.key, step.add))) : last,
      ].filter(Boolean));
    }
    more.hidden = fresh(); // النموذج الكامل لا يعرف مكانًا لم يُحفظ بعد
    if (naming) nameBox.focus({ preventScroll: true });
    mark = signature();
    const to = steps.offsetHeight;
    if (!calm() && steps.isConnected && Math.abs(from - to) > 1) steps.animate([{ height: `${from}px`, overflow: 'hidden' }, { height: `${to}px`, overflow: 'hidden' }], { duration: TIME, easing: EASE });
    if (move && written) next();
  };
  // ينقل التركيز إلى السؤال الجديد، فتنزل لوحة مفاتيح الجوال ويظهر السؤال كاملًا.
  const next = () => {
    steps.querySelector('.step .pill, .last input:checked')?.focus({ preventScroll: true });
    (steps.querySelector('.last .actions') ?? steps).scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' });
  };
  const signature = () => JSON.stringify([nowTree().id, allBranches().map((b) => [b.id, b.name]), allProjects().map((p) => [p.id, p.name, p.color, p.branch]), [...tree.nodes.values()].filter((g) => g.children.length).map((g) => [g.id, g.title, g.done, g.parentId, g.projectId])]);

  const clear = () => { title.value = ''; made = { branches: [], projects: [], goals: [] }; reset(); draw(); };
  const form = h('form', { class: 'compose', onsubmit: (event) => {
    event.preventDefault();
    if (!title.value.trim()) return;
    if (adding && nameBox.value.trim()) create(); // كتب الاسم وضغط الحفظ مباشرة
    if (ask()) return draw(true);
    const id = store.saveNew(read(), used());
    const place = trail().at(-1)[0];
    clear();
    done();
    if (matchMedia('(pointer: fine)').matches && atHome) title.focus({ preventScroll: true });
    toast(`انضاف الهدف في «${place}».`, 'شوفه', () => reveal({ id }));
  } },
    h('label', { class: 'write' }, h('span', { class: 'plus', 'aria-hidden': 'true' }, '＋'), title), steps);

  title.addEventListener('input', () => { if (Boolean(title.value.trim()) !== form.classList.contains('open')) draw(); });
  title.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    if (title.value.trim()) next();
  });
  return { form, clear, focus: () => title.focus({ preventScroll: true }), written: () => Boolean(title.value.trim()), refresh: () => { if (mark !== signature()) draw(); } };
}

// نفس الخطوات من زر «＋ هدف» العائم.
function openSteps() {
  const steps = composer(() => sheet.close());
  openSheet('هدف جديد', steps.form, h('button', { type: 'button', class: 'btn small full', 'data-key': 'new-full', onclick: () => openGoal({}) }, 'النموذج الكامل'));
  steps.focus();
}

/* ---------- الحركة ---------- */

// الشاشة تُرسم من جديد مع كل تعديل. فنحفظ مكان كل مربع قبل الرسم، ثم نحرّكه من مكانه القديم إلى الجديد.
const TIME = 320;
const EASE = 'cubic-bezier(.215, .61, .355, 1)';
const still = matchMedia('(prefers-reduced-motion: reduce)');
const calm = () => still.matches || document.hidden;
const shifts = new WeakMap(); // إزاحة كل مربع مسحوب عن مكانه

function spots() {
  return new Map([...root.querySelectorAll('.movable')].map((li) => {
    const pulled = shifts.get(li) ?? { x: 0, y: 0 };
    const going = li.getAnimations().length ? new DOMMatrix(getComputedStyle(li).transform) : { e: 0, f: 0 };
    return [li.dataset.id, {
      li, up: li.parentElement.closest('.movable')?.dataset.id,
      x: li.offsetLeft + pulled.x + going.e, y: li.offsetTop + pulled.y + going.f,
      done: li.querySelector(':scope > .inner > .goal')?.classList.contains('done'),
      percent: li.querySelector(':scope > .inner > .project-node > .meter > i')?.style.width,
    }];
  }));
}

function snapshot() {
  const main = root.querySelector('main.canvas, main.list');
  return main && !calm() ? { name: main.className, spots: spots(), shown: { ...shown } } : null;
}

function flow(was) {
  if (calm()) return;
  const time = { duration: TIME, easing: EASE };
  const main = root.querySelector('main');
  if (was?.name !== main.className) { main.animate([{ opacity: 0 }, { opacity: 1 }], time); return; }
  for (const [id, now] of spots()) {
    const old = was.spots.get(id);
    const { li } = now;
    if (!old || old.up !== now.up) { li.animate([{ opacity: 0 }, { opacity: 1 }], time); continue; }
    const [dx, dy] = [old.x - now.x, old.y - now.y];
    if (Math.abs(dx) + Math.abs(dy) > 0.5) li.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], time);
    if (old.done !== now.done) li.querySelector('.goal').animate([{ backgroundColor: old.done ? 'var(--over)' : 'var(--level)' }, {}], time);
    if (old.percent && now.percent && old.percent !== now.percent) li.querySelector('.meter > i').animate([{ width: old.percent }, {}], time);
  }
  if (!asList) glide(was.shown);
}

/* ---------- اللوحة الحرة ---------- */

// الشاشة كلها نافذة على لوحة مفتوحة: at مكان الشجرة عليها بالبكسل، و scale حجمها.
// view: 'width' على عرض الشاشة، 'all' الشجرة كلها، 'free' مكان اختاره المستخدم.
let view = 'width';
let scale = 1;
let at = { x: 0, y: 0 };
let shown = { scale: 1, x: 0, y: 0 }; // المرسوم الآن، ويختلف عن at و scale أثناء الحركة فقط
let gliding = 0;
let size = { width: 0, height: 0 };
let box = { left: 0, top: 0, right: 0, bottom: 0 }; // حدود الشجرة مع المربعات المسحوبة خارجها
const MAX_SCALE = 3;
const KEEP = 90; // أقل جزء من الشجرة يبقى ظاهرًا، حتى لا تضيع
const part = (name) => root.querySelector(`.${name}`);
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

// المساحة الظاهرة بين الشريطين.
function free() {
  const top = Math.max(part('top').getBoundingClientRect().bottom, part('under').getBoundingClientRect().bottom) + 12;
  return { top, height: part('bar').getBoundingClientRect().top - 12 - top, width: innerWidth };
}
const fitWidth = () => Math.min(1, (innerWidth - 16) / (box.right - box.left));
const fitAll = () => Math.min(fitWidth(), Math.max(0.05, free().height / (box.bottom - box.top)));

function measure() {
  const node = part('tree');
  if (part('list')) part('list').style.paddingBlockStart = `${part('top').getBoundingClientRect().bottom + 8}px`; // تحت الشريط الثابت
  if (!node) return;
  const old = size;
  size = { width: node.offsetWidth, height: node.offsetHeight };
  putBack();
  findBox();
  if (view === 'free') at.x += (old.width - size.width) * scale; // الشجرة تزيد من اليسار، فنثبّت يمينها
  place();
}

function place(smooth) {
  if (view !== 'free') {
    scale = view === 'all' ? fitAll() : fitWidth();
    at = { x: (innerWidth - (box.left + box.right) * scale) / 2, y: free().top - box.top * scale };
  }
  const area = free();
  at.x = clamp(at.x, KEEP - box.right * scale, innerWidth - KEEP - box.left * scale);
  at.y = clamp(at.y, area.top + KEEP - box.bottom * scale, area.top + area.height - KEEP / 2 - box.top * scale);
  if (smooth) return glide(shown);
  cancelAnimationFrame(gliding);
  gliding = 0;
  draw(scale, at.x, at.y);
}

// ينقل اللوحة بهدوء من المكان from إلى المكان المطلوب.
function glide(from) {
  cancelAnimationFrame(gliding);
  gliding = 0;
  const to = { scale, ...at };
  if (calm() || Math.abs(from.x - to.x) + Math.abs(from.y - to.y) + Math.abs(from.scale - to.scale) * 1000 < 1) return draw(to.scale, to.x, to.y);
  const begin = performance.now();
  const step = (time) => {
    const t = clamp((time - begin) / TIME, 0, 1);
    const k = 1 - (1 - t) ** 3;
    const mix = (name) => from[name] + (to[name] - from[name]) * k;
    if (!part('tree')) { gliding = 0; return; }
    draw(mix('scale'), mix('x'), mix('y'));
    gliding = t < 1 ? requestAnimationFrame(step) : 0;
  };
  draw(from.scale, from.x, from.y);
  gliding = requestAnimationFrame(step);
}

// لمسة أثناء الحركة توقفها في مكانها، حتى تتبع اللوحة الإصبع.
function halt() {
  if (!gliding) return;
  cancelAnimationFrame(gliding);
  gliding = 0;
  scale = shown.scale;
  at = { x: shown.x, y: shown.y };
  view = 'free';
}

function draw(size, x, y) {
  shown = { scale: size, x, y };
  part('tree').style.transform = `translate(${x}px, ${y}px) scale(${size})`;
  // المربعات تتحرك مع الشجرة، وتبقى صغيرة مهما كان التكبير.
  let step = 5 * size;
  while (step < 4) step *= 2;
  while (step >= 8) step /= 2;
  // على بكسل كامل، وإلا ظهرت بعض الخطوط أوضح من غيرها.
  const whole = (value) => Math.round(value * devicePixelRatio) / devicePixelRatio;
  step = whole(step);
  const canvas = part('canvas').style;
  canvas.setProperty('--step', `${step}px`);
  canvas.backgroundPosition = `${whole(x)}px ${whole(y)}px`;
}

// يغيّر الحجم مع تثبيت النقطة (x, y) من الشاشة.
function zoomTo(value, x, y, smooth) {
  const next = clamp(value, Math.min(0.2, fitAll() / 2), MAX_SCALE);
  at = { x: x - (x - at.x) * next / scale, y: y - (y - at.y) * next / scale };
  scale = next;
  view = 'free';
  place(smooth);
}

function pan(dx, dy) {
  at = { x: at.x + dx, y: at.y + dy };
  view = 'free';
  place();
}

function zoomStep(factor) {
  const area = free();
  zoomTo(scale * factor, area.width / 2, area.top + area.height / 2, true);
}

function showAll() {
  view = 'all';
  place(true);
}

/* ---------- سحب المربعات ---------- */

// pos هو مكان المربع المسحوب نسبةً إلى أعلى يمين القائمة التي هو فيها. فلا يتأثر بترتيب ما حوله، ويتحرك مع ما فوقه.
// المسحوب من مربعات الشجرة المفتوحة.
const placed = () => {
  const projects = allProjects();
  const ids = new Set(projects.map((p) => p.id));
  return Object.entries({ branches: allBranches(), projects, goals: state.goals.filter((g) => ids.has(g.projectId)) })
    .flatMap(([name, list]) => list.filter((d) => d.pos).map((d) => ({ in: name, id: d.id, pos: d.pos })));
};
const recordOf = (li) => (li.dataset.in === 'branches' ? allBranches() : state[li.dataset.in]).find((d) => d.id === li.dataset.id);
// عرض الفرع يتغير مع مشاريعه ومع الإخفاء، فنقيس مكانه من الوسط، تحت الاسم.
const homeOf = (li) => {
  const part = li.dataset.in === 'branches' ? 0.5 : 1;
  return { x: li.offsetLeft + (li.offsetWidth - li.parentElement.offsetWidth) * part, y: li.offsetTop };
};

function putBack() {
  for (const li of root.querySelectorAll('.movable')) {
    const pos = recordOf(li)?.pos;
    if (!pos) { if (li.dataset.in !== 'goals') shift(li, 0, 0); continue; }
    const home = homeOf(li);
    shift(li, pos.x - home.x, pos.y - home.y);
  }
}

// يحرّك المربع وما تحته، ويمد خطًا إليه. خط الفرع والمشروع يُرسم هنا دائمًا، وخط الهدف في مكانه الأصلي من CSS.
function shift(li, dx, dy) {
  const inner = li.querySelector(':scope > .inner');
  const away = Boolean(dx || dy);
  const drawn = li.dataset.in !== 'goals';
  shifts.set(li, { x: dx, y: dy });
  li.classList.toggle('moved', away);
  inner.style.transform = away ? `translate(${dx}px, ${dy}px)` : '';
  let link = li.querySelector(':scope > .link');
  if (!away && !drawn) { link?.remove(); return; }
  if (!link) {
    link = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    link.setAttribute('class', 'link');
    link.setAttribute('aria-hidden', 'true');
    link.append(document.createElementNS('http://www.w3.org/2000/svg', 'path'));
    li.prepend(link);
  }
  const card = inner.firstElementChild;
  const left = inner.offsetLeft + card.offsetLeft + dx;
  const top = inner.offsetTop + card.offsetTop + dy;
  const [width, height] = [card.offsetWidth, card.offsetHeight];
  const from = drawn ? rootOf(li) : { x: li.offsetWidth - parseFloat(getComputedStyle(li).getPropertyValue('--w')) / 2, y: 0 };
  const side = Math.min(24, height / 2);
  if (li.dataset.in === 'branches' && top > from.y + 40) {
    link.firstChild.setAttribute('d', `M${from.x} ${from.y}V${from.y + 28}H${left + width / 2}V${top}`);
    return;
  }
  let end;
  if (drawn && top > from.y + 24) end = { x: left + width / 2, y: top, nx: 0, ny: -1 };
  else if (left + width < from.x - 4) end = { x: left + width, y: top + side, nx: 1, ny: 0 };
  else if (left > from.x + 4) end = { x: left, y: top + side, nx: -1, ny: 0 };
  else end = top > 0 ? { x: left + width / 2, y: top, nx: 0, ny: -1 } : { x: left + width / 2, y: top + height, nx: 0, ny: 1 };
  let bend = clamp(Math.hypot(end.x - from.x, end.y - from.y) / 2, 10, 140);
  if (end.ny === -1) bend = Math.min(bend, (end.y - from.y) * 0.6); // حتى لا ينزل الخط تحت المربع ثم يرجع
  link.firstChild.setAttribute('d', `M${from.x} ${from.y}C${from.x} ${from.y + bend} ${end.x + end.nx * bend} ${end.y + end.ny * bend} ${end.x} ${end.y}`);
}

// الفروع تخرج من نقطة واحدة تحت الاسم، وكل مشروع من نقطة خاصة تحت الفرع حتى لا تتطابق الخطوط.
function rootOf(li) {
  const list = li.parentElement;
  const count = list.children.length;
  const gap = li.dataset.in === 'branches' ? 0 : Math.min(10, 170 / count);
  const turn = (count - 1) / 2 - [...list.children].indexOf(li);
  return { x: list.offsetWidth / 2 - li.offsetLeft + turn * gap, y: -li.offsetTop };
}

function findBox() {
  box = { left: 0, top: 0, right: size.width, bottom: size.height };
  const node = part('tree');
  const base = node.getBoundingClientRect();
  const ratio = base.width / node.offsetWidth || 1;
  for (const el of node.querySelectorAll('.moved > .inner :is(.goal, .node, .btn)')) {
    const r = el.getBoundingClientRect();
    box.left = Math.min(box.left, (r.left - base.left) / ratio);
    box.top = Math.min(box.top, (r.top - base.top) / ratio);
    box.right = Math.max(box.right, (r.right - base.left) / ratio);
    box.bottom = Math.max(box.bottom, (r.bottom - base.top) / ratio);
  }
}

let lift = null; // المربع الذي في يد المستخدم
let redraw = false;
let pressTimer;
const HOLD = 260; // مدة الضغطة التي ترفع المربع، بالملّي ثانية
const WOBBLE = 14; // اهتزاز الإصبع المسموح أثناءها، بالبكسل

function pickUp() {
  // قد تكون الشجرة أُعيد رسمها أثناء الضغطة، فنأخذ العنصر الحالي.
  const li = start.id && root.querySelector(`.movable[data-id="${CSS.escape(start.id)}"]`);
  if (!li || !recordOf(li)) return false;
  hold();
  const home = homeOf(li);
  const { pos } = recordOf(li);
  const from = pos ? { x: pos.x - home.x, y: pos.y - home.y } : { x: 0, y: 0 };
  const { x, y } = start.mouse ? start : grip();
  lift = { li, home, from, now: from, x, y };
  li.classList.add('lift');
  view = 'free';
  return true;
}

function drag(x, y) {
  lift.now = { x: lift.from.x + (x - lift.x) / scale, y: lift.from.y + (y - lift.y) / scale };
  shift(lift.li, lift.now.x, lift.now.y);
}

function drop(keep) {
  const { li, home, from, now } = lift;
  lift = null;
  li.classList.remove('lift');
  // قريب جدًا من مكانه الأصلي: يرجع له.
  const near = Math.hypot(now.x, now.y) < 12;
  const pos = near ? null : { x: Math.round(home.x + now.x), y: Math.round(home.y + now.y) };
  if (keep && (now.x !== from.x || now.y !== from.y)) store.placeAll([{ in: li.dataset.in, id: li.dataset.id, pos }]);
  else redraw = true;
  if (redraw) { redraw = false; render(); }
}

function arrange() {
  const before = placed();
  store.placeAll(before.map((p) => ({ ...p, pos: null })));
  view = 'width';
  place(true);
  toast('رجعت المربعات لترتيبها.', 'تراجع', () => store.placeAll(before.filter((p) => state[p.in].some((d) => d.id === p.id))));
}

/* ---------- الأصابع والفأرة ---------- */

// إصبع أو فأرة تسحب اللوحة، وإصبعان يكبّران ويسحبان، من أي مكان في الشاشة.
const pointers = new Map();
let start = null;
let moved = false;
const grip = () => {
  const all = [...pointers.values()];
  const x = all.reduce((sum, p) => sum + p.x, 0) / all.length;
  const y = all.reduce((sum, p) => sum + p.y, 0) / all.length;
  return { x, y, spread: all.length > 1 ? Math.max(1, Math.hypot(all[0].x - all[1].x, all[0].y - all[1].y)) : 0 };
};
function hold() {
  clearTimeout(pressTimer);
  halt();
  moved = true;
  root.classList.add('moving');
  for (const id of pointers.keys()) try { root.setPointerCapture(id); } catch { /* رُفع الإصبع */ }
}
root.addEventListener('pointerdown', (event) => {
  if (!part('tree') || (event.pointerType === 'mouse' && event.button > 1) || pointers.size === 2 || lift) return;
  if (!pointers.size) {
    moved = false;
    const mouse = event.pointerType === 'mouse';
    const li = event.button === 0 && event.target.closest('.goal, .project-node, .mine')?.closest('.movable');
    start = { x: event.clientX, y: event.clientY, canvas: !!event.target.closest('.canvas'), id: li && li.dataset.id, mouse };
    // بالإصبع: ضغطة مطوّلة ترفع المربع، والسحب العادي يحرّك اللوحة.
    clearTimeout(pressTimer);
    if (li && !mouse) pressTimer = setTimeout(() => { if (pointers.size === 1 && !moved && pickUp()) navigator.vibrate?.(15); }, HOLD);
  }
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (pointers.size === 2) hold();
});
root.addEventListener('pointermove', (event) => {
  if (!pointers.has(event.pointerId) || !part('tree')) return;
  if (event.pointerType === 'mouse' && !event.buttons) return release(event);
  const before = grip();
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  const now = grip();
  if (lift) return drag(now.x, now.y);
  if (!moved) {
    if (!start.canvas || Math.hypot(now.x - start.x, now.y - start.y) < (start.id && !start.mouse ? WOBBLE : 7)) return;
    if (start.mouse && start.id && pickUp()) return drag(now.x, now.y);
    hold();
  }
  pan(now.x - before.x, now.y - before.y);
  if (now.spread) zoomTo(scale * now.spread / before.spread, now.x, now.y);
});
function release(event) {
  if (!pointers.delete(event.pointerId)) return;
  clearTimeout(pressTimer);
  if (lift) drop(event.type !== 'pointercancel');
  if (!pointers.size) root.classList.remove('moving');
}
for (const name of ['pointerup', 'pointercancel']) addEventListener(name, release);

// المتصفح له سحب خاص بالروابط، وقائمة عند الضغطة المطوّلة. نوقفهما على اللوحة.
root.addEventListener('dragstart', (event) => event.preventDefault());
root.addEventListener('contextmenu', (event) => { if (start && !start.mouse && event.target.closest('.canvas')) event.preventDefault(); });

// عجلة الفأرة تحرّك اللوحة، ومع Ctrl تكبّر. والتكبير بلوحة اللمس يصل كأنه Ctrl.
root.addEventListener('wheel', (event) => {
  if (!part('tree')) return;
  event.preventDefault();
  if (lift) return;
  halt();
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? innerHeight : 1;
  const [dx, dy] = [event.deltaX * unit, event.deltaY * unit];
  if (event.ctrlKey || event.metaKey) zoomTo(scale * Math.exp(-clamp(dy, -60, 60) * 0.006), event.clientX, event.clientY);
  else if (event.shiftKey && !dx) pan(-dy, 0);
  else pan(-dx, -dy);
}, { passive: false });
// سفاري في الآيفون يحاول تكبير الصفحة نفسها.
root.addEventListener('gesturestart', (event) => event.preventDefault());

// بعد السحب لا نضغط الزر الذي تحت الإصبع. والشجرة صغيرة، اللمسة تكبّر مكانها بدل أن تضغط زرًا بالغلط.
root.addEventListener('click', (event) => {
  if (!event.detail) return;
  const area = event.target.closest('.canvas') && part('tree')?.getBoundingClientRect();
  const tiny = scale < 0.6 && area && event.clientX >= area.left && event.clientX <= area.right && event.clientY >= area.top && event.clientY <= area.bottom && matchMedia('(pointer: coarse)').matches;
  if (!moved && !tiny) return;
  event.preventDefault();
  event.stopPropagation();
  if (!moved) zoomTo(1, event.clientX, event.clientY, true);
  moved = false;
}, true);

// التنقل بلوحة المفاتيح يحرّك اللوحة إلى الزر المختار.
root.addEventListener('focusin', (event) => {
  if (!event.target.closest('.tree') || !event.target.matches(':focus-visible')) return;
  const box = event.target.getBoundingClientRect();
  const area = free();
  const dx = box.left < 8 ? 8 - box.left : Math.min(0, innerWidth - 8 - box.right);
  const dy = box.top < area.top ? area.top - box.top : Math.min(0, area.top + area.height - box.bottom);
  if (dx || dy) pan(dx, dy);
});

addEventListener('resize', measure);
document.fonts.addEventListener('loadingdone', measure);

// التنبيهات زر صغير فوق اللوحة، وتفاصيلها تفتح عند الضغط.
function alertsButton(projects) {
  const { late, soon, later } = alerts(projects, [...tree.nodes.values()]);
  if (!late.length && !soon.length && !later.length) return null;
  const badge = (cls, text, list) => list.length > 0 && h('span', { class: cls }, `${text}: ${list.length}`);
  return h('button', { class: 'alerts-button', 'data-key': 'alerts', onclick: () => openSheet('تنبيهات', renderAlerts(everyProject())) },
    badge('late', 'متأخرة', late), badge('soon', 'موعدها قريب', soon),
    !late.length && !soon.length && badge('', 'مواعيد', later)); // حتى يبقى طريق للمواعيد البعيدة
}

// سطر هدف له موعد، في التنبيهات وفي التقويم. الضغط عليه يفتحه.
function goalRow({ goal, days }) {
  const project = state.projects.find((p) => p.id === goal.projectId);
  return h('li', {},
    h('button', { class: 'alert-row', 'data-key': `alert-${goal.id}`, onclick: () => openGoal(goal) },
      h('span', {}, h('bdi', {}, goal.title), h('small', {}, whereText(project), days > SOON_DAYS && `، ${dateText(goal.dueDate, { year: 'numeric' })}`)),
      h('b', {}, dueText(days))));
}

// في التنبيهات تحت كل هدف: «تم» ينهيه ويرميه في السجل، والأرقام تمدد موعده، والزبالة ترميه كما هو. وبعدها يبقى السطر مكانه ومعه تراجع.
function alertRow(item) {
  const { goal } = item;
  const li = goalRow(item);
  li.dataset.goal = goal.id;
  const settle = (text, undo) => {
    const before = [...li.childNodes];
    const back = h('button', { type: 'button', class: 'btn small', 'aria-label': `تراجع: ${goal.title}`, 'data-key': `undo-${goal.id}`, onclick: () => {
      undo();
      li.replaceChildren(...before);
      before[0].focus({ preventScroll: true });
    } }, 'تراجع');
    li.replaceChildren(h('div', { class: 'settled' }, h('span', {}, h('bdi', {}, goal.title), h('small', {}, text)), back));
    back.focus({ preventScroll: true });
  };
  // ما تحت الهدف يُرمى معه، فنخفي سطوره من التنبيهات حتى التراجع.
  const toss = (finish) => {
    const { ids, undo } = throwAway(goal, finish);
    const rows = [...sheet.querySelectorAll('[data-goal]')].filter((row) => row !== li && !row.hidden && ids.includes(row.dataset.goal));
    rows.forEach((row) => { row.hidden = true; });
    settle(`${finish ? 'تم' : 'رُمي'}${ids.length > 1 ? ` هو وما تحته، وعددها ${ids.length}` : ''}، وتلقاه في السجل 30 يومًا`, () => {
      undo();
      rows.forEach((row) => { row.hidden = false; });
    });
  };
  const longer = (n) => h('button', { type: 'button', class: 'btn small', dir: 'ltr', 'aria-label': `زيادة ${['يوم', 'يومين', '3 أيام'][n - 1]}: ${goal.title}`, 'data-key': `more${n}-${goal.id}`, onclick: () => {
    const dueDate = extended(goal.dueDate, n);
    store.updateGoal(goal.id, { dueDate });
    settle(`صار موعده ${dateText(dueDate, { weekday: 'long' })}`, () => store.updateGoal(goal.id, { dueDate: goal.dueDate }));
  } }, `+${n}`);
  li.append(h('div', { class: 'quick' },
    h('button', { type: 'button', class: 'btn small', 'aria-label': `تم: ${goal.title}`, 'data-key': `did-${goal.id}`,
      onclick: () => toss(true) }, '✓ تم'),
    h('small', {}, 'زيادة أيام'), longer(1), longer(2), longer(3),
    h('button', { type: 'button', class: 'btn small', title: 'رمي في الزبالة', 'aria-label': `رمي في الزبالة: ${goal.title}`, 'data-key': `toss-${goal.id}`, onclick: () => toss(false) }, bin())));
  return li;
}

function renderAlerts(projects) {
  const { late, soon, later, empty } = alerts(projects, [...tree.nodes.values()]);
  if (!late.length && !soon.length && !later.length && !empty.length) return null;
  const group = (cls, title, rows) => rows.length > 0 && h('div', { class: `alert ${cls}` }, h('h2', {}, title), h('ul', {}, rows));
  // المواعيد الأبعد مخفية تحت القريبة، وتظهر بالضغط.
  const far = group('far', 'مواعيد أبعد', later.map(goalRow));
  const farName = (open) => (open ? 'إخفاء المواعيد الأبعد' : `إظهار المواعيد الأبعد: ${later.length}`);
  if (far) far.hidden = true;
  const more = far && h('button', { type: 'button', class: 'btn small', 'aria-expanded': 'false', 'data-key': 'far', onclick: () => {
    far.hidden = !far.hidden;
    more.setAttribute('aria-expanded', String(!far.hidden));
    more.textContent = farName(!far.hidden);
  } }, farName(false));
  return h('section', { class: 'alerts', 'aria-label': 'تنبيهات' },
    group('late', 'أهداف متأخرة', late.map(alertRow)),
    group('soon', 'موعدها قريب', soon.map(alertRow)),
    more, far,
    group('none', 'بدون أهداف', empty.map((p) => h('li', {},
      h('button', { class: 'chip', 'aria-label': `إضافة هدف في ${p.name}`, 'data-key': `alert-${p.id}`, onclick: () => openGoal({ projectId: p.id }) },
        '＋ ', whereText(p))))));
}

/* ---------- التقويم ---------- */

const WEEK = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

function calendarButton() {
  return h('button', { class: 'corner', title: 'التقويم', 'aria-label': 'التقويم', 'data-key': 'calendar', onclick: openCalendar }, icon(DATES));
}

// جدول الشهر: على كل يوم فيه موعد نقاط بألوان مشاريعه، وتحته أهداف الشهر أو اليوم المختار.
function openCalendar() {
  const { late, soon, later } = alerts(state.projects, [...tree.nodes.values()]);
  const byDay = new Map();
  for (const item of [...late, ...soon, ...later]) byDay.set(item.goal.dueDate, [...(byDay.get(item.goal.dueDate) ?? []), item]);
  const today = todayKey();
  const now = new Date();
  let [year, month] = [now.getFullYear(), now.getMonth()];
  let chosen = null;
  const title = h('h3', { 'aria-live': 'polite' });
  const body = h('div');

  const cell = (key) => {
    if (!key) return h('td');
    const items = byDay.get(key) ?? [];
    const day = String(Number(key.slice(8)));
    const cls = `day${key === today ? ' today' : ''}${items.length ? ' has' : ''}${items.length && key < today ? ' past' : ''}`;
    if (!items.length) return h('td', {}, h('span', { class: cls }, day));
    return h('td', {}, h('button', { type: 'button', class: cls, 'data-day': key, 'aria-pressed': String(key === chosen), 'aria-label': `${dateText(key)}، المواعيد: ${items.length}`,
      onclick: () => { chosen = chosen === key ? null : key; draw(); body.querySelector(`[data-day="${key}"]`).focus({ preventScroll: true }); } }, day,
      h('span', { class: 'dots' }, items.slice(0, 3).map(({ goal }) => h('i', { style: { '--c': state.projects.find((p) => p.id === goal.projectId).color } })))));
  };
  const draw = () => {
    title.textContent = new Date(year, month, 1).toLocaleDateString('ar-u-ca-gregory-nu-latn', { month: 'long', year: 'numeric' });
    const weeks = monthWeeks(year, month);
    const items = chosen ? byDay.get(chosen) : weeks.flat().flatMap((key) => byDay.get(key) ?? []);
    body.replaceChildren(
      h('table', { class: 'month' },
        h('thead', {}, h('tr', {}, WEEK.map((name) => h('th', { scope: 'col' }, name)))),
        h('tbody', {}, weeks.map((week) => h('tr', {}, week.map(cell))))),
      h('div', { class: 'alert far' },
        h('h2', {}, chosen ? `مواعيد ${dateText(chosen, { weekday: 'long' })}` : 'مواعيد هذا الشهر'),
        items.length ? h('ul', {}, items.map(goalRow)) : h('p', { class: 'note' }, 'لا توجد مواعيد في هذا الشهر.')));
  };
  const go = (step) => {
    const to = step ? new Date(year, month + step, 1) : new Date();
    [year, month, chosen] = [to.getFullYear(), to.getMonth(), null];
    draw();
  };
  draw();
  openSheet('التقويم',
    h('div', { class: 'month-head' },
      h('button', { type: 'button', class: 'icon', 'aria-label': 'الشهر السابق', 'data-key': 'month-back', onclick: () => go(-1) }, '→'), title,
      h('button', { type: 'button', class: 'icon', 'aria-label': 'الشهر التالي', 'data-key': 'month-next', onclick: () => go(1) }, '←'),
      h('button', { type: 'button', class: 'btn small', 'data-key': 'month-now', onclick: () => go(0) }, 'اليوم')),
    body);
}

/* ---------- جدول الأولويات ---------- */

function matrixButton() {
  return h('button', { class: 'corner four', title: 'جدول الأولويات', 'aria-label': 'جدول الأولويات', 'data-key': 'matrix', onclick: openMatrix },
    h('span', { class: 'squares', 'aria-hidden': 'true' }, PRIORITIES.map((p) => h('i', { class: `q${p.id}` }))));
}

// أربع خانات بألوان الأولوية. على الجوال تظهر خانة واحدة، والمربعات الأربعة فوقها تختارها.
function openMatrix() {
  const read = () => matrix(state.projects, [...tree.nodes.values()]);
  let chosen = (read().find((q) => q.goals.length) ?? PRIORITIES[0]).id;
  const body = h('div', { class: 'matrix' });
  const row = (goal) => {
    const days = goal.dueDate && daysUntil(goal.dueDate);
    return h('li', {},
      h('button', { type: 'button', class: 'alert-row', title: 'اذهب إلى مكانه', 'data-key': `go-${goal.id}`, onclick: () => reveal(goal) },
        h('span', {}, h('bdi', {}, goal.title), h('small', {}, whereText(state.projects.find((p) => p.id === goal.projectId)))),
        goal.dueDate && h('b', { class: days < 0 ? 'overdue' : '' }, dueText(days))),
      h('div', { class: 'moves', role: 'group', 'aria-label': `أولوية ${goal.title}` }, PRIORITIES.map((p) =>
        h('button', { type: 'button', class: `q${p.id}`, title: p.name, 'aria-label': p.name, 'aria-pressed': String(p.id === goal.priority), 'data-key': `q${p.id}-${goal.id}`, onclick: () => {
          if (p.id === goal.priority) return;
          store.updateGoal(goal.id, { priority: p.id });
          draw(`q${p.id}-${goal.id}`);
        } }))));
  };
  const draw = (focusKey) => {
    const scrolled = [...body.querySelectorAll('.quad ul')].map((ul) => ul.scrollTop);
    const quads = read();
    const pick = (q) => h('button', { type: 'button', class: `q${q.id}`, 'aria-pressed': String(q.id === chosen), 'data-key': `pick-${q.id}`, onclick: () => { chosen = q.id; draw(`pick-${q.id}`); } },
      q.name, h('b', {}, String(q.goals.length)));
    body.replaceChildren(
      h('div', { class: 'picks', role: 'group', 'aria-label': 'الأولوية' }, quads.map(pick)),
      h('div', { class: 'quads' }, quads.map((q) => h('section', { class: `quad${q.id === chosen ? ' on' : ''}`, 'aria-label': q.name },
        h('h3', { class: `q${q.id}` }, q.name, h('b', {}, String(q.goals.length))),
        h('ul', {}, q.goals.length ? q.goals.map(row) : h('li', { class: 'note' }, 'لا توجد أهداف هنا.'))))));
    body.querySelectorAll('.quad ul').forEach((ul, i) => { ul.scrollTop = scrolled[i] ?? 0; });
    if (!focusKey) return;
    const target = body.querySelector(`[data-key="${CSS.escape(focusKey)}"]`);
    // على الجوال قد ينتقل الهدف إلى خانة مخفية.
    (target?.offsetParent ? target : body.querySelector(`[data-key="pick-${chosen}"]`)).focus({ preventScroll: true });
  };
  draw();
  openSheet('جدول الأولويات', body);
  sheet.classList.add('big');
}

// يفتح كل ما فوق الهدف، ثم يضعه في وسط الشاشة ويحيطه بخط لحظات.
function reveal({ id }) {
  sheet.close();
  const goal = tree.nodes.get(id);
  if (!goal) return;
  const project = state.projects.find((p) => p.id === goal.projectId);
  if (treeOfProject(project) !== nowTree().id) setTree(treeOfProject(project));
  showBoard();
  const above = new Set([project.id, `b-${branchOf(project)}`]);
  for (let up = tree.nodes.get(goal.parentId); up && !above.has(up.id); up = tree.nodes.get(up.parentId)) above.add(up.id);
  above.forEach((key) => closed.delete(key));
  saveClosed();
  render();
  root.getAnimations({ subtree: true }).forEach((a) => a.finish());
  const button = root.querySelector(`[data-key="g-${CSS.escape(id)}"]`);
  const card = button.closest('.goal');
  button.focus({ preventScroll: true });
  if (asList) card.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' });
  else {
    const r = card.getBoundingClientRect();
    const [x, y] = [(r.left + r.width / 2 - shown.x) / shown.scale, (r.top + r.height / 2 - shown.y) / shown.scale];
    const area = free();
    scale = Math.max(scale, 1);
    at = { x: innerWidth / 2 - x * scale, y: area.top + area.height / 2 - y * scale };
    view = 'free';
    place(true);
  }
  card.classList.add('found');
  setTimeout(() => card.classList.remove('found'), 2600);
}

function toggleBranch(key) {
  if (closed.has(key)) closed.delete(key); else closed.add(key);
  saveClosed();
  render();
}

function saveClosed() {
  try { localStorage.setItem('goals.closed', JSON.stringify([...closed])); } catch { /* التخزين غير متاح */ }
}

function renderBranch(branch, projects) {
  const key = `b-${branch.id}`;
  const open = !closed.has(key);
  return h('li', { class: 'twig limb movable', 'data-in': 'branches', 'data-id': branch.id }, h('div', { class: 'inner' },
    h('div', { class: 'node mine' },
      h('button', { class: 'branch', 'aria-expanded': String(open), 'data-key': key, onclick: () => toggleBranch(key) },
        h('span', { class: 'name' }, h('bdi', {}, branch.name)),
        (projects.length > 0 || !open) && h('span', { class: 'percent' }, eye(open), open ? '' : `مخفي، بداخله ${projects.length}`)),
      h('button', { class: 'icon', 'aria-label': `إضافة ${kindOf(branch.id)} في ${branch.name}`, 'data-key': `ba-${branch.id}`, onclick: () => openProject(null, branch.id) }, '＋'),
      h('button', { class: 'icon', 'aria-label': `تعديل فرع ${branch.name}`, 'data-key': `be-${branch.id}`, onclick: () => openBranch(branch) }, pen())),
    open && (projects.length
      ? h('ul', { class: 'row projects' }, projects.map(renderProject))
      : h('p', { class: 'empty' }, `اضغط ＋ لإضافة أول ${kindOf(branch.id)}.`))));
}

function renderProject(project) {
  const goals = tree.roots.filter((g) => g.projectId === project.id);
  const { done, total, percent } = progress(goals);
  const open = !closed.has(project.id);
  return h('li', { class: 'twig project movable', 'data-in': 'projects', 'data-id': project.id, style: { '--c': project.color } }, h('div', { class: 'inner' },
    h('div', { class: 'node project-node' },
      h('button', { class: 'branch', 'aria-expanded': String(open), 'data-key': `p-${project.id}`, onclick: () => toggleBranch(project.id) },
        h('span', { class: 'name' }, h('bdi', {}, project.name)),
        h('span', { class: 'percent' }, (percent !== null || !open) && eye(open), percent === null ? 'لا توجد أهداف' : `${percent}%، ${done} من ${total}`)),
      h('button', { class: 'icon', 'aria-label': `تعديل ${project.name}`, 'data-key': `pe-${project.id}`, onclick: () => openProject(project) }, pen()),
      percent !== null && h('div', { class: 'meter', 'aria-hidden': 'true' }, h('i', { style: { width: `${percent}%` } }))),
    open && h('ul', { class: 'goals' },
      goals.map((goal) => renderGoal(goal, project)),
      h('li', { class: 'item' }, h('button', { class: 'btn small', 'aria-label': `إضافة هدف في ${project.name}`, 'data-key': `pa-${project.id}`,
        onclick: () => openGoal({ projectId: project.id }) }, '＋ هدف')))));
}

// المربع مختصر: الاسم والأولوية والموعد. التأثير والتصنيف داخل ✎.
function renderGoal(goal, project) {
  const priority = PRIORITIES.find((p) => p.id === goal.priority);
  const days = goal.dueDate ? daysUntil(goal.dueDate) : null;
  const shown = goal.dueDate && !goal.hideDate; // قد يخفي المستخدم الموعد من المربع، ويبقى محفوظًا وفي التنبيهات
  const date = shown && dateText(goal.dueDate);
  const parent = goal.children.length > 0;
  const open = !closed.has(goal.id);
  // الهدف الذي تحته أهداف: الضغط عليه يطويه، وحالته تأتي مما تحته.
  const action = parent
    ? { 'aria-expanded': String(open), onclick: () => toggleBranch(goal.id) }
    : { 'aria-pressed': String(goal.done), onclick: () => store.toggleGoal(goal) };
  return h('li', { class: 'item movable', 'data-in': 'goals', 'data-id': goal.id }, h('div', { class: 'inner' },
    h('div', { class: `goal${goal.done ? ' done' : ''}${parent ? ' parent' : ''}` },
      h('button', { class: 'goal-main', 'data-key': `g-${goal.id}`, ...action },
        h('span', { class: 'check', 'aria-hidden': 'true' }, goal.done ? '✓' : ''),
        h('span', { class: 'goal-text' },
          h('span', { class: 'goal-name' },
            h('span', { class: 'dot', role: 'img', title: priority.name, 'aria-label': priority.name }, priority.icon),
            h('bdi', { class: 'title' }, goal.title)),
          shown && h('span', { class: !goal.done && days < 0 ? 'meta overdue' : 'meta' }, goal.done || days >= 0 ? date : `${date}، ${dueText(days)}`,
            !goal.done && days >= 0 && timer(goal.dueDate, days)),
          !goal.done && !parent && (isLater(goal) || idleDays(goal) >= IDLE_DAYS) && h('span', { class: 'meta idle' }, isLater(goal) ? `مؤجل إلى ${dateText(goal.later)}` : `ما انلمس ${agoText(idleDays(goal))}`))),
      h('div', { class: 'goal-tools' },
        parent && h('button', { class: 'count', title: open ? 'إخفاء ما تحته' : 'إظهار ما تحته', 'data-key': `gv-${goal.id}`, 'aria-expanded': String(open), onclick: () => toggleBranch(goal.id) },
          eye(open), `${goal.leaves.done} من ${goal.leaves.total}`),
        !goal.done && days !== null && days >= 0 && h('a', { class: 'icon', target: '_blank', rel: 'noopener noreferrer', title: 'ذكّرني في تقويم جوجل',
          'aria-label': `تذكير في تقويم جوجل: ${goal.title}`, 'data-key': `gc-${goal.id}`, href: calendarUrl(goal, project.name) }, '🔔'),
        goal.done && h('button', { class: 'icon', title: 'رمي في الزبالة', 'aria-label': `رمي الهدف المنجز في الزبالة: ${goal.title}`, 'data-key': `gt-${goal.id}`, onclick: () => trash(goal) }, bin()),
        h('button', { class: 'icon', 'aria-label': `تعديل هدف ${goal.title}`, 'data-key': `ge-${goal.id}`, onclick: () => openGoal(goal) }, pen()),
        h('button', { class: 'icon', title: 'هدف فرعي', 'aria-label': `إضافة هدف فرعي تحت ${goal.title}`, 'data-key': `ga-${goal.id}`,
          onclick: () => openGoal({ projectId: goal.projectId, parentId: goal.id }) }, '＋'))),
    parent && open && h('ul', { class: 'goals' }, goal.children.map((child) => renderGoal(child, project)))));
}

// يرمي الهدف المنجز وما تحته بضغطة واحدة، ومعه تراجع.
function trash(goal) {
  const { ids, undo } = throwAway(goal);
  toast(ids.length > 1 ? `رُمي الهدف وما تحته، وعددها ${ids.length}. تلقاها في السجل.` : 'رُمي الهدف. تلقاه في السجل 30 يومًا.', 'تراجع', undo);
}

function throwAway(goal, finish = false) {
  const node = tree.nodes.get(goal.id);
  const parent = tree.nodes.get(goal.parentId);
  // رمي هدف غير منجز لا يجعل ما فوقه منجزًا.
  const last = (node.done || finish) && parent?.children.length === 1 && parent.children[0] === node;
  const ids = [goal.id, ...descendants(node).map((g) => g.id)];
  const touched = new Set(last ? [...ids, parent.id] : ids);
  const before = state.goals.filter((g) => touched.has(g.id)).map((g) => ({ ...g }));
  store.trashGoals(ids, state.projects.find((p) => p.id === goal.projectId).name, last ? parent.id : null, finish);
  return { ids, undo: () => store.putBackGoals(before) };
}

function openLog() {
  const { groups } = readLog(state.log);
  const names = new Map(state.projects.map((p) => [p.id, p.name]));
  const row = ({ goal, goals, left }) => h('li', { class: 'log-row' },
    h('div', {}, h('bdi', {}, goal.title), goals.length > 1 && ` (ومعه ${goals.length - 1} تحته)`,
      h('small', {}, h('bdi', {}, names.get(goal.projectId) ?? goal.projectName), names.has(goal.projectId) ? '' : ' (محذوف)',
        `، رُمي ${dateText(todayKey(new Date(goal.trashedAt)))}، يُحذف ${dueText(left)}`)),
    // بدون مشروعه لا مكان له في اللوحة.
    names.has(goal.projectId) && h('button', { type: 'button', class: 'btn small', 'aria-label': `إرجاع ${goal.title}`, 'data-key': `back-${goal.id}`, onclick: () => {
      store.putBackGoals(goals);
      openLog();
      toast('رجع الهدف إلى اللوحة.');
    } }, 'إرجاع'));
  openSheet('السجل',
    h('p', { class: 'note' }, 'الأهداف التي رميتها تبقى هنا 30 يومًا، ثم تُحذف نهائيًا.'),
    groups.length ? h('ul', { class: 'log' }, groups.map(row)) : h('p', { class: 'empty' }, 'السجل فارغ.'));
}

// يحذف من السجل ما مرّ عليه 30 يومًا، مرة واحدة لكل هدف.
const purged = new Set();
function purgeLog() {
  if (!state.ready || state.denied) return;
  const ids = readLog(state.log).expired.filter((id) => !purged.has(id));
  if (!ids.length) return;
  ids.forEach((id) => purged.add(id));
  store.deleteGoals(ids);
}

/* ---------- العدّاد التنازلي ---------- */

function timer(dueDate, days) {
  const end = dueEnd(dueDate);
  const left = countdown(end) ?? [0, 0, 0, 0];
  return h('span', { class: `timer${days <= SOON_DAYS ? ' near' : ''}`, role: 'timer', 'data-end': String(end), 'data-days': String(left[0]) },
    'باقي ', h('b', {}, leftText(left)));
}

// كل ثانية نغيّر الأرقام فقط، بدون إعادة رسم الشجرة. وإذا نقص يوم أو انتهى الوقت نعيد الرسم.
function tick() {
  setTimeout(tick, 1010 - (Date.now() % 1000));
  tickSolo();
  if (document.hidden) return;
  let over = false;
  for (const box of root.querySelectorAll('.timer')) {
    const left = countdown(Number(box.dataset.end));
    if (!left || String(left[0]) !== box.dataset.days) { over = true; continue; }
    const text = leftText(left);
    if (box.lastChild.textContent !== text) box.lastChild.textContent = text;
  }
  if (over || (part('home') && part('home').dataset.day !== todayKey())) render();
}

/* ---------- النماذج ---------- */

function openSheet(title, ...content) {
  sheet.classList.remove('big', 'solo');
  sheet.replaceChildren(
    h('div', { class: 'sheet-head' }, h('h2', {}, title),
      h('button', { type: 'button', class: 'close', title: 'إغلاق', 'aria-label': 'إغلاق', onclick: () => sheet.close() }, '✕')),
    ...content);
  sheet.setAttribute('closedby', hasForm() ? 'none' : 'closerequest');
  if (!sheet.open) sheet.showModal();
}

function choices(legend, name, options, selected, cls = '') {
  return h('fieldset', { class: `choices ${cls}` }, h('legend', {}, legend),
    options.map((o) => h('label', { style: o.color ? { '--c': o.color } : {} },
      h('input', { type: 'radio', name, value: String(o.id), checked: String(o.id) === String(selected), required: true, 'aria-label': o.label }),
      h('span', {}, o.color && !o.name ? '' : h('bdi', {}, o.name), o.hint && h('small', {}, o.hint)))));
}

// اختيار المكان: زر عليه المكان الحالي، يفتح تحته كل الأماكن بترتيب اللوحة وألوانها.
function places(projects, banned, start) {
  const spot = (project, id, name, depth) => h('label', { class: `spot d${Math.min(depth, 2)}`, style: { '--c': project.color, '--in': Math.min(depth, 5) } },
    h('input', { type: 'radio', name: 'place', value: `${project.id}/${id}`, checked: `${project.id}/${id}` === start, required: true }),
    h('bdi', {}, name));
  const under = (project, goals, depth) => goals.filter((g) => !banned.has(g.id)).flatMap((g) => [spot(project, g.id, g.title, depth), ...under(project, g.children, depth + 1)]);
  // الشجرة المفتوحة أولًا، وبعدها الباقي.
  const trees = [nowTree(), ...allTrees().filter((t) => t.id !== nowTree().id)];
  const groups = trees.flatMap((t) => allBranches(t.id).map((b) => [b, projects.filter((p) => branchOf(p) === b.id), t])).filter(([, list]) => list.length);
  const list = h('div', { class: 'spots', id: 'spots', hidden: true }, groups.map(([branch, own, t]) => [
    groups.length > 1 && h('p', { class: 'note' }, h('bdi', {}, branch.name), trees.length > 1 && [' · ', h('bdi', {}, t.name)]),
    ...own.flatMap((p) => [spot(p, '', p.name, 0), ...under(p, tree.roots.filter((g) => g.projectId === p.id), 1)])]).flat());
  const now = h('button', { type: 'button', 'aria-expanded': 'false', 'aria-controls': 'spots', 'data-key': 'place', onclick: () => show(list.hidden) });
  const checked = () => list.querySelector('input:checked');

  const draw = () => {
    const [projectId, id] = checked().value.split('/');
    const project = projects.find((p) => p.id === projectId);
    const name = checked().parentElement.querySelector('bdi').textContent;
    now.className = `spot ${id ? 'd1' : 'd0'}`;
    now.style.setProperty('--c', project.color);
    now.replaceChildren(h('bdi', {}, name), id ? h('small', {}, 'في ', h('bdi', {}, project.name)) : '');
    now.setAttribute('aria-label', `المكان: ${name}${id ? `، في ${project.name}` : ''}`);
  };
  const show = (open) => {
    list.hidden = !open;
    now.setAttribute('aria-expanded', String(open));
    if (!open) return;
    list.scrollTop = checked().parentElement.offsetTop - list.clientHeight / 2;
    list.scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' });
  };
  const close = () => { show(false); now.focus({ preventScroll: true }); };
  list.addEventListener('change', draw);
  list.addEventListener('click', (event) => { if (event.detail && event.target.matches('input')) close(); }); // بالإصبع أو الفأرة. والأسهم تبقيها مفتوحة
  list.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); close(); } });
  draw();
  return { box: h('fieldset', { class: 'places' }, h('legend', {}, 'المكان'), now, list), value: () => checked().value };
}

function openGoal(goal, saved = () => {}) {
  const editing = Boolean(goal.id);
  const node = editing ? tree.nodes.get(goal.id) : null;
  const below = node ? descendants(node) : [];
  const banned = new Set([goal.id, ...below.map((g) => g.id)]);
  const projects = [...allProjects(), ...everyProject().filter((p) => treeOfProject(p) !== nowTree().id)];
  const title = h('textarea', { name: 'title', rows: 2, maxlength: 300, required: true, placeholder: 'مثال: كتابة وصف الصفحة الرئيسية', value: goal.title || '' });

  // المكان: المشروع مباشرة، أو تحت أي هدف فيه، ما عدا الهدف نفسه وما تحته.
  const known = projects.some((p) => p.id === goal.projectId) ? goal.projectId : projects[0].id;
  const start = goal.parentId && !banned.has(goal.parentId) && tree.nodes.get(goal.parentId)?.projectId === known ? `${known}/${goal.parentId}` : `${known}/`;
  const place = places(projects, banned, start);

  // الهدف الفرعي يأخذ تصنيف الهدف الذي فوقه.
  const sectionBox = h('div');
  const drawSections = (selected) => {
    const [projectId, parentId] = place.value().split('/');
    const { sections } = projects.find((p) => p.id === projectId);
    const ids = sections.map((s) => s.id);
    const inherited = parentId && tree.nodes.get(parentId).section;
    const value = inherited || (ids.includes(selected) ? selected : ids[0]);
    sectionBox.replaceChildren(parentId || sections.length === 1
      ? h('input', { type: 'hidden', name: 'section', value })
      : choices('التصنيف', 'section', sections, value));
  };
  drawSections(goal.section);
  place.box.addEventListener('change', () => drawSections());

  // الخطوة التي كتبها آخر جلسة، ويقدر يغيّرها هنا.
  const stop = node && !below.length && h('textarea', { name: 'stop', rows: 2, maxlength: 300, placeholder: 'تُكتب بعد كل جلسة', value: goal.stop || '' });

  // الموعد: بدون، أو تاريخ، أو عدد أيام يُحسب منه التاريخ.
  const date = h('input', { type: 'date', name: 'dueDate', required: true, value: goal.dueDate || '' });
  const count = h('input', { name: 'days', inputmode: 'numeric', autocomplete: 'off', maxlength: 4, required: true, placeholder: 'مثال: 10' });
  const ends = h('p', { class: 'ends', role: 'status' });
  const quick = choices('ينتهي بعد', 'quick', [{ id: 1, name: 'يوم' }, { id: 2, name: 'يومين' }, { id: 3, name: '3 أيام' }, { id: 4, name: '4 أيام' }, { id: 'other', name: 'عدد آخر' }]);
  const picked = () => quick.querySelector('input:checked')?.value;
  const dateField = h('label', { class: 'field' }, 'التاريخ', date);
  const countField = h('label', { class: 'field' }, 'اكتب عدد الأيام', count);
  const hide = h('label', { class: 'tick' }, h('input', { type: 'checkbox', name: 'hideDate', checked: goal.hideDate === true }), 'إخفاء الموعد والعدّاد من اللوحة');
  const when = choices('الموعد', 'when', [{ id: 'none', name: 'بدون موعد' }, { id: 'date', name: 'تاريخ' }, { id: 'days', name: 'عدد أيام' }], goal.dueDate ? 'date' : 'none');
  const mode = () => when.querySelector('input:checked').value;
  const readCount = () => {
    const other = picked() === 'other';
    const text = (other ? count.value : picked() ?? '').trim().replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
    const n = /^\d+$/.test(text) ? Number(text) : 0;
    const good = n >= 1 && n <= 3650;
    count.setCustomValidity(good || !text || !other ? '' : 'اكتب عدد الأيام بالأرقام، من 1 إلى 3650.');
    ends.textContent = good ? `ينتهي ${dateText(dayAfter(n), { weekday: 'long', year: 'numeric' })}` : '';
    return good ? dayAfter(n) : null;
  };
  const drawWhen = () => {
    const days = mode() === 'days';
    dateField.hidden = date.disabled = mode() !== 'date';
    quick.hidden = quick.disabled = ends.hidden = !days;
    countField.hidden = count.disabled = !days || picked() !== 'other';
    hide.hidden = mode() === 'none';
  };
  count.addEventListener('input', readCount);
  quick.addEventListener('change', () => {
    readCount();
    drawWhen();
    if (picked() === 'other') count.focus();
  });
  when.addEventListener('change', () => {
    if (mode() === 'date') date.value = readCount() || date.value;
    drawWhen();
  });
  drawWhen();

  const form = h('form', { onsubmit: (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const dueDate = { none: null, date: date.value, days: readCount() }[mode()] || null;
    const text = data.get('title').trim();
    if (!text) { title.value = ''; title.reportValidity(); return; }
    const [projectId, parentId] = data.get('place').split('/');
    store.saveGoal({
      ...(editing && { id: goal.id }),
      projectId, parentId: parentId || null, section: data.get('section'), title: text,
      priority: Number(data.get('priority')), impact: Number(data.get('impact')), dueDate, hideDate: Boolean(dueDate) && data.has('hideDate'),
      ...(stop && { stop: stop.value.trim() || null }),
      ...(editing && (projectId !== goal.projectId || (parentId || null) !== (goal.parentId || null)) && { pos: null }), // مكان جديد، فيرجع للترتيب
    }, below);
    saved();
    sheet.close();
  } },
    h('label', { class: 'field' }, 'الهدف', title),
    stop && h('label', { class: 'field' }, 'وقفت هنا، والخطوة الجاية', stop),
    place.box, sectionBox,
    choices('الأولوية', 'priority', PRIORITIES.map((p) => ({ ...p, name: `${p.icon} ${p.name}` })), goal.priority || 2, 'wide'),
    choices('التأثير', 'impact', IMPACTS, goal.impact || 2),
    when, dateField, quick, countField, ends, hide,
    h('div', { class: 'actions' },
      h('button', { class: 'btn primary' }, editing ? 'حفظ التعديل' : 'إضافة الهدف'),
      editing && h('button', { type: 'button', class: 'btn danger', onclick: async () => {
        const detail = below.length ? `${goal.title}. ستُحذف معه الأهداف التي تحته، وعددها ${below.length}. لا يمكن التراجع.` : goal.title;
        if (await ask('حذف هذا الهدف؟', detail, 'حذف الهدف')) { store.deleteGoals([goal.id, ...below.map((g) => g.id)]); sheet.close(); }
      } }, 'حذف')));
  openSheet(editing ? 'تعديل الهدف' : goal.parentId ? 'هدف فرعي جديد' : 'هدف جديد', form);
  if (!editing) title.focus();
}

function openBranch(branch) {
  const tree = branch ? treeOf(branch) : nowTree().id;
  // الفرع الأساسي يبقى في الشجرة الأولى، وكل شجرة يبقى فيها فرع واحد على الأقل.
  const free = branch && branch.id !== MAIN_BRANCH.id && allBranches(tree).length > 1;
  const name = h('input', { name: 'name', maxlength: 80, required: true, autocomplete: 'off', placeholder: 'مثال: شخصي', value: branch?.name || '' });
  const form = h('form', { onsubmit: (event) => {
    event.preventDefault();
    if (!name.value.trim()) { name.value = ''; name.reportValidity(); return; }
    const to = new FormData(form).get('tree') ?? tree;
    store.saveBranch({ id: branch?.id, name: name.value.trim(), tree: to, ...(to !== tree && { pos: null }) });
    sheet.close();
  } },
    h('label', { class: 'field' }, 'اسم الفرع', name),
    free && allTrees().length > 1 && choices('الشجرة (اختر شجرة ثانية لنقله مع ما تحته)', 'tree', allTrees(), tree),
    h('div', { class: 'actions' },
      h('button', { class: 'btn primary' }, branch ? 'حفظ التعديل' : 'إضافة الفرع'),
      branch && branch.id !== MAIN_BRANCH.id && h('button', { type: 'button', class: 'btn danger', onclick: async () => {
        if (!free) return toast('يلزم فرع واحد على الأقل في الشجرة.');
        if (state.projects.some((p) => p.branch === branch.id)) return toast('في هذا الفرع أقسام. انقلها أو احذفها أولًا.');
        if (await ask(`حذف فرع «${branch.name}»؟`, 'الفرع فارغ، ولن يُحذف معه شيء.', 'حذف الفرع')) { store.deleteBranch(branch.id); sheet.close(); }
      } }, 'حذف')));
  openSheet(branch ? 'تعديل الفرع' : 'فرع جديد', form);
  if (!branch) name.focus();
}

function openProject(project, branchId = project ? branchOf(project) : allBranches()[0].id) {
  const branches = project && allTrees().length > 1
    ? allTrees().flatMap((t) => allBranches(t.id).map((b) => ({ ...b, hint: t.name })))
    : allBranches();
  const kind = kindOf(branchId);
  const name = h('input', { name: 'name', maxlength: 80, required: true, autocomplete: 'off', value: project?.name || '' });
  const list = h('ul', { class: 'section-edit' });
  const sections = project ? project.sections : (kind === 'مشروع' ? DEFAULT_SECTIONS : PERSONAL_SECTIONS).map((n) => ({ id: store.newId(), name: n }));
  const addRow = (section, focus) => {
    const input = h('input', { 'data-id': section.id, maxlength: 40, required: true, autocomplete: 'off', 'aria-label': 'اسم التصنيف', value: section.name });
    const row = h('li', {}, input, h('button', { type: 'button', class: 'icon', 'aria-label': 'حذف التصنيف', onclick: () => {
      if (list.children.length === 1) return toast('يلزم تصنيف واحد على الأقل.');
      if (state.goals.some((g) => g.projectId === project?.id && g.section === section.id)) return toast('في هذا التصنيف أهداف. انقلها أو احذفها أولًا.');
      row.remove();
    } }, '✕'));
    list.append(row);
    if (focus) input.focus();
  };
  sections.forEach((s) => addRow(s));

  const form = h('form', { onsubmit: (event) => {
    event.preventDefault();
    const inputs = [name, ...list.querySelectorAll('input')];
    const blank = inputs.find((i) => !i.value.trim());
    if (blank) { blank.value = ''; blank.reportValidity(); return; }
    const branch = branches.length > 1 ? new FormData(form).get('branch') : branchId;
    store.saveProject({
      ...(project && { id: project.id, pos: branch === branchOf(project) ? project.pos ?? null : null }),
      branch,
      name: name.value.trim(), color: new FormData(form).get('color'),
      sections: inputs.slice(1).map((i) => ({ id: i.dataset.id, name: i.value.trim() })),
    });
    sheet.close();
  } },
    h('label', { class: 'field' }, 'الاسم', name),
    branches.length > 1 && choices(project ? 'المكان (اختر فرعًا ثانيًا لنقله)' : 'تحت أي فرع؟', 'branch', branches, branchId),
    choices('اللون', 'color', COLORS.map((c, i) => ({ id: c, color: c, label: `لون ${i + 1}` })), project?.color || COLORS[state.projects.length % COLORS.length], 'colors'),
    h('fieldset', {}, h('legend', {}, 'تصنيفات الأهداف'), list,
      h('button', { type: 'button', class: 'btn small', onclick: () => addRow({ id: store.newId(), name: '' }, true) }, '＋ تصنيف')),
    h('div', { class: 'actions' },
      h('button', { class: 'btn primary' }, project ? 'حفظ التعديل' : 'إضافة'),
      project && h('button', { type: 'button', class: 'btn danger', onclick: async () => {
        const count = state.goals.filter((g) => g.projectId === project.id).length;
        if (await ask(`حذف «${project.name}»؟`, count ? `ستُحذف معه كل أهدافه، وعددها ${count}. لا يمكن التراجع.` : 'لا يمكن التراجع.', 'حذف الكل')) {
          store.deleteProject(project.id, state.goals);
          sheet.close();
        }
      } }, 'حذف')));
  openSheet(project ? `تعديل ${project.name}` : `${kind} جديد`, form);
  if (!project) name.focus();
}

function openMenu() {
  const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: async () => {
    const chosen = file.files[0];
    if (!chosen) return;
    try {
      const data = parseBackup(await chosen.text());
      const ok = await ask('استيراد هذه النسخة؟',
        `${data.trees.length ? `الأشجار: ${data.trees.length}، ` : ''}الفروع: ${data.branches.length}، المشاريع والأقسام: ${data.projects.length}، الأهداف: ${data.goals.length}. الموجود بنفس الرقم يُستبدل بما في الملف، والباقي لا يتغير.`, 'استيراد');
      if (ok) { store.importAll(data); sheet.close(); toast('تم الاستيراد.'); }
    } catch (error) { toast(error.message); }
    file.value = '';
  } });
  const grid = choices('شكل الخلفية', 'grid', [{ id: 'squares', name: 'مربعات' }, { id: 'dots', name: 'نقاط' }], document.documentElement.dataset.grid || 'squares');
  grid.addEventListener('change', (event) => setGrid(event.target.value));
  const version = h('p', {});
  globalThis.caches?.keys().then((keys) => { const mine = keys.find((k) => k.startsWith('goals-v')); if (mine) version.textContent = `رقم النسخة: ${mine.slice(7)}`; }).catch(() => {});
  openSheet('الإعدادات',
    h('div', { class: 'menu' },
      h('button', { class: 'btn', 'data-key': 'log', onclick: openLog }, `السجل: ${readLog(state.log).groups.length}`),
      inApp && h('a', { class: 'btn', 'data-key': 'daily', href: alertsLink() }, '🔔 التنبيه اليومي: تشغيل وإقفال'),
      grid,
      h('button', { class: 'btn', onclick: exportBackup }, 'تصدير نسخة احتياطية'),
      h('button', { class: 'btn', onclick: () => file.click() }, 'استيراد نسخة احتياطية'), file,
      version,
      h('p', {}, 'الحساب: ', h('bdi', {}, state.user.email || '')),
      h('button', { class: 'btn', onclick: async () => {
        if (state.pending && !await ask('الخروج الآن؟', 'عندك تعديلات لم تصل للخادم بعد. الأفضل تنتظر حتى يظهر «تم الحفظ».', 'خروج')) return;
        sheet.close();
        store.leave();
      } }, 'تسجيل الخروج')));
}

function exportBackup() {
  const { trees, branches, projects, goals } = state;
  const blob = new Blob([JSON.stringify({ app: 'goals', version: 2, trees, branches, projects, goals }, null, 2)], { type: 'application/json' });
  const link = h('a', { href: URL.createObjectURL(blob), download: `goals-${todayKey()}.json` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

const showNear = () => openSheet('قرب موعدها', renderAlerts(everyProject()) ?? h('p', { class: 'note' }, 'لا توجد مواعيد.'));

/* ---------- التنبيه اليومي في تطبيق الجوال ---------- */

// تطبيق الجوال يفتح الصفحة ومعها app=1. التنبيه من الجوال نفسه، ويأخذ من الصفحة تواريخ الأهداف فقط، بدون أسمائها.
const query = new URLSearchParams(location.search);
let inApp = query.has('app');
let openNear = query.get('open') === 'near';
try {
  if (inApp) sessionStorage.setItem('goals.app', '1');
  else inApp = sessionStorage.getItem('goals.app') === '1';
} catch { /* التخزين غير متاح */ }
if (query.size) history.replaceState(history.state, '', location.pathname);
let phone = null;
let told = null;

const dues = () => {
  const { late, soon, later } = alerts(state.projects, [...buildTree(state.goals).nodes.values()]);
  return [...late, ...soon, ...later].slice(0, 300).map((x) => x.goal.dueDate).join(',');
};

function tellPhone() {
  if (!phone || !state || (state.user && !state.ready)) return;
  const now = state.user ? dues() : '';
  if (now === told) return;
  told = now;
  phone.postMessage(`dues:${now}`);
}

addEventListener('message', (event) => {
  if (event.data !== 'goals-app' || !event.ports[0] || (event.source && event.origin !== location.origin)) return; // رسالة التطبيق بدون source
  phone = event.ports[0];
  told = null;
  tellPhone();
});

const alertsLink = () => `intent://alerts?dues=${dues()}#Intent;scheme=ahdafi;package=me.ahmadhafiz.goals.personal;end`;

/* ---------- التشغيل ---------- */

// نافذة الإضافة أو التعديل لا يقفلها إلا زر الإغلاق أو الحفظ، حتى لا يضيع المكتوب. وغيرها يقفل بالضغط خارجه.
const hasForm = () => Boolean(sheet.querySelector('form'));
sheet.addEventListener('click', (event) => { if (event.target === sheet && !hasForm()) sheet.close(); });
sheet.addEventListener('cancel', (event) => { if (event.target === sheet && hasForm()) event.preventDefault(); });
sheet.addEventListener('keydown', (event) => { if (event.key === 'Escape' && hasForm()) event.preventDefault(); });
addEventListener('online', render);
addEventListener('offline', render);
document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
tick();

let slowTimer;
if (store.configured) {
  store.start((next) => {
    if (next.pending && !pendingSince) {
      pendingSince = Date.now();
      slowTimer = setTimeout(render, 4100);
    } else if (!next.pending) {
      pendingSince = 0;
      clearTimeout(slowTimer);
    }
    state = next;
    render();
    tellPhone();
    if (openNear && state.user && state.ready) { openNear = false; if (!sheet.open) showNear(); }
    purgeLog();
  }, toast);
} else {
  screen('بقيت خطوة الربط', 'التطبيق جاهز، وينقصه لصق إعدادات Firebase في الملف firebase-config.js.');
}

// النسخة الجديدة تصل وحدها: نبحث عنها عند كل رجوع للتطبيق، ثم نعيد فتح الصفحة إذا لم يكن المستخدم يكتب أو يسحب.
if ('serviceWorker' in navigator) {
  const workers = navigator.serviceWorker;
  let installed = Boolean(workers.controller); // أول تثبيت لا يحتاج إعادة فتح
  const reload = () => {
    if (sheet.open || confirmBox.open || pointers.size || quick?.written()) return setTimeout(reload, 1000);
    try { sessionStorage.setItem('goals.stay', '1'); } catch { /* التخزين غير متاح */ }
    location.reload();
  };
  workers.addEventListener('controllerchange', () => { if (installed) reload(); installed = true; });
  workers.register('sw.js').then((registration) => {
    document.addEventListener('visibilitychange', () => { if (!document.hidden) registration.update().catch(() => {}); });
  }).catch(() => {});
}
