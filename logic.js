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
export const SOON_DAYS = 3;

export function todayKey(now = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

export function daysUntil(dueDate, today = todayKey()) {
  return Math.round((Date.parse(dueDate) - Date.parse(today)) / 86400000);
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

export function progress(goals) {
  const done = goals.filter((g) => g.done).length;
  return { done, total: goals.length, percent: goals.length ? Math.round((done / goals.length) * 100) : null };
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
    empty: projects.filter((p) => !used.has(p.id)),
  };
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
export function parseBackup(text, now = Date.now()) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('الملف ليس نسخة احتياطية صالحة.'); }
  if (data?.app !== 'goals' || !Array.isArray(data.projects) || !Array.isArray(data.goals)) {
    throw new Error('الملف ليس نسخة احتياطية من هذه اللوحة.');
  }
  const bad = () => { throw new Error('في الملف بيانات ناقصة أو تالفة، ولم يُستورد منه شيء.'); };
  const projects = data.projects.map((p, i) => {
    if (!isId(p?.id) || !isText(p.name, 80) || !Array.isArray(p.sections) || !p.sections.length) bad();
    if (!p.sections.every((s) => isId(s?.id) && isText(s.name, 40))) bad();
    return {
      id: p.id, name: p.name.trim(), color: COLORS.includes(p.color) ? p.color : COLORS[0],
      sections: p.sections.map((s) => ({ id: s.id, name: s.name.trim() })),
      order: time(p.order, now + i), createdAt: time(p.createdAt, now), updatedAt: now,
    };
  });
  const goals = data.goals.map((g) => {
    if (!isId(g?.id) || !isId(g.projectId) || !isId(g.section) || !isText(g.title, 300)) bad();
    if (!PRIORITIES.some((x) => x.id === g.priority) || !IMPACTS.some((x) => x.id === g.impact)) bad();
    if (g.dueDate && !(/^\d{4}-\d{2}-\d{2}$/.test(g.dueDate) && Number.isFinite(Date.parse(g.dueDate)))) bad();
    return {
      id: g.id, projectId: g.projectId, section: g.section, title: g.title.trim(),
      priority: g.priority, impact: g.impact, dueDate: g.dueDate || null, done: g.done === true,
      doneAt: g.done === true ? time(g.doneAt, now) : null, createdAt: time(g.createdAt, now), updatedAt: now,
    };
  });
  return { projects, goals };
}
