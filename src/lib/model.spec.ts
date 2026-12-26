import { describe, expect, it } from 'vitest';
import {
	activeHeadings,
	buildView,
	headingOf,
	homeFields,
	homeOf,
	homeView,
	isAnytime,
	isInbox,
	isToday,
	isWaiting,
	nextCopy,
	whenFields,
	nextOccurrence,
	placeAmong,
	placeArea,
	placeHeading,
	placeProject,
	projectsIn,
	projectWhen,
	projStats,
	stepArea,
	stepProject,
	type Data
} from './model';
import {
	AREA_DEFAULTS,
	HEADING_DEFAULTS,
	PROJECT_DEFAULTS,
	TODO_DEFAULTS,
	type Project,
	type Todo
} from './types';

const td = '2026-10-12';
const todo = (o: Partial<Todo>): Todo => ({ ...TODO_DEFAULTS, ...o });
const opts = () => ({
	showLogged: false,
	recentlyDone: new Set<string>(),
	pinned: new Map<string, string>()
});

describe('classification', () => {
	it('puts undated, homeless to-dos in the Inbox only', () => {
		const t = todo({ inbox: true });
		expect(isInbox(t)).toBe(true);
		expect(isAnytime(t, td)).toBe(false);
	});
	it('shows overdue dates and due deadlines in Today', () => {
		expect(isToday(todo({ when: '2026-10-01' }), td)).toBe(true);
		expect(isToday(todo({ deadline: td }), td)).toBe(true);
		expect(isToday(todo({ when: 'someday', deadline: td }), td)).toBe(false);
		expect(isToday(todo({ when: '2026-10-13' }), td)).toBe(false);
	});
});

describe('reminders', () => {
	const t = todo({ when: td, reminder: '17:30' });
	it('move along to another date', () => {
		expect({ ...t, ...whenFields({ date: '2026-10-20' }) }.reminder).toBe('17:30');
		expect(whenFields({ date: td, reminder: '08:00' }).reminder).toBe('08:00');
	});
	it('go away with the date', () => {
		for (const fields of [whenFields(null), whenFields({ someday: true }), homeFields(t, null)])
			expect(fields).toMatchObject({ reminder: null });
	});
});

describe('repeats', () => {
	it('keeps a fixed schedule and skips missed occurrences', () => {
		const t = todo({ when: '2026-09-28', repeat: { freq: 'weekly', interval: 1, mode: 'fixed' } });
		expect(nextOccurrence(t, td)).toBe('2026-10-19');
	});
	it('counts from completion when mode is after', () => {
		const t = todo({ when: '2026-09-01', repeat: { freq: 'daily', interval: 3, mode: 'after' } });
		expect(nextOccurrence(t, td)).toBe('2026-10-15');
	});
	it('keeps the reminder on the next copy', () => {
		const repeat = { freq: 'daily', interval: 1, mode: 'fixed' } as const;
		const next = nextCopy(todo({ when: td, reminder: '08:00', repeat }), td, 1);
		expect(next).toMatchObject({ when: '2026-10-13', reminder: '08:00' });
	});
	it('moves the deadline with the date and resets the checklist', () => {
		const t = todo({
			when: td,
			deadline: '2026-10-14',
			status: 'done',
			checklist: [{ id: 'a', title: 'x', done: true }],
			repeat: { freq: 'monthly', interval: 1, mode: 'fixed' }
		});
		const c = nextCopy(t, td, 1);
		expect(c.when).toBe('2026-11-12');
		expect(c.deadline).toBe('2026-11-14');
		expect(c.status).toBe('open');
		expect(c.checklist[0].done).toBe(false);
	});
});

