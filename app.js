import * as store from './store.js';
import {
  PRIORITIES, IMPACTS, COLORS, DEFAULT_SECTIONS, PERSONAL_SECTIONS, MAIN_BRANCH,
  todayKey, daysUntil, dueText, buildTree, descendants, progress, alerts, parseBackup, calendarUrl,
} from './logic.js';

const OWNER = 'أحمد حافظ';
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

let toastTimer;
function toast(message) {
  toastBox.textContent = message;
  toastBox.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastBox.classList.remove('show'), 4500);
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
  document.querySelector('meta[name=theme-color]').content = theme === 'light' ? '#ffffff' : '#000000';
  try { localStorage.setItem('goals.theme', theme); } catch { /* التخزين غير متاح */ }
  render();
}

const byOrder = (a, b) => a.order - b.order || a.id.localeCompare(b.id);
const allBranches = () => [state.branches.find((b) => b.id === MAIN_BRANCH.id) || MAIN_BRANCH, ...state.branches.filter((b) => b.id !== MAIN_BRANCH.id).sort(byOrder)];
const branchOf = (project) => (state.branches.some((b) => b.id === project.branch) ? project.branch : MAIN_BRANCH.id);
const allProjects = () => [...state.projects].sort(byOrder);
// نسمي ما تحت «مشاريعي» مشروعًا، وما تحت غيره قسمًا.
const kindOf = (branchId) => (branchId === MAIN_BRANCH.id ? 'مشروع' : 'قسم');

function render() {
  if (!state) return;
  if (!state.user) return showLogin();
  if (state.denied) return showDenied();
  if (!state.ready) { root.replaceChildren(h('p', { class: 'loading' }, 'جارٍ تحميل أهدافك…')); return; }

  const focusKey = root.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  tree = buildTree(state.goals);
  const branches = allBranches();
  const projects = allProjects();
  const [kind, label] = statusInfo();
  const oldChart = root.querySelector('.chart');
  const scroll = oldChart?.scrollLeft;

  root.replaceChildren(
    h('header', { class: 'top' },
      h('div', { class: 'zoom', role: 'group', 'aria-label': 'حجم الشجرة' },
        h('button', { class: 'icon', 'aria-label': 'تكبير الشجرة', 'data-key': 'zoom-in', onclick: () => zoomStep(1.3) }, '＋'),
        h('button', { class: 'icon', 'aria-label': 'تصغير الشجرة', 'data-key': 'zoom-out', onclick: () => zoomStep(1 / 1.3) }, '－'),
        h('button', { class: 'all', 'aria-label': 'عرض الشجرة كلها', 'data-key': 'zoom-all', onclick: showAll }, 'الكل')),
      h('span', { class: `status ${kind}`, role: 'status' }, label),
      h('button', { class: 'icon', title: isLight() ? 'الوضع الليلي' : 'الوضع النهاري', 'aria-label': isLight() ? 'التبديل إلى الوضع الليلي' : 'التبديل إلى الوضع النهاري',
        'data-key': 'theme', onclick: toggleTheme }, isLight() ? '🌙' : '☀️'),
      h('button', { class: 'icon', 'aria-label': 'النسخة الاحتياطية والحساب', 'data-key': 'menu', onclick: openMenu }, '⋯')),
    h('main', {},
      renderAlerts(projects),
      h('div', { class: 'chart' }, h('div', { class: 'sizer' }, h('div', { class: 'tree' },
        h('h1', { class: 'node owner' }, OWNER),
        h('ul', { class: 'row' }, branches.map((b) => renderBranch(b, projects.filter((p) => branchOf(p) === b.id)))))))),
    h('nav', { class: 'bar', 'aria-label': 'إضافة' },
      projects.length > 0 && h('button', { class: 'btn primary', 'data-key': 'add-goal', onclick: () => openGoal({}) }, '➕ هدف'),
      h('button', { class: projects.length ? 'btn' : 'btn primary', 'data-key': 'add-project', onclick: () => openProject() }, '➕ مشروع'),
      h('button', { class: 'btn', 'data-key': 'add-branch', onclick: () => openBranch() }, '➕ فرع')),
  );
  // نحافظ على مكان التمرير عند كل تحديث، ونبدأ من منتصف الشجرة تحت الاسم.
  measure();
  const chart = root.querySelector('.chart');
  if (oldChart) chart.scrollLeft = scroll;
  else chart.scrollLeft = -(chart.scrollWidth - chart.clientWidth) / 2;
  if (focusKey) root.querySelector(`[data-key="${CSS.escape(focusKey)}"]`)?.focus({ preventScroll: true });
}

