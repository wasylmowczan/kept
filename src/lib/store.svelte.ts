// Client-side data and the sync engine.
// Every change is applied locally first, then sent to the Worker one document at a time.
// Pending writes and the last synced snapshot are cached in localStorage, so the app opens instantly
// and edits made offline are sent when the connection comes back.
import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import { addDays, isDate, today, fmtShort } from './dates';
import { fieldsToRestore, isUndoable, same, undoneMessage, type Change } from './history';
import {
	complete,
	homeFields,
	isEmptyTodo,
	isNote,
	isOpen,
	activeHeadings,
	headingOf,
	headingsIn,
	list,
	ordOf,
	byOrder,
	placeAmong,
	placeArea,
	placeHeading,
	placeProject,
	projectWhen,
	reopen,
	reschedule,
	whenFields,
	type Data,
	type WhenChoice
} from './model';
import { followDate, isOffSchedule, isPaused, repeatOf } from './repeat';
import { authClient } from './auth-client';
import { forgetNotifications } from './notifications.svelte';
import { toast } from './toast.svelte';
import { docOf, type TrashEntry } from './trash';
import {
	DEFAULTS,
	KINDS,
	type DocMap,
	type Heading,
	type ItemType,
	type Kind,
	type SyncResponse,
	type Todo
} from './types';

export const data: Data = $state({ todos: {}, projects: {}, areas: {}, headings: {} });
export const status = $state({
	loaded: false,
	syncing: false,
	saving: false,
	offline: false,
	signedOut: false,
	/** Who is signed in, once a sync has confirmed it. */
	user: null as string | null
});
export const recentlyDone = new SvelteSet<string>();
export const pinned = new SvelteMap<string, string>();

export const uid = () =>
	crypto.randomUUID
		? crypto.randomUUID()
		: 'id' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

export function norm<K extends Kind>(kind: K, d: Partial<DocMap[K]>): DocMap[K] {
	const o = { ...DEFAULTS[kind], ...d } as DocMap[K];
	if (kind === 'todos') {
		const t = o as Todo;
		if (!Array.isArray(t.tags)) t.tags = [];
		if (!Array.isArray(t.checklist)) t.checklist = [];
		// So that moving it leaves the schedule alone, also with a rule from before that was possible.
		if (t.repeat) t.repeat = repeatOf(t);
	}
	return o;
}

// ------------------------------------------------------------ persistence

const CACHE_KEY = 'kept-cache-v1';
const PENDING_KEY = 'kept-pending-v1';
let cursor = 0;
/** The user the cached data and queued writes belong to. */
let owner: string | null = null;
/** Queued writes are only sent once a sync has confirmed they belong to the signed-in user. */
let verified = false;

type Op = {
	kind: Kind;
	id: string;
	/** Null deletes it. */
	doc: DocMap[Kind] | null;
	/** For a deletion: the last version, if that was not saved yet. It is saved first, for the Trash. */
	last?: DocMap[Kind];
};
const pending = new Map<string, Op>();
/** Writes sent to the Worker that have not been answered yet. */
const inflight = new Map<string, Op>();
/** Documents changed or saved while a sync is running; its answer may hold an older copy of them. */
const touched = new Set<string>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const keyOf = (kind: Kind, id: string) => `${kind}/${id}`;
/** True when this browser has a newer version of a document than the sync being read. */
function changedHere(kind: Kind, id: string) {
	const key = keyOf(kind, id);
	return pending.has(key) || inflight.has(key) || timers.has(key) || touched.has(key);
}

function store(key: string, value: unknown) {
	try {
		localStorage.setItem(key, JSON.stringify(value));
	} catch {
		/* storage full or blocked: the server copy is still the source of truth */
	}
}
function load<T>(key: string): T | null {
	try {
		const v = localStorage.getItem(key);
		return v ? (JSON.parse(v) as T) : null;
	} catch {
		return null;
	}
}

let cacheTimer: ReturnType<typeof setTimeout> | undefined;
function saveCache() {
	clearTimeout(cacheTimer);
	cacheTimer = setTimeout(
		() => store(CACHE_KEY, { cursor, userId: owner, data: $state.snapshot(data) }),
		400
	);
}
function savePending() {
	// Includes writes still on their way: if the page closes now, there is no telling if they arrived.
	const ops = new Map([...inflight, ...pending]);
	store(PENDING_KEY, { userId: owner, ops: [...ops.values()] });
	status.saving = pending.size + inflight.size + timers.size > 0;
}

