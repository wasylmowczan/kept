// View state, selection, popovers and keyboard shortcuts.
import { tick } from 'svelte';
import { today } from './dates';
import {
	activeHeadings,
	BUILTIN,
	buildView,
	homeOf,
	homeView,
	isArchived,
	isBuiltin,
	isEmptyTodo,
	isEvening,
	isNote,
	isOpen,
	ordOf,
	placeAmong,
	placeHeading,
	stepArea,
	stepProject,
	type OrderField,
	type Section,
	type View
} from './model';
import { itemId, itemsOf } from './motion';
import {
	completeTodo,
	data,
	deleteTodos,
	flushKey,
	moveArea,
	moveHeading,
	moveProject,
	norm,
	patch,
	patchWhen,
	pinned,
	put,
	recentlyDone,
	remove,
	say,
	setWhen,
	status,
	uid,
	undoLast,
	withoutUndo
} from './store.svelte';
import { toast } from './toast.svelte';
import type { Todo } from './types';

export type Pop =
	/** `ids` are all the to-dos it applies to, when there are several. */
	| { type: 'repeat' | 'move'; id: string; ids?: string[]; rect: DOMRect }
	| { type: 'when' | 'deadline'; id?: string; ids?: string[]; project?: string; rect: DOMRect }
	| { type: 'projArea'; project: string; rect: DOMRect }
	| { type: 'heading'; heading: string; rect: DOMRect }
	| { type: 'newlist'; rect: DOMRect };

const VIEW_KEY = 'kept-view';
const SLIM_KEY = 'kept-slim';
function loadSlim() {
	try {
		return localStorage.getItem(SLIM_KEY) === '1';
	} catch {
		return false;
	}
}
function loadView(): View {
	try {
		const v = JSON.parse(localStorage.getItem(VIEW_KEY) ?? 'null');
		if (v && typeof v.type === 'string') return v as View;
	} catch {
		/* ignore */
	}
	return { type: 'today' };
}

const esc = (s: string) => CSS.escape(s);
export const rowEl = (id: string) =>
	document.querySelector<HTMLElement>(`.row[data-id="${esc(id)}"], [data-card="${esc(id)}"]`);

class UI {
	rawView = $state<View>(loadView());
	private lead = $state<string | null>(null);
	/** Every selected item, `sel` included. */
	picked = $state.raw<ReadonlySet<string>>(new Set());
	/** Where a ⇧ selection starts. */
	private anchor: string | null = null;
	openId = $state<string | null>(null);
	focusField = $state<'title' | 'tags' | null>(null);
	pop = $state<Pop | null>(null);
	/** The heading whose name is being typed. */
	editHeading = $state<string | null>(null);
	modal = $state<'find' | 'help' | 'account' | null>(null);
	navOpen = $state(false);
	/** Sidebar hidden on wide screens. */
	slim = $state(loadSlim());
	tagFilter = $state<string | null>(null);
	showLogged = $state(false);
	td = $state(today());

	view: View = $derived.by(() => {
		const v = this.rawView;
		if (status.loaded && v.type === 'project' && !data.projects[v.id]) return { type: 'today' };
		if (status.loaded && v.type === 'area' && !data.areas[v.id]) return { type: 'today' };
		return v;
	});

	built = $derived(
		buildView(data, this.view, this.td, { showLogged: this.showLogged, recentlyDone, pinned })
	);

	/** Ids in on-screen order, for ↑/↓. */
	visible = $derived(
		this.built.sections.flatMap((s) =>
			(this.tagFilter ? s.items.filter((t) => t.tags.includes(this.tagFilter!)) : s.items).map(
				(t) => t.id
			)
		)
	);

	/** The selected item, or the one last added when there are several. */
	get sel() {
		return this.lead;
	}
	/** Selects this item only. */
	set sel(id: string | null) {
		this.lead = this.anchor = id;
		this.picked = new Set(id ? [id] : []);
	}

	/** Selected items, top to bottom. */
	get selected(): string[] {
		if (this.picked.size > 1) return this.visible.filter((id) => this.picked.has(id));
		return this.sel && data.todos[this.sel] ? [this.sel] : [];
	}

	/** What an action on `id` applies to: the whole selection if `id` is part of it. */
	withSelected = (id: string) =>
		this.picked.size > 1 && this.picked.has(id) ? this.selected : [id];

