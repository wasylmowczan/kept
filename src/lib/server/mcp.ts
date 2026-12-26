// The MCP server at /mcp: lets a connected assistant read and change one person's to-dos.
// Every request stands on its own. It carries an access token (see auth-options.ts) that says whose
// to-dos these are, and changes are saved like those of any other device, so open apps pick them up.
import { requireMcpAuth } from '@better-auth/mcp';
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { env } from 'cloudflare:workers';
import * as z from 'zod';
import { dateIn, parseNL, parseTime, timeIn } from '../dates';
import {
	allTags,
	buildView,
	byOrder,
	complete,
	headingOf,
	homeFields,
	homeLabel,
	isNote,
	isOpen,
	list,
	projectWhen,
	reminderOf,
	reopen,
	reschedule,
	scheduled,
	whenFields,
	type Data,
	type T,
	type View,
	type WhenChoice
} from '../model';
import { isPaused, repeatLabel } from '../repeat';
import { docOf } from '../trash';
import { PROJECT_DEFAULTS, TODO_DEFAULTS, type Todo } from '../types';
import type { getAuth } from './auth';
import { mcpUrl, READ, WRITE } from './auth-options';
import { grantedScopes } from './connections';
import { getDb, saveIfUnchanged, softDelete, sync, timeZoneOf, upsert, type Db } from './db';
import { InvalidBody, parseProject, parseTodo } from './validate';

/** Something the assistant can put right. It gets to see the message. */
class ToolError extends Error {}

const LISTS = [
	'inbox',
	'today',
	'upcoming',
	'anytime',
	'someday',
	'logbook',
	'notes',
	'repeating'
] as const;

// ------------------------------------------------------------ reading

interface Snapshot {
	data: Data;
	/** `updatedAt` of every to-do and note. */
	versions: Map<string, number>;
	timeZone: string;
	/** Today's date where the person is. */
	today: string;
	/** The time there. */
	now: string;
}

async function load(db: Db, userId: string): Promise<Snapshot> {
	const [rows, timeZone] = await Promise.all([sync(db, userId, 0), timeZoneOf(db, userId)]);
	return {
		data: {
			todos: Object.fromEntries(rows.todos.map((r) => [r.id, docOf<'todos'>(r)])),
			projects: Object.fromEntries(rows.projects.map((r) => [r.id, docOf<'projects'>(r)])),
			areas: Object.fromEntries(rows.areas.map((r) => [r.id, docOf<'areas'>(r)])),
			headings: Object.fromEntries(rows.headings.map((r) => [r.id, docOf<'headings'>(r)]))
		},
		versions: new Map(rows.todos.map((r) => [r.id, r.updatedAt])),
		timeZone,
		today: dateIn(timeZone),
		now: timeIn(timeZone)
	};
}

/** Leaves out what is empty, so that lists stay short. */
const filled = <O extends object>(o: O) =>
	Object.fromEntries(
		Object.entries(o).filter(
			([, v]) => v != null && v !== '' && v !== false && !(Array.isArray(v) && !v.length)
		)
	);

const completedOn = (s: Snapshot, ms: number | null) =>
	ms ? dateIn(s.timeZone, new Date(ms)) : null;

/** An item as it appears in a list. */
function brief(s: Snapshot, t: T) {
	const done = t.checklist.filter((c) => c.done).length;
	return filled({
		id: t.id,
		type: t.type,
		title: t.title,
		when: t.when,
		evening: t.evening,
		reminder: reminderOf(t),
		deadline: t.deadline,
		list: t.inbox && !t.when ? 'Inbox' : homeLabel(s.data, t),
		heading: s.data.headings[headingOf(s.data, t) ?? '']?.title,
		tags: t.tags,
		status: isOpen(t) ? null : t.status,
		completed_on: completedOn(s, t.completedAt),
		in_progress: t.inProgress && isOpen(t),
		repeats: repeatLabel(t.repeat),
		repeat_paused: isPaused(t),
		checklist: t.checklist.length ? `${done} of ${t.checklist.length} done` : null,
		has_notes: !!t.notes.trim()
	});
}

