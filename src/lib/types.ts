// Shared between the browser and the Worker.

export type Kind = 'todos' | 'projects' | 'areas';
export const KINDS: Kind[] = ['todos', 'projects', 'areas'];

export type Status = 'open' | 'done' | 'canceled';

/** A to-do gets done and goes to the Logbook; a note is reference material that stays put. */
export type ItemType = 'todo' | 'note';

export interface ChecklistItem {
	id: string;
	title: string;
	done: boolean;
}

export interface Repeat {
	freq: 'daily' | 'weekly' | 'monthly' | 'yearly';
	interval: number;
	/** 'fixed' keeps the schedule; 'after' counts from the completion day. */
	mode: 'fixed' | 'after';
}

export interface Todo {
	type: ItemType;
	title: string;
	notes: string;
	/** 'YYYY-MM-DD', 'someday', or null (Anytime / Inbox). */
	when: string | null;
	evening: boolean;
	/** 'YYYY-MM-DD' or null. */
	deadline: string | null;
	projectId: string | null;
	areaId: string | null;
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

export interface DocMap {
	todos: Todo;
	projects: Project;
	areas: Area;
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
}

/** What the Trash endpoint returns: deleted rows, whose `updatedAt` is when they were deleted. */
export type TrashResponse = Pick<SyncResponse, 'userId' | Kind>;

export const TODO_DEFAULTS: Todo = {
	type: 'todo',
	title: '',
	notes: '',
	when: null,
	evening: false,
	deadline: null,
	projectId: null,
	areaId: null,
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
	deadline: null,
	status: 'open',
	completedAt: null,
	order: 0,
	createdAt: 0,
	view: 'list'
};

export const AREA_DEFAULTS: Area = { title: '', order: 0, createdAt: 0 };

export const DEFAULTS: { [K in Kind]: DocMap[K] } = {
	todos: TODO_DEFAULTS,
	projects: PROJECT_DEFAULTS,
	areas: AREA_DEFAULTS
};

/** An assistant that may use a person's to-dos through /mcp. */
export interface Connection {
	id: string;
	/** What the app calls itself. Nobody has checked it. */
	name: string;
	canWrite: boolean;
	createdAt: number;
}
