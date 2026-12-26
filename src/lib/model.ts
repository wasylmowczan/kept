// Pure rules: which list a to-do belongs to, how lists are grouped and ordered, how repeats roll forward.
import { addDays, addMonths, diffDays, ds, fmtLong, isDate, MOL, pd, WDL } from './dates';
import type { Area, Heading, Project, Repeat, Todo, WithId } from './types';

export interface Data {
	todos: Record<string, Todo>;
	projects: Record<string, Project>;
	areas: Record<string, Area>;
	headings: Record<string, Heading>;
}

export type BuiltinView =
	'inbox' | 'today' | 'upcoming' | 'anytime' | 'someday' | 'logbook' | 'notes' | 'trash';
export type View =
	| { type: BuiltinView }
	| { type: 'project'; id: string }
	| { type: 'area'; id: string }
	| { type: 'tag'; tag: string };

export const VIEWS: Record<
	BuiltinView,
	{ title: string; icon: string; color: string; key: string }
> = {
	inbox: { title: 'Inbox', icon: 'inbox', color: 'var(--c-inbox)', key: '1' },
	today: { title: 'Today', icon: 'star', color: 'var(--c-today)', key: '2' },
	upcoming: { title: 'Upcoming', icon: 'cal', color: 'var(--c-up)', key: '3' },
	anytime: { title: 'Anytime', icon: 'layers', color: 'var(--c-any)', key: '4' },
	someday: { title: 'Someday', icon: 'box', color: 'var(--c-some)', key: '5' },
	logbook: { title: 'Logbook', icon: 'log', color: 'var(--c-log)', key: '6' },
	notes: { title: 'Notes', icon: 'note', color: 'var(--c-notes)', key: '7' },
	trash: { title: 'Trash', icon: 'trash', color: 'var(--muted)', key: '' }
};
export const BUILTIN = Object.keys(VIEWS) as BuiltinView[];
export const isBuiltin = (v: View): v is { type: BuiltinView } => v.type in VIEWS;

export type T = WithId<Todo>;
export type P = WithId<Project>;
export type A = WithId<Area>;
export type H = WithId<Heading>;

export const list = <K extends keyof Data>(data: Data, kind: K) =>
	Object.keys(data[kind]).map((id) => ({ ...data[kind][id], id })) as unknown as WithId<
		Data[K][string]
	>[];

export const isOpen = (t: Todo) => t.status === 'open';
/** Notes never get a date or a checkbox and never move to the Logbook. */
export const isNote = (t: Todo) => t.type === 'note';
/** What decides when a to-do or a project shows up. */
export type Dated = Pick<Todo, 'when' | 'evening' | 'deadline'>;
export const scheduled = (t: Pick<Dated, 'when'>) => isDate(t.when);
export const isInbox = (t: Todo) => t.inbox && !t.projectId && !t.areaId && !t.when;
export const isToday = (t: Dated, td: string) =>
	(scheduled(t) && t.when! <= td) ||
	(isDate(t.deadline) && t.deadline <= td && t.when !== 'someday');
export const isEvening = (t: Dated, td: string) => t.evening && t.when === td;
/** The time of its reminder. Only counts together with a date. */
export const reminderOf = (t: Todo) => (scheduled(t) && !isNote(t) ? t.reminder : null);
export const isSomeday = (t: Pick<Dated, 'when'>) => t.when === 'someday';
export const isFuture = (t: Dated, td: string) => scheduled(t) && t.when! > td;
export const isAnytime = (t: Todo, td: string) => !isInbox(t) && !isSomeday(t) && !isFuture(t, td);
export const projectDone = (data: Data, pid: string | null) => {
	const p = pid ? data.projects[pid] : undefined;
	return p ? p.status !== 'open' : false;
};

/** Whether a project is parked in Someday or has not started yet. One that is due does not wait. */
export const isWaiting = (p: Dated, td: string) =>
	(isSomeday(p) || isFuture(p, td)) && !isToday(p, td);

export type OrderField = 'order' | 'todayOrder';
export const ordOf = (t: Todo, f: OrderField) =>
	f === 'todayOrder' ? (t.todayOrder ?? t.order) : t.order;
export const byField = (f: OrderField) => (a: Todo, b: Todo) => ordOf(a, f) - ordOf(b, f);
export const byOrder = (a: { order: number }, b: { order: number }) =>
	(a.order || 0) - (b.order || 0);

