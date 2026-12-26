import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	AREA_DEFAULTS,
	HEADING_DEFAULTS,
	PROJECT_DEFAULTS,
	TODO_DEFAULTS,
	type Repeat,
	type TrashResponse
} from '../types';
import { TOMBSTONE_TTL } from './db';
import { startApp } from './test-app';
import { settled } from './test-workers';

type App = Awaited<ReturnType<typeof startApp>>;
type Person = Awaited<ReturnType<App['signIn']>>;
let app: App;
let ann: Person;
let bob: Person;

const todo = (title: string) => ({ ...TODO_DEFAULTS, title });
const rows = async (table: string) =>
	(await app.db.prepare(`select * from ${table} order by user_id, id`).all()).results;

beforeAll(async () => {
	app = await startApp();
	ann = await app.signIn('ann@example.com');
	bob = await app.signIn('bob@example.com');
});
afterAll(() => app?.dispose());
beforeEach(async () => {
	await settled();
	for (const t of ['todos', 'projects', 'areas', 'headings'])
		await app.db.prepare(`delete from ${t}`).run();
});

describe('signed out', () => {
	it.each([
		['GET', '/api/sync'],
		['PUT', '/api/todos/a'],
		['DELETE', '/api/todos/a'],
		['GET', '/api/trash'],
		['DELETE', '/api/trash?upTo=9999999999999']
	])('answers 401 to %s %s', async (method, path) => {
		await ann.put('todos/a', todo('Mine'));
		const before = await rows('todos');
		const res = await app.request(`http://kept.test${path}`, {
			method,
			headers: { 'content-type': 'application/json' },
			body: method === 'PUT' ? JSON.stringify(todo('Hacked')) : undefined
		});
		expect(res.status).toBe(401);
		expect(await rows('todos')).toEqual(before);
	});

	it('answers 401 to a made-up session cookie', async () => {
		const res = await app.request('http://kept.test/api/sync', {
			headers: { cookie: 'better-auth.session_token=made-up.signature' }
		});
		expect(res.status).toBe(401);
	});

	it('sends pages to the sign-in page', async () => {
		const res = await app.request('http://kept.test/');
		expect(res.status).toBe(303);
		expect(res.headers.get('location')).toBe('/login');
	});
});

describe('requests from other websites', () => {
	it.each(['application/x-www-form-urlencoded', 'text/plain', undefined])(
		'are refused with content type %s',
		async (type) => {
			await ann.put('todos/a', todo('Mine'));
			const res = await app.request('http://kept.test/api/todos/a', {
				method: 'DELETE',
				headers: { origin: 'https://elsewhere.test', ...(type ? { 'content-type': type } : {}) }
			});
			expect(res.status).toBe(403);
		}
	);
});

describe('each person only reaches their own items', () => {
	const docs = {
		todos: TODO_DEFAULTS,
		projects: PROJECT_DEFAULTS,
		areas: AREA_DEFAULTS,
		headings: { ...HEADING_DEFAULTS, projectId: 'p' }
	};

	it.each(['todos', 'projects', 'areas', 'headings'] as const)('for %s', async (kind) => {
		const doc = (title: string) => ({ ...docs[kind], title });
		await ann.put(`${kind}/same-id`, doc('Ann'));
		expect((await bob.sync())[kind]).toEqual([]);

		// Writing and deleting the same id only affects the writer's own row.
		await bob.put(`${kind}/same-id`, doc('Bob'));
		expect((await ann.sync())[kind].map((r) => r.title)).toEqual(['Ann']);
		expect((await bob.sync())[kind].map((r) => r.title)).toEqual(['Bob']);

		await bob.del(`${kind}/same-id`);
		expect((await ann.sync())[kind].map((r) => r.title)).toEqual(['Ann']);
		expect((await ann.sync(Date.now() - 60_000))[kind].map((r) => r.deleted)).toEqual([false]);
	});

	it('ignores a user id sent in the body', async () => {
		const { userId } = await ann.sync();
		await bob.put('todos/a', { ...todo('Planted'), userId, user_id: userId });
		expect((await ann.sync()).todos).toEqual([]);
	});
});

