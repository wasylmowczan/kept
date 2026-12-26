import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays, today } from './dates';
import {
	AREA_DEFAULTS,
	HEADING_DEFAULTS,
	PROJECT_DEFAULTS,
	TODO_DEFAULTS,
	type Todo
} from './types';

type Store = typeof import('./store.svelte');
let s: Store;
let ui: (typeof import('./ui.svelte'))['ui'];
let toasts: (typeof import('./toast.svelte'))['toasts'];

const todo = (o: Partial<Todo> = {}): Todo => ({ ...TODO_DEFAULTS, title: 'Milk', ...o });
const copy = () => JSON.parse(JSON.stringify(s.data)) as Store['data'];
/** Ends the current action: what follows is a new undo step. */
const next = () => Promise.resolve();
const said = () => toasts.at(-1)?.msg;
async function add(id: string, o: Partial<Todo> = {}) {
	s.put('todos', id, todo(o));
	await next();
}

beforeEach(async () => {
	vi.stubGlobal('CSS', { escape: (x: string) => x }); // missing in jsdom
	vi.resetModules();
	localStorage.clear();
	s = await import('./store.svelte');
	({ ui } = await import('./ui.svelte'));
	({ toasts } = await import('./toast.svelte'));
	s.put('areas', 'home', { ...AREA_DEFAULTS, title: 'Home' });
	s.put('projects', 'p', { ...PROJECT_DEFAULTS, title: 'Garden', areaId: 'home' });
	s.put('projects', 'q', { ...PROJECT_DEFAULTS, title: 'House' });
	s.put('headings', 'h', { ...HEADING_DEFAULTS, title: 'Spring', projectId: 'p', order: 1 });
	s.put('headings', 'i', { ...HEADING_DEFAULTS, title: 'Autumn', projectId: 'p', order: 2 });
	await next();
});
afterEach(() => {
	document.body.innerHTML = '';
	vi.unstubAllGlobals();
});