describe('buildView', () => {
	const data: Data = {
		areas: { home: { ...AREA_DEFAULTS, title: 'Home', order: 1 } },
		headings: {},
		projects: { p1: { ...PROJECT_DEFAULTS, title: 'Garden', areaId: 'home', order: 1 } },
		todos: {
			a: todo({ title: 'Inbox item', inbox: true, order: 1 }),
			b: todo({ title: 'Today item', when: td, order: 2 }),
			c: todo({ title: 'Evening item', when: td, evening: true, order: 3 }),
			d: todo({ title: 'Plant bulbs', projectId: 'p1', order: 4 }),
			e: todo({ title: 'Later', when: '2026-11-20', order: 5 }),
			f: todo({
				title: 'Done',
				status: 'done',
				completedAt: Date.parse('2026-10-12T10:00:00'),
				order: 6
			})
		}
	};
	const titles = (v: Parameters<typeof buildView>[1]) =>
		buildView(data, v, td, opts()).sections.map((s) => [
			s.title ?? s.key,
			s.items.map((t) => t.title)
		]);

	it('splits Today into day and evening', () => {
		expect(titles({ type: 'today' })).toEqual([
			['today', ['Today item']],
			['This Evening', ['Evening item']]
		]);
	});
	it('groups Anytime by project', () => {
		expect(titles({ type: 'anytime' })).toEqual([
			['any:loose', ['Today item', 'Evening item']],
			['Garden', ['Plant bulbs']]
		]);
	});
	it('puts far-off dates in a month group in Upcoming', () => {
		const s = buildView(data, { type: 'upcoming' }, td, opts()).sections;
		expect(s).toHaveLength(8);
		expect(s[7].title).toBe('November');
		expect(s[7].items.map((t) => t.title)).toEqual(['Later']);
	});
	it('keeps a pinned to-do in its section after it stops matching', () => {
		const o = opts();
		o.pinned.set('a', 'inbox');
		const moved = {
			...data,
			todos: { ...data.todos, a: { ...data.todos.a, when: '2026-10-20', inbox: false } }
		};
		expect(buildView(moved, { type: 'inbox' }, td, o).sections[0].items.map((t) => t.id)).toEqual([
			'a'
		]);
	});
});

describe('project board', () => {
	const board: Data = {
		areas: {},
		headings: {},
		projects: { p: { ...PROJECT_DEFAULTS, title: 'App', view: 'board' } },
		todos: {
			a: todo({ title: 'Idea', projectId: 'p', order: 2 }),
			b: todo({ title: 'Building', projectId: 'p', inProgress: true, order: 1 }),
			c: todo({
				title: 'Shipped',
				projectId: 'p',
				status: 'done',
				completedAt: 2,
				inProgress: true
			}),
			d: todo({ title: 'Older', projectId: 'p', status: 'done', completedAt: 1 }),
			e: todo({ title: 'Dropped', projectId: 'p', status: 'canceled', completedAt: 3 }),
			f: todo({ title: 'Elsewhere', order: 0 })
		}
	};
	it('splits a board project into To Do, In Progress and Done', () => {
		const r = buildView(board, { type: 'project', id: 'p' }, td, opts());
		expect(r.board).toBe(true);
		const cols = r.sections.filter((s) => s.board);
		expect(cols.map((s) => [s.title, s.items.map((t) => t.title)])).toEqual([
			['To Do', ['Idea']],
			['In Progress', ['Building']],
			['Done', ['Shipped', 'Older']]
		]);
	});
	it('keeps the list view for projects that are not boards', () => {
		const listData = { ...board, projects: { p: { ...board.projects.p, view: 'list' as const } } };
		const r = buildView(listData, { type: 'project', id: 'p' }, td, opts());
		expect(r.board).toBeUndefined();
		const main = r.sections.find((s) => s.key === 'p:p')!;
		expect(main.items.map((t) => t.title)).toEqual(['Building', 'Idea']);
	});
});