/* ---------- حجم الشجرة ---------- */

// 'width': على عرض الشاشة. 'all': الشجرة كلها طولًا وعرضًا. رقم: حجم اختاره المستخدم.
let view = 'width';
let scale = 1;
let size = { width: 0, height: 0 };
const MAX_SCALE = 2.5;
const part = (name) => root.querySelector(`.${name}`);

const fitWidth = () => Math.min(1, part('chart').clientWidth / size.width);
function fitAll() {
  const free = innerHeight - part('top').offsetHeight - part('bar').offsetHeight;
  return Math.min(fitWidth(), free / (size.height + 16));
}

// يقيس الشجرة بحجمها الطبيعي، ثم يعرضها بالحجم المطلوب.
function measure() {
  const node = part('tree');
  if (!node) return;
  node.style.width = 'max-content';
  size.width = Math.max(node.offsetWidth, part('chart').clientWidth);
  node.style.width = `${size.width}px`;
  size.height = node.offsetHeight;
  applyScale();
}

function applyScale() {
  const least = fitAll();
  scale = view === 'width' ? fitWidth() : view === 'all' ? least : Math.min(MAX_SCALE, Math.max(least, view));
  if (typeof view === 'number') view = scale;
  part('tree').style.transform = `scale(${scale})`;
  const sizer = part('sizer');
  sizer.style.width = `${size.width * scale}px`;
  sizer.style.height = `${size.height * scale}px`;
}

// نقطة الشجرة الموجودة تحت الإصبع، لتبقى تحته بعد تغيير الحجم.
function pointAt(x, y) {
  const box = part('sizer').getBoundingClientRect();
  return { x: (box.right - x) / scale, y: (y - box.top) / scale };
}

function zoomTo(value, point, x, y) {
  view = value;
  applyScale();
  const box = part('sizer').getBoundingClientRect();
  part('chart').scrollLeft += box.right - point.x * scale - x;
  scrollBy(0, box.top + point.y * scale - y);
}

function zoomStep(factor) {
  const x = innerWidth / 2;
  const y = innerHeight / 2;
  zoomTo(scale * factor, pointAt(x, y), x, y);
}

function showAll() {
  view = 'all';
  applyScale();
  scrollBy(0, part('chart').getBoundingClientRect().top - part('top').offsetHeight);
}

let pinch = null;
const middle = ([a, b]) => [(a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2];
const spread = ([a, b]) => Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY));
// الإصبعان يعملان من أي مكان في الصفحة. إذا كانا خارج الشجرة، نثبّت أقرب نقطة منها.
root.addEventListener('touchstart', (event) => {
  pinch = null;
  if (event.touches.length !== 2 || !part('tree')) return;
  const [x, y] = middle(event.touches);
  const box = part('sizer').getBoundingClientRect();
  const near = [Math.min(box.right, Math.max(box.left, x)), Math.min(box.bottom, Math.max(box.top, y))];
  pinch = { spread: spread(event.touches), scale, point: pointAt(...near), dx: near[0] - x, dy: near[1] - y };
}, { passive: true });
root.addEventListener('touchmove', (event) => {
  if (!pinch || event.touches.length !== 2) return;
  if (event.cancelable) event.preventDefault();
  const [x, y] = middle(event.touches);
  zoomTo(pinch.scale * spread(event.touches) / pinch.spread, pinch.point, x + pinch.dx, y + pinch.dy);
}, { passive: false });
for (const name of ['touchend', 'touchcancel']) root.addEventListener(name, () => { pinch = null; });