// ------------------------------------------------------------ writes

export function put<K extends Kind>(kind: K, id: string, doc: DocMap[K], delay = 0) {
	// Typing is saved with a delay. It has its own undo, in the text field.
	if (!delay) record(kind, id, doc);
	(data[kind] as Record<string, DocMap[K]>)[id] = doc;
	enqueue(kind, id, doc, delay);
}

export function patch<K extends Kind>(kind: K, id: string, fields: Partial<DocMap[K]>, delay = 0) {
	const cur = (data[kind] as Record<string, DocMap[K]>)[id];
	if (!cur) return;
	put(kind, id, { ...$state.snapshot(cur), ...fields } as DocMap[K], delay);
}

export function remove(kind: Kind, id: string) {
	if (!data[kind][id]) return;
	record(kind, id, null);
	delete data[kind][id];
	enqueue(kind, id, null, 0);
}

// ------------------------------------------------------------ undo

/** Everything one action changed. */
type Step = Map<string, Change>;
const MAX_STEPS = 100;
/** What ⌘Z can take back, newest last. Lasts until the page is closed. */
let steps: Step[] = [];
/** The step that changes are being added to: all changes made in one go belong together. */
let current: Step | null = null;
let recording = true;

function record(kind: Kind, id: string, after: DocMap[Kind] | null) {
	if (!recording) return;
	if (!current) {
		const step: Step = (current = new Map());
		queueMicrotask(() => {
			if (current === step) endStep();
		});
	}
	const key = keyOf(kind, id);
	const was = data[kind][id];
	const before = current.has(key)
		? current.get(key)!.before
		: was
			? ($state.snapshot(was) as DocMap[Kind])
			: null;
	current.set(key, {
		kind,
		id,
		before,
		after: after && ($state.snapshot(after) as DocMap[Kind])
	});
}

function endStep() {
	if (current && isUndoable([...current.values()])) steps = [...steps, current].slice(-MAX_STEPS);
	current = null;
}

/** Makes changes that ⌘Z skips. */
export function withoutUndo(fn: () => void) {
	const was = recording;
	recording = false;
	try {
		fn();
	} finally {
		recording = was;
	}
}

/** Makes changes as a step of their own. Returns what undoes them, once. */
function asOneStep(fn: () => void): () => void {
	endStep();
	fn();
	const step = current;
	endStep();
	return () => {
		if (!step || !steps.includes(step)) return;
		steps = steps.filter((s) => s !== step);
		revert(step);
	};
}

/** Puts back what a step changed, except what was changed again since. False if nothing was left. */
function revert(step: Step) {
	let did = false;
	const changes = [...step.values()];
	withoutUndo(() => {
		// Containers first, so that what was inside finds its place again.
		for (const kind of ['areas', 'projects', 'headings', 'todos'] as const)
			for (const c of changes) if (c.kind === kind && revertOne(c)) did = true;
	});
	return did;
}

function revertOne(c: Change): boolean {
	const { kind, id, before, after } = c;
	const now = data[kind][id] && ($state.snapshot(data[kind][id]) as DocMap[Kind]);
	if (!before) {
		// Added along with the change, like the next copy of a repeating to-do. Keep it if it was edited.
		if (!now || !after || !same(now, after)) return false;
		remove(kind, id);
		return true;
	}
	// Gone since, or already back.
	if (!now === !!after) return false;
	if (kind === 'headings' && !data.projects[(before as Heading).projectId]) return false;
	const fields = after ? fieldsToRestore(c, now) : before;
	if (!Object.keys(fields).length) return false;
	const doc = { ...now, ...fields } as DocMap[Kind];
	pinned.delete(id);
	put(kind, id, withHome(doc));
	return true;
}

/** Takes something that comes back out of a place that is gone. A to-do goes to the Inbox. */
function withHome<D extends DocMap[Kind]>(doc: D): D {
	if ('inbox' in doc) {
		const lost =
			(doc.projectId && !data.projects[doc.projectId]) || (doc.areaId && !data.areas[doc.areaId]);
		if (doc.projectId && !data.projects[doc.projectId]) doc.projectId = null;
		if (doc.areaId && !data.areas[doc.areaId]) doc.areaId = null;
		if (lost && !doc.projectId && !doc.areaId) doc.inbox = !isNote(doc);
		doc.headingId = headingOf(data, doc);
	} else if ('areaId' in doc && doc.areaId && !data.areas[doc.areaId]) doc.areaId = null;
	return doc;
}