	go = (v: View) => {
		this.closeCard();
		if (this.editHeading) this.nameHeading(this.editHeading, '');
		recentlyDone.clear();
		pinned.clear();
		this.rawView = v;
		try {
			localStorage.setItem(VIEW_KEY, JSON.stringify(v));
		} catch {
			/* ignore */
		}
		this.sel = null;
		this.tagFilter = null;
		this.showLogged = false;
		this.navOpen = false;
		this.pop = null;
		document.querySelector('.scroll')?.scrollTo(0, 0);
	};

	/** Show or hide the lists: a drawer on phones, a collapsing sidebar elsewhere. */
	showSidebar = (show: boolean) => {
		if (innerWidth <= 760) {
			this.navOpen = show;
			return;
		}
		this.slim = !show;
		try {
			localStorage.setItem(SLIM_KEY, show ? '0' : '1');
		} catch {
			/* ignore */
		}
	};
	toggleSidebar = () => this.showSidebar(innerWidth <= 760 ? !this.navOpen : this.slim);

	select = (id: string | null) => {
		this.sel = id;
		if (!id) return;
		leaveSidebar();
		void this.pin(id);
	};

	/** Selects several items. `lead` is the one ↑/↓ continue from. */
	private pick = (ids: string[], lead: string | null) => {
		this.lead = lead;
		this.picked = new Set(ids);
		leaveSidebar();
		for (const s of this.built.sections)
			for (const t of s.items)
				if (this.picked.has(t.id) && !pinned.has(t.id)) pinned.set(t.id, s.key);
	};

	/** ⌘-click: add an item to the selection, or take it out. */
	toggle = (id: string) => {
		this.closeCard();
		const ids = this.selected.filter((x) => x !== id);
		const lead = this.picked.has(id) ? (ids.at(-1) ?? null) : id;
		this.anchor = lead;
		this.pick(this.picked.has(id) ? ids : [...ids, id], lead);
	};

	/** ⇧-click and ⇧↑/↓: select everything from where the selection started up to `id`. */
	extend = (id: string) => {
		this.closeCard();
		const vis = this.visible;
		const to = vis.indexOf(id);
		if (to < 0) return;
		if (!this.anchor || !vis.includes(this.anchor)) this.anchor = id;
		const from = vis.indexOf(this.anchor);
		this.pick(vis.slice(Math.min(from, to), Math.max(from, to) + 1), id);
	};

	selectAll = () => {
		this.closeCard();
		const vis = this.visible;
		const lead = this.sel && vis.includes(this.sel) ? this.sel : (vis[0] ?? null);
		this.anchor = vis[0] ?? null;
		this.pick(vis, lead);
	};

	/** Keep a to-do in its current section until the view changes, even if it no longer matches. */
	pin = async (id: string) => {
		await tick();
		if (pinned.has(id)) return;
		const key = rowEl(id)?.closest<HTMLElement>('.list')?.dataset.key;
		if (key) pinned.set(id, key);
	};

	openTodo = (id: string, field: 'title' | 'tags' | null = null) => {
		if (this.openId && this.openId !== id) this.closeCard();
		this.select(id);
		this.openId = id;
		this.focusField = field;
	};

	closeCard = (skipCleanup = false) => {
		const id = this.openId;
		if (!id) return;
		const t = data.todos[id];
		if (!skipCleanup && isEmptyTodo(t)) {
			withoutUndo(() => remove('todos', id));
			pinned.delete(id);
			this.sel = null;
		} else flushKey('todos', id);
		this.openId = null;
		this.focusField = null;
	};

