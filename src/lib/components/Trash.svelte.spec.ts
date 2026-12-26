import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { data, put, remove, status, syncNow, withoutUndo } from '../store.svelte';
import { toasts } from '../toast.svelte';
import {
	AREA_DEFAULTS,
	HEADING_DEFAULTS,
	KINDS,
	PROJECT_DEFAULTS,
	TODO_DEFAULTS,
	type Todo,
	type TrashResponse
} from '../types';
import { ui } from '../ui.svelte';
import Trash from './Trash.svelte';

const NOW = Date.now();
const minutes = (n: number) => NOW - n * 60_000;
const gone = (id: string, title: string, at: number, o: Partial<Todo> = {}) => ({
	...TODO_DEFAULTS,
	...o,
	id,
	title,
	updatedAt: at,
	deleted: true
});
const project = (at: number, areaId: string | null = null) => ({
	...PROJECT_DEFAULTS,
	id: 'p',
	title: 'Garden',
	order: 7,
	areaId,
	updatedAt: at,
	deleted: true
});

let page: ReturnType<typeof mount>;
let trash: TrashResponse;
let calls: string[];
let broken = false;

async function show(t: Partial<TrashResponse>) {
	trash = { userId: 'ann', todos: [], projects: [], areas: [], headings: [], ...t };
	page = mount(Trash, { target: document.body });
	await settle();
}
const settle = async () => {
	flushSync();
	await new Promise((r) => setTimeout(r));
	flushSync();
};
const lines = () =>
	[...document.querySelectorAll('li')].map((l) => l.querySelector('.name')!.textContent);
const button = (text: string) =>
	[...document.querySelectorAll('button')].find((b) =>
		(b.getAttribute('aria-label') ?? b.textContent!).trim().startsWith(text)
	)!;
async function click(text: string) {
	button(text).click();
	await settle();
}

beforeEach(async () => {
	calls = [];
	broken = false;
	vi.stubGlobal('scrollTo', () => {});
	vi.stubGlobal('fetch', async (path: string, init: RequestInit = {}) => {
		calls.push(`${init.method ?? 'GET'} ${path}`);
		if (path.startsWith('/api/sync'))
			return Response.json({
				userId: 'ann',
				cursor: 1,
				full: false,
				todos: [],
				projects: [],
				areas: [],
				headings: []
			});
		if (broken) throw new TypeError('Failed to fetch');
		if (path.startsWith('/api/trash') && init.method === 'DELETE')
			trash = { ...trash, todos: [], projects: [], areas: [], headings: [] };
		return Response.json(path === '/api/trash' ? trash : {});
	});
	// Changes are only sent once a sync has confirmed who is signed in.
	await syncNow();
});
afterEach(async () => {
	await unmount(page);
	withoutUndo(() => {
		for (const k of KINDS) for (const id of Object.keys(data[k])) remove(k, id);
	});
	await settle();
	vi.unstubAllGlobals();
});

