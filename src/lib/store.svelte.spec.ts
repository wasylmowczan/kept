import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	AREA_DEFAULTS,
	PROJECT_DEFAULTS,
	TODO_DEFAULTS,
	type SyncResponse,
	type Todo
} from './types';

type Store = typeof import('./store.svelte');
type Call = { method: string; path: string; body: Todo | null };
type Reply = () => Response | Promise<Response>;

const todo = (title: string): Todo => ({ ...TODO_DEFAULTS, title });
const json = (body: unknown, status = 200) => Response.json(body, { status });
const signedOut: Reply = () => json({ error: 'Sign in required' }, 401);
const noNetwork: Reply = () => Promise.reject(new TypeError('Failed to fetch'));

/** A small stand-in for the Worker: one set of to-dos per account. */
const server = {
	user: 'ann',
	accounts: {} as Record<string, Record<string, Todo>>,
	writes: [] as Call[],
	syncs: [] as number[],
	/** When set, answers instead of the normal behaviour. */
	onWrite: null as Reply | null,
	onSync: null as Reply | null,
	onSignOut: null as Reply | null,
	signOuts: 0,
	get todos() {
		return (this.accounts[this.user] ??= {});
	},
	full: (): SyncResponse => ({
		userId: server.user,
		cursor: 1000,
		full: true,
		todos: Object.entries(server.todos).map(([id, t]) => ({
			...t,
			id,
			updatedAt: 1,
			deleted: false
		})),
		projects: [],
		areas: [],
		headings: []
	})
};

let listeners: [EventTarget, string, EventListenerOrEventListenerObject][] = [];
let tab = 0;

/** Closes the tab: its timers and listeners stop, and answers still on their way never arrive. */
function closeTab() {
	tab++;
	vi.clearAllTimers();
	for (const [target, type, fn] of listeners) target.removeEventListener(type, fn);
	listeners = [];
}

/** Opens Kept in a new tab. Only localStorage carries over from the previous one. */
async function open(): Promise<Store> {
	closeTab();
	vi.resetModules();
	const mine = tab;
	vi.stubGlobal('fetch', async (path: string | URL, init: RequestInit = {}) => {
		const reply = await answer(String(path), init).catch((e: unknown) => e);
		if (mine !== tab) return new Promise(() => {});
		if (reply instanceof Response) return reply;
		throw reply;
	});
	const store = await import('./store.svelte');
	store.startSync();
	await tick();
	return store;
}

async function answer(path: string, init: RequestInit): Promise<Response> {
	if (path.startsWith('/api/sync')) {
		server.syncs.push(Number(new URL(path, 'http://x').searchParams.get('since')));
		return server.onSync ? server.onSync() : json(server.full());
	}
	if (path.endsWith('/api/auth/sign-out')) {
		server.signOuts++;
		return server.onSignOut ? server.onSignOut() : json({ success: true });
	}
	const method = init.method!;
	const body = init.body ? (JSON.parse(init.body as string) as Todo) : null;
	server.writes.push({ method, path, body });
	// A runaway retry loop would otherwise hang the test run.
	if (server.writes.length > 200) return new Promise(() => {});
	if (server.onWrite) return server.onWrite();
	const id = path.split('/').pop()!;
	if (body) server.todos[id] = body;
	else delete server.todos[id];
	return json({ updatedAt: 1 });
}

const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const titles = (s: Store) =>
	Object.values(s.data.todos)
		.map((t) => t.title)
		.sort();
/** A reply that waits until it is let through. */
function held(reply: Reply) {
	let release!: () => void;
	const gate = new Promise<void>((r) => (release = r));
	return { reply: () => gate.then(reply), release };
}