describe('saving', () => {
	it('returns every field as it was sent', async () => {
		const full = {
			...todo('Water the plants'),
			notes: 'Not the cactus 🌵',
			when: '2026-12-26',
			evening: true,
			reminder: '17:30',
			deadline: '2026-12-31',
			projectId: 'p1',
			areaId: 'a1',
			inbox: true,
			tags: ['home', 'weekly'],
			checklist: [{ id: 'c1', title: 'Kitchen', done: true }],
			status: 'done' as const,
			completedAt: 1700000000000,
			createdAt: 1600000000000,
			order: 1.5,
			todayOrder: -2.25,
			repeat: { freq: 'weekly' as const, interval: 2, mode: 'after' as const },
			spawnedId: 'next',
			inProgress: true
		};
		const project = {
			...PROJECT_DEFAULTS,
			title: 'Garden',
			notes: 'Back yard',
			areaId: 'a1',
			deadline: '2027-03-01',
			order: 3,
			createdAt: 5,
			view: 'board' as const
		};
		const area = { title: 'Home', order: 2, createdAt: 4 };
		await ann.put('todos/t', full);
		await ann.put('projects/p1', project);
		await ann.put('areas/a1', area);
		const res = await ann.sync();
		expect(res.todos[0]).toMatchObject({ id: 't', ...full });
		expect(res.projects[0]).toMatchObject({ id: 'p1', ...project });
		expect(res.areas[0]).toMatchObject({ id: 'a1', ...area });
	});

	it.each<Repeat>([
		{ freq: 'weekly', interval: 1, mode: 'fixed', on: [{ weekday: 0 }, { weekday: 5 }] },
		{
			freq: 'monthly',
			interval: 2,
			mode: 'fixed',
			on: [{ day: -1 }, { nth: 1, weekday: 1 }],
			day: '2026-12-31',
			early: 3,
			paused: true
		},
		{ freq: 'yearly', interval: 1, mode: 'fixed', on: [{ month: 2, day: 29 }], early: 0 }
	])('keeps every part of a repeat rule: $freq', async (repeat) => {
		await ann.put('todos/t', { ...todo('Bins'), repeat });
		expect((await ann.sync()).todos[0].repeat).toEqual(repeat);
	});

	it('brings a deleted item back when it is saved again (undo)', async () => {
		await ann.put('todos/a', todo('Back'));
		await ann.del('todos/a');
		expect((await ann.sync()).todos).toEqual([]);
		await ann.put('todos/a', todo('Back'));
		expect((await ann.sync()).todos.map((t) => t.title)).toEqual(['Back']);
	});

	it.each([
		['text that is not JSON', 'todos/a', '{oops', 400],
		['a list', 'todos/a', [], 400],
		['null', 'todos/a', 'null', 400],
		['a title that is not text', 'todos/a', { title: 5 }, 400],
		['a title that is too long', 'todos/a', { title: 'x'.repeat(1001) }, 400],
		['a bad date', 'todos/a', { when: 'tomorrow' }, 400],
		['a bad deadline', 'todos/a', { deadline: '26.12.2026' }, 400],
		['an unknown status', 'todos/a', { status: 'maybe' }, 400],
		['tags that are not a list', 'todos/a', { tags: 'home' }, 400],
		['a checklist item without an id', 'todos/a', { checklist: [{ title: 'x' }] }, 400],
		['an unknown repeat', 'todos/a', { repeat: { freq: 'hourly', interval: 1 } }, 400],
		['a repeat interval of zero', 'todos/a', { repeat: { freq: 'daily', interval: 0 } }, 400],
		...[
			{ freq: 'weekly', on: [{ weekday: 7 }] },
			{ freq: 'weekly', on: 'mon' },
			{ freq: 'monthly', on: [{ day: 0 }] },
			{ freq: 'monthly', on: [{ nth: 5, weekday: 1 }] },
			{ freq: 'monthly', on: [null] },
			{ freq: 'yearly', on: [{ day: 1 }] },
			{ freq: 'daily', early: -1 },
			{ freq: 'daily', day: 'monday' }
		].map((repeat): [string, string, object, number] => [
			`the repeat ${JSON.stringify(repeat)}`,
			'todos/a',
			{ repeat },
			400
		]),
		['a project id that is not an id', 'todos/a', { projectId: 'no spaces' }, 400],
		['a project start that is not a date', 'projects/a', { when: 'soon' }, 400],
		['a bad project deadline', 'projects/a', { deadline: 'soon' }, 400],
		['an area order that is not a number', 'areas/a', { order: 'first' }, 400],
		['a heading without a project', 'headings/a', { title: 'x' }, 400],
		['an invalid id', 'todos/a%20b', {}, 400],
		['an unknown collection', 'users/a', {}, 404],
		['a body over the size limit', 'todos/a', { notes: 'x'.repeat(256 * 1024) }, 413]
	])('refuses %s and keeps the saved copy', async (_, path, body, status) => {
		for (const k of ['todos', 'projects', 'areas']) await ann.put(`${k}/a`, { title: 'Saved' });
		const res = await ann.put(path, body);
		expect(res.status).toBe(status);
		expect(((await res.json()) as { error: string }).error).toBeTruthy();
		const now = await ann.sync();
		for (const k of ['todos', 'projects', 'areas'] as const)
			expect(now[k].map((r) => r.title)).toEqual(['Saved']);
	});
});