/** An item with everything in it. */
const full = (s: Snapshot, id: string) => {
	const t = { ...s.data.todos[id], id };
	const { has_notes: _, ...rest } = brief(s, t);
	return { ...rest, ...filled({ notes: t.notes, checklist: t.checklist }) };
};

/** A project or area by id or name. Names need not be unique, ids are. */
function findHome(data: Data, ref: string, openOnly: boolean) {
	const projects = list(data, 'projects').filter((p) => !openOnly || p.status === 'open');
	const all = [
		...projects.map((p) => ({ type: 'project' as const, id: p.id, title: p.title })),
		...list(data, 'areas').map((a) => ({ type: 'area' as const, id: a.id, title: a.title }))
	];
	const byId = all.find((x) => x.id === ref);
	if (byId) return byId;
	const name = ref.trim().toLowerCase();
	const named = all.filter((x) => x.title.trim().toLowerCase() === name);
	if (named.length === 1) return named[0];
	if (named.length)
		throw new ToolError(
			`More than one list is called "${ref}". Use an id: ` +
				named.map((x) => `${x.id} (${x.type})`).join(', ')
		);
	throw new ToolError(`There is no list called "${ref}". Call list_lists to see them all.`);
}

function viewOf(data: Data, ref: string): View {
	const name = ref.trim().toLowerCase();
	const builtin = LISTS.find((v) => v === name);
	if (builtin) return { type: builtin };
	const { type, id } = findHome(data, ref, false);
	return { type, id };
}

function listItems(
	s: Snapshot,
	a: { list?: string; tag?: string; include_completed?: boolean; limit: number }
) {
	if (!a.list === !a.tag) throw new ToolError('Give either a list or a tag.');
	const view: View = a.tag ? { type: 'tag', tag: a.tag } : viewOf(s.data, a.list!);
	let { data } = s;
	if (view.type === 'project') {
		// As a list: its board would always include what is done.
		const project = { ...data.projects[view.id], view: 'list' as const };
		data = { ...data, projects: { ...data.projects, [view.id]: project } };
	}
	const { sections } = buildView(data, view, s.today, {
		showLogged: !!a.include_completed,
		recentlyDone: new Set(),
		pinned: new Map()
	});
	let left = a.limit;
	const groups = sections.map((sec) => {
		const items = sec.items.slice(0, left).map((t) => brief(s, t));
		left -= items.length;
		return filled({
			// The Logbook's own titles go by the server's clock; every item says when it was completed.
			group: view.type === 'logbook' ? null : sec.key.match(/^up:(.+)/)?.[1] || sec.title,
			items,
			projects: sec.projectsList?.map((p) =>
				filled({
					id: p.id,
					title: p.title,
					when: p.when,
					evening: p.evening,
					deadline: p.deadline
				})
			),
			completed_projects: sec.loggedProjects?.map((p) => ({
				id: p.id,
				title: p.title,
				status: p.status,
				completed_on: completedOn(s, p.completedAt)
			}))
		});
	});
	const total = sections.reduce((n, sec) => n + sec.items.length, 0);
	return {
		today: s.today,
		time_zone: s.timeZone,
		total,
		...(total > a.limit ? { shown: a.limit } : {}),
		groups: groups.filter((g) => g.items || g.projects || g.completed_projects)
	};
}

function search(s: Snapshot, query: string, includeCompleted: boolean, limit: number) {
	const words = query.toLowerCase().split(/\s+/).filter(Boolean);
	if (!words.length) throw new ToolError('Give at least one word to search for.');
	const found = list(s.data, 'todos')
		.filter((t) => includeCompleted || isOpen(t))
		.filter((t) => {
			const parts = [t.title, t.notes, ...t.tags, ...t.checklist.map((c) => c.title)];
			const text = [...parts, homeLabel(s.data, t)].join('\n').toLowerCase();
			return words.every((w) => text.includes(w));
		})
		.sort((a, b) => Number(isOpen(b)) - Number(isOpen(a)) || byOrder(a, b));
	return {
		today: s.today,
		total: found.length,
		items: found.slice(0, limit).map((t) => brief(s, t))
	};
}

