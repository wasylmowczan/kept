import { drizzle } from 'drizzle-orm/d1';
import { and, eq, gt, lt, lte, ne, or } from 'drizzle-orm';
import * as appSchema from './schema';
import * as authSchema from './auth-schema';

const schema = { ...appSchema, ...authSchema };
import { areas, headings, projects, settings, todos } from './schema';
import type {
	Area,
	DocMap,
	Heading,
	Kind,
	Project,
	SyncResponse,
	SyncRow,
	Todo,
	TrashResponse
} from '../../types';

export const getDb = (d1: D1Database) => drizzle(d1, { schema });
export type Db = ReturnType<typeof getDb>;

/** Deleted rows are kept this long, for the Trash and so other devices learn about the deletion. */
export const TOMBSTONE_TTL = 30 * 24 * 60 * 60 * 1000;
/** The cursor trails the clock a little so writes racing a sync are never skipped. */
const CURSOR_SLACK = 5_000;

type TodoRow = typeof todos.$inferSelect;
type ProjectRow = typeof projects.$inferSelect;
type AreaRow = typeof areas.$inferSelect;
type HeadingRow = typeof headings.$inferSelect;
type Table = typeof todos | typeof projects | typeof areas | typeof headings;

const todoOut = (r: TodoRow): SyncRow<'todos'> => ({
	id: r.id,
	type: r.type,
	title: r.title,
	notes: r.notes,
	when: r.whenDate,
	evening: r.evening,
	reminder: r.reminder,
	deadline: r.deadline,
	projectId: r.projectId,
	areaId: r.areaId,
	headingId: r.headingId,
	inbox: r.inbox,
	tags: r.tags ?? [],
	checklist: r.checklist ?? [],
	status: r.status,
	completedAt: r.completedAt,
	createdAt: r.createdAt,
	order: r.sortOrder,
	todayOrder: r.todayOrder,
	repeat: r.repeat ?? null,
	spawnedId: r.spawnedId,
	inProgress: r.inProgress,
	updatedAt: r.updatedAt,
	deleted: r.deleted
});
const projectOut = (r: ProjectRow): SyncRow<'projects'> => ({
	id: r.id,
	title: r.title,
	notes: r.notes,
	areaId: r.areaId,
	when: r.whenDate,
	evening: r.evening,
	deadline: r.deadline,
	status: r.status,
	completedAt: r.completedAt,
	order: r.sortOrder,
	view: r.viewMode,
	createdAt: r.createdAt,
	updatedAt: r.updatedAt,
	deleted: r.deleted
});
const areaOut = (r: AreaRow): SyncRow<'areas'> => ({
	id: r.id,
	title: r.title,
	order: r.sortOrder,
	createdAt: r.createdAt,
	updatedAt: r.updatedAt,
	deleted: r.deleted
});
const headingOut = (r: HeadingRow): SyncRow<'headings'> => ({
	id: r.id,
	title: r.title,
	projectId: r.projectId,
	order: r.sortOrder,
	createdAt: r.createdAt,
	archivedAt: r.archivedAt,
	updatedAt: r.updatedAt,
	deleted: r.deleted
});

export async function sync(db: Db, userId: string, since: number): Promise<SyncResponse> {
	const now = Date.now();
	const full = !since || since < now - TOMBSTONE_TTL;
	const filter = <T extends Table>(t: T) =>
		full
			? and(eq(t.userId, userId), eq(t.deleted, false))
			: and(eq(t.userId, userId), gt(t.updatedAt, since));
	const [t, p, a, h] = await db.batch([
		db.select().from(todos).where(filter(todos)),
		db.select().from(projects).where(filter(projects)),
		db.select().from(areas).where(filter(areas)),
		db.select().from(headings).where(filter(headings))
	]);
	return {
		userId,
		cursor: now - CURSOR_SLACK,
		full,
		todos: t.map(todoOut),
		projects: p.map(projectOut),
		areas: a.map(areaOut),
		headings: h.map(headingOut)
	};
}

const todoIn = (d: Todo, updatedAt: number) => ({
	type: d.type,
	title: d.title,
	notes: d.notes,
	whenDate: d.when,
	evening: d.evening,
	reminder: d.reminder,
	deadline: d.deadline,
	projectId: d.projectId,
	areaId: d.areaId,
	headingId: d.headingId,
	inbox: d.inbox,
	tags: d.tags,
	checklist: d.checklist,
	status: d.status,
	completedAt: d.completedAt,
	sortOrder: d.order,
	todayOrder: d.todayOrder,
	repeat: d.repeat,
	spawnedId: d.spawnedId,
	inProgress: d.inProgress,
	createdAt: d.createdAt,
	updatedAt,
	deleted: false
});

export async function upsert(
	db: Db,
	userId: string,
	kind: Kind,
	id: string,
	doc: DocMap[Kind]
): Promise<number> {
	const updatedAt = Date.now();
	const key = { userId, id, updatedAt, deleted: false };
	if (kind === 'todos') {
		const d = doc as Todo;
		const row = todoIn(d, updatedAt);
		await db
			.insert(todos)
			.values({ ...row, ...key })
			.onConflictDoUpdate({ target: [todos.userId, todos.id], set: row });
	} else if (kind === 'projects') {
		const d = doc as Project;
		const row = {
			title: d.title,
			notes: d.notes,
			areaId: d.areaId,
			whenDate: d.when,
			evening: d.evening,
			deadline: d.deadline,
			status: d.status,
			completedAt: d.completedAt,
			sortOrder: d.order,
			viewMode: d.view,
			createdAt: d.createdAt,
			updatedAt,
			deleted: false
		};
		await db
			.insert(projects)
			.values({ ...row, ...key })
			.onConflictDoUpdate({ target: [projects.userId, projects.id], set: row });
	} else if (kind === 'headings') {
		const d = doc as Heading;
		const row = {
			title: d.title,
			projectId: d.projectId,
			sortOrder: d.order,
			createdAt: d.createdAt,
			archivedAt: d.archivedAt,
			updatedAt,
			deleted: false
		};
		await db
			.insert(headings)
			.values({ ...row, ...key })
			.onConflictDoUpdate({ target: [headings.userId, headings.id], set: row });
	} else {
		const d = doc as Area;
		const row = {
			title: d.title,
			sortOrder: d.order,
			createdAt: d.createdAt,
			updatedAt,
			deleted: false
		};
		await db
			.insert(areas)
			.values({ ...row, ...key })
			.onConflictDoUpdate({ target: [areas.userId, areas.id], set: row });
	}
	return updatedAt;
}

