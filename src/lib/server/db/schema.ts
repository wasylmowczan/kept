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
		reminder: text('reminder'),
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
		index('todos_user_updated').on(t.userId, t.updatedAt),
		// Read every minute, so it only has the few rows with a reminder.
		index('todos_reminders')
			.on(t.whenDate)
			.where(sql`${t.reminder} is not null`)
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
	/** IANA name, like Europe/Warsaw. Tells assistants when "today" is, and when reminders are due. */
	timeZone: text('time_zone').notNull()
});

/** The browsers that show reminders. */
export const pushSubscriptions = sqliteTable(
	'push_subscriptions',
	{
		/** Where the browser's push service takes messages for it. Anyone who knows it can send some. */
		endpoint: text('endpoint').primaryKey(),
		userId: text('user_id').notNull(),
		/** The browser's public key and secret, to encrypt messages with. */
		p256dh: text('p256dh').notNull(),
		auth: text('auth').notNull(),
		/** The address Kept was open at. Tells the push service who is sending. */
		origin: text('origin').notNull(),
		createdAt: integer('created_at').notNull()
	},
	(t) => [index('push_subscriptions_user').on(t.userId)]
);

/** One row, made when the first browser turns on notifications. */
export const pushState = sqliteTable('push_state', {
	id: integer('id').primaryKey(),
	/** Kept's own key pair. Browsers only accept messages signed with it, so it must never change. */
	publicKey: text('public_key').notNull(),
	privateKey: text('private_key', { mode: 'json' }).$type<JsonWebKey>().notNull(),
	/** Reminders up to this moment have been sent. */
	sentUpTo: integer('sent_up_to').notNull()
});