function listLists(s: Snapshot) {
	return {
		projects: list(s.data, 'projects')
			.filter((p) => p.status === 'open')
			.sort(byOrder)
			.map((p) =>
				filled({
					id: p.id,
					title: p.title,
					area: p.areaId && s.data.areas[p.areaId]?.title,
					when: p.when,
					evening: p.evening,
					deadline: p.deadline,
					notes: p.notes
				})
			),
		areas: list(s.data, 'areas')
			.sort(byOrder)
			.map((a) => ({ id: a.id, title: a.title })),
		tags: allTags(s.data)
	};
}

// ------------------------------------------------------------ changing

const whenField = z
	.string()
	.max(60)
	.describe(
		'YYYY-MM-DD, or words like "today", "tonight" (This Evening), "tomorrow", "next fri", "in 3 days", "someday". "none" takes the date away.'
	);
const deadlineField = z
	.string()
	.max(60)
	.describe('The day it must be done by, as YYYY-MM-DD or in words. "none" takes it away.');
const itemFields = {
	notes: z.string().describe('Replaces the notes. Plain text or Markdown.'),
	when: whenField,
	reminder: z
		.string()
		.max(60)
		.describe(
			'The time to be notified on the day in "when", like "17:30" or "8pm", in the user\'s time zone. "none" takes it away.'
		),
	deadline: deadlineField,
	list: z.string().describe('"inbox", or a project or area by id or exact name.'),
	tags: z.array(z.string()).describe('Replaces all tags.')
};

const isNone = (text: string) => /^\s*(none|)\s*$/i.test(text);

function parseWhen(text: string, s: Snapshot): WhenChoice {
	if (isNone(text)) return null;
	const p = parseNL(text, s.today, s.now);
	if (!p) throw new ToolError(`"${text}" is not a date Kept understands. Use YYYY-MM-DD.`);
	return p;
}

function parseDeadline(text: string, s: Snapshot): string | null {
	const p = parseWhen(text, s);
	if (p && ('someday' in p || p.reminder))
		throw new ToolError('A deadline must be a date without a time.');
	return p && 'date' in p ? p.date : null;
}

function parseReminder(text: string): string | null {
	if (isNone(text)) return null;
	const time = parseTime(text);
	if (!time) throw new ToolError(`"${text}" is not a time Kept understands. Use HH:MM.`);
	return time;
}

interface Edit {
	title?: string;
	notes?: string;
	when?: string;
	reminder?: string;
	deadline?: string;
	list?: string;
	tags?: string[];
	checklist?: { title: string; done?: boolean; id?: string }[];
	in_progress?: boolean;
}

/** The item after an edit. Later fields win: a date takes an item out of the Inbox again. */
function edited(s: Snapshot, t: Todo, e: Edit): Todo {
	if (isNote(t) && (e.when ?? e.reminder ?? e.deadline ?? e.in_progress) !== undefined)
		throw new ToolError('Notes have no date, reminder, deadline or progress.');
	if (e.title !== undefined && !e.title.trim()) throw new ToolError('The title is empty.');
	const next = { ...t };
	if (e.title !== undefined) next.title = e.title.trim();
	if (e.notes !== undefined) next.notes = e.notes;
	if (e.tags) next.tags = e.tags;
	if (e.in_progress !== undefined) next.inProgress = e.in_progress;
	if (e.checklist)
		next.checklist = e.checklist.map((c) => ({
			id: c.id ?? crypto.randomUUID(),
			title: c.title,
			done: !!c.done
		}));
	if (e.list !== undefined) {
		const name = e.list.trim().toLowerCase();
		const loose = name === 'inbox' || (name === 'notes' && isNote(t));
		if (!loose && LISTS.some((v) => v === name))
			throw new ToolError(`Nothing can be moved to "${e.list}" directly. Set "when" instead.`);
		const home = loose ? null : findHome(s.data, e.list, true);
		Object.assign(
			next,
			homeFields(
				t,
				home && (home.type === 'project' ? { projectId: home.id } : { areaId: home.id })
			)
		);
		if (loose) next.repeat = reschedule(t, { when: null }).repeat ?? t.repeat;
		// Naming the project it is already in is no reason to take it from under its heading.
		if (next.projectId === t.projectId) next.headingId = t.headingId;
	}
	if (e.when !== undefined) Object.assign(next, reschedule(t, whenFields(parseWhen(e.when, s))));
	if (e.reminder !== undefined) {
		next.reminder = parseReminder(e.reminder);
		if (next.reminder && !scheduled(next))
			throw new ToolError('A reminder needs a date. Set "when" as well.');
	}
	if (e.deadline !== undefined) next.deadline = parseDeadline(e.deadline, s);
	return next;
}

