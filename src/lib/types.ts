// Shared between the browser and the Worker.

export type Kind = 'todos' | 'projects' | 'areas' | 'headings';
export const KINDS: Kind[] = ['todos', 'projects', 'areas', 'headings'];

export type Status = 'open' | 'done' | 'canceled';

/** A to-do gets done and goes to the Logbook; a note is reference material that stays put. */
export type ItemType = 'todo' | 'note';

export interface ChecklistItem {
	id: string;
	title: string;
	done: boolean;
}

/**
 * A day a repeat falls on. Weekly: a weekday, 0 for Sunday. Monthly: a day (-1 for the last one), or
 * the nth weekday (-1 for the last one). Yearly: like monthly, with a month from 1 to 12.
 */
export interface RepeatDay {
	month?: number;
	day?: number;
	nth?: number;
	weekday?: number;
}

export interface Repeat {
	freq: 'daily' | 'weekly' | 'monthly' | 'yearly';
	interval: number;
	/** 'fixed' keeps the schedule; 'after' counts from the completion day. */
	mode: 'fixed' | 'after';
	/** The days of a fixed schedule. Rules from before this existed follow the to-do's date. */
	on?: RepeatDay[];
	/** The day of the schedule this copy stands for. It stays when only this copy is moved. */
	day?: string;
	/** The repeat day is the deadline, and the to-do shows up this many days before it. */
	early?: number;
	/** Out of the date lists until it is resumed. */
	paused?: true;
}

export interface Todo {
	type: ItemType;
	title: string;
	notes: string;
	/** 'YYYY-MM-DD', 'someday', or null (Anytime / Inbox). */
	when: string | null;
	evening: boolean;
	/** 'HH:MM' on the day in `when`, wherever the person is then. Null for no reminder. */
	reminder: string | null;
	/** 'YYYY-MM-DD' or null. */
	deadline: string | null;
	projectId: string | null;
	areaId: string | null;
	/** The heading it is under. Only counts while that heading is in the same project. */
	headingId: string | null;
	inbox: boolean;
	tags: string[];
	checklist: ChecklistItem[];
	status: Status;
	completedAt: number | null;
	createdAt: number;
	order: number;
	todayOrder: number | null;
	repeat: Repeat | null;
	spawnedId: string | null;
	/** Shown in the In Progress column of a project board. */
	inProgress: boolean;
}

export interface Project {
	title: string;
	notes: string;
	areaId: string | null;
	/** When it starts: 'YYYY-MM-DD', 'someday', or null. */
	when: string | null;
	evening: boolean;
	deadline: string | null;
	status: Status;
	completedAt: number | null;
	order: number;
	createdAt: number;
	/** How the project page shows its to-dos. */
	view: 'list' | 'board';
}

export interface Area {
	title: string;
	order: number;
	createdAt: number;
}

/** Names a group of to-dos inside a project. */
export interface Heading {
	title: string;
	projectId: string;
	order: number;
	createdAt: number;
	/** An archived heading is out of the way, but comes back as soon as it has an open to-do. */
	archivedAt: number | null;
}

export interface DocMap {
	todos: Todo;
	projects: Project;
	areas: Area;
	headings: Heading;
}

export type WithId<T> = T & { id: string };

/** A row as the sync endpoint returns it. */
export type SyncRow<K extends Kind> = WithId<DocMap[K]> & { updatedAt: number; deleted: boolean };

export interface SyncResponse {
	/** Whose data this is; the client drops a cached copy that belongs to someone else. */
	userId: string;
	/** Pass back as `since` on the next sync. */
	cursor: number;
	/** True when the response is the whole data set (replace local state). */
	full: boolean;
	todos: SyncRow<'todos'>[];
	projects: SyncRow<'projects'>[];
	areas: SyncRow<'areas'>[];
	headings: SyncRow<'headings'>[];
}

/** What the Trash endpoint returns: deleted rows, whose `updatedAt` is when they were deleted. */
export type TrashResponse = Pick<SyncResponse, 'userId' | Kind>;

export const TODO_DEFAULTS: Todo = {
	type: 'todo',
	title: '',
	notes: '',
	when: null,
	evening: false,
	reminder: null,
	deadline: null,
	projectId: null,
	areaId: null,
	headingId: null,
	inbox: false,
	tags: [],
	checklist: [],
	status: 'open',
	completedAt: null,
	createdAt: 0,
	order: 0,
	todayOrder: null,
	repeat: null,
	spawnedId: null,
	inProgress: false
};

export const PROJECT_DEFAULTS: Project = {
	title: '',
	notes: '',
	areaId: null,
	when: null,
	evening: false,
	deadline: null,
	status: 'open',
	completedAt: null,
	order: 0,
	createdAt: 0,
	view: 'list'
};

export const AREA_DEFAULTS: Area = { title: '', order: 0, createdAt: 0 };

export const HEADING_DEFAULTS: Heading = {
	title: '',
	projectId: '',
	order: 0,
	createdAt: 0,
	archivedAt: null
};

export const DEFAULTS: { [K in Kind]: DocMap[K] } = {
	todos: TODO_DEFAULTS,
	projects: PROJECT_DEFAULTS,
	areas: AREA_DEFAULTS,
	headings: HEADING_DEFAULTS
};

/** An assistant that may use a person's to-dos through /mcp. */
export interface Connection {
	id: string;
	/** What the app calls itself. Nobody has checked it. */
	name: string;
	canWrite: boolean;
	createdAt: number;
}