describe('⌘Z', () => {
	it.each<[string, Partial<Todo>, () => void]>([
		['deleting', { projectId: 'p' }, () => s.deleteTodo('a')],
		['completing', {}, () => s.completeTodo('a')],
		['cancelling', {}, () => s.completeTodo('a', true)],
		['reopening', { status: 'done', completedAt: 5 }, () => s.completeTodo('a')],
		['moving to a project', { inbox: true }, () => s.dropOn(['a'], 'project:p')],
		['moving to the Inbox', { projectId: 'p', when: '2026-01-01' }, () => s.dropOn(['a'], 'inbox')],
		['rescheduling', { when: today(), evening: true }, () => s.setWhen('a', { someday: true })],
		[
			'removing a reminder',
			{ when: today(), reminder: '17:30' },
			() => s.setWhen('a', { date: today(), reminder: null })
		],
		['moving to Anytime', { when: today(), reminder: '17:30' }, () => s.dropOn(['a'], 'anytime')],
		['tagging', { tags: ['x'] }, () => s.patch('todos', 'a', { tags: ['x', 'y'] })],
		['a deadline', {}, () => s.patch('todos', 'a', { deadline: '2026-12-24' })],
		['turning into a note', { when: today(), tags: ['x'] }, () => s.setType('a', 'note')],
		['dropping on the Trash', { inbox: true }, () => s.dropOn(['a'], 'trash')],
		['deleting the project', { projectId: 'p' }, () => s.deleteProject('p')],
		['deleting the area', { areaId: 'home' }, () => s.deleteArea('home')],
		['completing the project', { projectId: 'p' }, () => s.completeProject('p')],
		['scheduling a project', {}, () => s.setProjectWhen('p', { date: today(), evening: true })],
		['dropping a project on Someday', {}, () => s.dropProjectOn('p', 'someday')],
		['moving under a heading', { inbox: true }, () => s.dropOn(['a'], 'heading:h')],
		['moving a heading', {}, () => s.moveHeading('h', 1)],
		['moving a heading away', { projectId: 'p', headingId: 'h' }, () => s.moveHeadingTo('h', 'q')],
		['archiving a heading', { projectId: 'p', headingId: 'h' }, () => s.archiveHeading('h')],
		['deleting a heading', { projectId: 'p', headingId: 'h' }, () => s.deleteHeading('h')],
		[
			'deleting a project with headings',
			{ projectId: 'p', headingId: 'h' },
			() => s.deleteProject('p')
		]
	])('takes back %s', async (_, start, act) => {
		await add('a', start);
		const before = copy();
		act();
		await next();
		expect(copy()).not.toEqual(before);
		s.undoLast();
		expect(copy()).toEqual(before);
	});

	it('goes back one action at a time, then says there is nothing left', async () => {
		await add('a');
		s.setWhen('a', { date: today() });
		await next();
		s.completeTodo('a');
		await next();
		s.undoLast();
		expect(s.data.todos.a).toMatchObject({ status: 'open', when: today() });
		s.undoLast();
		expect(s.data.todos.a.when).toBe(null);
		s.undoLast();
		expect(said()).toBe('Nothing to undo');
		expect(s.data.todos.a.title).toBe('Milk');
	});

	it('takes back an action on several items at once', async () => {
		await add('a');
		await add('b');
		const before = copy();
		s.dropOn(['a', 'b'], 'someday');
		await next();
		s.undoLast();
		expect(copy()).toEqual(before);
		expect(said()).toBe('Undid changes to 2 items');
	});

	it('removes the next copy of a repeating to-do, unless it was edited', async () => {
		const repeat = { freq: 'daily', interval: 1, mode: 'fixed' } as const;
		await add('a', { when: today(), repeat });
		const before = copy();
		s.completeTodo('a');
		await next();
		s.undoLast();
		expect(copy()).toEqual(before);

		s.completeTodo('a');
		await next();
		const spawned = s.data.todos.a.spawnedId!;
		s.patch('todos', spawned, { title: 'Oat milk' }, 500);
		s.undoLast();
		expect(s.data.todos.a.status).toBe('open');
		expect(s.data.todos[spawned].title).toBe('Oat milk');
	});

	it('takes back moving one of a series, and then moving the schedule too', async () => {
		const repeat = { freq: 'daily', interval: 7, mode: 'fixed', day: today() } as const;
		await add('a', { when: today(), repeat });
		const before = copy();
		const later = addDays(today(), 2);
		s.setWhen('a', { date: later });
		await next();
		expect(said()).toBe('The next one keeps its day');
		expect(s.data.todos.a.repeat!.day).toBe(today());
		toasts.at(-1)!.action!.fn();
		await next();
		expect(s.data.todos.a.repeat!.day).toBe(later);
		s.undoLast();
		s.undoLast();
		expect(copy()).toEqual(before);
	});

	it('only offers to move a schedule when a date changed', async () => {
		const repeat = { freq: 'daily', interval: 7, mode: 'fixed', day: today() } as const;
		await add('a', { when: addDays(today(), 2), repeat });
		const n = toasts.length;
		s.patchWhen('a', { order: 5 });
		s.patchWhen('a', { when: today() });
		await next();
		expect(toasts.length).toBe(n);
	});

	it('never deletes something new, or takes back typing', async () => {
		await add('a', { title: '' });
		s.patch('todos', 'a', { title: 'Written since' }, 500);
		await next();
		s.undoLast();
		expect(s.data.todos.a.title).toBe('Written since');
		expect(said()).toBe('Nothing to undo');
	});

	it('keeps what was changed since, here or on another device', async () => {
		await add('a', { inbox: true, tags: ['x'] });
		s.patch('todos', 'a', { tags: [], projectId: 'p', inbox: false });
		await next();
		// Arrives with a sync: no undo step.
		Object.assign(s.data.todos.a, { title: 'Oat milk', projectId: null, areaId: 'home' });
		s.undoLast();
		expect(s.data.todos.a).toMatchObject({
			title: 'Oat milk',
			tags: ['x'],
			projectId: null,
			areaId: 'home',
			inbox: false
		});
	});

	it('skips an action that has nothing left to take back', async () => {
		await add('a');
		await add('b');
		s.setWhen('a', { someday: true });
		await next();
		s.setWhen('b', { someday: true });
		await next();
		delete s.data.todos.b; // deleted on another device
		s.undoLast();
		expect(s.data.todos.a.when).toBe(null);
		expect(s.data.todos.b).toBeUndefined();
	});

	it('puts a to-do in the Inbox when its project is gone', async () => {
		await add('a', { projectId: 'p' });
		s.deleteTodo('a');
		await next();
		delete s.data.projects.p; // deleted on another device
		s.undoLast();
		expect(s.data.todos.a).toMatchObject({ projectId: null, inbox: true });
	});

	it('does not repeat what the Undo button already did', async () => {
		await add('a');
		s.setWhen('a', { someday: true });
		await next();
		s.deleteTodo('a');
		await next();
		const button = toasts.at(-1)!.action!;
		button.fn();
		expect(s.data.todos.a.when).toBe('someday');
		s.completeTodo('a');
		await next();
		button.fn(); // pressed twice
		expect(s.data.todos.a.status).toBe('done');
		s.undoLast();
		s.undoLast();
		expect(s.data.todos.a).toMatchObject({ status: 'open', when: null });
	});

	it('says what it brought back', async () => {
		await add('a', { projectId: 'p' });
		s.deleteTodo('a');
		await next();
		s.undoLast();
		expect(said()).toBe('Restored “Milk”');
		s.deleteProject('p');
		s.undoLast();
		expect(said()).toBe('Restored “Garden”');
	});
});