describe('notes', () => {
	const data: Data = {
		areas: { home: { ...AREA_DEFAULTS, title: 'Home', order: 1 } },
		headings: {},
		projects: { p: { ...PROJECT_DEFAULTS, title: 'App', view: 'board', order: 1 } },
		todos: {
			a: todo({ title: 'Task', projectId: 'p', order: 1 }),
			n1: todo({ type: 'note', title: 'Spec', projectId: 'p', order: 2 }),
			n2: todo({ type: 'note', title: 'Wifi password', areaId: 'home', order: 3 }),
			n3: todo({ type: 'note', title: 'Book list', order: 4, tags: ['read'] }),
			// A note that was once in the Inbox must not show up there.
			n4: todo({ type: 'note', title: 'Stray', inbox: true, order: 5 })
		}
	};
	const items = (v: Parameters<typeof buildView>[1]) =>
		buildView(data, v, td, opts()).sections.flatMap((s) => s.items.map((t) => t.title));

	it('keeps notes out of the date-based lists and the Logbook', () => {
		for (const type of ['inbox', 'today', 'upcoming', 'anytime', 'someday', 'logbook'] as const)
			expect(items({ type }).filter((t) => t !== 'Task')).toEqual([]);
	});
	it('lists every note in Notes, grouped by project and area', () => {
		const r = buildView(data, { type: 'notes' }, td, opts());
		expect(r.defaults).toEqual({ type: 'note' });
		expect(r.sections.map((s) => [s.title ?? s.key, s.items.map((t) => t.title)])).toEqual([
			['notes:loose', ['Book list', 'Stray']],
			['App', ['Spec']],
			['Home', ['Wifi password']]
		]);
	});
	it('shows a project’s notes above its board, not in a column', () => {
		const r = buildView(data, { type: 'project', id: 'p' }, td, opts());
		expect(r.sections[0].title).toBe('Notes');
		expect(r.sections[0].items.map((t) => t.title)).toEqual(['Spec']);
		expect(r.sections.filter((s) => s.board).flatMap((s) => s.items.map((t) => t.title))).toEqual([
			'Task'
		]);
	});
	it('shows an area’s notes and finds notes by tag', () => {
		expect(items({ type: 'area', id: 'home' })).toEqual(['Wifi password']);
		expect(items({ type: 'tag', tag: 'read' })).toEqual(['Book list']);
	});
	it('leaves notes out of project progress', () => {
		expect(projStats(data, 'p')).toEqual({ done: 0, total: 1, open: 1 });
	});
	it('sends Quick Find to the note’s home', () => {
		expect(homeView(data, 'n1', td)).toEqual({ type: 'project', id: 'p' });
		expect(homeView(data, 'n3', td)).toEqual({ type: 'notes' });
	});
});

describe('placing projects', () => {
	const make = (orders: Record<string, [string | null, number]>): Data => ({
		todos: {},
		areas: { a: { ...AREA_DEFAULTS, title: 'A' }, b: { ...AREA_DEFAULTS, title: 'B' } },
		headings: {},
		projects: Object.fromEntries(
			Object.entries(orders).map(([id, [areaId, order]]) => [
				id,
				{ ...PROJECT_DEFAULTS, areaId, order }
			])
		)
	});
	const place = (d: Data, id: string, areaId: string | null, at: number) => {
		for (const [k, order] of Object.entries(placeProject(d, id, areaId, at))) {
			d.projects[k].order = order;
			if (k === id) d.projects[k].areaId = areaId;
		}
		return projectsIn(d, areaId).map((p) => p.id);
	};

	it('moves a project into another area at the chosen position', () => {
		const d = make({ x: ['a', 1], y: ['b', 1], z: ['b', 2] });
		expect(place(d, 'x', 'b', 1)).toEqual(['y', 'x', 'z']);
		expect(projectsIn(d, 'a')).toEqual([]);
	});
	it('reorders, reaches both ends, and moves out of any area', () => {
		const d = make({ x: ['a', 1], y: ['a', 2], z: ['a', 3] });
		expect(place(d, 'z', 'a', 0)).toEqual(['z', 'x', 'y']);
		expect(place(d, 'z', 'a', 2)).toEqual(['x', 'y', 'z']);
		expect(place(d, 'x', null, 0)).toEqual(['x']);
	});
	it('renumbers neighbours that share an order value', () => {
		const d = make({ x: ['a', 5], y: ['b', 0], z: ['b', 0] });
		expect(place(d, 'x', 'b', 1)).toEqual(['y', 'x', 'z']);
	});
	it('treats a project whose area is gone as outside any area', () => {
		expect(projectsIn(make({ x: ['gone', 1] }), null).map((p) => p.id)).toEqual(['x']);
	});
});

