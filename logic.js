// قواعد الترتيب والنسب والتنبيهات، بدون أي ارتباط بالواجهة أو بقاعدة البيانات.

export const PRIORITIES = [
  { id: 1, icon: '🔴', name: 'مهم ومستعجل', hint: 'نفذه الآن' },
  { id: 2, icon: '🟡', name: 'مهم وغير مستعجل', hint: 'حدد له موعد' },
  { id: 3, icon: '🔵', name: 'مستعجل وغير مهم', hint: 'خلصه بسرعة أو فوّضه' },
  { id: 4, icon: '⚪', name: 'لا مهم ولا مستعجل', hint: 'أجله أو احذفه' },
];

export const IMPACTS = [
  { id: 3, name: 'عالي' },
  { id: 2, name: 'متوسط' },
  { id: 1, name: 'ضعيف' },
];

export const COLORS = ['#1f7a5c', '#2f6fb0', '#b4552d', '#8a4a9e', '#a87f12', '#b03a5b', '#4d6470'];
export const DEFAULT_SECTIONS = ['تطوير', 'تسويق', 'محتوى'];
export const PERSONAL_SECTIONS = ['عام'];
// الفرع الأساسي موجود دائمًا، وكل مشروع بدون فرع يتبعه.
export const MAIN_BRANCH = { id: 'main', name: 'مشاريعي' };
// الشجرة الأولى موجودة دائمًا، وكل فرع بدون شجرة يتبعها.
export const MAIN_TREE = { id: 'main', name: 'أحمد حافظ' };
export const SOON_DAYS = 3;

export function todayKey(now = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

// تاريخ اليوم الذي يأتي بعد n يوم.
export function dayAfter(n, now = new Date()) {
  return todayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + n));
}

// الموعد بعد تمديده n يوم: من موعده، أو من اليوم إذا فات.
export function extended(dueDate, n, today = todayKey()) {
  return dayAfter(n, new Date(`${dueDate < today ? today : dueDate}T00:00`));
}

// أسابيع الشهر من الأحد إلى السبت، وفي كل خانة تاريخ يومها أو null خارج الشهر.
export function monthWeeks(year, month) {
  const cells = Array(new Date(year, month, 1).getDay()).fill(null);
  const days = new Date(year, month + 1, 0).getDate();
  for (let d = 1; d <= days; d += 1) cells.push(todayKey(new Date(year, month, d)));
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
}

export function daysUntil(dueDate, today = todayKey()) {
  return Math.round((Date.parse(dueDate) - Date.parse(today)) / 86400000);
}

// الموعد ينتهي بنهاية يومه بتوقيت الجهاز، والعدّاد ينزل إلى تلك اللحظة.
export function dueEnd(dueDate) {
  const [y, m, d] = dueDate.split('-').map(Number);
  return new Date(y, m - 1, d + 1).getTime();
}

// [أيام، ساعات، دقائق، ثوانٍ] الباقية، أو null إذا انتهى الوقت.
export function countdown(end, now = Date.now()) {
  const left = Math.floor((end - now) / 1000);
  if (left < 0) return null;
  return [Math.floor(left / 86400), Math.floor(left / 3600) % 24, Math.floor(left / 60) % 60, left % 60];
}

// الباقي على الهدف: بالأيام، وفي آخر يوم ساعات ودقائق وثوانٍ.
export function leftText([days, ...clock]) {
  if (!days) return clock.map((n) => String(n).padStart(2, '0')).join(':');
  if (days <= 2) return days === 1 ? 'يوم' : 'يومين';
  return `${days} ${days % 100 >= 3 && days % 100 <= 10 ? 'أيام' : 'يومًا'}`;
}

export function dueText(days) {
  if (days === 0) return 'اليوم';
  if (days === 1) return 'غدًا';
  if (days === 2) return 'بعد يومين';
  if (days === -1) return 'متأخر يومًا';
  if (days === -2) return 'متأخر يومين';
  const n = Math.abs(days);
  const unit = n % 100 >= 3 && n % 100 <= 10 ? 'أيام' : 'يومًا';
  return days > 0 ? `بعد ${n} ${unit}` : `متأخر ${n} ${unit}`;
}