describe('the shortcut', () => {
	function press(target: Element, o: KeyboardEventInit = {}) {
		const e = new KeyboardEvent('keydown', {
			key: 'z',
			metaKey: true,
			bubbles: true,
			cancelable: true,
			...o
		});
		const heard = (x: Event) => ui.onKey(x as KeyboardEvent);
		window.addEventListener('keydown', heard);
		target.dispatchEvent(e);
		window.removeEventListener('keydown', heard);
		return e.defaultPrevented;
	}

	it('works with ⌘ and Ctrl, but leaves text fields and ⇧⌘Z alone', async () => {
		await add('a');
		s.setWhen('a', { date: addDays(today(), 1) });
		await next();
		const input = document.body.appendChild(document.createElement('input'));
		expect(press(input)).toBe(false);
		expect(press(document.body, { shiftKey: true, key: 'Z' })).toBe(false);
		expect(s.data.todos.a.when).not.toBe(null);
		expect(press(document.body, { metaKey: false, ctrlKey: true })).toBe(true);
		expect(s.data.todos.a.when).toBe(null);
	});

	it('does not bring back a new to-do that was closed while empty', async () => {
		ui.newTodo();
		await next();
		ui.closeCard();
		await next();
		expect(s.data.todos).toEqual({});
		press(document.body);
		expect(s.data.todos).toEqual({});
	});
});

describe('headings', () => {
	const inH = { projectId: 'p', headingId: 'h' };

	it('keep their to-dos when deleted, after the ones without a heading', async () => {
		await add('loose', { projectId: 'p', order: 50 });
		await add('two', { ...inH, order: 2 });
		await add('one', { ...inH, order: 1 });
		await add('done', { ...inH, order: 3, status: 'done', completedAt: 5 });
		expect(s.deleteHeading('h').count).toBe(3);
		expect(s.data.headings.h).toBeUndefined();
		const left = Object.entries(s.data.todos).sort(([, a], [, b]) => a.order - b.order);
		expect(left.map(([id]) => id)).toEqual(['loose', 'one', 'two', 'done']);
		expect(left.every(([, t]) => t.projectId === 'p' && !t.headingId)).toBe(true);
	});

	it('complete only their own open to-dos when archived', async () => {
		await add('mine', inH);
		await add('dropped', { ...inH, status: 'canceled', completedAt: 5 });
		await add('other', { projectId: 'p', headingId: 'i' });
		expect(s.archiveHeading('h').count).toBe(1);
		expect(s.data.todos.mine.status).toBe('done');
		expect(s.data.todos.dropped).toMatchObject({ status: 'canceled', completedAt: 5 });
		expect(s.data.todos.other.status).toBe('open');
		ui.go({ type: 'project', id: 'p' });
		expect(ui.built.sections.map((x) => x.heading).filter(Boolean)).toEqual(['i']);
	});

	it('take their to-dos along to another project', async () => {
		await add('a', inH);
		await add('done', { ...inH, status: 'done', completedAt: 5 });
		s.moveHeadingTo('h', 'q');
		expect(s.data.headings.h.projectId).toBe('q');
		for (const id of ['a', 'done'])
			expect(s.data.todos[id]).toMatchObject({ projectId: 'q', headingId: 'h' });
	});

	it('are left behind by a to-do that moves to another project', async () => {
		await add('a', inH);
		s.dropOn(['a'], 'project:q');
		expect(s.data.todos.a).toMatchObject({ projectId: 'q', headingId: null });
	});

	it('disappear again when they are not given a name', async () => {
		vi.stubGlobal('scrollTo', () => {});
		ui.go({ type: 'project', id: 'p' });
		ui.newHeading();
		const id = ui.editHeading!;
		expect(s.data.headings[id].projectId).toBe('p');
		ui.nameHeading(id, '  ');
		expect(s.data.headings[id]).toBeUndefined();
		// An existing one keeps its name.
		ui.nameHeading('h', '');
		expect(s.data.headings.h.title).toBe('Spring');
	});
});