/** Open projects of an area in order; `null` for those outside any area. */
export const projectsIn = (data: Data, areaId: string | null) =>
	list(data, 'projects')
		.filter(
			(p) => p.status === 'open' && (p.areaId && data.areas[p.areaId] ? p.areaId : null) === areaId
		)
		.sort(byOrder);

/**
 * New order values that put `ids`, in that sequence, at position `at` among `others`. Usually only
 * the items themselves change; their neighbours are renumbered if there is no room between them.
 */
export function placeAmong(others: { id: string; order: number }[], ids: string[], at: number) {
	const prev = others[at - 1]?.order;
	const next = others[at]?.order;
	const n = ids.length;
	const orders = ids.map((_, i) => {
		if (prev !== undefined && next !== undefined) return prev + ((next - prev) * (i + 1)) / (n + 1);
		if (prev !== undefined) return prev + 1000 * (i + 1);
		if (next !== undefined) return next - 1000 * (n - i);
		return Date.now() + i;
	});
	const all = [prev ?? -Infinity, ...orders, next ?? Infinity];
	if (all.every((v, i) => !i || all[i - 1] < v))
		return Object.fromEntries(ids.map((id, i) => [id, orders[i]]));
	const seq = others.map((p) => p.id);
	seq.splice(at, 0, ...ids);
	return Object.fromEntries(seq.map((x, i) => [x, (i + 1) * 1000]));
}

/** Order values that put a project into an area at position `at`, counted without the project. */
export const placeProject = (data: Data, id: string, areaId: string | null, at: number) =>
	placeAmong(
		projectsIn(data, areaId).filter((p) => p.id !== id),
		[id],
		at
	);

/** Order values that put an area at position `at`, counted without the area itself. */
export const placeArea = (data: Data, id: string, at: number) =>
	placeAmong(
		list(data, 'areas')
			.filter((a) => a.id !== id)
			.sort(byOrder),
		[id],
		at
	);

/** The headings of a project in order, archived ones included. */
export const headingsIn = (data: Data, pid: string) =>
	list(data, 'headings')
		.filter((h) => h.projectId === pid)
		.sort(byOrder);

/** The id of the heading a to-do is under. Null if it has none, or it is gone or in another project. */
export function headingOf(data: Data, t: Todo) {
	const h = t.headingId ? data.headings[t.headingId] : undefined;
	return h && h.projectId === t.projectId && !isNote(t) ? t.headingId : null;
}

/** Whether a heading is out of the way: archived, with nothing left to do under it. */
export const isArchived = (data: Data, id: string) =>
	!!data.headings[id]?.archivedAt &&
	!Object.values(data.todos).some((t) => isOpen(t) && headingOf(data, t) === id);

/** The headings a project shows, and to-dos can be moved to. */
export const activeHeadings = (data: Data, pid: string) =>
	headingsIn(data, pid).filter((h) => !isArchived(data, h.id));

/** Order values that put a heading at position `at` among the others its project shows. */
export const placeHeading = (data: Data, id: string, pid: string, at: number) =>
	placeAmong(
		activeHeadings(data, pid).filter((h) => h.id !== id),
		[id],
		at
	);

/**
 * Where a project goes when moved one step up or down the sidebar: past its neighbour, or into the
 * next area once it reaches the edge of its own. Null when it is already at the end.
 */
export function stepProject(data: Data, id: string, dir: -1 | 1) {
	const groups = [null, ...list(data, 'areas').sort(byOrder)].map((a) => a?.id ?? null);
	const g = groups.findIndex((a) => projectsIn(data, a).some((p) => p.id === id));
	if (g < 0) return null;
	const own = projectsIn(data, groups[g]);
	const at = own.findIndex((p) => p.id === id) + dir;
	if (at >= 0 && at < own.length) return { areaId: groups[g], at };
	const to = groups[g + dir];
	if (to === undefined) return null;
	return { areaId: to, at: dir > 0 ? 0 : projectsIn(data, to).length };
}

/** The position of an area moved one step up or down, or null when it is already at the end. */
export function stepArea(data: Data, id: string, dir: -1 | 1) {
	const areas = list(data, 'areas').sort(byOrder);
	const at = areas.findIndex((a) => a.id === id) + dir;
	return at >= 0 && at < areas.length ? at : null;
}

