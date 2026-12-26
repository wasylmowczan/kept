import {
	KINDS,
	type Area,
	type ChecklistItem,
	type DocMap,
	type Heading,
	type Kind,
	type Project,
	type Repeat,
	type RepeatDay,
	type Status,
	type Todo
} from '../types';

/** Thrown for a request body that does not describe a valid document. */
export class InvalidBody extends Error {}

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const STATUSES: Status[] = ['open', 'done', 'canceled'];
const FREQS: Repeat['freq'][] = ['daily', 'weekly', 'monthly', 'yearly'];

export const isKind = (k: string): k is Kind => (KINDS as string[]).includes(k);
export const isId = (id: string) => ID.test(id);

type Obj = Record<string, unknown>;
const fail = (msg: string): never => {
	throw new InvalidBody(msg);
};
const str = (o: Obj, k: string, max: number): string => {
	const v = o[k] ?? '';
	if (typeof v !== 'string') fail(`${k} must be a string`);
	if ((v as string).length > max) fail(`${k} is longer than ${max} characters`);
	return v as string;
};
const bool = (o: Obj, k: string): boolean => o[k] === true;
const num = (o: Obj, k: string, fallback = 0): number => {
	const v = o[k] ?? fallback;
	if (typeof v !== 'number' || !Number.isFinite(v)) fail(`${k} must be a number`);
	return v as number;
};
const numOrNull = (o: Obj, k: string): number | null => (o[k] == null ? null : num(o, k));
const idOrNull = (o: Obj, k: string): string | null => {
	const v = o[k];
	if (v == null || v === '') return null;
	if (typeof v !== 'string' || !ID.test(v)) fail(`${k} must be an id`);
	return v as string;
};
const dateOrNull = (o: Obj, k: string): string | null => {
	const v = o[k];
	if (v == null || v === '') return null;
	if (typeof v !== 'string' || !DATE.test(v)) fail(`${k} must be YYYY-MM-DD`);
	return v as string;
};
const timeOrNull = (o: Obj, k: string): string | null => {
	const v = o[k];
	if (v == null || v === '') return null;
	if (typeof v !== 'string' || !TIME.test(v)) fail(`${k} must be HH:MM`);
	return v as string;
};
const status = (o: Obj): Status => {
	const v = o.status ?? 'open';
	if (!STATUSES.includes(v as Status)) fail('status must be open, done or canceled');
	return v as Status;
};

function tags(o: Obj): string[] {
	const v = o.tags ?? [];
	if (!Array.isArray(v) || v.length > 50) fail('tags must be a list of at most 50');
	const out = (v as unknown[]).map((t) => {
		if (typeof t !== 'string' || !t.trim() || t.length > 60)
			fail('each tag must be 1–60 characters');
		return (t as string).trim();
	});
	return [...new Set(out)];
}

function checklist(o: Obj): ChecklistItem[] {
	const v = o.checklist ?? [];
	if (!Array.isArray(v) || v.length > 300) fail('checklist must be a list of at most 300');
	return (v as unknown[]).map((raw) => {
		const c = (raw ?? {}) as Obj;
		if (typeof c.id !== 'string' || !ID.test(c.id)) fail('checklist item needs an id');
		return { id: c.id as string, title: str(c, 'title', 1000), done: bool(c, 'done') };
	});
}

function repeat(o: Obj): Repeat | null {
	const r = o.repeat as Obj | null | undefined;
	if (r == null) return null;
	if (typeof r !== 'object') fail('repeat must be an object');
	if (!FREQS.includes(r.freq as Repeat['freq'])) fail('repeat.freq is invalid');
	const interval = Math.round(num(r, 'interval', 1));
	if (interval < 1 || interval > 365) fail('repeat.interval must be 1–365');
	const out: Repeat = {
		freq: r.freq as Repeat['freq'],
		interval,
		mode: r.mode === 'after' ? 'after' : 'fixed'
	};
	const on = r.on == null || out.mode === 'after' ? [] : repeatDays(r.on, out.freq);
	if (on.length) out.on = on;
	const day = dateOrNull(r, 'day');
	if (day) out.day = day;
	if (r.early != null) out.early = whole(r, 'early', 0, 365);
	if (r.paused === true) out.paused = true;
	return out;
}

