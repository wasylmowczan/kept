import { sql } from 'drizzle-orm';
import { index, integer, primaryKey, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import type { ChecklistItem, Repeat } from '../../types';

// Every row belongs to one user (Better Auth user id) and is soft-deleted,
// so `GET /api/sync?since=…` can tell other devices about deletions.

export const todos = sqliteTable(
	'todos',
	{
		userId: text('user_id').notNull(),
		id: text('id').notNull(),
		type: text('type', { enum: ['todo', 'note'] })
			.notNull()
			.default('todo'),
		title: text('title').notNull().default(''),
		notes: text('notes').notNull().default(''),
		whenDate: text('when_date'),
		evening: integer('evening', { mode: 'boolean' }).notNull().default(false),
		deadline: text('deadline'),
		projectId: text('project_id'),
		areaId: text('area_id'),
		headingId: text('heading_id'),
		inbox: integer('inbox', { mode: 'boolean' }).notNull().default(false),
		tags: text('tags', { mode: 'json' })
			.$type<string[]>()
			.notNull()
			.default(sql`'[]'`),
		checklist: text('checklist', { mode: 'json' })
			.$type<ChecklistItem[]>()
			.notNull()
			.default(sql`'[]'`),
		status: text('status', { enum: ['open', 'done', 'canceled'] })
			.notNull()
			.default('open'),
		completedAt: integer('completed_at'),
		sortOrder: real('sort_order').notNull().default(0),
		todayOrder: real('today_order'),
		repeat: text('repeat', { mode: 'json' }).$type<Repeat>(),
		spawnedId: text('spawned_id'),
		inProgress: integer('in_progress', { mode: 'boolean' }).notNull().default(false),
		createdAt: integer('created_at').notNull().default(0),
		updatedAt: integer('updated_at').notNull(),
		deleted: integer('deleted', { mode: 'boolean' }).notNull().default(false)
	},
	(t) => [
		primaryKey({ columns: [t.userId, t.id] }),
		index('todos_user_updated').on(t.userId, t.updatedAt)
	]
);

export const projects = sqliteTable(
	'projects',
	{
		userId: text('user_id').notNull(),
		id: text('id').notNull(),
		title: text('title').notNull().default(''),
		notes: text('notes').notNull().default(''),
		areaId: text('area_id'),
		whenDate: text('when_date'),
		evening: integer('evening', { mode: 'boolean' }).notNull().default(false),
		deadline: text('deadline'),
		status: text('status', { enum: ['open', 'done', 'canceled'] })
			.notNull()
			.default('open'),
		completedAt: integer('completed_at'),
		sortOrder: real('sort_order').notNull().default(0),
		viewMode: text('view_mode', { enum: ['list', 'board'] })
			.notNull()
			.default('list'),
		createdAt: integer('created_at').notNull().default(0),
		updatedAt: integer('updated_at').notNull(),
		deleted: integer('deleted', { mode: 'boolean' }).notNull().default(false)
	},
	(t) => [
		primaryKey({ columns: [t.userId, t.id] }),
		index('projects_user_updated').on(t.userId, t.updatedAt)
	]
);

export const areas = sqliteTable(
	'areas',
	{
		userId: text('user_id').notNull(),
		id: text('id').notNull(),
		title: text('title').notNull().default(''),
		sortOrder: real('sort_order').notNull().default(0),
		createdAt: integer('created_at').notNull().default(0),
		updatedAt: integer('updated_at').notNull(),
		deleted: integer('deleted', { mode: 'boolean' }).notNull().default(false)
	},
	(t) => [
		primaryKey({ columns: [t.userId, t.id] }),
		index('areas_user_updated').on(t.userId, t.updatedAt)
	]
);

export const headings = sqliteTable(
	'headings',
	{
		userId: text('user_id').notNull(),
		id: text('id').notNull(),
		title: text('title').notNull().default(''),
		projectId: text('project_id').notNull(),
		sortOrder: real('sort_order').notNull().default(0),
		archivedAt: integer('archived_at'),
		createdAt: integer('created_at').notNull().default(0),
		updatedAt: integer('updated_at').notNull(),
		deleted: integer('deleted', { mode: 'boolean' }).notNull().default(false)
	},
	(t) => [
		primaryKey({ columns: [t.userId, t.id] }),
		index('headings_user_updated').on(t.userId, t.updatedAt)
	]
);

/** What the server needs to know about a person. */
export const settings = sqliteTable('settings', {
	userId: text('user_id').primaryKey(),
	/** IANA name, like Europe/Warsaw. Tells assistants when "today" is. */
	timeZone: text('time_zone').notNull()
});
