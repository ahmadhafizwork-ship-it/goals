// الدخول والحفظ والمزامنة.
import { MAIN_BRANCH, MAIN_TREE } from './logic.js';
import {
  initializeApp, getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged,
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, onSnapshot, writeBatch, waitForPendingWrites,
} from './vendor/firebase.js';
import { firebaseConfig } from './firebase-config.js';

export const configured = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId);

const NAMES = ['trees', 'branches', 'projects', 'goals'];
const flags = () => Object.fromEntries(NAMES.map((n) => [n, false]));

let auth;
let db;
let uid = null;
let stops = [];
let listener = () => {};
let session = 0;

const fresh = () => ({
  user: null, ready: false, denied: false, trees: [], branches: [], projects: [], goals: [], log: [],
  pending: false, loaded: flags(),
});
let state = fresh();
let inflight = 0;
let flushed = true;
let snapPending = flags();

function emit() {
  state.pending = inflight > 0 || !flushed || NAMES.some((n) => snapPending[n]);
  // لا ننتظر الأشجار إذا كان ما فيه فرع يتبع شجرة ثانية، حتى تفتح اللوحة بسرعة وبدون نت.
  const waits = state.branches.some((b) => b.tree && b.tree !== MAIN_TREE.id);
  state.ready = NAMES.every((n) => state.loaded[n] || (n === 'trees' && !waits));
  listener(state);
}

export function start(onChange, onError) {
  listener = onChange;
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  });
  onAuthStateChanged(auth, (user) => {
    const mine = ++session;
    stops.forEach((stop) => stop());
    stops = [];
    state = fresh();
    inflight = 0;
    snapPending = flags();
    uid = user?.uid ?? null;
    state.user = user ? { uid: user.uid, email: user.email } : null;
    if (!user) { flushed = true; emit(); return; }

    flushed = false;
    waitForPendingWrites(db).catch(() => {}).then(() => {
      if (mine === session) { flushed = true; emit(); }
    });
    for (const name of NAMES) {
      stops.push(onSnapshot(
        collection(db, 'users', uid, name),
        { includeMetadataChanges: true },
        (snap) => {
          const all = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
          state[name] = all.filter((d) => !d.trashedAt);
          if (name === 'goals') state.log = all.filter((d) => d.trashedAt);
          state.loaded[name] = true;
          snapPending[name] = snap.metadata.hasPendingWrites;
          emit();
        },
        (error) => {
          if (error.code === 'permission-denied') state.denied = true;
          else onError('تعذر تحميل البيانات. أعد فتح التطبيق.');
          emit();
        },
      ));
    }
    emit();
  });

  commit = (ops) => {
    const mine = session;
    // حد الدفعة في Firestore هو 500 عملية.
    for (let i = 0; i < ops.length; i += 400) {
      const batch = writeBatch(db);
      for (const op of ops.slice(i, i + 400)) {
        const ref = doc(db, 'users', uid, op.in, op.id);
        if (op.type === 'set') batch.set(ref, op.data);
        else if (op.type === 'update') batch.update(ref, op.data);
        else batch.delete(ref);
      }
      inflight += 1;
      // لا ننتظر الخادم: التعديل يظهر فورًا من التخزين المحلي.
      batch.commit()
        .catch(() => onError('لم يُحفظ آخر تعديل. جرّب مرة ثانية.'))
        .finally(() => { if (mine === session) { inflight -= 1; emit(); } });
    }
    emit();
  };
}

let commit = () => {};

export const signIn = () => signInWithPopup(auth, new GoogleAuthProvider());
export const leave = () => signOut(auth);
export const newId = () => crypto.randomUUID();

const strip = ({ id, ...data }) => data;

// الشجرة الجديدة تبدأ بفرع واحد، حتى يكون للمشاريع مكان. والشجرة الأولى لا تُحفظ إلا بعد تغيير اسمها.
export function saveTree({ id, name }) {
  const now = Date.now();
  if (state.trees.some((t) => t.id === id)) commit([{ type: 'update', in: 'trees', id, data: { name, updatedAt: now } }]);
  else if (id === MAIN_TREE.id) commit([{ type: 'set', in: 'trees', id, data: { name, order: 0, createdAt: now, updatedAt: now } }]);
  else {
    id = newId();
    commit([
      { type: 'set', in: 'trees', id, data: { name, order: now, createdAt: now, updatedAt: now } },
      { type: 'set', in: 'branches', id: newId(), data: { name: MAIN_BRANCH.name, tree: id, order: now, createdAt: now, updatedAt: now } },
    ]);
  }
  return id;
}

export const deleteTree = (id, branches) => commit([
  ...branches.map((b) => ({ type: 'delete', in: 'branches', id: b.id })),
  { type: 'delete', in: 'trees', id },
]);

// pos يُرسل فقط إذا انتقل الفرع إلى شجرة ثانية، فيرجع للترتيب.
export function saveBranch({ id, name, tree, ...pos }) {
  const now = Date.now();
  // الفرع الأساسي لا يُحفظ إلا بعد تغيير اسمه أو مكانه، لذلك قد لا يكون موجودًا بعد.
  if (id === MAIN_BRANCH.id && !state.branches.some((b) => b.id === id)) commit([{ type: 'set', in: 'branches', id, data: { name, tree, order: 0, createdAt: now, updatedAt: now } }]);
  else if (id) commit([{ type: 'update', in: 'branches', id, data: { name, tree, ...pos, updatedAt: now } }]);
  else commit([{ type: 'set', in: 'branches', id: newId(), data: { name, tree, order: now, createdAt: now, updatedAt: now } }]);
}

export const deleteBranch = (id) => commit([{ type: 'delete', in: 'branches', id }]);