beforeEach(() => {
	vi.useFakeTimers();
	localStorage.clear();
	Object.assign(server, {
		user: 'ann',
		accounts: {},
		writes: [],
		syncs: [],
		onWrite: null,
		onSync: null,
		onSignOut: null,
		signOuts: 0
	});
	for (const target of [window, document]) {
		const add = target.addEventListener.bind(target);
		vi.spyOn(target, 'addEventListener').mockImplementation(
			(type: string, fn: EventListenerOrEventListenerObject) => {
				listeners.push([target, type, fn]);
				add(type, fn);
			}
		);
	}
});
afterEach(() => {
	closeTab();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

describe('saving', () => {
	it('sends a change at once and clears the saving state', async () => {
		const s = await open();
		s.put('todos', 'a', todo('Milk'));
		expect(s.status.saving).toBe(true);
		await tick();
		expect(server.todos.a.title).toBe('Milk');
		expect(s.status.saving).toBe(false);
	});

	it('sends typing once, with the last text', async () => {
		const s = await open();
		for (const text of ['M', 'Mi', 'Milk']) s.put('todos', 'a', todo(text), 500);
		await tick(499);
		expect(server.writes).toEqual([]);
		await tick(1);
		expect(server.writes.map((w) => w.body?.title)).toEqual(['Milk']);
	});

	it('sends unfinished typing when the tab is hidden', async () => {
		const s = await open();
		s.put('todos', 'a', todo('Milk'), 500);
		vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
		document.dispatchEvent(new Event('visibilitychange'));
		await tick();
		expect(server.todos.a.title).toBe('Milk');
	});

	it.each([
		['the network is down', noNetwork],
		['the server fails', () => json({}, 500)]
	])('tries again when %s', async (_, reply) => {
		const s = await open();
		server.onWrite = reply;
		s.put('todos', 'a', todo('Milk'));
		await tick();
		expect(s.status.offline).toBe(true);
		expect(server.writes).toHaveLength(1);
		server.onWrite = null;
		await tick(5000);
		expect(server.todos.a.title).toBe('Milk');
		expect(s.status).toMatchObject({ offline: false, saving: false });
	});

	it('retries with the newest version, not the one that failed', async () => {
		const s = await open();
		const slow = held(noNetwork);
		server.onWrite = slow.reply;
		s.put('todos', 'a', todo('First'));
		await tick();
		s.put('todos', 'a', todo('Second'));
		slow.release();
		await tick();
		server.onWrite = null;
		await tick(5000);
		expect(server.todos.a.title).toBe('Second');
		expect(server.writes.slice(1).every((w) => w.body?.title === 'Second')).toBe(true);
	});

	it('waits for a save to finish before sending the next one for the same to-do', async () => {
		const s = await open();
		const slow = held(() => json({}));
		server.onWrite = slow.reply;
		s.put('todos', 'a', todo('First'));
		await tick();
		s.put('todos', 'a', todo('Second'));
		await tick();
		expect(server.writes).toHaveLength(1);
		server.onWrite = null;
		slow.release();
		await tick();
		expect(server.todos.a.title).toBe('Second');
	});

	it('gives up on a change the server refuses, and says so', async () => {
		const s = await open();
		const { toasts } = await import('./toast.svelte');
		server.onWrite = () => json({ error: 'title is too long' }, 400);
		s.put('todos', 'a', todo('Milk'));
		await tick(10);
		expect(toasts.map((t) => t.msg).join()).toContain('title is too long');
		await tick(20_000);
		expect(server.writes).toHaveLength(1);
	});
});

describe('the last text before deleting', () => {
	const sent = () => server.writes.map((w) => `${w.method} ${w.body?.title ?? ''}`.trim());

	it('is saved first, so the Trash has it', async () => {
		server.todos.a = todo('Milk');
		const s = await open();
		s.patch('todos', 'a', { title: 'Oat milk' }, 500);
		s.deleteTodo('a');
		await tick(1000);
		expect(sent()).toEqual(['PUT Oat milk', 'DELETE']);
		expect(server.todos).toEqual({});
	});

	it('survives being offline and a reload', async () => {
		server.todos.a = todo('Milk');
		let s = await open();
		server.onWrite = server.onSync = noNetwork;
		s.patch('todos', 'a', { title: 'Oat milk' });
		await tick(100);
		s.deleteTodo('a');
		await tick(1000);
		s = await open();
		server.writes = [];
		server.onWrite = server.onSync = null;
		window.dispatchEvent(new Event('online'));
		await tick(6000);
		expect(sent()).toEqual(['PUT Oat milk', 'DELETE']);
		expect(titles(s)).toEqual([]);
	});

	it('is kept when it was on its way and did not arrive', async () => {
		server.todos.a = todo('Milk');
		const s = await open();
		const slow = held(noNetwork);
		server.onWrite = slow.reply;
		s.patch('todos', 'a', { title: 'Oat milk' });
		await tick();
		s.deleteTodo('a');
		slow.release();
		await tick();
		server.writes = [];
		server.onWrite = null;
		await tick(6000);
		expect(sent()).toEqual(['PUT Oat milk', 'DELETE']);
	});

	it('does not stop the deletion when the server refuses it', async () => {
		server.todos.a = todo('Milk');
		const s = await open();
		let n = 0;
		server.onWrite = () => (n++ ? json({}) : json({ error: 'title is too long' }, 400));
		s.patch('todos', 'a', { title: 'Too long' }, 500);
		s.deleteTodo('a');
		await tick(10_000);
		expect(server.writes.map((w) => w.method)).toEqual(['PUT', 'DELETE']);
	});

	it('is not sent for a new to-do without anything in it', async () => {
		const s = await open();
		s.put('todos', 'a', todo(''), 500);
		s.remove('todos', 'a');
		await tick(1000);
		expect(sent()).toEqual(['DELETE']);
	});
});

describe('after a reload', () => {
	it('shows the saved copy before the server answers', async () => {
		server.todos.a = todo('Milk');
		await open();
		await tick(400);
		server.onSync = noNetwork;
		const s = await open();
		expect(titles(s)).toEqual(['Milk']);
		expect(s.status).toMatchObject({ loaded: true, offline: true });
	});

	it('sends changes and deletions made offline', async () => {
		server.todos.old = todo('Old');
		let s = await open();
		server.onWrite = server.onSync = noNetwork;
		s.put('todos', 'a', todo('Milk'));
		s.remove('todos', 'old');
		await tick(1000);

		s = await open();
		expect(titles(s)).toEqual(['Milk']);
		expect(Object.keys(server.todos)).toEqual(['old']);

		server.onWrite = server.onSync = null;
		window.dispatchEvent(new Event('online'));
		await tick(5000);
		expect(Object.keys(server.todos)).toEqual(['a']);
		expect(titles(s)).toEqual(['Milk']);
	});

	it('sends a change that was still being saved when the tab closed', async () => {
		let s = await open();
		server.onWrite = held(noNetwork).reply; // never gets an answer
		s.put('todos', 'a', todo('Milk'));
		await tick(1000);

		server.onWrite = null;
		s = await open();
		await tick(5000);
		expect(server.todos.a?.title).toBe('Milk');
		expect(titles(s)).toEqual(['Milk']);
	});
});

describe('sync', () => {
	it('adds, updates and removes what changed elsewhere, then continues from the new cursor', async () => {
		Object.assign(server.todos, { a: todo('Same'), b: todo('Before'), c: todo('Gone') });
		const s = await open();
		const row = (id: string, title: string, deleted = false) => ({
			...todo(title),
			id,
			updatedAt: 2,
			deleted
		});
		server.onSync = () =>
			json({
				...server.full(),
				full: false,
				cursor: 2000,
				todos: [row('b', 'After'), row('c', 'Gone', true), row('d', 'New')]
			});
		await s.syncNow();
		expect(titles(s)).toEqual(['After', 'New', 'Same']);
		await s.syncNow();
		expect(server.syncs).toEqual([0, 1000, 2000]);
	});

	it('drops items missing from a full sync, but not unsent ones', async () => {
		server.todos.gone = todo('Gone');
		const s = await open();
		delete server.todos.gone;
		server.onWrite = noNetwork;
		s.put('todos', 'mine', todo('Unsent'));
		await tick();
		await s.syncNow();
		expect(titles(s)).toEqual(['Unsent']);
	});

	it('keeps an unsent edit when the server has an older copy', async () => {
		server.todos.a = todo('Older');
		const s = await open();
		s.put('todos', 'a', todo('Newer'), 500);
		await s.syncNow();
		expect(titles(s)).toEqual(['Newer']);
	});

	it('keeps an edit that was saved while an older sync was on its way', async () => {
		server.todos.a = todo('Older');
		const s = await open();
		const stale = server.full();
		const slow = held(() => json(stale));
		server.onSync = slow.reply;
		const syncing = s.syncNow();
		s.put('todos', 'a', todo('Newer'));
		s.put('todos', 'b', todo('Added'));
		await tick();
		expect(server.todos.a.title).toBe('Newer');
		slow.release();
		await syncing;
		expect(titles(s)).toEqual(['Added', 'Newer']);
	});
});

describe('accounts', () => {
	it('keeps changes when the session ends, without flooding the server, and sends them after signing in again', async () => {
		const s = await open();
		server.onWrite = server.onSync = signedOut;
		s.put('todos', 'a', todo('Milk'));
		await tick(4000);
		expect(s.status.signedOut).toBe(true);
		expect(server.writes).toHaveLength(1);

		server.onWrite = server.onSync = null;
		await tick(30_000);
		expect(server.todos.a?.title).toBe('Milk');
		expect(s.status.signedOut).toBe(false);
	});

	it('clears the previous person’s to-dos and unsent changes when someone else signs in', async () => {
		server.todos.a = todo('Ann’s');
		let s = await open();
		server.onWrite = noNetwork;
		s.put('todos', 'b', todo('Ann’s unsent'));
		await tick(1000);

		server.onWrite = null;
		server.user = 'bob';
		server.todos.c = todo('Bob’s');
		s = await open();
		await tick(10_000);
		expect(titles(s)).toEqual(['Bob’s']);
		expect(Object.keys(server.accounts.bob)).toEqual(['c']);
		expect(JSON.stringify(localStorage)).not.toContain('Ann’s');
	});

	it('forgets what could be undone when someone else signs in', async () => {
		server.todos.a = todo('Ann’s');
		const s = await open();
		s.deleteTodo('a');
		await tick();
		server.user = 'bob';
		await s.syncNow();
		s.undoLast();
		await tick(1000);
		expect(titles(s)).toEqual([]);
		expect(server.accounts.bob ?? {}).toEqual({});
	});

	it('does not send one person’s changes to the next account in a tab left open', async () => {
		const s = await open();
		server.onWrite = server.onSync = signedOut;
		s.put('todos', 'a', todo('Ann’s'));
		await tick(1000);
		server.onWrite = server.onSync = null;
		server.user = 'bob'; // signed in from another tab
		await tick(60_000);
		expect(server.accounts.bob ?? {}).toEqual({});
		expect(titles(s)).toEqual([]);
	});

	it('does not requeue a save that fails after the account changed', async () => {
		const s = await open();
		const slow = held(noNetwork);
		server.onWrite = slow.reply;
		s.put('todos', 'a', todo('Ann’s'));
		await tick();
		server.user = 'bob';
		await s.syncNow();
		slow.release();
		server.onWrite = null;
		await tick(60_000);
		expect(server.accounts.bob ?? {}).toEqual({});
		expect(localStorage.getItem('kept-pending-v1')).not.toContain('Ann’s');
	});
});

describe('signing out', () => {
	const cached = () =>
		(localStorage.getItem('kept-cache-v1') ?? '') + (localStorage.getItem('kept-pending-v1') ?? '');
	const replace = vi.fn();

	beforeEach(() => {
		replace.mockClear();
		vi.stubGlobal('location', { origin: 'http://kept.test', href: 'http://kept.test/', replace });
	});

	/** Signs out, waits, and returns the messages shown. */
	async function leave(s: Store, discard = false) {
		const { toasts } = await import('./toast.svelte');
		const done = s.signOut(discard);
		await tick(3100);
		await done;
		return toasts;
	}

	it('saves unfinished typing first, then clears this browser', async () => {
		const s = await open();
		s.put('todos', 'a', todo('Milk'), 5000);
		await leave(s);
		expect(server.todos.a.title).toBe('Milk');
		expect(server.signOuts).toBe(1);
		expect(replace).toHaveBeenCalledWith('/login');
		await tick(1000);
		expect(cached()).not.toContain('Milk');
	});

	it.each([
		['the network is down', noNetwork],
		['the server fails', () => json({}, 500)]
	])('keeps everything and says so when %s', async (_, reply) => {
		server.todos.a = todo('Milk');
		const s = await open();
		await tick(400);
		server.onSignOut = reply;
		const toasts = await leave(s);
		expect(server.signOuts).toBe(1);
		expect(toasts.map((t) => t.msg).join()).toContain('Could not sign out');
		expect(replace).not.toHaveBeenCalled();
		expect(cached()).toContain('Milk');
	});

	it('stays signed in while a change cannot be saved, and saves it later', async () => {
		const s = await open();
		server.onWrite = noNetwork;
		s.put('todos', 'a', todo('Milk'));
		const toasts = await leave(s);
		expect(toasts.map((t) => t.msg).join()).toContain('could not be saved');
		expect(server.signOuts).toBe(0);
		expect(replace).not.toHaveBeenCalled();
		expect(cached()).toContain('Milk');

		server.onWrite = null;
		await tick(5000);
		expect(server.todos.a.title).toBe('Milk');
	});

	it('does not lose a change that the server never answers', async () => {
		const s = await open();
		server.onWrite = held(noNetwork).reply;
		s.put('todos', 'a', todo('Milk'));
		await leave(s);
		expect(server.signOuts).toBe(0);
		expect(cached()).toContain('Milk');
	});

	it('sends a waiting change at once when the connection is back', async () => {
		const s = await open();
		server.onWrite = noNetwork;
		s.put('todos', 'a', todo('Milk'));
		await tick(100);
		server.onWrite = null;
		await leave(s);
		expect(server.todos.a.title).toBe('Milk');
		expect(replace).toHaveBeenCalledWith('/login');
	});

	it('discards unsaved changes only when asked to', async () => {
		const s = await open();
		server.onWrite = noNetwork;
		s.put('todos', 'a', todo('Milk'));
		const toasts = await leave(s);
		const { action } = toasts.at(-1)!;
		expect(action?.label).toBe('Sign out anyway');
		action!.fn();
		await tick(6000);
		expect(server.signOuts).toBe(1);
		expect(replace).toHaveBeenCalledWith('/login');
		expect(cached()).not.toContain('Milk');
	});
});

describe('undo', () => {
	const project = (areaId: string | null = null) => ({
		...PROJECT_DEFAULTS,
		title: 'Garden',
		order: 7,
		areaId
	});
	const area = { ...AREA_DEFAULTS, title: 'Home', order: 3 };
	const copy = (s: Store) => JSON.parse(JSON.stringify(s.data)) as Store['data'];

	it('brings back a project with its open, logged and note items, here and on the server', async () => {
		const s = await open();
		s.put('areas', 'home', area);
		s.put('projects', 'p', project('home'));
		s.put('todos', 'open', { ...todo('Dig'), projectId: 'p', order: 2 });
		s.put('todos', 'done', { ...todo('Buy'), projectId: 'p', status: 'done', completedAt: 5 });
		s.put('todos', 'note', { ...todo('Soil'), projectId: 'p', type: 'note' });
		s.put('todos', 'other', todo('Unrelated'));
		await tick();
		const before = copy(s);
		const { count, undo } = s.deleteProject('p');
		await tick();
		expect(count).toBe(3);
		expect(s.data.projects).toEqual({});
		expect(titles(s)).toEqual(['Unrelated']);
		// The stand-in server keeps every kind together.
		expect(Object.keys(server.todos).sort()).toEqual(['home', 'other']);

		server.writes = [];
		undo();
		await tick();
		expect(copy(s)).toEqual(before);
		expect(server.writes.map((w) => `${w.method} ${w.path}`).sort()).toEqual([
			'PUT /api/projects/p',
			'PUT /api/todos/done',
			'PUT /api/todos/note',
			'PUT /api/todos/open'
		]);
	});

	it('brings back a project without its area if that is gone too', async () => {
		const s = await open();
		s.put('areas', 'home', area);
		s.put('projects', 'p', project('home'));
		const { undo } = s.deleteProject('p');
		s.deleteArea('home');
		undo();
		expect(s.data.projects.p.areaId).toBe(null);
	});

	it('brings back an area with its projects and to-dos', async () => {
		const s = await open();
		s.put('areas', 'home', area);
		s.put('projects', 'p', project('home'));
		s.put('todos', 'a', { ...todo('Clean'), areaId: 'home' });
		const before = copy(s);
		const { undo } = s.deleteArea('home');
		expect(s.data.areas).toEqual({});
		expect([s.data.projects.p.areaId, s.data.todos.a.areaId]).toEqual([null, null]);
		undo();
		expect(copy(s)).toEqual(before);
	});

	it('keeps changes made between deleting an area and undoing it', async () => {
		const s = await open();
		s.put('areas', 'home', area);
		s.put('areas', 'work', { ...area, title: 'Work' });
		s.put('projects', 'p', project('home'));
		for (const id of ['moved', 'inboxed', 'renamed', 'gone'])
			s.put('todos', id, { ...todo(id), areaId: 'home' });
		const { undo } = s.deleteArea('home');
		s.patch('projects', 'p', { areaId: 'work' });
		s.patch('todos', 'moved', { projectId: 'p' });
		s.patch('todos', 'inboxed', { inbox: true });
		s.patch('todos', 'renamed', { title: 'New name' });
		s.remove('todos', 'gone');
		undo();
		expect(s.data.projects.p.areaId).toBe('work');
		expect(s.data.todos.moved).toMatchObject({ projectId: 'p', areaId: null });
		expect(s.data.todos.inboxed).toMatchObject({ inbox: true, areaId: null });
		expect(s.data.todos.renamed).toMatchObject({ title: 'New name', areaId: 'home' });
		expect(s.data.todos.gone).toBeUndefined();
	});
});

describe('a copy cached by an older version', () => {
	const cached = (data: object) =>
		localStorage.setItem('kept-cache-v1', JSON.stringify({ cursor: 500, userId: 'ann', data }));

	it('gets everything again when it has no headings yet', async () => {
		cached({ todos: {}, projects: {}, areas: {} });
		await open();
		expect(server.syncs).toEqual([0]);
	});
	it('only gets what changed when it is complete', async () => {
		cached({ todos: {}, projects: {}, areas: {}, headings: {} });
		await open();
		expect(server.syncs).toEqual([500]);
	});
});