type Change = { doc: Todo; extra?: { id: string; doc: Todo } | null; drop?: string | null };

/**
 * Changes an item, starting from its latest saved version. If another device saves it at the same
 * moment, the change is made again on top of that.
 */
async function change(
	db: Db,
	userId: string,
	id: string,
	make: (t: Todo, s: Snapshot) => Change | null
) {
	for (let attempt = 0; attempt < 5; attempt++) {
		const s = await load(db, userId);
		const t = s.data.todos[id];
		if (!t) throw new ToolError(`There is no item with id "${id}". It may have been deleted.`);
		const c = make(t, s);
		if (!c) return full(s, id);
		const doc = parseTodo({ ...c.doc });
		if (!(await saveIfUnchanged(db, userId, id, s.versions.get(id)!, doc, c.extra))) continue;
		if (c.drop) await softDelete(db, userId, 'todos', c.drop);
		s.data.todos[id] = doc;
		return {
			...full(s, id),
			...(c.extra ? { next_copy: { id: c.extra.id, when: c.extra.doc.when } } : {})
		};
	}
	throw new ToolError('This item is being changed somewhere else right now. Try again.');
}

// ------------------------------------------------------------ tools

const INSTRUCTIONS = `Kept is the user's to-do app. Items are to-dos, or notes that are kept rather than done.
"when" is the day the user plans to do something; "deadline" is the day it must be done by. Only set a deadline if the user says there is one.
"reminder" is a time on the day in "when" at which the user gets a notification.
Today holds everything planned for today or earlier, and what is due. Anytime holds what has no date, Someday what is parked.
Repeating holds every to-do that repeats. Moving one to another date does not change its schedule. A paused one stays out of the date lists until it gets a new date.
A new to-do without a date, project or area goes to the Inbox.
Refer to items by title when talking to the user; ids are only for these tools.`;