// غير المنفذ أولًا، ثم الأولوية، ثم التأثير الأعلى، ثم الموعد الأقرب.
export function compareGoals(a, b) {
  return Number(a.done) - Number(b.done)
    || a.priority - b.priority
    || b.impact - a.impact
    || (a.dueDate || '9999').localeCompare(b.dueDate || '9999')
    || a.createdAt - b.createdAt
    || a.id.localeCompare(b.id);
}

// يبني شجرة الأهداف. الهدف الذي تحته أهداف يُحسب منفذًا إذا نُفذت كلها.
// الأب المحذوف أو الحلقة المغلقة (تعديل من جهازين) لا تُخفي هدفًا: يظهر تحت مشروعه مباشرة.
export function buildTree(goals) {
  const nodes = new Map(goals.map((g) => [g.id, { ...g, children: [] }]));
  const parentOf = (node) => {
    const parent = nodes.get(node.parentId);
    return parent && parent.projectId === node.projectId ? parent : null;
  };
  const roots = [];
  for (const node of nodes.values()) {
    let parent = parentOf(node);
    const seen = new Set();
    for (let up = parent; up && !seen.has(up); up = parentOf(up)) {
      if (up === node) { parent = null; break; }
      seen.add(up);
    }
    (parent ? parent.children : roots).push(node);
  }
  const finish = (node) => {
    node.children.forEach(finish);
    if (node.children.length) {
      node.leaves = progress(node.children);
      node.done = node.children.every((c) => c.done);
      node.children.sort(compareGoals);
    } else {
      node.leaves = { done: node.done ? 1 : 0, total: 1 };
    }
  };
  roots.forEach(finish);
  roots.sort(compareGoals);
  return { nodes, roots };
}

export const descendants = (node) => node.children.flatMap((c) => [c, ...descendants(c)]);

// النسبة من الأهداف الأخيرة في كل فرع، حتى لا يُحسب الهدف مرتين.
export function progress(nodes) {
  const done = nodes.reduce((sum, n) => sum + n.leaves.done, 0);
  const total = nodes.reduce((sum, n) => sum + n.leaves.total, 0);
  return { done, total, percent: total ? Math.round((done / total) * 100) : null };
}

export function alerts(projects, goals, today = todayKey()) {
  const known = new Set(projects.map((p) => p.id));
  const dated = goals
    .filter((g) => known.has(g.projectId) && !g.done && g.dueDate)
    .map((g) => ({ goal: g, days: daysUntil(g.dueDate, today) }))
    .sort((a, b) => a.days - b.days || compareGoals(a.goal, b.goal));
  const used = new Set(goals.map((g) => g.projectId));
  return {
    late: dated.filter((x) => x.days < 0),
    soon: dated.filter((x) => x.days >= 0 && x.days <= SOON_DAYS),
    later: dated.filter((x) => x.days > SOON_DAYS),
    empty: projects.filter((p) => !used.has(p.id)),
  };
}

// جدول الأولويات: غير المنجز من كل المشاريع في أربع خانات، والأقرب موعدًا أولًا.
export function matrix(projects, goals) {
  const known = new Set(projects.map((p) => p.id));
  const open = goals.filter((g) => known.has(g.projectId) && !g.done)
    .sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999') || compareGoals(a, b));
  return PRIORITIES.map((p) => ({ ...p, goals: open.filter((g) => g.priority === p.id) }));
}

// دور اليوم: أهداف قليلة كل يوم من كل الأشجار، حتى يتحرك الكل بدون ما يتزاحم.
export const IDLE_DAYS = 6; // بعدها تظهر علامة «ما انلمس»
// الجلسات بدأت في هذا اليوم، فالأهداف الأقدم منه لا تُحسب منسية من تاريخ إضافتها.
const SESSIONS_FROM = new Date(2027, 0, 2).getTime();
export const idleDays = (goal, today = todayKey()) => Math.max(0, daysUntil(today, todayKey(new Date(goal.workedAt ?? Math.max(goal.createdAt, SESSIONS_FROM)))));
export const workedToday = (goal, today = todayKey()) => Boolean(goal.workedAt) && todayKey(new Date(goal.workedAt)) === today;
// المؤجل يغيب عن الدور حتى يوم رجوعه، ثم يتقدم مثل القريب موعده.
export const isLater = (goal, today = todayKey()) => Boolean(goal.later) && goal.later > today;
export function agoText(days) {
  if (days === 1) return 'من أمس';
  if (days === 2) return 'من يومين';
  return `من ${days} ${days % 100 >= 3 && days % 100 <= 10 ? 'أيام' : 'يومًا'}`;
}