// والشجرة صغيرة، اللمسة تكبّر مكانها بدل أن تضغط زرًا بالغلط.
root.addEventListener('click', (event) => {
  if (scale >= 0.6 || !event.detail || !event.target.closest('.tree') || !matchMedia('(pointer: coarse)').matches) return;
  event.preventDefault();
  event.stopPropagation();
  zoomTo(1, pointAt(event.clientX, event.clientY), event.clientX, event.clientY);
}, true);

addEventListener('resize', measure);
document.fonts.addEventListener('loadingdone', measure);

function renderAlerts(projects) {
  const { late, soon, empty } = alerts(projects, [...tree.nodes.values()]);
  if (!late.length && !soon.length && !empty.length) return null;
  const names = new Map(projects.map((p) => [p.id, p.name]));
  const goalRow = ({ goal, days }) => h('li', {},
    h('button', { class: 'alert-row', 'data-key': `alert-${goal.id}`, onclick: () => openGoal(goal) },
      h('span', {}, h('bdi', {}, goal.title), h('small', {}, h('bdi', {}, names.get(goal.projectId)))),
      h('b', {}, dueText(days))));
  const group = (cls, title, rows) => rows.length > 0 && h('div', { class: `alert ${cls}` }, h('h2', {}, title), h('ul', {}, rows));
  return h('section', { class: 'alerts', 'aria-label': 'تنبيهات' },
    group('late', 'أهداف متأخرة', late.map(goalRow)),
    group('soon', 'موعدها قريب', soon.map(goalRow)),
    group('none', 'بدون أهداف', empty.map((p) => h('li', {},
      h('button', { class: 'chip', 'aria-label': `إضافة هدف في ${p.name}`, 'data-key': `alert-${p.id}`, onclick: () => openGoal({ projectId: p.id }) },
        '＋ ', h('bdi', {}, p.name))))));
}

function toggleBranch(key) {
  if (closed.has(key)) closed.delete(key); else closed.add(key);
  try { localStorage.setItem('goals.closed', JSON.stringify([...closed])); } catch { /* التخزين غير متاح */ }
  render();
}

function renderBranch(branch, projects) {
  const key = `b-${branch.id}`;
  const open = !closed.has(key);
  return h('li', { class: 'twig' },
    h('div', { class: 'node mine' },
      h('button', { class: 'branch', 'aria-expanded': String(open), 'data-key': key, onclick: () => toggleBranch(key) },
        h('span', { class: 'name' }, h('bdi', {}, branch.name)),
        !open && projects.length > 0 && h('span', { class: 'percent' }, `مطوي، بداخله ${projects.length}`)),
      h('button', { class: 'icon', 'aria-label': `إضافة ${kindOf(branch.id)} في ${branch.name}`, 'data-key': `ba-${branch.id}`, onclick: () => openProject(null, branch.id) }, '＋'),
      h('button', { class: 'icon', 'aria-label': `تعديل فرع ${branch.name}`, 'data-key': `be-${branch.id}`, onclick: () => openBranch(branch) }, '✎')),
    open && (projects.length
      ? h('ul', { class: 'row projects' }, projects.map(renderProject))
      : h('p', { class: 'empty' }, `اضغط ＋ لإضافة أول ${kindOf(branch.id)}.`)));
}

function renderProject(project) {
  const goals = tree.roots.filter((g) => g.projectId === project.id);
  const { done, total, percent } = progress(goals);
  const open = !closed.has(project.id);
  return h('li', { class: 'twig project', style: { '--c': project.color } },
    h('div', { class: 'node project-node' },
      h('button', { class: 'branch', 'aria-expanded': String(open), 'data-key': `p-${project.id}`, onclick: () => toggleBranch(project.id) },
        h('span', { class: 'name' }, h('bdi', {}, project.name)),
        h('span', { class: 'percent' }, percent === null ? 'لا توجد أهداف' : `${percent}%، ${done} من ${total}`)),
      h('button', { class: 'icon', 'aria-label': `تعديل ${project.name}`, 'data-key': `pe-${project.id}`, onclick: () => openProject(project) }, '✎'),
      percent !== null && h('div', { class: 'meter', 'aria-hidden': 'true' }, h('i', { style: { width: `${percent}%` } }))),
    open && h('ul', { class: 'goals' },
      goals.map((goal) => renderGoal(goal, project)),
      h('li', { class: 'item' }, h('button', { class: 'btn small', 'aria-label': `إضافة هدف في ${project.name}`, 'data-key': `pa-${project.id}`,
        onclick: () => openGoal({ projectId: project.id }) }, '＋ هدف'))));
}