export const isEmptyTodo = (t: Todo | undefined) =>
	!!t && !t.title.trim() && !t.notes.trim() && !t.checklist.length && !t.tags.length;

export function homeLabel(data: Data, t: Todo) {
	const p = t.projectId ? data.projects[t.projectId] : undefined;
	if (p) return p.title || 'New Project';
	const a = t.areaId ? data.areas[t.areaId] : undefined;
	if (a) return a.title || 'New Area';
	return '';
}

export function projStats(data: Data, pid: string) {
	let done = 0;
	let total = 0;
	for (const id in data.todos) {
		const t = data.todos[id];
		if (t.projectId !== pid || t.status === 'canceled' || isNote(t)) continue;
		total++;
		if (t.status === 'done') done++;
	}
	return { done, total, open: total - done };
}

export function allTags(data: Data) {
	const s = new Set<string>();
	for (const id in data.todos) data.todos[id].tags.forEach((t) => s.add(t));
	return [...s].sort((a, b) => a.localeCompare(b));
}

export function repeatLabel(r: Repeat | null) {
	if (!r) return '';
	const n = r.interval || 1;
	const u = {
		daily: ['Daily', 'days'],
		weekly: ['Weekly', 'weeks'],
		monthly: ['Monthly', 'months'],
		yearly: ['Yearly', 'years']
	}[r.freq];
	return (n === 1 ? u[0] : `Every ${n} ${u[1]}`) + (r.mode === 'after' ? ' after completion' : '');
}

export function stepDate(s: string, r: Repeat) {
	const n = Math.max(1, r.interval || 1);
	if (r.freq === 'daily') return addDays(s, n);
	if (r.freq === 'weekly') return addDays(s, 7 * n);
	if (r.freq === 'monthly') return addMonths(s, n);
	return addMonths(s, 12 * n);
}

/** The date of the next copy of a repeating to-do completed on `td`. */
export function nextOccurrence(t: Todo, td: string) {
	const r = t.repeat!;
	if (r.mode === 'after') return stepDate(td, r);
	let n = stepDate(scheduled(t) ? t.when! : td, r);
	for (let guard = 0; n <= td && guard < 5000; guard++) n = stepDate(n, r);
	return n;
}

/** The fields of the to-do that replaces a completed repeating one. */
export function nextCopy(t: Todo, td: string, now: number): Todo {
	const nd = nextOccurrence(t, td);
	const delta = diffDays(scheduled(t) ? t.when! : td, nd);
	return {
		...t,
		tags: [...t.tags],
		checklist: t.checklist.map((c) => ({ ...c, done: false })),
		repeat: t.repeat ? { ...t.repeat } : null,
		when: nd,
		deadline: isDate(t.deadline) ? addDays(t.deadline, delta) : null,
		inbox: false,
		status: 'open',
		completedAt: null,
		todayOrder: null,
		spawnedId: null,
		createdAt: now
	};
}

// -------------------------------------------------------------- changes
// Shared by the app and the MCP server, so both change a to-do in the same way.

/** Without a `reminder`, the one it has stays and moves along to the new date. Null removes it. */
export type WhenChoice =
	{ date: string; evening?: boolean; reminder?: string | null } | { someday: true } | null;

/** The fields that schedule a to-do, or take its date away. */
export function whenFields(p: WhenChoice): Partial<Todo> {
	if (!p) return { when: null, evening: false, reminder: null };
	if ('someday' in p) return { when: 'someday', evening: false, reminder: null, inbox: false };
	return {
		when: p.date,
		evening: !!p.evening,
		inbox: false,
		...(p.reminder === undefined ? {} : { reminder: p.reminder })
	};
}

/** The fields that schedule a project. */
export function projectWhen(p: WhenChoice): Pick<Project, 'when' | 'evening'> {
	const { when = null, evening = false } = whenFields(p);
	return { when, evening };
}

/** The fields that put an item in a project or area, or in neither. Only to-dos go to the Inbox. */
export function homeFields(
	t: Todo,
	home: { projectId: string; headingId?: string } | { areaId: string } | null
) {
	const none = { projectId: null, areaId: null, headingId: null, inbox: false };
	if (home) return { ...none, ...home, ...(isNote(t) ? { headingId: null } : {}) };
	return isNote(t) ? none : { ...none, inbox: true, when: null, evening: false, reminder: null };
}

