import * as store from './store.js';
import {
  PRIORITIES, IMPACTS, COLORS, DEFAULT_SECTIONS,
  todayKey, daysUntil, dueText, compareGoals, progress, alerts, parseBackup,
} from './logic.js';

const root = document.getElementById('app');
const sheet = document.getElementById('sheet');
const confirmBox = document.getElementById('confirm');
const toastBox = document.getElementById('toast');

let state = null;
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

function render() {
  if (!state) return;
  if (!state.user) return showLogin();
  if (state.denied) return showDenied();
  if (!state.ready) { root.replaceChildren(h('p', { class: 'loading' }, 'جارٍ تحميل أهدافك…')); return; }

  const focusKey = root.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  const projects = [...state.projects].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  const [kind, label] = statusInfo();

  root.replaceChildren(
    h('header', { class: 'top' },
      h('h1', {}, 'مشاريعي'),
      h('span', { class: `status ${kind}`, role: 'status' }, label),
      h('button', { class: 'icon', 'aria-label': 'النسخة الاحتياطية والحساب', 'data-key': 'menu', onclick: openMenu }, '⋯')),
    h('main', {},
      renderAlerts(projects),
      projects.length
        ? h('ul', { class: 'tree' }, projects.map(renderProject))
        : h('div', { class: 'empty' }, h('p', {}, 'ابدأ بإضافة أول مشروع، ثم أضف أهدافه.'))),
    h('nav', { class: 'bar', 'aria-label': 'إضافة' },
      projects.length > 0 && h('button', { class: 'btn primary', 'data-key': 'add-goal', onclick: () => openGoal({}) }, '➕ هدف'),
      h('button', { class: projects.length ? 'btn' : 'btn primary', 'data-key': 'add-project', onclick: () => openProject() }, '➕ مشروع')),
  );
  if (focusKey) root.querySelector(`[data-key="${CSS.escape(focusKey)}"]`)?.focus({ preventScroll: true });
}

function renderAlerts(projects) {
  const { late, soon, empty } = alerts(projects, state.goals);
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
    group('none', 'مشاريع بدون أهداف', empty.map((p) => h('li', {},
      h('button', { class: 'alert-row', 'data-key': `alert-${p.id}`, onclick: () => openGoal({ projectId: p.id }) },
        h('bdi', {}, p.name), h('b', {}, 'أضف هدفًا'))))));
}

function toggleBranch(key) {
  if (closed.has(key)) closed.delete(key); else closed.add(key);
  try { localStorage.setItem('goals.closed', JSON.stringify([...closed])); } catch { /* التخزين غير متاح */ }
  render();
}

function renderProject(project) {
  const goals = state.goals.filter((g) => g.projectId === project.id);
  const { done, total, percent } = progress(goals);
  const open = !closed.has(project.id);
  const known = new Set(project.sections.map((s) => s.id));
  const strays = goals.filter((g) => !known.has(g.section));
  const sections = strays.length ? [...project.sections, { id: '', name: 'بدون قسم' }] : project.sections;

  return h('li', { class: 'project', style: { '--c': project.color } },
    h('div', { class: 'project-head' },
      h('button', { class: 'branch', 'aria-expanded': String(open), 'data-key': `p-${project.id}`, onclick: () => toggleBranch(project.id) },
        h('span', { class: 'chev', 'aria-hidden': 'true' }),
        h('span', { class: 'name' }, h('bdi', {}, project.name)),
        h('span', { class: 'percent' }, percent === null ? 'لا توجد أهداف' : h('span', {}, `${percent}%`, h('small', {}, `${done} من ${total}`)))),
      h('button', { class: 'icon', 'aria-label': `تعديل مشروع ${project.name}`, 'data-key': `pe-${project.id}`, onclick: () => openProject(project) }, '✎')),
    percent !== null && h('div', { class: 'meter', 'aria-hidden': 'true' }, h('i', { style: { width: `${percent}%` } })),
    open && h('ul', { class: 'sections' }, sections.map((section) =>
      renderSection(project, section, section.id ? goals.filter((g) => g.section === section.id) : strays))));
}