describe('placing areas', () => {
	const make = (orders: Record<string, number>): Data => ({
		todos: {},
		projects: {},
		headings: {},
		areas: Object.fromEntries(
			Object.entries(orders).map(([id, order]) => [id, { ...AREA_DEFAULTS, order }])
		)
	});
	const place = (d: Data, id: string, at: number) => {
		for (const [k, order] of Object.entries(placeArea(d, id, at))) d.areas[k].order = order;
		return Object.keys(d.areas).sort((a, b) => d.areas[a].order - d.areas[b].order);
	};

	it('moves an area to the start, the middle and the end', () => {
		const d = make({ a: 1, b: 2, c: 3 });
		expect(place(d, 'c', 0)).toEqual(['c', 'a', 'b']);
		expect(place(d, 'c', 1)).toEqual(['a', 'c', 'b']);
		expect(place(d, 'a', 2)).toEqual(['c', 'b', 'a']);
	});
	it('makes room between areas that share an order value', () => {
		expect(place(make({ a: 0, b: 0, c: 9 }), 'c', 1)).toEqual(['a', 'c', 'b']);
	});
});

describe('placing several items', () => {
	const others = [
		{ id: 'a', order: 100 },
		{ id: 'b', order: 200 }
	];
	const sorted = (r: Record<string, number>, rest = others) =>
		Object.entries({ ...Object.fromEntries(rest.map((o) => [o.id, o.order])), ...r })
			.sort((x, y) => x[1] - y[1])
			.map(([id]) => id);

	it('keeps their sequence at the top, between two items and at the end', () => {
		expect(sorted(placeAmong(others, ['x', 'y', 'z'], 0))).toEqual(['x', 'y', 'z', 'a', 'b']);
		expect(sorted(placeAmong(others, ['x', 'y', 'z'], 1))).toEqual(['a', 'x', 'y', 'z', 'b']);
		expect(sorted(placeAmong(others, ['x', 'y', 'z'], 2))).toEqual(['a', 'b', 'x', 'y', 'z']);
		expect(sorted(placeAmong([], ['x', 'y'], 0), [])).toEqual(['x', 'y']);
	});
	it('leaves the neighbours alone when there is room, and renumbers them when there is not', () => {
		expect(Object.keys(placeAmong(others, ['x', 'y'], 1))).toEqual(['x', 'y']);
		const tight = others.map((o) => ({ ...o, order: 5 }));
		expect(sorted(placeAmong(tight, ['x', 'y'], 1), tight)).toEqual(['a', 'x', 'y', 'b']);
	});
});

describe('groups by project and area', () => {
	const data: Data = {
		areas: { home: { ...AREA_DEFAULTS, title: 'Home', order: 1 } },
		headings: {},
		projects: { p1: { ...PROJECT_DEFAULTS, title: 'Garden', areaId: 'home', order: 1 } },
		todos: {
			a: todo({ order: 1 }),
			b: todo({ areaId: 'home', order: 2 }),
			c: todo({ projectId: 'p1', order: 3 })
		}
	};
	it('can be dragged between, and give an item their home', () => {
		const s = buildView(data, { type: 'anytime' }, td, opts()).sections;
		expect(new Set(s.map((x) => x.scope)).size).toBe(1);
		expect(s.map(homeOf)).toEqual([
			{ projectId: null, areaId: null, headingId: null, inbox: false },
			{ projectId: null, areaId: 'home', headingId: null, inbox: false },
			{ projectId: 'p1', areaId: null, headingId: null, inbox: false }
		]);
	});
});

describe('moving lists step by step', () => {
	const project = (areaId: string | null, order: number) => ({
		...PROJECT_DEFAULTS,
		areaId,
		order
	});
	const data: Data = {
		areas: { x: { ...AREA_DEFAULTS, order: 1 }, y: { ...AREA_DEFAULTS, order: 2 } },
		headings: {},
		projects: { loose: project(null, 1), a: project('x', 1), b: project('x', 2) },
		todos: {}
	};
	it('moves a project within its area, then into the next one', () => {
		expect(stepProject(data, 'a', 1)).toEqual({ areaId: 'x', at: 1 });
		expect(stepProject(data, 'b', 1)).toEqual({ areaId: 'y', at: 0 });
		expect(stepProject(data, 'a', -1)).toEqual({ areaId: null, at: 1 });
		expect(stepProject(data, 'loose', 1)).toEqual({ areaId: 'x', at: 0 });
		expect(stepProject(data, 'loose', -1)).toBeNull();
	});
	it('moves an area until it reaches the end', () => {
		expect(stepArea(data, 'x', 1)).toBe(1);
		expect(stepArea(data, 'x', -1)).toBeNull();
		expect(stepArea(data, 'y', 1)).toBeNull();
	});
});