/** Brings something back from the Trash, a project together with what was deleted with it. */
export function restore({ kind, id, row, inside, headings }: TrashEntry) {
	if (!data[kind][id]) put(kind, id, withHome(norm(kind, docOf(row))));
	for (const h of headings)
		if (!data.headings[h.id]) put('headings', h.id, norm('headings', docOf(h)));
	for (const t of inside)
		if (!data.todos[t.id]) put('todos', t.id, withHome(norm('todos', docOf(t))));
}

/** Takes back the last action that can still be undone, and says what it was. */
export function undoLast() {
	endStep();
	while (steps.length) {
		const step = steps.at(-1)!;
		steps = steps.slice(0, -1);
		if (!revert(step)) continue;
		toast(undoneMessage([...step.values()]));
		return;
	}
	toast('Nothing to undo');
}

// ------------------------------------------------------------ sending

function enqueue(kind: Kind, id: string, doc: DocMap[Kind] | null, delay: number) {
	const key = keyOf(kind, id);
	touched.add(key);
	const op: Op = { kind, id, doc: doc ? ($state.snapshot(doc) as DocMap[Kind]) : null };
	const unsent = pending.get(key);
	if (!doc && unsent) keepLast(op, unsent.doc ?? unsent.last);
	pending.set(key, op);
	clearTimeout(timers.get(key));
	timers.delete(key);
	if (delay) {
		timers.set(
			key,
			setTimeout(() => {
				timers.delete(key);
				void flush(key);
			}, delay)
		);
	}
	savePending();
	saveCache();
	if (!delay) void flush(key);
}

/** Lets a deletion save the last version first, unless there is nothing in it. */
function keepLast(op: Op, doc: DocMap[Kind] | undefined) {
	if (doc && !(op.kind === 'todos' && isEmptyTodo(doc as Todo))) op.last = doc;
}

let retryTimer: ReturnType<typeof setTimeout> | undefined;
function scheduleRetry() {
	if (retryTimer) return;
	retryTimer = setTimeout(() => {
		retryTimer = undefined;
		for (const key of [...pending.keys()]) void flush(key);
	}, 5000);
}

/** Holds queued writes until a sync shows who is signed in: it may be someone else next time. */
function sessionEnded() {
	status.signedOut = true;
	verified = false;
}

async function flush(key: string) {
	if (!verified || inflight.has(key) || timers.has(key)) return;
	const op = pending.get(key);
	if (!op) return;
	pending.delete(key);
	inflight.set(key, op);
	savePending();
	try {
		const send = (doc: DocMap[Kind] | null) =>
			fetch(`/api/${op.kind}/${encodeURIComponent(op.id)}`, {
				method: doc ? 'PUT' : 'DELETE',
				headers: doc ? { 'content-type': 'application/json' } : undefined,
				body: doc ? JSON.stringify(doc) : undefined
			});
		let res = await send(op.doc ?? op.last ?? null);
		// A refused last version must not stop the deletion.
		if (!op.doc && op.last && res.status !== 401 && res.status < 500) res = await send(null);
		if (res.status === 401) {
			sessionEnded();
			throw new Error('signed out');
		}
		if (res.status >= 400 && res.status < 500) {
			const body = (await res.json().catch(() => ({}))) as { error?: string };
			toast(`A change could not be saved: ${body.error ?? res.statusText}`);
		} else if (!res.ok) {
			throw new Error(`HTTP ${res.status}`);
		} else {
			status.offline = false;
		}
	} catch {
		// Keep the write unless a newer one for the same document replaced it, and try again later.
		// If it is no longer in flight, the account changed meanwhile and it must not be sent.
		if (inflight.get(key) === op) {
			const newer = pending.get(key);
			if (!newer) pending.set(key, op);
			else if (!newer.doc && !newer.last) keepLast(newer, op.doc ?? op.last);
		}
		status.offline = !status.signedOut;
		scheduleRetry();
	} finally {
		if (inflight.get(key) === op) inflight.delete(key);
		touched.add(key);
		savePending();
		if (pending.has(key) && !status.offline) void flush(key);
	}
}

export function flushAll() {
	for (const [key, t] of [...timers]) {
		clearTimeout(t);
		timers.delete(key);
		void flush(key);
	}
}