function buildServer(db: Db, userId: string, scopes: string[]) {
	const server = new McpServer(
		{ name: 'kept', title: 'Kept', version: '1.0.0' },
		{ instructions: INSTRUCTIONS }
	);

	/** Turns what a tool returns into its answer, and mistakes into messages the assistant can act on. */
	const answer =
		<A>(run: (args: A) => Promise<object>) =>
		async (args: A) => {
			try {
				const text = JSON.stringify(await run(args));
				return { content: [{ type: 'text' as const, text }] };
			} catch (e) {
				const known = e instanceof ToolError || e instanceof InvalidBody;
				if (!known) console.error(e);
				const text = known ? e.message : 'Something went wrong in Kept. Try again later.';
				return { content: [{ type: 'text' as const, text }], isError: true };
			}
		};
	const reads = { readOnlyHint: true, openWorldHint: false };
	const adds = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
	const changes = { ...adds, idempotentHint: true };
	const id = z.string().describe('The id of the item, from list_items or search_items.');

	server.registerTool(
		'list_items',
		{
			title: 'List to-dos and notes',
			description:
				'Lists what is in one list, project or area, or has a tag. For "what\'s on today?", use the list "today".',
			inputSchema: z.object({
				list: z
					.string()
					.optional()
					.describe(`One of ${LISTS.join(', ')}, or a project or area by id or exact name.`),
				tag: z.string().optional().describe('Lists open items with this tag, instead of a list.'),
				include_completed: z
					.boolean()
					.optional()
					.describe('For a project: also list what is completed or canceled.'),
				limit: z.number().int().min(1).max(500).default(100)
			}),
			annotations: reads
		},
		answer(async (a) => listItems(await load(db, userId), a))
	);
	server.registerTool(
		'search_items',
		{
			title: 'Search to-dos and notes',
			description:
				'Finds items that contain every word, in the title, notes, checklist, tags or project name.',
			inputSchema: z.object({
				query: z.string().max(200),
				include_completed: z.boolean().default(false),
				limit: z.number().int().min(1).max(200).default(30)
			}),
			annotations: reads
		},
		answer(async (a) => search(await load(db, userId), a.query, a.include_completed, a.limit))
	);
	server.registerTool(
		'get_item',
		{
			title: 'Get a to-do or note',
			description: 'Gets one item with its notes and checklist.',
			inputSchema: z.object({ id }),
			annotations: reads
		},
		answer(async (a) => {
			const s = await load(db, userId);
			if (!s.data.todos[a.id]) throw new ToolError(`There is no item with id "${a.id}".`);
			return full(s, a.id);
		})
	);
	server.registerTool(
		'list_lists',
		{
			title: 'List projects, areas and tags',
			description: 'Lists all open projects, all areas and all tags in use.',
			inputSchema: z.object({}),
			annotations: reads
		},
		answer(async () => listLists(await load(db, userId)))
	);
	if (!scopes.includes(WRITE)) return server;

	server.registerTool(
		'create_item',
		{
			title: 'Add a to-do or note',
			description: 'Adds a to-do or a note. Without a date or list, a to-do goes to the Inbox.',
			inputSchema: z.object({
				title: z.string(),
				type: z.enum(['todo', 'note']).default('todo'),
				...z.object(itemFields).partial().shape,
				checklist: z.array(z.string()).optional().describe('Steps, in order.')
			}),
			annotations: adds
		},
		answer(async ({ type, checklist, ...e }) => {
			const s = await load(db, userId);
			const now = Date.now();
			const blank: Todo = { ...TODO_DEFAULTS, type, order: now, createdAt: now };
			blank.inbox = type === 'todo';
			const steps = checklist?.map((title) => ({ title }));
			const doc = parseTodo({ ...edited(s, blank, { ...e, checklist: steps }) });
			const newId = crypto.randomUUID();
			await upsert(db, userId, 'todos', newId, doc);
			s.data.todos[newId] = doc;
			return full(s, newId);
		})
	);
	server.registerTool(
		'update_item',
		{
			title: 'Change a to-do or note',
			description:
				'Changes an item: its text, date, reminder, deadline, tags, checklist or progress, or moves it to another list. Only the given fields change. Use set_status to complete it.',
			inputSchema: z.object({
				id,
				title: z.string().optional(),
				...z.object(itemFields).partial().shape,
				checklist: z
					.array(
						z.object({
							id: z.string().optional().describe('Keep the id of a step that already exists.'),
							title: z.string(),
							done: z.boolean().default(false)
						})
					)
					.optional()
					.describe('Replaces the whole checklist: get the item first and send every step.'),
				in_progress: z
					.boolean()
					.optional()
					.describe('Whether it is being worked on. Shown on project boards.')
			}),
			annotations: changes
		},
		answer(({ id, ...e }) => change(db, userId, id, (t, s) => ({ doc: edited(s, t, e) })))
	);
	server.registerTool(
		'set_status',
		{
			title: 'Complete, cancel or reopen a to-do',
			description:
				'Completes, cancels or reopens a to-do. Completing one that repeats also schedules the next.',
			inputSchema: z.object({ id, status: z.enum(['done', 'canceled', 'open']) }),
			annotations: changes
		},
		answer(({ id, status }) => {
			const copyId = crypto.randomUUID();
			return change(db, userId, id, (t, s) => {
				if (isNote(t)) throw new ToolError('Notes are never completed.');
				if (t.status === status) return null;
				if (status === 'open') {
					const { fields, drop } = reopen(s.data, t);
					return { doc: { ...t, ...fields }, drop };
				}
				if (!isOpen(t)) return { doc: { ...t, status } };
				const canceled = status === 'canceled';
				const { fields, copy } = complete(t, canceled, s.today, Date.now(), copyId);
				return { doc: { ...t, ...fields }, extra: copy && { id: copyId, doc: copy } };
			});
		})
	);
	server.registerTool(
		'delete_item',
		{
			title: 'Delete a to-do or note',
			description:
				'Moves an item to the Trash, where the user can restore it for 30 days. To finish a to-do, use set_status instead.',
			inputSchema: z.object({ id }),
			annotations: { ...changes, destructiveHint: true }
		},
		answer(async (a) => {
			const s = await load(db, userId);
			const t = s.data.todos[a.id];
			if (!t) throw new ToolError(`There is no item with id "${a.id}".`);
			await softDelete(db, userId, 'todos', a.id);
			return { deleted: t.title };
		})
	);
	server.registerTool(
		'create_project',
		{
			title: 'Add a project',
			description: 'Adds a project, which to-dos and notes can then be put in.',
			inputSchema: z.object({
				title: z.string(),
				notes: z.string().optional(),
				area: z.string().optional().describe('The area it belongs to, by id or exact name.'),
				when: whenField
					.optional()
					.describe(
						'The day it starts, as YYYY-MM-DD or in words, or "someday". Until then its undated to-dos are left out of Anytime.'
					),
				deadline: deadlineField.optional()
			}),
			annotations: adds
		},
		answer(async (a) => {
			if (!a.title.trim()) throw new ToolError('The title is empty.');
			const s = await load(db, userId);
			const area = a.area === undefined ? null : findHome(s.data, a.area, true);
			if (area && area.type !== 'area') throw new ToolError(`"${a.area}" is not an area.`);
			const when = a.when === undefined ? null : parseWhen(a.when, s);
			if (when && 'date' in when && when.reminder)
				throw new ToolError('Projects have no reminders. Give a date without a time.');
			const now = Date.now();
			const doc = parseProject({
				...PROJECT_DEFAULTS,
				title: a.title.trim(),
				notes: a.notes ?? '',
				areaId: area?.id ?? null,
				...projectWhen(when),
				deadline: a.deadline === undefined ? null : parseDeadline(a.deadline, s),
				order: now,
				createdAt: now
			});
			const newId = crypto.randomUUID();
			await upsert(db, userId, 'projects', newId, doc);
			return filled({
				id: newId,
				title: doc.title,
				area: area?.title,
				when: doc.when,
				evening: doc.evening,
				deadline: doc.deadline
			});
		})
	);
	return server;
}