	newTodo = (extra: Partial<Todo> = {}) => {
		let defaults = this.built.defaults;
		if (!defaults) {
			this.go({ type: 'inbox' });
			defaults = { inbox: true };
		}
		const now = Date.now();
		let order = now;
		let todayOrder: number | null = null;
		const d: Partial<Todo> = { ...defaults, ...extra };
		if (d.type === 'note')
			Object.assign(d, { when: null, evening: false, reminder: null, inbox: false });
		// Insert after the selected row, but only among items of the same type.
		const sameType = (t: Todo) => (t.type === 'note') === (d.type === 'note');
		const cur = this.sel ? data.todos[this.sel] : undefined;
		const selT = cur && sameType(cur) ? cur : undefined;
		const row = this.sel
			? document.querySelector<HTMLElement>(`.row[data-id="${esc(this.sel)}"]`)
			: null;
		if (selT && row?.parentElement) {
			const list = row.parentElement;
			const ids = itemsOf(list).map(itemId);
			const field = (list.dataset.field as OrderField) || 'order';
			const i = ids.indexOf(this.sel!);
			const a = ordOf(selT, field);
			const next = ids[i + 1] ? data.todos[ids[i + 1]] : undefined;
			const val = (a + (next ? ordOf(next, field) : a + 2000)) / 2;
			if (field === 'todayOrder') todayOrder = val;
			else order = val;
			if (this.view.type === 'today' && isEvening(selT, today())) d.evening = true;
			const s = this.sectionOf(list);
			if (s?.heading && s.dnd) d.headingId = s.heading;
		}
		this.create({ ...d, order, todayOrder, createdAt: now });
	};

	private create = (d: Partial<Todo>) => {
		const id = uid();
		put('todos', id, norm('todos', d));
		this.openTodo(id, 'title');
	};

	/** New to-do at the end of a heading. */
	newTodoUnder = (headingId: string) => {
		this.closeCard();
		this.sel = null;
		this.newTodo({ headingId });
	};

	/** Adds a heading to the project on screen, after the one the selected to-do is under. */
	newHeading = () => {
		const v = this.view;
		if (v.type !== 'project') return toast('Open a project to add a heading to it');
		if (this.built.board) return toast('Switch the project to List to add a heading');
		this.closeCard();
		const ids = activeHeadings(data, v.id).map((h) => h.id);
		const s = this.built.sections.find((s) => s.dnd && s.items.some((t) => t.id === this.sel));
		const at = s?.heading !== undefined ? ids.indexOf(s.heading ?? '') + 1 : ids.length;
		const id = uid();
		withoutUndo(() => {
			for (const [x, order] of Object.entries(placeHeading(data, id, v.id, at)))
				if (x === id)
					put('headings', id, norm('headings', { projectId: v.id, order, createdAt: Date.now() }));
				else patch('headings', x, { order });
		});
		this.editHeading = id;
		void tick().then(() =>
			document.getElementById('heading-' + id)?.scrollIntoView({ block: 'nearest' })
		);
	};

	/** Ends the typing of a heading's name. A new one without a name goes away again. */
	nameHeading = (id: string, text: string) => {
		if (this.editHeading === id) this.editHeading = null;
		const h = data.headings[id];
		if (!h) return;
		const title = text.trim();
		if (!h.title) withoutUndo(() => (title ? patch('headings', id, { title }) : dropBlank(id)));
		else if (title && title !== h.title) patch('headings', id, { title });
	};

	/** Shows a heading in its project. */
	revealHeading = async (id: string) => {
		const h = data.headings[id];
		if (!h) return;
		this.go({ type: 'project', id: h.projectId });
		this.showLogged = isArchived(data, id);
		await tick();
		document.getElementById('heading-' + id)?.scrollIntoView({ block: 'center' });
	};

	/** The section shown in a `.list` element. */
	sectionOf = (listEl: HTMLElement) =>
		this.built.sections.find((s) => s.key === listEl.dataset.key);

	/** Whether a new item can be dropped into a section. */
	canAddTo = (s: Section | undefined): s is Section =>
		!!s && !!this.built.defaults && s.dnd && s.section !== 'done';

	/** New item at an exact spot in a list, taking on whatever that list stands for. */
	newTodoAt = (listEl: HTMLElement, beforeEl: HTMLElement | null) => {
		const s = this.sectionOf(listEl);
		if (!this.canAddTo(s)) return this.newTodo();
		const ids = itemsOf(listEl).map(itemId);
		const at = beforeEl ? ids.indexOf(itemId(beforeEl)) : ids.length;
		const now = Date.now();
		this.create({
			...sectionDefaults(s, this.built.defaults!),
			order: now,
			createdAt: now,
			[s.field]: orderAt(ids, at, s.field)
		});
	};

	/** A note joins the current project, area or tag; from a date-based list it goes to Notes. */
	newNote = () => {
		if (isBuiltin(this.view) && this.view.type !== 'notes') this.go({ type: 'notes' });
		this.newTodo({ type: 'note' });
	};