describe('trash', () => {
	const open = async (who: Person) =>
		(await (await who.call('GET', '/api/trash')).json()) as TrashResponse;
	const empty = (who: Person, upTo: number | string) =>
		who.call('DELETE', `/api/trash?upTo=${upTo}`);
	const later = () => new Promise((r) => setTimeout(r, 5));

	it('lists what was deleted with its contents, and nothing that is still there', async () => {
		const milk = { ...todo('Milk'), notes: 'Oat', tags: ['shop'], projectId: 'p', order: 4 };
		await ann.put('todos/a', milk);
		await ann.put('todos/live', todo('Live'));
		await ann.put('todos/blank', todo(''));
		await ann.put('todos/tagged', { ...todo(''), tags: ['x'] });
		await ann.put('projects/p', { ...PROJECT_DEFAULTS, title: 'Garden' });
		await ann.put('areas/h', { ...AREA_DEFAULTS, title: 'Home' });
		for (const x of ['todos/a', 'todos/blank', 'todos/tagged', 'projects/p', 'areas/h'])
			await ann.del(x);
		const t = await open(ann);
		expect(t.todos.map((r) => r.id).sort()).toEqual(['a', 'tagged']);
		expect(t.todos.find((r) => r.id === 'a')).toMatchObject(milk);
		expect(t.projects.map((r) => r.title)).toEqual(['Garden']);
		expect(t.areas.map((r) => r.title)).toEqual(['Home']);
	});

	it('has the headings of a deleted project, until it is emptied', async () => {
		const heading = {
			...HEADING_DEFAULTS,
			title: 'Secret',
			projectId: 'p',
			order: 3,
			archivedAt: 9
		};
		await ann.put('headings/h', heading);
		expect((await ann.sync()).headings[0]).toMatchObject(heading);
		await ann.del('headings/h');
		expect((await open(ann)).headings[0]).toMatchObject(heading);
		await empty(ann, Date.now());
		expect((await open(ann)).headings).toEqual([]);
		expect(JSON.stringify(await rows('headings'))).not.toContain('Secret');
	});

	it('is separate for each person, also when emptied', async () => {
		for (const who of [ann, bob]) {
			await who.put('todos/a', todo('Milk'));
			await who.del('todos/a');
		}
		await empty(ann, Date.now());
		expect((await open(ann)).todos).toEqual([]);
		expect((await open(bob)).todos.map((r) => r.title)).toEqual(['Milk']);
	});

	it('erases the contents when emptied, but still tells other devices about the deletion', async () => {
		await ann.put('todos/a', {
			...todo('Secret'),
			notes: 'Secret',
			tags: ['Secret'],
			checklist: [{ id: 'c', title: 'Secret', done: false }]
		});
		await ann.put('projects/p', { ...PROJECT_DEFAULTS, title: 'Secret', notes: 'Secret' });
		await ann.put('areas/h', { ...AREA_DEFAULTS, title: 'Secret' });
		await ann.put('todos/live', todo('Live'));
		for (const x of ['todos/a', 'projects/p', 'areas/h']) await ann.del(x);
		expect((await empty(ann, Date.now())).status).toBe(200);

		const left = [await rows('todos'), await rows('projects'), await rows('areas')];
		expect(JSON.stringify(left)).not.toContain('Secret');
		const seen = await ann.sync(Date.now() - 60_000);
		expect(seen.todos.map((r) => [r.id, r.deleted]).sort()).toEqual([
			['a', true],
			['live', false]
		]);
		expect(seen.todos.find((r) => r.id === 'live')?.title).toBe('Live');
		expect([seen.projects[0].deleted, seen.areas[0].deleted]).toEqual([true, true]);
	});

	it('keeps what was deleted after the list was loaded', async () => {
		await ann.put('todos/seen', todo('Seen'));
		await ann.put('todos/unseen', todo('Unseen'));
		await ann.del('todos/seen');
		const upTo = (await open(ann)).todos[0].updatedAt;
		await later();
		await ann.del('todos/unseen');
		await empty(ann, upTo);
		expect((await open(ann)).todos.map((r) => r.title)).toEqual(['Unseen']);
	});

	it.each(['', 'soon', '-1'])('refuses to empty without a proper time (%j)', async (upTo) => {
		await ann.put('todos/a', todo('Milk'));
		await ann.del('todos/a');
		expect((await empty(ann, upTo)).status).toBe(400);
		expect((await open(ann)).todos).toHaveLength(1);
	});

	it('leaves out what was deleted more than 30 days ago', async () => {
		await ann.put('todos/a', todo('Old'));
		await ann.del('todos/a');
		await app.db
			.prepare('update todos set updated_at = ?')
			.bind(Date.now() - TOMBSTONE_TTL - 1000)
			.run();
		expect((await open(ann)).todos).toEqual([]);
	});
});