/** Completing or canceling an open to-do. `copy` is the next one if it repeats, to save as `copyId`. */
export function complete(t: Todo, canceled: boolean, td: string, now: number, copyId: string) {
	const copy = t.repeat && !canceled ? nextCopy(t, td, now) : null;
	const fields: Partial<Todo> = {
		status: canceled ? 'canceled' : 'done',
		completedAt: now,
		spawnedId: copy ? copyId : null
	};
	return { fields, copy };
}

/** Reopening a to-do. `drop` is the id of its next copy, if that was not completed or renamed. */
export function reopen(data: Data, t: Todo) {
	const copy = t.spawnedId ? data.todos[t.spawnedId] : undefined;
	const fields: Partial<Todo> = { status: 'open', completedAt: null, spawnedId: null };
	return { fields, drop: copy && isOpen(copy) && copy.title === t.title ? t.spawnedId : null };
}

// ---------------------------------------------------------------- views

export interface Section {
	key: string;
	/** Rows can only be dragged between lists that share a scope. */
	scope: string;
	/** Dropping into this list sets the matching field (evening, or a board column). */
	section?: 'today' | 'evening' | BoardColumn;
	field: OrderField;
	dnd: boolean;
	showProject: boolean;
	showWhen: boolean;
	showStar: boolean;
	title?: string;
	eve?: boolean;
	link?: View;
	pie?: string;
	areaIcon?: boolean;
	day?: { num: number; label: string };
	/** Rendered even without items, so there is somewhere to drop. */
	keepEmpty?: boolean;
	/** In a project's list: the heading its to-dos are under, or null for those without one. */
	heading?: string | null;
	/** One of several groups by project or area; dropping an item here moves it to that home. */
	group?: boolean;
	items: T[];
	projectsList?: P[];
	loggedProjects?: P[];
	/** Rendered as a board column rather than a list. */
	board?: boolean;
}

export type BoardColumn = 'todo' | 'doing' | 'done';
export const BOARD_COLUMNS: { key: BoardColumn; title: string }[] = [
	{ key: 'todo', title: 'To Do' },
	{ key: 'doing', title: 'In Progress' },
	{ key: 'done', title: 'Done' }
];

/** Which board column a to-do belongs in. */
export const columnOf = (t: Todo): BoardColumn =>
	!isOpen(t) ? 'done' : t.inProgress ? 'doing' : 'todo';

export interface Built {
	sections: Section[];
	/** Fields for a to-do created in this view; null when the view cannot hold new to-dos. */
	defaults: Partial<Todo> | null;
	empty: [string, string] | null;
	/** True when the view is a project shown as a board. */
	board?: boolean;
}

export interface ViewOptions {
	showLogged: boolean;
	recentlyDone: Set<string>;
	/** To-dos that stay where they were (keyed to a section) until the view changes. */
	pinned: Map<string, string>;
}

const sec = (o: Partial<Section> & Pick<Section, 'key' | 'scope' | 'items'>): Section => ({
	field: 'order',
	dnd: true,
	showProject: false,
	showWhen: false,
	showStar: false,
	...o
});

/** What an item takes on when it is dropped into a project or area group. */
export const homeOf = (s: Section): Pick<Todo, 'projectId' | 'areaId' | 'headingId' | 'inbox'> => ({
	projectId: s.link?.type === 'project' ? s.link.id : null,
	areaId: s.link?.type === 'area' ? s.link.id : null,
	headingId: null,
	inbox: false
});

export function buildView(data: Data, view: View, td: string, opts: ViewOptions): Built {
	const r = buildSections(data, view, td, opts);
	const present = new Set<string>();
	r.sections.forEach((s) => s.items.forEach((t) => present.add(t.id)));
	opts.pinned.forEach((key, id) => {
		if (present.has(id) || !data.todos[id]) return;
		const s = r.sections.find((x) => x.key === key);
		if (!s) return;
		s.items = [...s.items, { ...data.todos[id], id }];
		if (s.dnd) s.items.sort(byField(s.field));
	});
	return r;
}