	newProject = (areaId: string | null) => {
		const id = uid();
		put('projects', id, norm('projects', { areaId, order: Date.now(), createdAt: Date.now() }));
		this.go({ type: 'project', id });
	};

	newArea = () => {
		const id = uid();
		put('areas', id, norm('areas', { order: Date.now(), createdAt: Date.now() }));
		this.go({ type: 'area', id });
	};

	reveal = async (id: string) => {
		const t = data.todos[id];
		if (!t) return;
		this.go(homeView(data, id, today()));
		this.select(id);
		if (isOpen(t)) this.openId = id;
		await tick();
		rowEl(id)?.scrollIntoView({ block: 'center' });
	};

	popFor = (type: 'when' | 'deadline' | 'move' | 'repeat', id: string) => {
		const el = rowEl(id)?.querySelector('.row-title, .card-title');
		const rect = el?.getBoundingClientRect() ?? new DOMRect(innerWidth / 2 - 140, 120, 280, 20);
		const ids = this.withSelected(id).filter((x) => type === 'move' || !isNote(data.todos[x]));
		this.pop = { type, id, ids, rect };
	};

	onKey = (e: KeyboardEvent) => {
		const k = e.key;
		const mod = e.metaKey || e.ctrlKey;
		if (this.modal) {
			if (k === 'Escape') this.modal = null;
			return;
		}
		if (this.pop) {
			if (k === 'Escape') {
				e.preventDefault();
				this.pop = null;
			}
			return;
		}
		const tg = e.target as HTMLElement | null;
		const typing =
			!!tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA' || tg.isContentEditable);
		if (typing) {
			if (this.openId && (k === 'Escape' || (k === 'Enter' && mod))) {
				e.preventDefault();
				tg!.blur();
				this.closeCard();
			}
			return;
		}
		if (mod && k === '/') {
			e.preventDefault();
			this.toggleSidebar();
			return;
		}
		if (mod && k.toLowerCase() === 'k') {
			e.preventDefault();
			this.modal = 'find';
			return;
		}
		if (mod && k.toLowerCase() === 'a' && this.visible.length) {
			e.preventDefault();
			this.selectAll();
			return;
		}
		if (mod && !e.shiftKey && !e.altKey && k.toLowerCase() === 'z') {
			e.preventDefault();
			undoLast();
			return;
		}
		if (mod || (e.altKey && k !== 'ArrowUp' && k !== 'ArrowDown')) return;

		const ids = this.selected;
		const s = this.sel && ids.includes(this.sel) ? this.sel : (ids[0] ?? null);
		/** For actions on one item: the last one selected. */
		const act = (fn: (id: string) => void) => {
			if (!s) return;
			e.preventDefault();
			fn(s);
		};
		const actAll = (fn: (ids: string[]) => void) => {
			if (!s) return;
			e.preventDefault();
			fn(ids);
		};
		/** For actions that only make sense on to-dos (dates, completing, progress). */
		const actTodos = (fn: (ids: string[]) => void) => {
			const todos = ids.filter((id) => !isNote(data.todos[id]));
			if (todos.length) actAll(() => fn(todos));
			else actAll(() => toast('Notes have no date and are never completed'));
		};
		const popTodos = (type: 'when' | 'deadline') =>
			actTodos((todos) => this.popFor(type, todos.includes(s!) ? s! : todos[0]));
		const td = today();
		switch (k) {
			case '/':
				e.preventDefault();
				this.modal = 'find';
				return;
			case '?':
				e.preventDefault();
				this.modal = 'help';
				return;
			case 'n':
			case 'N':
			case '+':
				e.preventDefault();
				if (e.shiftKey && k === 'N') this.newNote();
				else this.newTodo();
				return;
			case 'Escape':
				if (this.openId) this.closeCard();
				else this.sel = null;
				this.navOpen = false;
				return;
			case 'Enter':
				return act((id) => this.openTodo(id));
			case 'x':
			case 'X':
				return actTodos((todos) => {
					// A mix of open and finished ones: finish the rest.
					const open = todos.filter((id) => isOpen(data.todos[id]));
					for (const id of open.length ? open : todos) completeTodo(id);
				});
			case 't':
			case 'T':
				return actTodos((todos) => {
					for (const id of todos) setWhen(id, { date: td });
					say(todos.length, 'Scheduled', 'for Today');
				});
			case 'e':
			case 'E':
				return actTodos((todos) => {
					for (const id of todos) setWhen(id, { date: td, evening: true });
					say(todos.length, 'Moved', 'to This Evening');
				});
			case 'o':
			case 'O':
				return actTodos((todos) => {
					for (const id of todos) setWhen(id, { someday: true });
					say(todos.length, 'Moved', 'to Someday');
				});
			case 's':
			case 'S':
				return popTodos('when');
			case 'd':
			case 'D':
				return popTodos('deadline');
			case 'm':
			case 'M':
				return act((id) => this.popFor('move', id));
			case 'h':
			case 'H':
				e.preventDefault();
				return this.newHeading();
			case '#':
				return act((id) => this.openTodo(id, 'tags'));
			case 'p':
			case 'P':
				return actTodos((todos) => {
					const open = todos.filter((id) => isOpen(data.todos[id]));
					if (!open.length) return;
					const inProgress = open.some((id) => !data.todos[id].inProgress);
					for (const id of open) patch('todos', id, { inProgress });
					if (inProgress) say(open.length, 'Marked', 'In Progress');
					else say(open.length, 'Moved', 'back to To Do');
				});
			case 'Backspace':
			case 'Delete':
				return actAll((gone) => {
					const vis = this.visible;
					const rest = vis.filter((id) => !gone.includes(id));
					const after = vis.slice(vis.indexOf(gone.at(-1)!) + 1);
					const next = after[0] ?? rest.at(-1) ?? null;
					if (this.openId && gone.includes(this.openId)) this.closeCard(true);
					deleteTodos(gone);
					this.sel = next;
				});
		}
		if (/^[1-7]$/.test(k)) {
			e.preventDefault();
			this.go({ type: BUILTIN[Number(k) - 1] });
			return;
		}
		if (e.altKey && (k === 'ArrowUp' || k === 'ArrowDown')) {
			return actAll((all) => nudge(all, k === 'ArrowUp' ? -1 : 1));
		}
		if (k === 'ArrowDown' || k === 'j' || k === 'ArrowUp' || k === 'k') {
			e.preventDefault();
			const vis = this.visible;
			if (!vis.length) return;
			const dir = k === 'ArrowDown' || k === 'j' ? 1 : -1;
			if (this.openId) this.closeCard();
			const i = s ? vis.indexOf(s) : -1;
			const ni =
				i < 0 ? (dir > 0 ? 0 : vis.length - 1) : Math.max(0, Math.min(vis.length - 1, i + dir));
			if (e.shiftKey && s) this.extend(vis[ni]);
			else this.select(vis[ni]);
			void tick().then(() => rowEl(vis[ni])?.scrollIntoView({ block: 'nearest' }));
		}
	};
}