describe('sync', () => {
	const at = (iso: string) => vi.setSystemTime(new Date(iso));
	beforeEach(() => {
		vi.useFakeTimers({ toFake: ['Date'] });
		return () => vi.useRealTimers();
	});
	/** The clock moves by days here, so sign in again once it has been set. */
	const signInAt = async (iso: string) => {
		at(iso);
		return app.signIn('ann@example.com');
	};

	it('keeps when a project starts', async () => {
		const me = await signInAt('2026-12-01T10:00:00Z');
		for (const when of [
			{ when: '2026-12-24', evening: true },
			{ when: 'someday', evening: false }
		]) {
			await me.put('projects/p', { ...PROJECT_DEFAULTS, title: 'Trip', ...when });
			expect((await me.sync()).projects[0]).toMatchObject(when);
		}
	});

	it('returns only what changed since the cursor, deletions included', async () => {
		const me = await signInAt('2026-12-01T10:00:00Z');
		await me.put('todos/old', todo('Old'));
		await me.put('todos/edited', todo('Before'));
		await me.put('todos/gone', todo('Gone'));
		at('2026-12-01T10:01:00Z');
		const first = await me.sync();
		expect(first.full).toBe(true);
		expect(first.todos).toHaveLength(3);

		at('2026-12-01T10:02:00Z');
		await me.put('todos/edited', todo('After'));
		await me.del('todos/gone');
		const next = await me.sync(first.cursor);
		expect(next.full).toBe(false);
		expect(next.todos.map((t) => [t.id, t.title, t.deleted]).sort()).toEqual([
			['edited', 'After', false],
			['gone', 'Gone', true]
		]);

		at('2026-12-01T10:03:00Z');
		expect((await me.sync((await me.sync()).cursor)).todos).toEqual([]);
	});

	it('does not skip a write that lands while a sync is running', async () => {
		const me = await signInAt('2026-12-01T10:00:00Z');
		const { cursor } = await me.sync();
		// Same moment as the sync, but the sync did not see it.
		await me.put('todos/racing', todo('Racing'));
		expect((await me.sync(cursor)).todos.map((t) => t.id)).toEqual(['racing']);
	});

	it('sends everything to a device that was away longer than deletions are kept', async () => {
		let me = await signInAt('2026-10-01T10:00:00Z');
		await me.put('todos/kept', todo('Kept'));
		await me.put('todos/gone', todo('Gone'));
		const { cursor } = await me.sync();
		await me.del('todos/gone');

		vi.setSystemTime(cursor + TOMBSTONE_TTL + 60_000);
		me = await app.signIn('ann@example.com');
		const res = await me.sync(cursor);
		expect(res.full).toBe(true);
		expect(res.todos.map((t) => t.id)).toEqual(['kept']);
	});

	it('purges only old deletions, and only for the person syncing', async () => {
		at('2026-10-01T10:00:00Z');
		await Promise.all(
			[await app.signIn('ann@example.com'), await app.signIn('bob@example.com')].map(async (p) => {
				await p.put('todos/live', todo('Live'));
				await p.put('todos/old-deleted', todo('x'));
				await p.del('todos/old-deleted');
			})
		);
		const me = await signInAt('2026-12-01T10:00:00Z');
		await me.put('todos/new-deleted', todo('y'));
		await me.del('todos/new-deleted');
		const { userId } = await me.sync();
		await settled();
		const left = await rows('todos');
		const ids = (mine: boolean) =>
			left.filter((r) => (r.user_id === userId) === mine).map((r) => r.id);
		expect(ids(true)).toEqual(['live', 'new-deleted']);
		expect(ids(false)).toEqual(['live', 'old-deleted']);
	});
});