describe('headings', () => {
	const heading = (title: string, order: number, o = {}) => ({
		...HEADING_DEFAULTS,
		projectId: 'p',
		title,
		order,
		...o
	});
	const make = (): Data => ({
		areas: {},
		projects: {
			p: { ...PROJECT_DEFAULTS, title: 'Trip' },
			q: { ...PROJECT_DEFAULTS, title: 'Other' }
		},
		headings: {
			pack: heading('Pack', 2),
			book: heading('Book', 1),
			old: heading('Old', 3, { archivedAt: 5 }),
			far: heading('Far', 1, { projectId: 'q' })
		},
		todos: {
			a: todo({ title: 'Socks', projectId: 'p', headingId: 'pack', order: 2 }),
			b: todo({ title: 'Hat', projectId: 'p', headingId: 'pack', order: 1 }),
			c: todo({ title: 'Loose', projectId: 'p', order: 9 }),
			d: todo({ title: 'Lost', projectId: 'p', headingId: 'gone', order: 10 }),
			e: todo({ title: 'Stray', projectId: 'p', headingId: 'far', order: 11 }),
			f: todo({
				title: 'Past',
				projectId: 'p',
				headingId: 'old',
				status: 'done',
				completedAt: 5
			}),
			n: todo({ title: 'Info', projectId: 'p', headingId: 'pack', type: 'note' })
		}
	});
	const groups = (data: Data, o = opts()) =>
		buildView(data, { type: 'project', id: 'p' }, td, o)
			.sections.filter((s) => s.title !== 'Notes')
			.map((s) => [s.title ?? '', s.items.map((t) => t.title)]);

	it('group a project in order, after the to-dos without a heading', () => {
		expect(groups(make())).toEqual([
			['', ['Loose', 'Lost', 'Stray']],
			['Book', []],
			['Pack', ['Hat', 'Socks']]
		]);
	});
	it('share one scope, so to-dos can be dragged between them', () => {
		const s = buildView(make(), { type: 'project', id: 'p' }, td, opts()).sections.slice(1);
		expect(new Set(s.map((x) => x.scope)).size).toBe(1);
		expect(s.map((x) => x.heading)).toEqual([null, 'book', 'pack']);
	});
	it('are only listed with the logged items once archived', () => {
		expect(groups(make(), { ...opts(), showLogged: true }).slice(3)).toEqual([['Old', ['Past']]]);
	});
	it('come back from the archive with an open to-do', () => {
		const data = make();
		data.todos.f.status = 'open';
		expect(groups(data).at(-1)).toEqual(['Old', ['Past']]);
		expect(activeHeadings(data, 'p').map((h) => h.title)).toEqual(['Book', 'Pack', 'Old']);
	});
	it('only count in their own project, and never for notes', () => {
		const data = make();
		expect(['a', 'c', 'd', 'e', 'n'].map((id) => headingOf(data, data.todos[id]))).toEqual([
			'pack',
			null,
			null,
			null,
			null
		]);
	});
	it('are left behind when a to-do moves', () => {
		const t = todo({ projectId: 'p', headingId: 'pack' });
		expect(homeFields(t, { projectId: 'q' }).headingId).toBe(null);
		expect(homeFields(t, { areaId: 'x' }).headingId).toBe(null);
		expect(homeFields(t, null).headingId).toBe(null);
		expect(homeFields(t, { projectId: 'q', headingId: 'far' }).headingId).toBe('far');
	});
	it('can be put anywhere among the ones on screen', () => {
		const data = make();
		expect(placeHeading(data, 'pack', 'p', 0).pack).toBeLessThan(1);
		expect(placeHeading(data, 'book', 'p', 1).book).toBeGreaterThan(2);
	});
	it('are ignored by the board', () => {
		const data = make();
		data.projects.p.view = 'board';
		expect(groups(data)[0]).toEqual(['To Do', ['Hat', 'Socks', 'Loose', 'Lost', 'Stray']]);
	});
});

