// الدخول والحفظ والمزامنة.
import {
  initializeApp, getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged,
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, onSnapshot, writeBatch, waitForPendingWrites,
} from './vendor/firebase.js';
import { firebaseConfig } from './firebase-config.js';

export const configured = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId);

let auth;
let db;
let uid = null;
let stops = [];
let listener = () => {};
let session = 0;

const fresh = () => ({
  user: null, ready: false, denied: false, projects: [], goals: [],
  pending: false, loaded: { projects: false, goals: false },
});
let state = fresh();
let inflight = 0;
let flushed = true;
let snapPending = { projects: false, goals: false };

function emit() {
  state.pending = inflight > 0 || !flushed || snapPending.projects || snapPending.goals;
  state.ready = state.loaded.projects && state.loaded.goals;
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
    snapPending = { projects: false, goals: false };
    uid = user?.uid ?? null;
    state.user = user ? { uid: user.uid, email: user.email } : null;
    if (!user) { flushed = true; emit(); return; }

    flushed = false;
    waitForPendingWrites(db).catch(() => {}).then(() => {
      if (mine === session) { flushed = true; emit(); }
    });
    for (const name of ['projects', 'goals']) {
      stops.push(onSnapshot(
        collection(db, 'users', uid, name),
        { includeMetadataChanges: true },
        (snap) => {
          state[name] = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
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

export function saveProject(project) {
  const now = Date.now();
  if (project.id) {
    const { id, name, color, sections } = project;
    commit([{ type: 'update', in: 'projects', id, data: { name, color, sections, updatedAt: now } }]);
    return id;
  }
  const id = newId();
  commit([{ type: 'set', in: 'projects', id, data: { ...strip(project), order: now, createdAt: now, updatedAt: now } }]);
  return id;
}

export function saveGoal(goal) {
  const now = Date.now();
  if (goal.id) {
    commit([{ type: 'update', in: 'goals', id: goal.id, data: { ...strip(goal), updatedAt: now } }]);
  } else {
    commit([{ type: 'set', in: 'goals', id: newId(), data: { ...strip(goal), done: false, doneAt: null, createdAt: now, updatedAt: now } }]);
  }
}

export function toggleGoal(goal) {
  const now = Date.now();
  commit([{ type: 'update', in: 'goals', id: goal.id, data: { done: !goal.done, doneAt: goal.done ? null : now, updatedAt: now } }]);
}

export const deleteGoal = (id) => commit([{ type: 'delete', in: 'goals', id }]);

export function deleteProject(id, goals) {
  commit([
    ...goals.filter((g) => g.projectId === id).map((g) => ({ type: 'delete', in: 'goals', id: g.id })),
    { type: 'delete', in: 'projects', id },
  ]);
}

export function importAll({ projects, goals }) {
  commit([
    ...projects.map((p) => ({ type: 'set', in: 'projects', id: p.id, data: strip(p) })),
    ...goals.map((g) => ({ type: 'set', in: 'goals', id: g.id, data: strip(g) })),
  ]);
}