describe('the Trash', () => {
	it('lists the newest first, with a project as one line', async () => {
		await show({
			todos: [
				gone('old', 'Old', minutes(90)),
				gone('in', 'Dig', minutes(60), { projectId: 'p' }),
				gone('earlier', 'Rake', minutes(70), { projectId: 'p' }),
				gone('new', '', minutes(1), { type: 'note', notes: 'x' })
			],
			projects: [project(minutes(60))]
		});
		expect(lines()).toEqual(['New Note', 'Garden', 'Rake', 'Old']);
		expect(document.body.textContent).toContain('Project with 1 item ·');
	});

	it('says when something was deleted', async () => {
		await show({ todos: [gone('a', 'Milk', NOW), gone('b', 'Eggs', minutes(24 * 60))] });
		expect([...document.querySelectorAll('.sub')].map((x) => x.textContent)).toEqual([
			'Deleted today',
			'Deleted yesterday'
		]);
	});

	it('restores a project with what was deleted with it, in place', async () => {
		put('areas', 'home', { ...AREA_DEFAULTS, title: 'Home' });
		await show({
			todos: [gone('in', 'Dig', minutes(60), { projectId: 'p', order: 3, status: 'done' })],
			projects: [project(minutes(60), 'home')]
		});
		await click('Restore Garden');
		expect(data.projects.p).toMatchObject({ title: 'Garden', order: 7, areaId: 'home' });
		expect(data.todos.in).toEqual({
			...TODO_DEFAULTS,
			title: 'Dig',
			projectId: 'p',
			order: 3,
			status: 'done'
		});
		expect(lines()).toEqual([]);
		toasts.at(-1)!.action!.fn();
		expect(ui.view).toEqual({ type: 'project', id: 'p' });
	});

	it('restores a to-do to its project, or to the Inbox when that is gone', async () => {
		put('projects', 'here', { ...PROJECT_DEFAULTS, title: 'Here' });
		await show({
			todos: [
				gone('a', 'Stays', minutes(1), { projectId: 'here' }),
				gone('b', 'Homeless', minutes(2), { projectId: 'p' }),
				gone('c', 'Idea', minutes(3), { projectId: 'p', type: 'note' })
			]
		});
		for (const t of ['Stays', 'Homeless', 'Idea']) await click('Restore ' + t);
		expect(data.todos.a).toMatchObject({ projectId: 'here', inbox: false });
		expect(data.todos.b).toMatchObject({ projectId: null, inbox: true });
		expect(data.todos.c).toMatchObject({ projectId: null, inbox: false });
	});

	it('is emptied on the second click, up to the newest item in the list', async () => {
		await show({ todos: [gone('a', 'Milk', minutes(5)), gone('b', 'Eggs', minutes(3))] });
		await click('Empty Trash');
		expect(calls.filter((c) => c.startsWith('DELETE'))).toEqual([]);
		await click('Click again');
		expect(calls).toContain(`DELETE /api/trash?upTo=${minutes(3)}`);
		expect(document.body.textContent).toContain('Trash is empty');
	});

	it('keeps the list and says so when emptying fails', async () => {
		await show({ todos: [gone('a', 'Milk', minutes(5))] });
		broken = true;
		await click('Empty Trash');
		await click('Click again');
		expect(lines()).toEqual(['Milk']);
		expect(toasts.at(-1)!.msg).toContain('Could not empty');
	});

	it('says when it cannot be loaded, and can try again', async () => {
		broken = true;
		await show({ todos: [gone('a', 'Milk', minutes(5))] });
		expect(document.body.textContent).toContain('could not be loaded');
		broken = false;
		await click('Try again');
		expect(lines()).toEqual(['Milk']);
	});

	it('does not wait for unsaved changes when the session has ended', async () => {
		status.saving = status.signedOut = true;
		broken = true;
		await show({});
		expect(document.body.textContent).toContain('could not be loaded');
		status.saving = status.signedOut = false;
	});

	it('never shows the items of someone who was signed in before', async () => {
		await show({ todos: [gone('a', 'Ann’s', minutes(5))] });
		status.user = 'bob';
		await settle();
		expect(document.body.textContent).not.toContain('Ann’s');
	});
});

describe('a project with headings', () => {
	it('comes back with them, and a heading deleted on its own is not listed', async () => {
		const heading = (id: string, at: number) => ({
			...HEADING_DEFAULTS,
			id,
			title: id,
			projectId: 'p',
			updatedAt: at,
			deleted: true
		});
		await show({
			projects: [project(minutes(5))],
			todos: [gone('a', 'Dig', minutes(5), { projectId: 'p', headingId: 'Spring' })],
			headings: [heading('Spring', minutes(5)), heading('Earlier', minutes(50))]
		});
		expect(lines()).toEqual(['Garden']);
		await click('Restore Garden');
		expect(Object.keys(data.headings)).toEqual(['Spring']);
		expect(data.todos.a).toMatchObject({ projectId: 'p', headingId: 'Spring' });
	});
});