function whole(o: Obj, k: string, min: number, max: number): number {
	const v = o[k];
	if (!Number.isInteger(v) || (v as number) < min || (v as number) > max)
		fail(`${k} must be a whole number from ${min} to ${max}`);
	return v as number;
}

function repeatDays(v: unknown, freq: Repeat['freq']): RepeatDay[] {
	if (freq === 'daily') return [];
	if (!Array.isArray(v) || v.length > 31) fail('repeat.on must be a list of at most 31');
	return (v as unknown[]).map((raw) => {
		const d = (raw ?? {}) as Obj;
		if (freq === 'weekly') return { weekday: whole(d, 'weekday', 0, 6) };
		const month = freq === 'yearly' ? { month: whole(d, 'month', 1, 12) } : {};
		const last = (k: string, max: number) => (d[k] === -1 ? -1 : whole(d, k, 1, max));
		return d.nth == null
			? { ...month, day: last('day', 31) }
			: { ...month, nth: last('nth', 4), weekday: whole(d, 'weekday', 0, 6) };
	});
}

function when(o: Obj): string | null {
	const v = o.when ?? null;
	if (v !== null && v !== 'someday' && (typeof v !== 'string' || !DATE.test(v)))
		fail('when must be YYYY-MM-DD, "someday" or null');
	return v as string | null;
}

export function parseTodo(o: Obj): Todo {
	return {
		type: o.type === 'note' ? 'note' : 'todo',
		title: str(o, 'title', 1000),
		notes: str(o, 'notes', 50_000),
		when: when(o),
		evening: bool(o, 'evening'),
		reminder: timeOrNull(o, 'reminder'),
		deadline: dateOrNull(o, 'deadline'),
		projectId: idOrNull(o, 'projectId'),
		areaId: idOrNull(o, 'areaId'),
		headingId: idOrNull(o, 'headingId'),
		inbox: bool(o, 'inbox'),
		tags: tags(o),
		checklist: checklist(o),
		status: status(o),
		completedAt: numOrNull(o, 'completedAt'),
		createdAt: num(o, 'createdAt'),
		order: num(o, 'order'),
		todayOrder: numOrNull(o, 'todayOrder'),
		repeat: repeat(o),
		spawnedId: idOrNull(o, 'spawnedId'),
		inProgress: bool(o, 'inProgress')
	};
}

export function parseProject(o: Obj): Project {
	return {
		title: str(o, 'title', 1000),
		notes: str(o, 'notes', 50_000),
		areaId: idOrNull(o, 'areaId'),
		when: when(o),
		evening: bool(o, 'evening'),
		deadline: dateOrNull(o, 'deadline'),
		status: status(o),
		completedAt: numOrNull(o, 'completedAt'),
		order: num(o, 'order'),
		createdAt: num(o, 'createdAt'),
		view: o.view === 'board' ? 'board' : 'list'
	};
}

export function parseArea(o: Obj): Area {
	return { title: str(o, 'title', 1000), order: num(o, 'order'), createdAt: num(o, 'createdAt') };
}

export function parseHeading(o: Obj): Heading {
	return {
		title: str(o, 'title', 1000),
		projectId: idOrNull(o, 'projectId') ?? fail('projectId is missing'),
		order: num(o, 'order'),
		createdAt: num(o, 'createdAt'),
		archivedAt: numOrNull(o, 'archivedAt')
	};
}

/** Checks a request body and returns the document it describes. */
export const parsers: { [K in Kind]: (o: Obj) => DocMap[K] } = {
	todos: parseTodo,
	projects: parseProject,
	areas: parseArea,
	headings: parseHeading
};