function renderSection(project, section, goals) {
  const key = `${project.id}/${section.id}`;
  const open = !closed.has(key);
  return h('li', { class: 'section' },
    h('div', { class: 'section-head' },
      h('button', { class: 'branch', 'aria-expanded': String(open), 'data-key': `s-${key}`, onclick: () => toggleBranch(key) },
        h('span', { class: 'chev', 'aria-hidden': 'true' }),
        h('span', { class: 'name' }, h('bdi', {}, section.name)),
        goals.length > 0 && h('small', {}, `${goals.filter((g) => g.done).length} من ${goals.length}`)),
      section.id && h('button', { class: 'icon', 'aria-label': `إضافة هدف في ${section.name}`, 'data-key': `sa-${key}`,
        onclick: () => openGoal({ projectId: project.id, section: section.id }) }, '＋')),
    open && goals.length > 0 && h('ul', { class: 'goals' }, goals.sort(compareGoals).map(renderGoal)));
}

function renderGoal(goal) {
  const priority = PRIORITIES.find((p) => p.id === goal.priority);
  const impact = IMPACTS.find((i) => i.id === goal.impact);
  const days = goal.dueDate ? daysUntil(goal.dueDate) : null;
  const date = goal.dueDate && new Date(`${goal.dueDate}T00:00`).toLocaleDateString('ar-u-ca-gregory-nu-latn', { day: 'numeric', month: 'long' });
  return h('li', { class: goal.done ? 'goal done' : 'goal' },
    h('button', { class: 'goal-main', 'aria-pressed': String(goal.done), 'data-key': `g-${goal.id}`, onclick: () => store.toggleGoal(goal) },
      h('span', { class: 'check', 'aria-hidden': 'true' }, goal.done ? '✓' : ''),
      h('span', { class: 'goal-text' },
        h('bdi', { class: 'title' }, goal.title),
        h('span', { class: 'meta' },
          h('span', {}, `${priority.icon} ${priority.name}`),
          h('span', {}, `تأثير ${impact.name}`),
          goal.dueDate && h('span', { class: !goal.done && days < 0 ? 'overdue' : '' }, goal.done ? date : `${date}، ${dueText(days)}`)))),
    h('button', { class: 'icon', 'aria-label': `تعديل هدف ${goal.title}`, 'data-key': `ge-${goal.id}`, onclick: () => openGoal(goal) }, '✎'));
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
  const projects = [...state.projects].sort((a, b) => a.order - b.order);
  let project = projects.find((p) => p.id === goal.projectId) || projects[0];
  const title = h('textarea', { name: 'title', rows: 2, maxlength: 300, required: true, placeholder: 'مثال: كتابة وصف الصفحة الرئيسية', value: goal.title || '' });

  const sectionBox = h('div');
  const drawSections = (selected) => {
    const ids = project.sections.map((s) => s.id);
    sectionBox.replaceChildren(choices('القسم', 'section', project.sections, ids.includes(selected) ? selected : ids[0]));
  };
  drawSections(goal.section);

  const projectBox = choices('المشروع', 'projectId', projects, project.id);
  projectBox.addEventListener('change', (event) => {
    project = projects.find((p) => p.id === event.target.value);
    drawSections();
  });

  const form = h('form', { onsubmit: (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const text = data.get('title').trim();
    if (!text) { title.value = ''; title.reportValidity(); return; }
    store.saveGoal({
      ...(editing && { id: goal.id }),
      projectId: data.get('projectId'), section: data.get('section'), title: text,
      priority: Number(data.get('priority')), impact: Number(data.get('impact')), dueDate: data.get('dueDate') || null,
    });
    sheet.close();
  } },
    h('label', { class: 'field' }, 'الهدف', title),
    projectBox, sectionBox,
    choices('الأولوية', 'priority', PRIORITIES.map((p) => ({ ...p, name: `${p.icon} ${p.name}` })), goal.priority || 2, 'wide'),
    choices('التأثير', 'impact', IMPACTS, goal.impact || 2),
    h('label', { class: 'field' }, 'الموعد (اختياري)', h('input', { type: 'date', name: 'dueDate', value: goal.dueDate || '' })),
    h('div', { class: 'actions' },
      h('button', { class: 'btn primary' }, editing ? 'حفظ التعديل' : 'إضافة الهدف'),
      editing && h('button', { type: 'button', class: 'btn danger', onclick: async () => {
        if (await ask('حذف هذا الهدف؟', goal.title, 'حذف الهدف')) { store.deleteGoal(goal.id); sheet.close(); }
      } }, 'حذف')));
  openSheet(editing ? 'تعديل الهدف' : 'هدف جديد', form);
  if (!editing) title.focus();
}