describe('projects with dates', () => {
	const project = (title: string, o: Partial<Project> = {}) => ({
		...PROJECT_DEFAULTS,
		title,
		...o
	});
	const make = (projects: Record<string, Project>, todos: Record<string, Todo> = {}): Data => ({
		areas: {},
		headings: {},
		projects,
		todos
	});
	const shown = (data: Data, type: 'today' | 'upcoming' | 'someday' | 'anytime') =>
		buildView(data, { type }, td, opts())
			.sections.filter((s) => s.projectsList?.length)
			.map((s) => [s.key, s.projectsList!.map((p) => p.title)]);
	const all = make({
		plain: project('Plain'),
		now: project('Now', { when: td, order: 2 }),
		late: project('Late', { when: '2026-10-01', order: 1 }),
		eve: project('Eve', { when: td, evening: true }),
		due: project('Due', { deadline: td, order: 3 }),
		over: project('Overdue', { deadline: '2026-10-01', order: 4 }),
		soon: project('Soon', { when: '2026-10-14' }),
		ends: project('Ends', { deadline: '2026-10-14', order: 1 }),
		far: project('Far', { when: '2026-11-20' }),
		near: project('Nearer', { when: '2026-11-02', order: 5 }),
		some: project('Some', { when: 'someday' }),
		done: project('Done', { when: td, status: 'done' })
	});

	it('are in Today once they start or are due, also in the evening', () => {
		expect(shown(all, 'today')).toEqual([
			['today', ['Late', 'Now', 'Due', 'Overdue']],
			['evening', ['Eve']]
		]);
	});
	it('are in Upcoming on the day they start, or else are due', () => {
		expect(shown(all, 'upcoming')).toEqual([
			['up:2026-10-14', ['Soon', 'Ends']],
			['upm:2026-11', ['Nearer', 'Far']]
		]);
	});
	it('are in Someday when parked', () => {
		expect(shown(all, 'someday')).toEqual([['some-projects', ['Some']]]);
		expect(shown(all, 'anytime')).toEqual([]);
	});
	it('wait until they start, unless they are due', () => {
		const waiting = Object.keys(all.projects).filter((id) => isWaiting(all.projects[id], td));
		expect(waiting).toEqual(['soon', 'far', 'near', 'some']);
		expect(isWaiting(project('', { when: '2026-11-20', deadline: td }), td)).toBe(false);
	});
	it.each(['someday', '2026-11-20'])(
		'hide undated to-dos from Anytime while waiting (%s)',
		(when) => {
			const todos = {
				a: todo({ title: 'Undated', projectId: 'p' }),
				b: todo({ title: 'Today', projectId: 'p', when: td, order: 1 }),
				c: todo({ title: 'Deadline', projectId: 'p', deadline: '2026-10-20', order: 2 })
			};
			const anytime = (p: Project) =>
				buildView(make({ p }, todos), { type: 'anytime' }, td, opts()).sections.flatMap((s) =>
					s.items.map((t) => t.title)
				);
			expect(anytime(project('P', { when }))).toEqual(['Today', 'Deadline']);
			expect(anytime(project('P', { when: td }))).toEqual(['Undated', 'Today', 'Deadline']);
			const page = buildView(
				make({ p: project('P', { when }) }, todos),
				{ type: 'project', id: 'p' },
				td,
				opts()
			);
			expect(page.sections.flatMap((s) => s.items)).toHaveLength(3);
		}
	);
	it('take the same choices as to-dos', () => {
		expect(projectWhen({ date: td, evening: true })).toEqual({ when: td, evening: true });
		expect(projectWhen({ someday: true })).toEqual({ when: 'someday', evening: false });
		expect(projectWhen(null)).toEqual({ when: null, evening: false });
	});
});