export function saveProject(project) {
  const now = Date.now();
  if (project.id) {
    const { id, branch, name, color, sections, pos } = project;
    commit([{ type: 'update', in: 'projects', id, data: { branch, name, color, sections, pos, updatedAt: now } }]);
    return id;
  }
  const id = newId();
  commit([{ type: 'set', in: 'projects', id, data: { ...strip(project), order: now, createdAt: now, updatedAt: now } }]);
  return id;
}

// ما تحت الهدف ينتقل معه إلى مشروعه وتصنيفه الجديد.
export function saveGoal(goal, below = []) {
  const now = Date.now();
  if (goal.id) {
    const { projectId, section } = goal;
    commit([
      { type: 'update', in: 'goals', id: goal.id, data: { ...strip(goal), updatedAt: now } },
      ...below.filter((g) => g.projectId !== projectId || g.section !== section)
        .map((g) => ({ type: 'update', in: 'goals', id: g.id, data: { projectId, section, updatedAt: now } })),
    ]);
  } else {
    commit([{ type: 'set', in: 'goals', id: newId(), data: { ...strip(goal), done: false, doneAt: null, createdAt: now, updatedAt: now } }]);
  }
}

// هدف جديد ومعه ما أضافه في الطريق من فرع أو مشروع أو هدف فوقه، في دفعة واحدة.
export function saveNew(goal, { branches, projects, goals }) {
  const now = Date.now();
  const id = newId();
  const times = { createdAt: now, updatedAt: now };
  const set = (name, item, more) => ({ type: 'set', in: name, id: item.id, data: { ...strip(item), ...more, ...times } });
  commit([
    ...branches.map((b) => set('branches', b, { order: now })),
    ...projects.map((p) => set('projects', p, { order: now })),
    ...[...goals, { ...goal, id }].map((g) => set('goals', g, { done: false, doneAt: null })),
  ]);
  return id;
}

export function toggleGoal(goal) {
  const now = Date.now();
  commit([{ type: 'update', in: 'goals', id: goal.id, data: { done: !goal.done, doneAt: goal.done ? null : now, updatedAt: now } }]);
}

// تعديل سريع لهدف واحد. نغيّره في الذاكرة أيضًا حتى يظهر فورًا.
export function updateGoal(id, change) {
  const data = { ...change, updatedAt: Date.now() };
  state.goals = state.goals.map((g) => (g.id === id ? { ...g, ...data } : g));
  commit([{ type: 'update', in: 'goals', id, data }]);
}

// تغيير عدة أهداف في دفعة واحدة: أماكنها في دور اليوم، ونتيجة الجلسة.
export function updateGoals(changes) {
  const now = Date.now();
  const byId = new Map(changes.map(({ id, data }) => [id, { ...data, updatedAt: now }]));
  state.goals = state.goals.map((g) => (byId.has(g.id) ? { ...g, ...byId.get(g.id) } : g));
  commit([...byId].map(([id, data]) => ({ type: 'update', in: 'goals', id, data })));
}

export const deleteGoals = (ids) => commit(ids.map((id) => ({ type: 'delete', in: 'goals', id })));

// يرمي أهدافًا إلى السجل: تبقى محفوظة وعليها وقت الرمي. finish ينهيها مع الرمي. finished هدف فوقها لم يبقَ تحته شيء، فنحفظه منجزًا حتى لا يرجع غير منجز.
export function trashGoals(ids, projectName, finished, finish = false) {
  const now = Date.now();
  commit([
    ...ids.map((id) => ({ type: 'update', in: 'goals', id, data: { ...(finish && { done: true, doneAt: now }), trashedAt: now, trashId: ids[0], projectName } })),
    ...(finished ? [{ type: 'update', in: 'goals', id: finished, data: { done: true, doneAt: now, updatedAt: now } }] : []),
  ]);
}

// نغيّر الذاكرة أيضًا، حتى يختفي السطر من السجل فورًا.
export function putBackGoals(goals) {
  const back = goals.map(({ trashedAt, trashId, projectName, ...goal }) => goal);
  const ids = new Set(back.map((g) => g.id));
  state.log = state.log.filter((g) => !ids.has(g.id));
  state.goals = [...state.goals.filter((g) => !ids.has(g.id)), ...back];
  commit(back.map((g) => ({ type: 'set', in: 'goals', id: g.id, data: strip(g) })));
}

export function deleteProject(id, goals) {
  commit([
    ...goals.filter((g) => g.projectId === id).map((g) => ({ type: 'delete', in: 'goals', id: g.id })),
    { type: 'delete', in: 'projects', id },
  ]);
}

// أماكن المربعات على اللوحة. نغيّرها في الذاكرة أيضًا حتى لا يرجع المربع لحظة قبل الحفظ.
export function placeAll(list) {
  const now = Date.now();
  commit(list.map(({ in: name, id, pos }) => {
    const record = state[name].find((d) => d.id === id);
    if (record) { record.pos = pos; return { type: 'update', in: name, id, data: { pos } }; }
    // الفرع الأساسي قبل أن يُحفظ أول مرة.
    const data = { name: MAIN_BRANCH.name, order: 0, createdAt: now, updatedAt: now, pos };
    state[name].push({ ...data, id });
    return { type: 'set', in: name, id, data };
  }));
}

export function importAll({ trees, branches, projects, goals }) {
  commit([
    ...trees.map((t) => ({ type: 'set', in: 'trees', id: t.id, data: strip(t) })),
    ...branches.map((b) => ({ type: 'set', in: 'branches', id: b.id, data: strip(b) })),
    ...projects.map((p) => ({ type: 'set', in: 'projects', id: p.id, data: strip(p) })),
    ...goals.map((g) => ({ type: 'set', in: 'goals', id: g.id, data: strip(g) })),
  ]);
}