export function flushKey(kind: Kind, id: string) {
	const key = keyOf(kind, id);
	const t = timers.get(key);
	if (t) {
		clearTimeout(t);
		timers.delete(key);
		void flush(key);
	}
}

// ------------------------------------------------------------ sync

export async function syncNow() {
	if (status.syncing) return;
	status.syncing = true;
	touched.clear();
	try {
		const res = await fetch(`/api/sync?since=${cursor}`, { cache: 'no-store' });
		if (res.status === 401) {
			sessionEnded();
			return;
		}
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		const body = (await res.json()) as SyncResponse;
		if (owner && body.userId !== owner) {
			// Another account signed in on this browser: drop the previous account's copy and start over.
			resetLocal();
			owner = status.user = body.userId;
			status.syncing = false;
			return syncNow();
		}
		owner = status.user = body.userId;
		for (const kind of KINDS) {
			const rows = body[kind];
			const seen = new Set<string>();
			for (const row of rows) {
				const { id, updatedAt: _u, deleted, ...doc } = row as typeof row & { id: string };
				seen.add(id);
				if (changedHere(kind, id)) continue;
				if (deleted) delete data[kind][id];
				else
					(data[kind] as Record<string, unknown>)[id] = norm(
						kind,
						doc as Partial<DocMap[typeof kind]>
					);
			}
			if (body.full) {
				for (const id of Object.keys(data[kind]))
					if (!seen.has(id) && !changedHere(kind, id)) delete data[kind][id];
			}
		}
		cursor = body.cursor;
		status.offline = false;
		status.signedOut = false;
		saveCache();
		if (!verified) {
			verified = true;
			for (const key of [...pending.keys()]) void flush(key);
		}
	} catch {
		status.offline = true;
	} finally {
		status.syncing = false;
		status.loaded = true;
	}
}

let started = false;
export function startSync() {
	if (started) return;
	started = true;
	const cache = load<{ cursor: number; userId?: string | null; data: Data }>(CACHE_KEY);
	const saved = load<{ userId?: string | null; ops: Op[] }>(PENDING_KEY);
	owner = cache?.userId ?? saved?.userId ?? null;
	if (cache?.data) {
		for (const kind of KINDS)
			for (const id in cache.data[kind] ?? {})
				(data[kind] as Record<string, unknown>)[id] = norm(kind, cache.data[kind][id] as never);
		// A copy from before there were headings may have missed some: get everything again.
		cursor = KINDS.every((kind) => cache.data[kind]) ? cache.cursor || 0 : 0;
		status.loaded = true;
	}
	const ops = saved && (!saved.userId || saved.userId === owner) ? (saved.ops ?? []) : [];
	for (const op of ops) {
		const key = keyOf(op.kind, op.id);
		pending.set(key, op);
		if (op.doc) (data[op.kind] as Record<string, unknown>)[op.id] = norm(op.kind, op.doc as never);
		else delete data[op.kind][op.id];
	}
	void syncNow();

	const refresh = () => {
		if (document.visibilityState === 'visible') void syncNow();
	};
	document.addEventListener('visibilitychange', () => {
		if (document.visibilityState === 'hidden') flushAll();
		else refresh();
	});
	addEventListener('focus', refresh);
	addEventListener('online', () => {
		for (const key of [...pending.keys()]) void flush(key);
		refresh();
	});
	addEventListener('pagehide', flushAll);
	setInterval(refresh, 30_000);
}

function resetLocal() {
	for (const t of timers.values()) clearTimeout(t);
	timers.clear();
	pending.clear();
	inflight.clear();
	for (const kind of KINDS) for (const id of Object.keys(data[kind])) delete data[kind][id];
	cursor = 0;
	steps = [];
	current = null;
	savePending();
	saveCache();
}

/**
 * Sends unsaved changes, signs out, and then forgets the copy cached in this browser. If the changes
 * can't be saved or the server can't be reached, it says so, keeps everything and stays signed in.
 * `discard` signs out even when there are unsaved changes, which are lost.
 */