function openProject(project) {
  const name = h('input', { name: 'name', maxlength: 80, required: true, autocomplete: 'off', value: project?.name || '' });
  const list = h('ul', { class: 'section-edit' });
  const sections = project ? project.sections : DEFAULT_SECTIONS.map((n) => ({ id: store.newId(), name: n }));
  const addRow = (section, focus) => {
    const input = h('input', { 'data-id': section.id, maxlength: 40, required: true, autocomplete: 'off', 'aria-label': 'اسم القسم', value: section.name });
    const row = h('li', {}, input, h('button', { type: 'button', class: 'icon', 'aria-label': 'حذف القسم', onclick: () => {
      if (list.children.length === 1) return toast('يحتاج المشروع قسمًا واحدًا على الأقل.');
      if (state.goals.some((g) => g.projectId === project?.id && g.section === section.id)) return toast('في هذا القسم أهداف. انقلها أو احذفها أولًا.');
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
      name: name.value.trim(), color: new FormData(form).get('color'),
      sections: inputs.slice(1).map((i) => ({ id: i.dataset.id, name: i.value.trim() })),
    });
    sheet.close();
  } },
    h('label', { class: 'field' }, 'اسم المشروع', name),
    choices('اللون', 'color', COLORS.map((c, i) => ({ id: c, color: c, label: `لون ${i + 1}` })), project?.color || COLORS[state.projects.length % COLORS.length], 'colors'),
    h('fieldset', {}, h('legend', {}, 'الأقسام'), list,
      h('button', { type: 'button', class: 'btn small', onclick: () => addRow({ id: store.newId(), name: '' }, true) }, '➕ قسم')),
    h('div', { class: 'actions' },
      h('button', { class: 'btn primary' }, project ? 'حفظ التعديل' : 'إضافة المشروع'),
      project && h('button', { type: 'button', class: 'btn danger', onclick: async () => {
        const count = state.goals.filter((g) => g.projectId === project.id).length;
        if (await ask(`حذف مشروع «${project.name}»؟`, count ? `ستُحذف معه كل أهدافه، وعددها ${count}. لا يمكن التراجع.` : 'لا يمكن التراجع.', 'حذف المشروع')) {
          store.deleteProject(project.id, state.goals);
          sheet.close();
        }
      } }, 'حذف')));
  openSheet(project ? 'تعديل المشروع' : 'مشروع جديد', form);
  if (!project) name.focus();
}

function openMenu() {
  const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: async () => {
    const chosen = file.files[0];
    if (!chosen) return;
    try {
      const data = parseBackup(await chosen.text());
      const ok = await ask('استيراد هذه النسخة؟',
        `المشاريع: ${data.projects.length}، الأهداف: ${data.goals.length}. الموجود بنفس الرقم يُستبدل بما في الملف، والباقي لا يتغير.`, 'استيراد');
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
  const { projects, goals } = state;
  const blob = new Blob([JSON.stringify({ app: 'goals', version: 1, projects, goals }, null, 2)], { type: 'application/json' });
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