export const ui = new UI();

// ------------------------------------------------------------ reordering

/** An order value that sorts between the neighbours of position `at`. */
function orderAt(ids: string[], at: number, field: OrderField) {
	const prev = at > 0 ? data.todos[ids[at - 1]] : undefined;
	const next = at >= 0 && at < ids.length ? data.todos[ids[at]] : undefined;
	const pv = prev ? ordOf(prev, field) : null;
	const nv = next ? ordOf(next, field) : null;
	if (pv != null && nv != null) return (pv + nv) / 2;
	if (pv != null) return pv + 1000;
	return nv != null ? nv - 1000 : Date.now();
}

/** Fields a to-do needs to belong to a section of the current view. */
function sectionDefaults(s: Section, base: Partial<Todo>): Partial<Todo> {
	const d: Partial<Todo> = { ...base };
	if (s.key.startsWith('n:')) d.type = 'note';
	if (s.day) d.when = s.key.slice('up:'.length);
	if (s.section === 'evening') d.evening = true;
	if (s.section === 'doing') d.inProgress = true;
	if (s.heading) d.headingId = s.heading;
	if (s.link?.type === 'project') d.projectId = s.link.id;
	if (s.link?.type === 'area') d.areaId = s.link.id;
	return d;
}

/** Drops items into a list, in the given sequence. They take on whatever that list stands for. */
export function reorderInto(ids: string[], listEl: HTMLElement, beforeEl: HTMLElement | null) {
	const field = (listEl.dataset.field as OrderField) || 'order';
	const section = listEl.dataset.section;
	if (section === 'done') {
		for (const id of ids) if (data.todos[id] && isOpen(data.todos[id])) completeTodo(id);
		return;
	}
	const rest = itemsOf(listEl)
		.map(itemId)
		.filter((x) => !ids.includes(x) && data.todos[x]);
	const at = beforeEl ? rest.indexOf(itemId(beforeEl)) : -1;
	const orders = placeAmong(
		rest.map((id) => ({ id, order: ordOf(data.todos[id], field) })),
		ids,
		at < 0 ? rest.length : at
	);
	const s = ui.sectionOf(listEl);
	const here = new Set(s?.items.map((t) => t.id));
	for (const [id, val] of Object.entries(orders)) {
		const t = data.todos[id];
		if (!t) continue;
		const f: Partial<Todo> = { [field]: val };
		if (ids.includes(id)) {
			if (section === 'evening') f.evening = true;
			else if (section === 'today') f.evening = false;
			if (s && !here.has(id)) {
				// Upcoming: dropping on another day reschedules.
				if (s.day) Object.assign(f, { when: s.key.slice('up:'.length), evening: false });
				// Anytime, Someday, Notes: dropping in another group moves it to that project or area.
				if (s.group) Object.assign(f, homeOf(s));
				// A project's list: dropping under another heading moves the to-do there.
				if (s.heading !== undefined) f.headingId = s.heading;
				pinned.set(id, s.key);
			}
			// Board columns: dropping a card sets its state.
			if (section === 'todo' || section === 'doing') {
				if (!isOpen(t)) completeTodo(id); // reopens it
				f.inProgress = section === 'doing';
			}
		}
		patchWhen(id, f);
	}
}