// الأهداف التي يُشتغل عليها مباشرة: غير منجزة وليس تحتها أهداف. المرتبة أولًا أحق بالدور.
function queue(projects, nodes, today) {
  const known = new Set(projects.map((p) => p.id));
  const open = nodes.filter((g) => known.has(g.projectId) && !g.children.length && !g.done && !isLater(g, today));
  const isNear = (g) => Boolean(g.later) || (Boolean(g.dueDate) && daysUntil(g.dueDate, today) <= SOON_DAYS);
  // القريب موعده يتقدم، لكن الذي اشتغل عليه أمس يترك مكانه لغيره.
  const rush = (g) => (g.later || !g.dueDate ? 0 : Math.max(0, daysUntil(g.dueDate, today))) - idleDays(g, today);
  return {
    near: open.filter(isNear).sort((a, b) => rush(a) - rush(b) || (a.dueDate || '9999').localeCompare(b.dueDate || '9999') || compareGoals(a, b)),
    rest: open.filter((g) => !isNear(g)).sort((a, b) => idleDays(b, today) - idleDays(a, today) || compareGoals(a, b)),
  };
}

// يرجع n أهداف بأماكنها. goal.turn يثبّت الهدف في مكانه طول يومه، حتى لا يتغير الدور بعد كل جلسة. والمكان -1 لهدف بدّله المستخدم، فلا يرجع في نفس اليوم.
// ومكان واحد على الأقل يبقى لهدف بدون موعد قريب، حتى لا تأكل المواعيد كل الأيام.
export function turns(projects, nodes, n, today = todayKey()) {
  const known = new Set(projects.map((p) => p.id));
  const slots = Array(n).fill(null);
  for (const g of nodes) {
    if (known.has(g.projectId) && !g.children.length && g.turn?.day === today && g.turn.slot >= 0 && g.turn.slot < n && !slots[g.turn.slot] && !isLater(g, today)) slots[g.turn.slot] = g;
  }
  const used = new Set(slots.filter(Boolean).map((g) => g.id));
  const free = (g) => !used.has(g.id) && !workedToday(g, today) && !(g.turn?.day === today && g.turn.slot < 0);
  const { near, rest } = queue(projects, nodes, today);
  let room = Math.max(1, n - 1) - near.filter((g) => used.has(g.id)).length;
  for (let i = 0; i < n; i += 1) {
    if (slots[i]) continue;
    const busy = new Set(slots.filter(Boolean).map((g) => g.projectId));
    const calm = rest.filter(free); // الأطول انتظارًا أولًا، ونفضّل مشروعًا ثانيًا إذا كان الانتظار قريبًا منه
    const pick = (room > 0 && near.find(free)) || calm.find((g) => !busy.has(g.projectId) && idleDays(g, today) >= idleDays(calm[0], today) - 2) || calm[0] || near.find(free);
    if (!pick) break;
    if (near.includes(pick)) room -= 1;
    slots[i] = pick;
    used.add(pick.id);
  }
  return slots.filter(Boolean);
}

// من يقدر يأخذ الدور بدل غيره، وكم يوم حتى يصل الدور للكل.
export function waiting(projects, nodes, today = todayKey()) {
  const { near, rest } = queue(projects, nodes, today);
  return [...near, ...rest];
}

// 5:00 للدقائق والثواني الباقية في الجلسة.
export const clockText = (seconds) => `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;

// السجل: الأهداف المرمية تبقى فيه 30 يومًا. ما رُمي معًا (الهدف وما تحته) سطر واحد، والأحدث أولًا.
export const LOG_DAYS = 30;
export function readLog(records, now = Date.now()) {
  const groups = new Map();
  const expired = [];
  for (const g of records) {
    const left = LOG_DAYS - Math.floor((now - g.trashedAt) / 86400000);
    if (left <= 0) { expired.push(g.id); continue; }
    const key = `${g.trashId} ${g.trashedAt}`;
    if (!groups.has(key)) groups.set(key, { goal: g, goals: [], left });
    const group = groups.get(key);
    group.goals.push(g);
    if (g.id === g.trashId) group.goal = g;
  }
  return { expired, groups: [...groups.values()].sort((a, b) => b.goal.trashedAt - a.goal.trashedAt) };
}

// رابط يفتح تقويم جوجل بموعد جاهز الساعة 9 صباحًا بتوقيت المستخدم، ولا يُحفظ إلا إذا ضغط حفظ.
export function calendarUrl(goal, projectName) {
  const day = goal.dueDate.replaceAll('-', '');
  const query = new URLSearchParams({
    action: 'TEMPLATE', text: `${goal.title} (${projectName})`, dates: `${day}T090000/${day}T093000`,
  });
  return `https://calendar.google.com/calendar/render?${query}`;
}