/**
 * Saves a changed to-do, together with a new one if given, unless it was changed or deleted since
 * `version` (its `updatedAt`) was read. Returns false in that case, and nothing is saved.
 */
export async function saveIfUnchanged(
	db: Db,
	userId: string,
	id: string,
	version: number,
	doc: Todo,
	extra?: { id: string; doc: Todo } | null
): Promise<boolean> {
	// Always newer than the version it replaces, even within the same millisecond.
	const updatedAt = Math.max(Date.now(), version + 1);
	const save = db
		.update(todos)
		.set(todoIn(doc, updatedAt))
		.where(
			and(
				eq(todos.userId, userId),
				eq(todos.id, id),
				eq(todos.updatedAt, version),
				eq(todos.deleted, false)
			)
		);
	if (!extra) return (await save).meta.changes > 0;
	const [, saved] = await db.batch([
		db.insert(todos).values({ ...todoIn(extra.doc, updatedAt), userId, id: extra.id }),
		save
	]);
	if (saved.meta.changes > 0) return true;
	await db.delete(todos).where(and(eq(todos.userId, userId), eq(todos.id, extra.id)));
	return false;
}

export async function saveTimeZone(db: Db, userId: string, timeZone: string) {
	await db
		.insert(settings)
		.values({ userId, timeZone })
		.onConflictDoUpdate({ target: settings.userId, set: { timeZone } });
}

export async function timeZoneOf(db: Db, userId: string): Promise<string> {
	const [row] = await db.select().from(settings).where(eq(settings.userId, userId));
	return row?.timeZone ?? 'UTC';
}

const TABLES = { todos, projects, areas, headings };

export async function softDelete(db: Db, userId: string, kind: Kind, id: string): Promise<number> {
	const t = TABLES[kind];
	const updatedAt = Date.now();
	await db
		.update(t)
		.set({ deleted: true, updatedAt })
		.where(and(eq(t.userId, userId), eq(t.id, id)));
	return updatedAt;
}

/** What was deleted and can still be restored. Blank rows were emptied, or never had anything in them. */
export async function trash(db: Db, userId: string): Promise<TrashResponse> {
	const since = Date.now() - TOMBSTONE_TTL;
	const gone = <T extends Table>(t: T) =>
		and(eq(t.userId, userId), eq(t.deleted, true), gt(t.updatedAt, since));
	const [t, p, a, h] = await db.batch([
		db
			.select()
			.from(todos)
			.where(
				and(
					gone(todos),
					or(ne(todos.title, ''), ne(todos.notes, ''), ne(todos.tags, []), ne(todos.checklist, []))
				)
			),
		db
			.select()
			.from(projects)
			.where(and(gone(projects), or(ne(projects.title, ''), ne(projects.notes, '')))),
		db
			.select()
			.from(areas)
			.where(and(gone(areas), ne(areas.title, ''))),
		db
			.select()
			.from(headings)
			.where(and(gone(headings), ne(headings.title, '')))
	]);
	return {
		userId,
		todos: t.map(todoOut),
		projects: p.map(projectOut),
		areas: a.map(areaOut),
		headings: h.map(headingOut)
	};
}

/**
 * Erases the contents of what was deleted up to `upTo`. The blank rows stay until they are purged,
 * so devices that were offline still learn that these items are gone.
 */
export async function emptyTrash(db: Db, userId: string, upTo: number) {
	const gone = <T extends Table>(t: T) =>
		and(eq(t.userId, userId), eq(t.deleted, true), lte(t.updatedAt, upTo));
	await db.batch([
		db.update(todos).set({ title: '', notes: '', tags: [], checklist: [] }).where(gone(todos)),
		db.update(projects).set({ title: '', notes: '' }).where(gone(projects)),
		db.update(areas).set({ title: '' }).where(gone(areas)),
		db.update(headings).set({ title: '' }).where(gone(headings))
	]);
}

/** Permanently removes tombstones older than TOMBSTONE_TTL for one user. */
export async function purgeTombstones(db: Db, userId: string) {
	const before = Date.now() - TOMBSTONE_TTL;
	await db.batch([
		db
			.delete(todos)
			.where(and(eq(todos.userId, userId), eq(todos.deleted, true), lt(todos.updatedAt, before))),
		db
			.delete(projects)
			.where(
				and(eq(projects.userId, userId), eq(projects.deleted, true), lt(projects.updatedAt, before))
			),
		db
			.delete(areas)
			.where(and(eq(areas.userId, userId), eq(areas.deleted, true), lt(areas.updatedAt, before))),
		db
			.delete(headings)
			.where(
				and(eq(headings.userId, userId), eq(headings.deleted, true), lt(headings.updatedAt, before))
			)
	]);
}