/** ⌥↑/↓: moves the selected items past their neighbour, as one block. */
function nudge(ids: string[], dir: number) {
	const moving = ids.map((id) => document.querySelector<HTMLElement>(`.row[data-id="${esc(id)}"]`));
	const list = moving[0]?.parentElement;
	if (!list || moving.some((r) => r?.parentElement !== list || r.dataset.nodnd)) return;
	const rows = itemsOf(list);
	const first = rows.indexOf(moving[0]!);
	const last = rows.indexOf(moving.at(-1)!);
	if (dir < 0 && first > 0) reorderInto(ids, list, rows[first - 1]);
	else if (dir > 0 && last < rows.length - 1) reorderInto(ids, list, rows[last + 2] ?? null);
}

/** Once a to-do is selected, ⌥↑/↓ are for it rather than for a list focused in the sidebar. */
function leaveSidebar() {
	const el = document.activeElement;
	if (el instanceof HTMLElement && el.closest('.side')) el.blur();
}

/** Removes a heading that was never given a name, unless something was put under it. */
function dropBlank(id: string) {
	if (!Object.values(data.todos).some((t) => t.headingId === id)) remove('headings', id);
}

/** ⌥↑/↓ on a heading: moves it past its neighbour, together with its to-dos. */
export async function nudgeHeading(id: string, dir: -1 | 1) {
	const h = data.headings[id];
	if (!h) return;
	const ids = activeHeadings(data, h.projectId).map((x) => x.id);
	const at = ids.indexOf(id) + dir;
	if (at < 0 || at >= ids.length) return;
	moveHeading(id, at);
	await tick();
	const el = document.querySelector<HTMLElement>(`[data-heading="${esc(id)}"] button`);
	el?.focus({ preventScroll: true });
	el?.scrollIntoView({ block: 'nearest' });
}

/** ⌥↑/↓ on a project or area in the sidebar. */
export async function nudgeList(kind: 'project' | 'area', id: string, dir: -1 | 1) {
	if (kind === 'project') {
		const to = stepProject(data, id, dir);
		if (!to) return;
		moveProject(id, to.areaId, to.at);
	} else {
		const at = stepArea(data, id, dir);
		if (at === null) return;
		moveArea(id, at);
	}
	await tick();
	// Moving an element drops its focus.
	const el = document.querySelector<HTMLElement>(`.side [data-${kind}="${esc(id)}"]`);
	el?.focus({ preventScroll: true });
	el?.scrollIntoView({ block: 'nearest' });
}