const isId = (v) => typeof v === 'string' && /^[\w-]{1,128}$/.test(v);
const isText = (v, max) => typeof v === 'string' && v.trim() !== '' && v.length <= max;
const time = (v, fallback) => (Number.isFinite(v) ? v : fallback);

// يتحقق من ملف النسخة الاحتياطية كاملًا قبل حفظ أي شيء منه.
// مكان مربع مسحوب، أو null إذا كان في الترتيب الافتراضي.
const cleanPos = (pos) => (pos && [pos.x, pos.y].every((n) => Number.isFinite(n) && Math.abs(n) <= 50000) ? { x: pos.x, y: pos.y } : null);

export function parseBackup(text, now = Date.now()) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('الملف ليس نسخة احتياطية صالحة.'); }
  if (data?.app !== 'goals' || !Array.isArray(data.projects) || !Array.isArray(data.goals)
    || ['trees', 'branches'].some((name) => data[name] != null && !Array.isArray(data[name]))) {
    throw new Error('الملف ليس نسخة احتياطية من هذه اللوحة.');
  }
  const bad = () => { throw new Error('في الملف بيانات ناقصة أو تالفة، ولم يُستورد منه شيء.'); };
  const trees = (data.trees ?? []).map((t, i) => {
    if (!isId(t?.id) || !isText(t.name, 80)) bad();
    return { id: t.id, name: t.name.trim(), order: time(t.order, now + i), createdAt: time(t.createdAt, now), updatedAt: now };
  });
  const branches = (data.branches ?? []).map((b, i) => {
    if (!isId(b?.id) || !isText(b.name, 80) || (b.tree != null && !isId(b.tree))) bad();
    return { id: b.id, tree: b.tree ?? MAIN_TREE.id, name: b.name.trim(), order: time(b.order, now + i), createdAt: time(b.createdAt, now), updatedAt: now, pos: cleanPos(b.pos) };
  });
  const projects = data.projects.map((p, i) => {
    if (!isId(p?.id) || !isText(p.name, 80) || !Array.isArray(p.sections) || !p.sections.length) bad();
    if (p.branch != null && !isId(p.branch)) bad();
    if (!p.sections.every((s) => isId(s?.id) && isText(s.name, 40))) bad();
    return {
      id: p.id, branch: p.branch ?? MAIN_BRANCH.id, name: p.name.trim(), color: COLORS.includes(p.color) ? p.color : COLORS[0],
      sections: p.sections.map((s) => ({ id: s.id, name: s.name.trim() })),
      order: time(p.order, now + i), createdAt: time(p.createdAt, now), updatedAt: now, pos: cleanPos(p.pos),
    };
  });
  const goals = data.goals.map((g) => {
    if (!isId(g?.id) || !isId(g.projectId) || !isId(g.section) || !isText(g.title, 300)) bad();
    if (g.parentId != null && !isId(g.parentId)) bad();
    if (!PRIORITIES.some((x) => x.id === g.priority) || !IMPACTS.some((x) => x.id === g.impact)) bad();
    if (g.dueDate && !(/^\d{4}-\d{2}-\d{2}$/.test(g.dueDate) && Number.isFinite(Date.parse(g.dueDate)))) bad();
    return {
      id: g.id, projectId: g.projectId, parentId: g.parentId ?? null, section: g.section, title: g.title.trim(),
      priority: g.priority, impact: g.impact, dueDate: g.dueDate || null, hideDate: Boolean(g.dueDate) && g.hideDate === true, done: g.done === true,
      doneAt: g.done === true ? time(g.doneAt, now) : null, createdAt: time(g.createdAt, now), updatedAt: now, pos: cleanPos(g.pos),
      workedAt: time(g.workedAt, null), later: /^\d{4}-\d{2}-\d{2}$/.test(g.later) ? g.later : null, stop: isText(g.stop, 300) ? g.stop.trim() : null,
    };
  });
  return { trees, branches, projects, goals };
}