function renderGoal(goal, project, nested = false) {
  const priority = PRIORITIES.find((p) => p.id === goal.priority);
  const impact = IMPACTS.find((i) => i.id === goal.impact);
  const section = !nested && project.sections.length > 1 && project.sections.find((s) => s.id === goal.section);
  const days = goal.dueDate ? daysUntil(goal.dueDate) : null;
  const date = goal.dueDate && new Date(`${goal.dueDate}T00:00`).toLocaleDateString('ar-u-ca-gregory-nu-latn', { day: 'numeric', month: 'long' });
  const parent = goal.children.length > 0;
  const open = !closed.has(goal.id);
  // الهدف الذي تحته أهداف: الضغط عليه يطويه، وحالته تأتي مما تحته.
  const action = parent
    ? { 'aria-expanded': String(open), onclick: () => toggleBranch(goal.id) }
    : { 'aria-pressed': String(goal.done), onclick: () => store.toggleGoal(goal) };
  return h('li', { class: 'item' },
    h('div', { class: `goal${goal.done ? ' done' : ''}${parent ? ' parent' : ''}` },
      h('button', { class: 'goal-main', 'data-key': `g-${goal.id}`, ...action },
        h('span', { class: 'check', 'aria-hidden': 'true' }, goal.done ? '✓' : ''),
        h('span', { class: 'goal-text' },
          h('bdi', { class: 'title' }, goal.title),
          h('span', { class: 'meta' },
            h('span', {}, `${priority.icon} ${priority.name}`),
            h('span', {}, `تأثير ${impact.name}`),
            section && h('span', {}, h('bdi', {}, section.name)),
            goal.dueDate && h('span', { class: !goal.done && days < 0 ? 'overdue' : '' }, goal.done ? date : `${date}، ${dueText(days)}`)))),
      h('div', { class: 'goal-tools' },
        parent && h('span', { class: 'count' }, h('span', { class: open ? 'chev open' : 'chev', 'aria-hidden': 'true' }), `${goal.leaves.done} من ${goal.leaves.total}`),
        !goal.done && days !== null && days >= 0 && h('a', { class: 'icon', target: '_blank', rel: 'noopener noreferrer', title: 'ذكّرني في تقويم جوجل',
          'aria-label': `تذكير في تقويم جوجل: ${goal.title}`, 'data-key': `gc-${goal.id}`, href: calendarUrl(goal, project.name) }, '🔔'),
        h('button', { class: 'icon', 'aria-label': `تعديل هدف ${goal.title}`, 'data-key': `ge-${goal.id}`, onclick: () => openGoal(goal) }, '✎'),
        h('button', { class: 'icon', title: 'هدف فرعي', 'aria-label': `إضافة هدف فرعي تحت ${goal.title}`, 'data-key': `ga-${goal.id}`,
          onclick: () => openGoal({ projectId: goal.projectId, parentId: goal.id }) }, '＋'))),
    parent && open && h('ul', { class: 'goals' }, goal.children.map((child) => renderGoal(child, project, true))));
}

/* ---------- النماذج ---------- */

function openSheet(title, ...content) {
  sheet.replaceChildren(
    h('div', { class: 'sheet-head' }, h('h2', {}, title),
      h('button', { type: 'button', class: 'icon', 'aria-label': 'إغلاق', onclick: () => sheet.close() }, '✕')),
    ...content);
  if (!sheet.open) sheet.showModal();
}

function choices(legend, name, options, selected, cls = '') {
  return h('fieldset', { class: `choices ${cls}` }, h('legend', {}, legend),
    options.map((o) => h('label', { style: o.color ? { '--c': o.color } : {} },
      h('input', { type: 'radio', name, value: String(o.id), checked: String(o.id) === String(selected), required: true, 'aria-label': o.label }),
      h('span', {}, o.color && !o.name ? '' : h('bdi', {}, o.name), o.hint && h('small', {}, o.hint)))));
}