function buildSections(data: Data, view: View, td: string, opts: ViewOptions): Built {
	const visible = (t: T) =>
		(isOpen(t) && !projectDone(data, t.projectId)) || opts.recentlyDone.has(t.id);
	const all = list(data, 'todos');
	const visibleItems = all.filter(visible);
	const todos = visibleItems.filter((t) => !isNote(t));
	const notes = visibleItems.filter(isNote);
	/** Notes of a project or area, shown above its to-dos. Read from `all` so they stay visible in a completed project. */
	const notesSec = (key: string, match: (t: T) => boolean) =>
		sec({
			key: 'n:' + key,
			scope: 'n:' + key,
			title: 'Notes',
			items: all.filter((t) => isNote(t) && match(t)).sort(byOrder)
		});
	const areas = list(data, 'areas').sort(byOrder);
	const openProjects = list(data, 'projects')
		.filter((p) => p.status === 'open')
		.sort(byOrder);

	/** An undated to-do waits until its project starts. One with a date or deadline of its own does not. */
	const waitsWithProject = (t: T) => {
		const p = t.projectId ? data.projects[t.projectId] : undefined;
		return !!p && isWaiting(p, td) && !scheduled(t) && !isDate(t.deadline);
	};

	const groupByHome = (items: T[], prefix: string, showWhen: boolean) => {
		const out: Section[] = [];
		// One scope for all groups: dragging to another one moves the item there.
		const shared = { scope: prefix, group: true, showStar: true, showWhen };
		const loose = items.filter((t) => !t.projectId && !t.areaId).sort(byOrder);
		if (loose.length)
			out.push(
				sec({
					key: prefix + 'loose',
					items: loose,
					...shared
				})
			);
		const projSec = (p: P) => {
			const its = items.filter((t) => t.projectId === p.id).sort(byOrder);
			if (its.length)
				out.push(
					sec({
						key: prefix + p.id,
						title: p.title || 'New Project',
						link: { type: 'project', id: p.id },
						pie: p.id,
						items: its,
						...shared
					})
				);
		};
		openProjects.filter((p) => !p.areaId || !data.areas[p.areaId]).forEach(projSec);
		areas.forEach((a) => {
			const its = items.filter((t) => t.areaId === a.id && !t.projectId).sort(byOrder);
			if (its.length)
				out.push(
					sec({
						key: prefix + a.id,
						title: a.title || 'New Area',
						link: { type: 'area', id: a.id },
						areaIcon: true,
						items: its,
						...shared
					})
				);
			openProjects.filter((p) => p.areaId === a.id).forEach(projSec);
		});
		return out;
	};

	switch (view.type) {
		case 'inbox':
			return {
				sections: [
					sec({
						key: 'inbox',
						scope: 'inbox',
						keepEmpty: true,
						items: todos.filter(isInbox).sort(byOrder)
					})
				],
				defaults: { inbox: true },
				empty: [
					'Inbox is clear',
					'New to-dos without a project or date land here. Press N to add one.'
				]
			};
		case 'today': {
			const its = todos.filter((t) => isToday(t, td));
			const main = its.filter((t) => !isEvening(t, td)).sort(byField('todayOrder'));
			const eve = its.filter((t) => isEvening(t, td)).sort(byField('todayOrder'));
			const projects = openProjects.filter((p) => isToday(p, td));
			const eveProjects = projects.filter((p) => isEvening(p, td));
			const s = [
				sec({
					key: 'today',
					scope: 'today',
					section: 'today',
					field: 'todayOrder',
					items: main,
					projectsList: projects.filter((p) => !isEvening(p, td)),
					showProject: true
				})
			];
			if (eve.length || eveProjects.length)
				s.push(
					sec({
						key: 'evening',
						scope: 'today',
						section: 'evening',
						field: 'todayOrder',
						title: 'This Evening',
						eve: true,
						items: eve,
						projectsList: eveProjects,
						showProject: true
					})
				);
			return {
				sections: s,
				defaults: { when: td },
				empty: [
					'Nothing planned for today',
					'Press T on any selected to-do to bring it here, or N to add one.'
				]
			};
		}
		case 'upcoming': {
			const dateOf = (t: Dated) =>
				isFuture(t, td)
					? t.when!
					: !scheduled(t) && !isSomeday(t) && isDate(t.deadline) && t.deadline > td
						? t.deadline
						: null;
			const its = todos.filter((t) => dateOf(t));
			const projects = openProjects.filter((p) => dateOf(p));
			const s: Section[] = [];
			for (let i = 1; i <= 7; i++) {
				const d = addDays(td, i);
				const dd = pd(d);
				s.push(
					sec({
						key: 'up:' + d,
						// One scope for the week: dragging to another day reschedules.
						scope: 'upcoming',
						day: { num: dd.getDate(), label: i === 1 ? 'Tomorrow' : WDL[dd.getDay()] },
						items: its.filter((t) => dateOf(t) === d).sort(byOrder),
						projectsList: projects.filter((p) => dateOf(p) === d),
						showProject: true,
						keepEmpty: true
					})
				);
			}
			const isLater = (x: Dated) => dateOf(x)! > addDays(td, 7);
			const monthOf = (x: Dated) => dateOf(x)!.slice(0, 7);
			const byDate = (a: T | P, b: T | P) => dateOf(a)!.localeCompare(dateOf(b)!) || byOrder(a, b);
			const later = its.filter(isLater);
			const laterProjects = projects.filter(isLater);
			[...new Set([...later, ...laterProjects].map(monthOf))].sort().forEach((k) => {
				const [y, m] = k.split('-').map(Number);
				const title =
					(k === td.slice(0, 7) ? 'Rest of ' : '') +
					MOL[m - 1] +
					(y !== pd(td).getFullYear() ? ' ' + y : '');
				s.push(
					sec({
						key: 'upm:' + k,
						scope: 'upm:' + k,
						dnd: false,
						title,
						items: later.filter((t) => monthOf(t) === k).sort(byDate),
						projectsList: laterProjects.filter((p) => monthOf(p) === k).sort(byDate),
						showProject: true,
						showWhen: true
					})
				);
			});
			return { sections: s, defaults: { when: addDays(td, 1) }, empty: null };
		}
		case 'anytime':
			return {
				sections: groupByHome(
					todos.filter((t) => isAnytime(t, td) && !waitsWithProject(t)),
					'any:',
					true
				),
				defaults: {},
				empty: [
					'Nothing here yet',
					'Every to-do you could do now shows up here, grouped by project.'
				]
			};
		case 'someday':
			return {
				sections: [
					sec({
						key: 'some-projects',
						scope: 'some-projects',
						dnd: false,
						items: [],
						projectsList: openProjects.filter(isSomeday)
					}),
					...groupByHome(todos.filter(isSomeday), 'some:', false)
				],
				defaults: { when: 'someday' },
				empty: [
					'No someday ideas',
					'Park to-dos here when they are not for now. Press O on a selected to-do.'
				]
			};
		case 'logbook': {
			const groups: Record<string, { todos: T[]; projects: P[] }> = {};
			const g = (ms: number | null) =>
				(groups[ds(new Date(ms ?? 0))] ??= { todos: [], projects: [] });
			list(data, 'todos')
				.filter((t) => !isOpen(t))
				.sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0))
				.forEach((t) => g(t.completedAt).todos.push(t));
			list(data, 'projects')
				.filter((p) => p.status !== 'open')
				.forEach((p) => g(p.completedAt).projects.push(p));
			const s = Object.keys(groups)
				.sort()
				.reverse()
				.map((k) => {
					const n = diffDays(k, td);
					return sec({
						key: 'log:' + k,
						scope: 'log:' + k,
						dnd: false,
						title: n === 0 ? 'Today' : n === 1 ? 'Yesterday' : fmtLong(k),
						items: groups[k].todos,
						loggedProjects: groups[k].projects,
						showProject: true
					});
				});
			return {
				sections: s,
				defaults: null,
				empty: ['Logbook is empty', 'Completed to-dos and projects are kept here.']
			};
		}
		// Deleted items are not part of `data`; Trash.svelte loads and shows them.
		case 'trash':
			return { sections: [], defaults: null, empty: null };
		case 'project': {
			const pNotes = notesSec(view.id, (t) => t.projectId === view.id);
			if (data.projects[view.id]?.view === 'board') {
				// Board: every to-do in the project, by column. Done shows the most recent first.
				const inProject = all.filter(
					(t) => t.projectId === view.id && t.status !== 'canceled' && !isNote(t)
				);
				const columns = BOARD_COLUMNS.map(({ key, title }) => {
					const items = inProject.filter((t) => columnOf(t) === key);
					items.sort(
						key === 'done' ? (a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0) : byOrder
					);
					return sec({
						key: 'b:' + key,
						scope: 'board:' + view.id,
						section: key,
						title,
						items,
						board: true,
						keepEmpty: true,
						showWhen: true,
						showStar: true
					});
				});
				return {
					sections: [pNotes, ...columns],
					defaults: { projectId: view.id },
					empty: null,
					board: true
				};
			}
			const its = todos
				.filter((t) => t.projectId === view.id && (isOpen(t) || opts.recentlyDone.has(t.id)))
				.sort(byOrder);
			// One scope for all groups: dragging to another one moves the to-do under that heading.
			const group = (key: string, heading: string | null, title?: string) =>
				sec({
					key,
					scope: 'p:' + view.id,
					heading,
					title,
					keepEmpty: true,
					items: its.filter((t) => headingOf(data, t) === heading),
					showWhen: true,
					showStar: true
				});
			const headings = headingsIn(data, view.id);
			// One that was just completed keeps its place until the view changes, and so does its heading.
			const shown = headings.filter(
				(h) => !h.archivedAt || its.some((t) => headingOf(data, t) === h.id)
			);
			const s = [
				pNotes,
				group('p:' + view.id, null),
				...shown.map((h) => group('ph:' + h.id, h.id, h.title || 'New Heading'))
			];
			if (opts.showLogged) {
				const archived = headings.filter((h) => !shown.includes(h));
				const finished = all
					.filter((t) => t.projectId === view.id && !isOpen(t) && !opts.recentlyDone.has(t.id))
					.sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0));
				for (const h of archived)
					s.push(
						sec({
							key: 'pa:' + h.id,
							scope: 'pa:' + h.id,
							dnd: false,
							heading: h.id,
							title: h.title || 'New Heading',
							keepEmpty: true,
							items: finished.filter((t) => headingOf(data, t) === h.id)
						})
					);
				const lg = finished.filter((t) => !archived.some((h) => h.id === headingOf(data, t)));
				if (lg.length)
					s.push(
						sec({
							key: 'pl:' + view.id,
							scope: 'pl:' + view.id,
							dnd: false,
							title: 'Logged',
							items: lg
						})
					);
			}
			return { sections: s, defaults: { projectId: view.id }, empty: null };
		}
		case 'area': {
			const projectsList = openProjects.filter((p) => p.areaId === view.id);
			const its = todos.filter((t) => t.areaId === view.id && !t.projectId).sort(byOrder);
			return {
				sections: [
					notesSec(view.id, (t) => t.areaId === view.id && !t.projectId),
					sec({
						key: 'a:' + view.id,
						scope: 'a:' + view.id,
						keepEmpty: true,
						items: its,
						projectsList,
						showWhen: true,
						showStar: true
					})
				],
				defaults: { areaId: view.id },
				empty: null
			};
		}
		case 'tag':
			return {
				sections: [
					sec({
						key: 'tag:' + view.tag,
						scope: 'tag:' + view.tag,
						items: visibleItems.filter((t) => t.tags.includes(view.tag)).sort(byOrder),
						showProject: true,
						showWhen: true,
						showStar: true
					})
				],
				defaults: { tags: [view.tag] },
				empty: ['No open to-dos or notes with this tag', '']
			};
		case 'notes':
			return {
				sections: groupByHome(notes, 'notes:', false),
				defaults: { type: 'note' },
				empty: [
					'No notes yet',
					'Notes are for things worth keeping: ideas, references, how-tos. They never get checked off. Press N to add one.'
				]
			};
	}
}

/** Where a to-do lives, for Quick Find. */
export function homeView(data: Data, id: string, td: string): View {
	const t = data.todos[id];
	if (!isOpen(t)) return { type: 'logbook' };
	if (t.projectId && data.projects[t.projectId]) return { type: 'project', id: t.projectId };
	if (t.areaId && data.areas[t.areaId]) return { type: 'area', id: t.areaId };
	if (isNote(t)) return { type: 'notes' };
	if (isInbox(t)) return { type: 'inbox' };
	if (isToday(t, td)) return { type: 'today' };
	if (isSomeday(t)) return { type: 'someday' };
	if (isFuture(t, td)) return { type: 'upcoming' };
	return { type: 'anytime' };
}