export async function signOut(discard = false) {
	if (!discard && !(await saveEverything())) {
		toast(
			status.signedOut
				? 'Your latest changes are not saved. Sign in again to save them.'
				: 'Your latest changes could not be saved, so you are still signed in.',
			{ label: 'Sign out anyway', fn: () => void signOut(true) }
		);
		return;
	}
	const failed = await authClient.signOut().then(
		(r) => !!r.error,
		() => true
	);
	if (failed) {
		toast('Could not sign out. Check your connection and try again.');
		return;
	}
	await forgetNotifications().catch(() => {});
	// Stop anything that could write the copy back before the page is gone.
	verified = false;
	clearTimeout(cacheTimer);
	pending.clear();
	inflight.clear();
	try {
		localStorage.removeItem(CACHE_KEY);
		localStorage.removeItem(PENDING_KEY);
	} catch {
		/* ignore */
	}
	location.replace('/login');
}

/** Sends every unsaved change now and waits up to 3 seconds. True when nothing is left to save. */
async function saveEverything() {
	flushAll();
	for (const key of [...pending.keys()]) void flush(key);
	for (let i = 0; i < 20 && (pending.size || inflight.size); i++) {
		if (!inflight.size && (status.offline || status.signedOut)) break;
		await new Promise((r) => setTimeout(r, 150));
	}
	return !pending.size && !inflight.size;
}

// ------------------------------------------------------------ actions

export function completeTodo(id: string, canceled = false) {
	const t = data.todos[id];
	if (!t || isNote(t)) return;
	if (!isOpen(t)) {
		const { fields, drop } = reopen(data, t);
		if (drop) remove('todos', drop);
		patch('todos', id, fields);
		return;
	}
	const spawnedId = uid();
	const doc = $state.snapshot(t) as Todo;
	const { fields, copy } = complete(doc, canceled, today(), Date.now(), spawnedId);
	if (copy) {
		put('todos', spawnedId, copy);
		const name = `Next “${t.title || 'to-do'}”`;
		toast(isPaused(copy) ? `${name} is paused` : `${name} scheduled for ${fmtShort(copy.when!)}`);
	}
	recentlyDone.add(id);
	patch('todos', id, fields);
}

/** Says what happened: "Moved to Garden", or "Moved 3 items to Garden". */
export const say = (n: number, verb: string, rest: string) =>
	toast(n > 1 ? `${verb} ${n} items ${rest}` : `${verb} ${rest}`);

export function deleteTodos(ids: string[]) {
	const gone = ids.filter((id) => data.todos[id]);
	if (!gone.length) return;
	const first = $state.snapshot(data.todos[gone[0]]) as Todo;
	const undo = asOneStep(() => {
		for (const id of gone) {
			pinned.delete(id);
			remove('todos', id);
		}
	});
	toast(
		gone.length > 1
			? `Deleted ${gone.length} items`
			: `Deleted “${first.title || (isNote(first) ? 'New Note' : 'New To-Do')}”`,
		{ label: 'Undo', fn: undo }
	);
}
export const deleteTodo = (id: string) => deleteTodos([id]);

export type { WhenChoice };

export function setWhen(id: string, p: WhenChoice) {
	const t = data.todos[id];
	if (!t || isNote(t)) return;
	patchWhen(id, whenFields(p));
}

/** To-dos that were just moved away from their schedule. */
let offSchedule = new Set<string>();

/** Changes the date of a to-do. If it repeats, only this one moves, with an offer to move the rest. */
export function patchWhen(id: string, fields: Partial<Todo>) {
	const t = $state.snapshot(data.todos[id]) as Todo;
	patch('todos', id, reschedule(t, fields));
	const moved = fields.when !== undefined && fields.when !== t.when;
	if (!moved || !isOffSchedule(data.todos[id])) return;
	// Once for everything that moved in one go, after what the action itself has to say.
	if (!offSchedule.size) queueMicrotask(offerToFollow);
	offSchedule.add(id);
}

function offerToFollow() {
	const moved = [...offSchedule].map((id) => ({ id, when: data.todos[id]?.when }));
	offSchedule = new Set();
	toast(moved.length > 1 ? 'The next ones keep their days' : 'The next one keeps its day', {
		label: 'Change schedule',
		fn: () => {
			for (const { id, when } of moved) {
				const t = data.todos[id];
				if (t?.repeat && isOpen(t) && t.when === when)
					patch('todos', id, followDate($state.snapshot(t) as Todo));
			}
		}
	});
}

/** Turn a to-do into a note or back. A note drops its dates, repeat and progress. */
export function setType(id: string, type: ItemType) {
	const t = data.todos[id];
	if (!t || t.type === type) return;
	convert(id, type);
	toast(type === 'note' ? 'Turned into a note' : 'Turned into a to-do');
}