function openGoal(goal) {
  const editing = Boolean(goal.id);
  const node = editing ? tree.nodes.get(goal.id) : null;
  const below = node ? descendants(node) : [];
  const banned = new Set([goal.id, ...below.map((g) => g.id)]);
  const projects = allProjects();
  const title = h('textarea', { name: 'title', rows: 2, maxlength: 300, required: true, placeholder: 'مثال: كتابة وصف الصفحة الرئيسية', value: goal.title || '' });

  // المكان: المشروع مباشرة، أو تحت أي هدف فيه، ما عدا الهدف نفسه وما تحته.
  const short = (text) => (text.length > 50 ? `${text.slice(0, 50)}…` : text);
  const options = (list, depth) => list.filter((g) => !banned.has(g.id)).flatMap((g) => [
    h('option', { value: `${g.projectId}/${g.id}` }, `${'\u00a0\u00a0\u00a0'.repeat(depth)}↲ ${short(g.title)}`), ...options(g.children, depth + 1)]);
  const place = h('select', { name: 'place' }, projects.map((p) => h('optgroup', { label: p.name },
    h('option', { value: `${p.id}/` }, `${p.name} (مباشرة)`), options(tree.roots.filter((g) => g.projectId === p.id), 1))));
  const known = projects.some((p) => p.id === goal.projectId) ? goal.projectId : projects[0].id;
  place.value = `${known}/${goal.parentId || ''}`;
  if (!place.value) place.value = `${known}/`;

  // الهدف الفرعي يأخذ تصنيف الهدف الذي فوقه.
  const sectionBox = h('div');
  const drawSections = (selected) => {
    const [projectId, parentId] = place.value.split('/');
    const { sections } = projects.find((p) => p.id === projectId);
    const ids = sections.map((s) => s.id);
    const inherited = parentId && tree.nodes.get(parentId).section;
    const value = inherited || (ids.includes(selected) ? selected : ids[0]);
    sectionBox.replaceChildren(parentId || sections.length === 1
      ? h('input', { type: 'hidden', name: 'section', value })
      : choices('التصنيف', 'section', sections, value));
  };
  drawSections(goal.section);
  place.addEventListener('change', () => drawSections());

  const form = h('form', { onsubmit: (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const text = data.get('title').trim();
    if (!text) { title.value = ''; title.reportValidity(); return; }
    const [projectId, parentId] = data.get('place').split('/');
    store.saveGoal({
      ...(editing && { id: goal.id }),
      projectId, parentId: parentId || null, section: data.get('section'), title: text,
      priority: Number(data.get('priority')), impact: Number(data.get('impact')), dueDate: data.get('dueDate') || null,
    }, below);
    sheet.close();
  } },
    h('label', { class: 'field' }, 'الهدف', title),
    h('label', { class: 'field' }, 'المكان', place), sectionBox,
    choices('الأولوية', 'priority', PRIORITIES.map((p) => ({ ...p, name: `${p.icon} ${p.name}` })), goal.priority || 2, 'wide'),
    choices('التأثير', 'impact', IMPACTS, goal.impact || 2),
    h('label', { class: 'field' }, 'الموعد (اختياري)', h('input', { type: 'date', name: 'dueDate', value: goal.dueDate || '' })),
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
  const name = h('input', { name: 'name', maxlength: 80, required: true, autocomplete: 'off', placeholder: 'مثال: شخصي', value: branch?.name || '' });
  const form = h('form', { onsubmit: (event) => {
    event.preventDefault();
    if (!name.value.trim()) { name.value = ''; name.reportValidity(); return; }
    store.saveBranch({ id: branch?.id, name: name.value.trim() });
    sheet.close();
  } },
    h('label', { class: 'field' }, 'اسم الفرع', name),
    h('div', { class: 'actions' },
      h('button', { class: 'btn primary' }, branch ? 'حفظ التعديل' : 'إضافة الفرع'),
      branch && branch.id !== MAIN_BRANCH.id && h('button', { type: 'button', class: 'btn danger', onclick: async () => {
        if (state.projects.some((p) => p.branch === branch.id)) return toast('في هذا الفرع أقسام. انقلها أو احذفها أولًا.');
        if (await ask(`حذف فرع «${branch.name}»؟`, 'الفرع فارغ، ولن يُحذف معه شيء.', 'حذف الفرع')) { store.deleteBranch(branch.id); sheet.close(); }
      } }, 'حذف')));
  openSheet(branch ? 'تعديل الفرع' : 'فرع جديد', form);
  if (!branch) name.focus();
}

function openProject(project, branchId = project ? branchOf(project) : MAIN_BRANCH.id) {
  const branches = allBranches();
  const kind = kindOf(branchId);
  const name = h('input', { name: 'name', maxlength: 80, required: true, autocomplete: 'off', value: project?.name || '' });
  const list = h('ul', { class: 'section-edit' });
  const sections = project ? project.sections : (branchId === MAIN_BRANCH.id ? DEFAULT_SECTIONS : PERSONAL_SECTIONS).map((n) => ({ id: store.newId(), name: n }));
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
    store.saveProject({
      ...(project && { id: project.id }),
      branch: branches.length > 1 ? new FormData(form).get('branch') : branchId,
      name: name.value.trim(), color: new FormData(form).get('color'),
      sections: inputs.slice(1).map((i) => ({ id: i.dataset.id, name: i.value.trim() })),
    });
    sheet.close();
  } },
    h('label', { class: 'field' }, 'الاسم', name),
    branches.length > 1 && choices(project ? 'المكان (اختر فرعًا ثانيًا لنقله)' : 'تحت أي فرع؟', 'branch', branches, branchId),
    choices('اللون', 'color', COLORS.map((c, i) => ({ id: c, color: c, label: `لون ${i + 1}` })), project?.color || COLORS[state.projects.length % COLORS.length], 'colors'),
    h('fieldset', {}, h('legend', {}, 'تصنيفات الأهداف'), list,
      h('button', { type: 'button', class: 'btn small', onclick: () => addRow({ id: store.newId(), name: '' }, true) }, '➕ تصنيف')),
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
        `الفروع: ${data.branches.length}، المشاريع والأقسام: ${data.projects.length}، الأهداف: ${data.goals.length}. الموجود بنفس الرقم يُستبدل بما في الملف، والباقي لا يتغير.`, 'استيراد');
      if (ok) { store.importAll(data); sheet.close(); toast('تم الاستيراد.'); }
    } catch (error) { toast(error.message); }
    file.value = '';
  } });
  openSheet('النسخة الاحتياطية والحساب',
    h('div', { class: 'menu' },
      h('button', { class: 'btn', onclick: exportBackup }, 'تصدير نسخة احتياطية'),
      h('button', { class: 'btn', onclick: () => file.click() }, 'استيراد نسخة احتياطية'), file,
      h('p', {}, 'الحساب: ', h('bdi', {}, state.user.email || '')),
      h('button', { class: 'btn', onclick: async () => {
        if (state.pending && !await ask('الخروج الآن؟', 'عندك تعديلات لم تصل للخادم بعد. الأفضل تنتظر حتى يظهر «تم الحفظ».', 'خروج')) return;
        sheet.close();
        store.leave();
      } }, 'تسجيل الخروج')));
}

function exportBackup() {
  const { branches, projects, goals } = state;
  const blob = new Blob([JSON.stringify({ app: 'goals', version: 2, branches, projects, goals }, null, 2)], { type: 'application/json' });
  const link = h('a', { href: URL.createObjectURL(blob), download: `goals-${todayKey()}.json` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

/* ---------- التشغيل ---------- */

sheet.addEventListener('click', (event) => { if (event.target === sheet) sheet.close(); });
addEventListener('online', render);
addEventListener('offline', render);
document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });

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
  }, toast);
} else {
  screen('بقيت خطوة الربط', 'التطبيق جاهز، وينقصه لصق إعدادات Firebase في الملف firebase-config.js.');
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