// ------------------------------------------------------------ requests

const handler = createMcpHandler(
	({ authInfo }) => buildServer(getDb(env.DB), authInfo!.extra!.userId as string, authInfo!.scopes),
	{ maxRequestBodySize: 256 * 1024 }
);

const refuse = (status: number, message: string) =>
	Response.json({ jsonrpc: '2.0', error: { code: -32000, message }, id: null }, { status });

/** Answers a request to /mcp. */
export async function serveMcp(request: Request, auth: ReturnType<typeof getAuth>) {
	const { origin } = new URL(request.url);
	const from = request.headers.get('origin');
	if (from && from !== origin) return refuse(403, 'Requests from other websites are not allowed');

	const resource = mcpUrl(origin);
	const serve = requireMcpAuth(
		auth,
		async (req, token) => {
			const userId = token.sub!;
			const clientId = token.azp as string;
			const allowed = await env.MCP_LIMIT?.limit({ key: userId });
			if (allowed && !allowed.success) return refuse(429, 'Too many requests. Wait a minute.');

			// Disconnecting an assistant, or making it read-only, applies to tokens it already has.
			const granted = await grantedScopes(getDb(env.DB), userId, clientId);
			const scopes = String(token.scope)
				.split(' ')
				.filter((s) => granted.includes(s));
			if (!scopes.includes(READ)) {
				const metadata = `${origin}/.well-known/oauth-protected-resource/mcp`;
				const res = refuse(401, 'This assistant was disconnected from Kept');
				res.headers.set(
					'www-authenticate',
					`Bearer error="invalid_token", resource_metadata="${metadata}", scope="${READ} ${WRITE}"`
				);
				return res;
			}
			return handler.fetch(req, {
				authInfo: { token: '', clientId, scopes, extra: { userId } }
			});
		},
		{ resource, requiredScopes: [READ], challengeScopes: [READ, WRITE] }
	);
	return serve(request);
}