function convert(id: string, type: ItemType) {
	const t = data.todos[id];
	if (type === 'note')
		patch('todos', id, {
			type,
			when: null,
			evening: false,
			reminder: null,
			deadline: null,
			repeat: null,
			inProgress: false,
			inbox: false,
			headingId: null,
			todayOrder: null,
			status: 'open',
			completedAt: null,
			spawnedId: null
		});
	// A to-do without a project or area lands in the Inbox rather than loose in Anytime.
	else patch('todos', id, { type, inbox: !t.projectId && !t.areaId });
}

/** Move items to a list. `target` is "inbox", "today", "project:<id>", "area:<id>", "heading:<id>"… */
export function dropOn(ids: string[], target: string) {
	if (target === 'trash') return deleteTodos(ids);
	/** How many items got which message. */
	const said = new Map<string, { n: number; verb: string; rest: string }>();
	let stayed = false;
	for (const id of ids) {
		if (!data.todos[id]) continue;
		pinned.delete(id);
		const r = moveTo(id, target);
		if (r === 'stays') stayed = true;
		else if (r) {
			const [verb, rest] = r;
			const m = said.get(rest) ?? { n: 0, verb, rest };
			said.set(rest, { ...m, n: m.n + 1 });
		}
	}
	for (const { n, verb, rest } of said.values()) say(n, verb, rest);
	if (stayed) toast('Notes stay put: they have no date and are never completed');
}

/** Moves one item. Returns what to tell the user, as a verb and the rest of the sentence. */
function moveTo(id: string, target: string): [string, string] | 'stays' | null {
	const t = data.todos[id];
	const td = today();
	const [kind, ref] = target.split(':');
	if (isNote(t) && !['notes', 'inbox', 'project', 'area', 'heading'].includes(kind)) return 'stays';
	if (kind === 'notes' && !isNote(t)) {
		convert(id, 'note');
		return ['Turned', 'into a note'];
	}
	if (isNote(t) && (kind === 'notes' || kind === 'inbox')) {
		patch('todos', id, homeFields(t, null));
		return ['Moved', 'to Notes'];
	}
	switch (kind) {
		case 'inbox':
			patchWhen(id, homeFields(t, null));
			return ['Moved', 'to Inbox'];
		case 'today':
			patchWhen(id, { when: td, evening: false, inbox: false });
			return ['Scheduled', 'for Today'];
		case 'upcoming':
			patchWhen(id, { when: addDays(td, 1), evening: false, inbox: false });
			return ['Scheduled', 'for Tomorrow'];
		case 'anytime':
			patchWhen(id, { ...whenFields(null), inbox: false });
			return ['Moved', 'to Anytime'];
		case 'someday':
			patchWhen(id, whenFields({ someday: true }));
			return ['Moved', 'to Someday'];
		case 'logbook':
			if (isOpen(t)) completeTodo(id);
			return null;
		case 'project':
			if (!data.projects[ref]) return null;
			patch('todos', id, homeFields(t, { projectId: ref }));
			return ['Moved', `to ${data.projects[ref].title || 'New Project'}`];
		case 'heading': {
			const h = data.headings[ref];
			if (!h || !data.projects[h.projectId]) return null;
			patch('todos', id, homeFields(t, { projectId: h.projectId, headingId: ref }));
			const title = isNote(t) ? data.projects[h.projectId].title : h.title;
			return ['Moved', `to ${title || (isNote(t) ? 'New Project' : 'New Heading')}`];
		}
		case 'area':
			if (!data.areas[ref]) return null;
			patch('todos', id, homeFields(t, { areaId: ref }));
			return ['Moved', `to ${data.areas[ref].title || 'New Area'}`];
	}
	return null;
}

/** The sidebar lists a project can be dropped on, and what that schedules. */
const PROJECT_LISTS: Record<string, () => [WhenChoice, string]> = {
	today: () => [{ date: today() }, 'Scheduled for Today'],
	upcoming: () => [{ date: addDays(today(), 1) }, 'Scheduled for Tomorrow'],
	anytime: () => [null, 'Moved to Anytime'],
	someday: () => [{ someday: true }, 'Moved to Someday']
};
export const takesProject = (target: string) => Object.hasOwn(PROJECT_LISTS, target);

export function setProjectWhen(pid: string, p: WhenChoice) {
	patch('projects', pid, projectWhen(p));
}

/** Schedules a project by dropping it on a list. */
export function dropProjectOn(pid: string, target: string) {
	if (!data.projects[pid] || !takesProject(target)) return;
	const [choice, said] = PROJECT_LISTS[target]();
	setProjectWhen(pid, choice);
	toast(said);
}

/** Put a project at position `at` of an area, or outside any area. */
export function moveProject(pid: string, areaId: string | null, at: number) {
	if (!data.projects[pid]) return;
	for (const [id, order] of Object.entries(placeProject(data, pid, areaId, at)))
		patch('projects', id, id === pid ? { areaId, order } : { order });
}

/** Put an area at position `at`. Its projects and to-dos come along, as they belong to it. */
export function moveArea(aid: string, at: number) {
	if (!data.areas[aid]) return;
	for (const [id, order] of Object.entries(placeArea(data, aid, at))) patch('areas', id, { order });
}

/** Put a heading at position `at` among the others its project shows. Its to-dos come along. */
export function moveHeading(hid: string, at: number) {
	const h = data.headings[hid];
	if (!h) return;
	for (const [id, order] of Object.entries(placeHeading(data, hid, h.projectId, at)))
		patch('headings', id, { order });
}

const under = (hid: string) => list(data, 'todos').filter((t) => headingOf(data, t) === hid);

/** Moves a heading with everything under it to the end of another project. */
export function moveHeadingTo(hid: string, pid: string) {
	const h = data.headings[hid];
	if (!h || !data.projects[pid] || h.projectId === pid) return;
	const inside = under(hid);
	const at = activeHeadings(data, pid).length;
	const { [hid]: order } = placeHeading(data, hid, pid, at);
	patch('headings', hid, { projectId: pid, order });
	for (const t of inside) {
		pinned.delete(t.id);
		patch('todos', t.id, { projectId: pid });
	}
}

/** Completes the open to-dos under a heading and puts it out of the way. */
export function archiveHeading(hid: string) {
	const now = Date.now();
	const open = under(hid).filter(isOpen);
	const undo = asOneStep(() => {
		patch('headings', hid, { archivedAt: now });
		for (const t of under(hid)) {
			// Otherwise they would hold their places, and the heading with them.
			pinned.delete(t.id);
			recentlyDone.delete(t.id);
		}
		for (const t of open) patch('todos', t.id, { status: 'done', completedAt: now });
	});
	return { count: open.length, undo };
}

/** Deletes a heading and keeps its to-dos: they follow the ones in the project without a heading. */
export function deleteHeading(hid: string) {
	const h = data.headings[hid];
	const inside = under(hid).sort(byOrder);
	const undo = asOneStep(() => {
		const loose = list(data, 'todos')
			.filter((t) => t.projectId === h?.projectId && !isNote(t) && !headingOf(data, t))
			.sort(byOrder)
			.map((t) => ({ id: t.id, order: ordOf(t, 'order') }));
		const ids = inside.map((t) => t.id);
		const orders = placeAmong(loose, ids, loose.length);
		for (const [id, order] of Object.entries(orders)) {
			pinned.delete(id);
			patch('todos', id, ids.includes(id) ? { order, headingId: null } : { order });
		}
		remove('headings', hid);
	});
	return { count: inside.length, undo };
}

export function completeProject(pid: string) {
	const now = Date.now();
	for (const id in data.todos) {
		const t = data.todos[id];
		if (t.projectId === pid && isOpen(t) && !isNote(t))
			patch('todos', id, { status: 'done', completedAt: now });
	}
	patch('projects', pid, { status: 'done', completedAt: now });
}

/** Deletes a project with its headings, to-dos and notes. `undo` puts them all back. */
export function deleteProject(pid: string) {
	const inside = Object.keys(data.todos).filter((id) => data.todos[id].projectId === pid);
	const undo = asOneStep(() => {
		for (const id of inside) remove('todos', id);
		for (const h of headingsIn(data, pid)) remove('headings', h.id);
		remove('projects', pid);
	});
	return { count: inside.length, undo };
}

/** Deletes an area and keeps what was in it. `undo` brings the area back with its contents. */
export function deleteArea(aid: string) {
	const undo = asOneStep(() => {
		for (const id in data.projects)
			if (data.projects[id].areaId === aid) patch('projects', id, { areaId: null });
		for (const id in data.todos)
			if (data.todos[id].areaId === aid) patch('todos', id, { areaId: null });
		remove('areas', aid);
	});
	return { undo };
}

export const hasDeadline = (t: Todo) => isDate(t.deadline);
