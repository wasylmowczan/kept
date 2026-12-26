// Connects with the official MCP client, the way an assistant does: registering, signing in with
// OAuth, approval by the person, and then calling tools.
import {
	Client,
	StreamableHTTPClientTransport,
	type OAuthClientProvider
} from '@modelcontextprotocol/client';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays, dateIn } from '../dates';
import {
	AREA_DEFAULTS,
	PROJECT_DEFAULTS,
	TODO_DEFAULTS,
	type Connection,
	type Todo
} from '../types';
import { startApp } from './test-app';
import { settled } from './test-workers';

const ORIGIN = 'https://kept.test';
const ZONE = 'Pacific/Kiritimati'; // UTC+14: most of the time already tomorrow for the server
const DAY = 86_400_000;

type App = Awaited<ReturnType<typeof startApp>>;
type Person = Awaited<ReturnType<App['signIn']>>;
let app: App;
let ann: Person;
let bob: Person;
let anns: Assistant;

const appFetch = (url: string | URL, init?: RequestInit) => app.request(String(url), init);

type Answer = Record<string, unknown> & { id: string };
type Assistant = Awaited<ReturnType<typeof connect>>;

/**
 * Connects an assistant to someone's Kept. `scope` is what the person approves, by default everything
 * the assistant asks for. `asks` replaces what the official client would ask for.
 */
async function connect(
	person: Person,
	{ scope, asks, name = 'Helper' }: { scope?: string; asks?: string; name?: string } = {}
) {
	const saved: { client?: never; tokens?: { access_token: string }; verifier?: string } = {};
	let authorize: URL | undefined;
	const provider: OAuthClientProvider = {
		redirectUrl: 'https://assistant.test/callback',
		clientMetadata: {
			client_name: name,
			redirect_uris: ['https://assistant.test/callback'],
			token_endpoint_auth_method: 'none',
			grant_types: ['authorization_code', 'refresh_token']
		},
		clientInformation: () => saved.client,
		saveClientInformation: (c) => void (saved.client = c as never),
		tokens: () => saved.tokens as never,
		saveTokens: (t) => void (saved.tokens = t),
		redirectToAuthorization: (url) => {
			if (asks) url.searchParams.set('scope', asks);
			authorize = url;
		},
		saveCodeVerifier: (v) => void (saved.verifier = v),
		codeVerifier: () => saved.verifier!
	};
	const transport = () =>
		new StreamableHTTPClientTransport(new URL(`${ORIGIN}/mcp`), {
			authProvider: provider,
			fetch: appFetch
		});
	const first = transport();
	await new Client({ name: 'test', version: '1' }).connect(first).catch(() => {});
	if (!authorize) throw new Error('The assistant was not sent to sign in');

	const page = await person.call('GET', authorize.pathname + authorize.search);
	const location = new URL(page.headers.get('location')!, ORIGIN);
	if (location.pathname !== '/connect') throw new Error(`Sent to ${location}`);
	const res = await person.call('POST', '/api/auth/oauth2/consent', {
		accept: true,
		scope: scope ?? location.searchParams.get('scope'),
		oauth_query: location.search.slice(1)
	});
	const { url } = (await res.json()) as { url: string };
	await first.finishAuth(new URL(url).searchParams);

	const client = new Client({ name: 'test', version: '1' });
	await client.connect(transport());
	const call = async (tool: string, args: object = {}) => {
		const r = await client.callTool({ name: tool, arguments: args as Record<string, unknown> });
		const text = (r.content as { text: string }[])[0].text;
		return { failed: !!r.isError, text };
	};
	return {
		client,
		saved,
		/** Calls a tool and returns its answer. */
		use: async (tool: string, args?: object) => {
			const { failed, text } = await call(tool, args);
			if (failed) throw new Error(text);
			return JSON.parse(text) as Answer;
		},
		/** Calls a tool that is expected to fail and returns the message. */
		fail: async (tool: string, args?: object) => {
			const { failed, text } = await call(tool, args);
			expect(failed).toBe(true);
			return text;
		}
	};
}

const todo = (o: Partial<Todo>): Todo => ({ ...TODO_DEFAULTS, ...o });
const saved = async (id: string, person = ann) =>
	(await person.sync()).todos.find((t) => t.id === id)!;
const titles = (r: Answer) =>
	(r.groups as { items?: { title: string }[] }[]).flatMap((g) => g.items ?? []).map((i) => i.title);

beforeAll(async () => {
	app = await startApp();
	ann = await app.signIn('ann@example.com', ORIGIN);
	bob = await app.signIn('bob@example.com', ORIGIN);
	await ann.call('PUT', '/api/settings', { timeZone: ZONE });
	anns = await connect(ann);
}, 30_000);
afterAll(() => app?.dispose());
beforeEach(async () => {
	await settled();
	for (const t of ['todos', 'projects', 'areas', 'headings'])
		await app.db.prepare(`delete from ${t}`).run();
});

describe('connecting', () => {
	it('answers 401 and says where to sign in', async () => {
		for (const headers of [undefined, { authorization: 'Bearer made-up' }]) {
			const res = await app.request(`${ORIGIN}/mcp`, { method: 'POST', headers, body: '{}' });
			expect(res.status).toBe(401);
			expect(res.headers.get('www-authenticate')).toContain(
				'/.well-known/oauth-protected-resource'
			);
		}
	});

	it('asks someone who is signed out to sign in first, and then to approve', async () => {
		const client = await app.request(`${ORIGIN}/api/auth/oauth2/register`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({
				client_name: 'Helper',
				redirect_uris: ['https://assistant.test/callback'],
				token_endpoint_auth_method: 'none'
			})
		});
		const { client_id } = (await client.json()) as { client_id: string };
		const query = new URLSearchParams({
			client_id,
			response_type: 'code',
			redirect_uri: 'https://assistant.test/callback',
			scope: 'todos:read',
			state: 'x',
			code_challenge: 'a'.repeat(43),
			code_challenge_method: 'S256',
			resource: `${ORIGIN}/mcp`
		});
		const start = await app.request(`${ORIGIN}/api/auth/oauth2/authorize?${query}`);
		const login = new URL(start.headers.get('location')!, ORIGIN);
		expect(login.pathname).toBe('/login');
		const cat = await app.signIn('cat@example.com', ORIGIN, login.search.slice(1));
		const next = new URL(cat.location!, ORIGIN);
		expect(next.pathname).toBe('/connect');
		expect(next.searchParams.get('client_id')).toBe(client_id);
	});

	it.each([
		'http://localhost:51234/callback',
		'http://127.0.0.1:51234/callback',
		'cursor://anysphere.cursor-mcp/oauth/callback',
		'https://claude.ai/api/mcp/auth_callback'
	])('lets an app register that returns to %s, without saying what kind it is', async (uri) => {
		const res = await app.request(`${ORIGIN}/api/auth/oauth2/register`, {
			method: 'POST',
			headers: { 'content-type': 'application/json', 'cf-connecting-ip': '198.51.100.7' },
			body: JSON.stringify({
				client_name: 'Local app',
				redirect_uris: [uri],
				grant_types: ['authorization_code', 'refresh_token'],
				response_types: ['code'],
				token_endpoint_auth_method: 'none'
			})
		});
		expect(await res.json()).toMatchObject({ redirect_uris: [uri] });
		expect(res.status).toBe(201);
	});

	it('does not accept the session cookie of the app', async () => {
		expect((await ann.call('POST', '/mcp', {})).status).toBe(401);
	});

	it('refuses requests from other websites', async () => {
		const res = await app.request(`${ORIGIN}/mcp`, {
			method: 'POST',
			headers: {
				origin: 'https://elsewhere.test',
				authorization: `Bearer ${anns.saved.tokens!.access_token}`
			}
		});
		expect(res.status).toBe(403);
	});

	it('does not let an access token into the rest of the app', async () => {
		const headers = { authorization: `Bearer ${anns.saved.tokens!.access_token}` };
		expect((await app.request(`${ORIGIN}/api/sync`, { headers })).status).toBe(401);
	});

	it('offers only reading when that is what the person approved', async () => {
		const reader = await connect(ann, { scope: 'todos:read offline_access', name: 'Reader' });
		const { tools } = await reader.client.listTools();
		expect(tools.map((t) => t.name)).toEqual([
			'list_items',
			'search_items',
			'get_item',
			'list_lists'
		]);
		expect(tools.every((t) => t.annotations?.readOnlyHint)).toBe(true);
		await reader.client
			.callTool({ name: 'create_item', arguments: { title: 'x' } })
			.catch(() => {});
		expect((await ann.sync()).todos).toEqual([]);
	});

	it.each([
		{ approves: 'everything', scope: undefined, tool: 'create_item' },
		{ approves: 'reading', scope: 'todos:read offline_access', tool: undefined }
	])(
		'keeps an app that only asks for the listed scopes signed in, after approving $approves',
		async ({ scope, tool }) => {
			// Like T3 Code: it asks for what the metadata of /mcp lists, which has no offline_access.
			const listed = await app.request(`${ORIGIN}/.well-known/oauth-protected-resource/mcp`);
			const { scopes_supported } = (await listed.json()) as { scopes_supported: string[] };
			expect(scopes_supported).toEqual(['todos:read', 'todos:write']);
			const helper = await connect(ann, { asks: scopes_supported.join(' '), scope });
			const before = helper.saved.tokens!.access_token;

			vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 61 * 60_000 });
			try {
				const expired = await app.request(`${ORIGIN}/mcp`, {
					method: 'POST',
					headers: { authorization: `Bearer ${before}` }
				});
				expect(expired.status).toBe(401);
				await helper.use('list_lists');
				expect(helper.saved.tokens!.access_token).not.toBe(before);
				const { tools } = await helper.client.listTools();
				expect(tools.find((t) => t.name === 'create_item')?.name).toBe(tool);
			} finally {
				vi.useRealTimers();
			}
		}
	);

	it('marks only deleting as destructive', async () => {
		const { tools } = await anns.client.listTools();
		expect(tools.filter((t) => t.annotations?.destructiveHint).map((t) => t.name)).toEqual([
			'delete_item'
		]);
	});

	it('can be ended by the person, and by nobody else', async () => {
		const helper = await connect(ann, { name: 'Goodbye' });
		const list = async (p: Person) =>
			(await (await p.call('GET', '/api/connections')).json()) as Connection[];
		const mine = (await list(ann)).find((c) => c.name === 'Goodbye')!;
		expect(mine.canWrite).toBe(true);
		expect(await list(bob)).toEqual([]);

		// Tokens are fetched the way assistants do it: as a form, without cookies or an origin.
		let tokens = helper.saved.tokens as unknown as Record<string, string>;
		const refresh = () =>
			app.request(`${ORIGIN}/api/auth/oauth2/token`, {
				method: 'POST',
				headers: { 'content-type': 'application/x-www-form-urlencoded' },
				body: new URLSearchParams({
					grant_type: 'refresh_token',
					refresh_token: tokens.refresh_token,
					client_id: (helper.saved.client as unknown as { client_id: string }).client_id,
					resource: `${ORIGIN}/mcp`
				})
			});
		const refreshed = await refresh();
		expect(refreshed.status).toBe(200);
		tokens = (await refreshed.json()) as Record<string, string>;

		await bob.call('DELETE', `/api/connections?id=${mine.id}`);
		await helper.use('list_lists');

		await ann.call('DELETE', `/api/connections?id=${mine.id}`);
		expect((await list(ann)).map((c) => c.name)).not.toContain('Goodbye');
		const res = await app.request(`${ORIGIN}/mcp`, {
			method: 'POST',
			headers: { authorization: `Bearer ${tokens.access_token}` }
		});
		expect(res.status).toBe(401);
		expect((await refresh()).status).toBe(400);
	});

	it('works for clients that use the older protocol', async () => {
		const res = await app.request(`${ORIGIN}/mcp`, {
			method: 'POST',
			headers: {
				authorization: `Bearer ${anns.saved.tokens!.access_token}`,
				'content-type': 'application/json',
				accept: 'application/json, text/event-stream'
			},
			body: JSON.stringify({
				jsonrpc: '2.0',
				id: 1,
				method: 'initialize',
				params: {
					protocolVersion: '2025-06-18',
					capabilities: {},
					clientInfo: { name: 'old', version: '1' }
				}
			})
		});
		expect(res.status).toBe(200);
		expect(await res.text()).toContain('"protocolVersion":"2025-06-18"');
	});
});

describe('reading', () => {
	it('lists Today by the date where the person is', async () => {
		const td = dateIn(ZONE);
		await ann.put('todos/a', todo({ title: 'Today', when: td }));
		await ann.put('todos/b', todo({ title: 'Tonight', when: td, evening: true }));
		await ann.put('todos/c', todo({ title: 'Tomorrow', when: addDays(td, 1) }));
		await ann.put('todos/d', todo({ title: 'Due', deadline: td }));
		const r = await anns.use('list_items', { list: 'today' });
		expect(r).toMatchObject({ today: td, time_zone: ZONE, total: 3 });
		expect(titles(r).sort()).toEqual(['Due', 'Today', 'Tonight']);
		expect(titles(await anns.use('list_items', { list: 'Upcoming' }))).toEqual(['Tomorrow']);
	});

	it('lists projects and areas by name, and tags', async () => {
		await ann.put('areas/a1', { ...AREA_DEFAULTS, title: 'Home' });
		await ann.put('projects/p1', {
			...PROJECT_DEFAULTS,
			title: 'Garden',
			areaId: 'a1',
			view: 'board'
		});
		await ann.put('todos/a', todo({ title: 'Dig', projectId: 'p1', tags: ['spade'] }));
		await ann.put(
			'todos/b',
			todo({ title: 'Sown', projectId: 'p1', status: 'done', completedAt: 5 })
		);
		await ann.put('todos/n', todo({ title: 'Seeds', projectId: 'p1', type: 'note' }));
		expect(titles(await anns.use('list_items', { list: 'garden' }))).toEqual(['Seeds', 'Dig']);
		expect(titles(await anns.use('list_items', { list: 'p1', include_completed: true }))).toEqual([
			'Seeds',
			'Dig',
			'Sown'
		]);
		expect(titles(await anns.use('list_items', { tag: 'spade' }))).toEqual(['Dig']);
		expect((await anns.use('list_items', { list: 'Home' })).groups).toEqual([
			{ projects: [{ id: 'p1', title: 'Garden' }] }
		]);
		expect(await anns.use('list_lists')).toEqual({
			projects: [{ id: 'p1', title: 'Garden', area: 'Home' }],
			areas: [{ id: 'a1', title: 'Home' }],
			tags: ['spade']
		});
	});

	it('shows headings, and leaves a to-do under its heading unless it moves away', async () => {
		await ann.put('projects/p1', { ...PROJECT_DEFAULTS, title: 'Trip' });
		await ann.put('projects/p2', { ...PROJECT_DEFAULTS, title: 'House' });
		await ann.put('headings/h', { title: 'Pack', projectId: 'p1' });
		await ann.put('todos/a', todo({ title: 'Socks', projectId: 'p1', headingId: 'h' }));
		expect((await anns.use('list_items', { list: 'Trip' })).groups).toMatchObject([
			{ group: 'Pack', items: [{ title: 'Socks', heading: 'Pack' }] }
		]);
		expect(await anns.use('update_item', { id: 'a', list: 'Trip' })).toMatchObject({
			heading: 'Pack'
		});
		expect(await anns.use('update_item', { id: 'a', list: 'House' })).not.toHaveProperty('heading');
		expect((await ann.sync()).todos[0]).toMatchObject({ projectId: 'p2', headingId: null });
	});

	it('adds a project that starts later, and lists it where it waits', async () => {
		const made = await anns.use('create_project', { title: 'Trip', when: 'someday' });
		expect(made).toMatchObject({ title: 'Trip', when: 'someday' });
		expect((await anns.use('list_items', { list: 'someday' })).groups).toEqual([
			{ projects: [{ id: made.id, title: 'Trip', when: 'someday' }] }
		]);
		await ann.put('todos/a', todo({ title: 'Book', projectId: made.id as string }));
		expect(await anns.use('list_items', { list: 'anytime' })).toMatchObject({ total: 0 });
		expect(await anns.fail('create_project', { title: 'Trip', when: 'whenever' })).toMatch(
			/not a date/
		);
	});

	it('asks for an id when a name is not unique', async () => {
		await ann.put('projects/p1', { ...PROJECT_DEFAULTS, title: 'Trip' });
		await ann.put('projects/p2', { ...PROJECT_DEFAULTS, title: 'Trip' });
		expect(await anns.fail('list_items', { list: 'Trip' })).toMatch(/p1.*p2/);
		expect(await anns.fail('list_items', { list: 'Nowhere' })).toMatch(/no list called/);
	});

	it('limits long lists and says so', async () => {
		for (const id of ['a', 'b', 'c'])
			await ann.put(`todos/${id}`, todo({ title: id, inbox: true }));
		const r = await anns.use('list_items', { list: 'inbox', limit: 2 });
		expect(r).toMatchObject({ total: 3, shown: 2 });
		expect(titles(r)).toHaveLength(2);
	});

	it('searches everything in an item', async () => {
		const checklist = [{ id: 'c1', title: 'Oat milk', done: false }];
		await ann.put('todos/a', todo({ title: 'Shopping', notes: 'at the market', checklist }));
		await ann.put('todos/b', todo({ title: 'Old milk', status: 'done', completedAt: 5 }));
		const find = async (args: object) =>
			((await anns.use('search_items', args)).items as { title: string }[]).map((t) => t.title);
		expect(await find({ query: 'MARKET milk' })).toEqual(['Shopping']);
		expect(await find({ query: 'milk', include_completed: true })).toEqual([
			'Shopping',
			'Old milk'
		]);
		expect(await anns.use('get_item', { id: 'a' })).toMatchObject({
			notes: 'at the market',
			checklist
		});
	});
});

describe('changing', () => {
	it('adds a to-do to the Inbox, or where it is told to', async () => {
		await ann.put('projects/p1', { ...PROJECT_DEFAULTS, title: 'Garden' });
		const milk = await anns.use('create_item', { title: 'Milk' });
		expect(await saved(milk.id)).toMatchObject({ title: 'Milk', inbox: true, when: null });
		const dig = await anns.use('create_item', {
			title: 'Dig',
			list: 'garden',
			when: 'tonight',
			deadline: '2030-01-31',
			tags: ['spade'],
			checklist: ['Front', 'Back']
		});
		const t = await saved(dig.id);
		expect(t).toMatchObject({
			projectId: 'p1',
			inbox: false,
			when: dateIn(ZONE),
			evening: true,
			deadline: '2030-01-31',
			tags: ['spade']
		});
		expect(t.checklist.map((c) => [c.title, c.done])).toEqual([
			['Front', false],
			['Back', false]
		]);
		const note = await anns.use('create_item', { title: 'Idea', type: 'note' });
		expect(await saved(note.id)).toMatchObject({ type: 'note', inbox: false });
	});

	it('changes only what is given', async () => {
		const before = todo({ title: 'Report', notes: 'Long', tags: ['work'], inbox: true, order: 7 });
		await ann.put('todos/a', before);
		await anns.use('update_item', { id: 'a', when: '2030-05-03' });
		expect(await saved('a')).toMatchObject({ ...before, when: '2030-05-03', inbox: false });
		await anns.use('update_item', { id: 'a', list: 'inbox' });
		expect(await saved('a')).toMatchObject({ ...before, when: null, inbox: true });
	});

	it('sets, moves and removes a reminder', async () => {
		const { id } = await anns.use('create_item', { title: 'Call', when: '2030-05-03 5:30pm' });
		expect(await saved(id)).toMatchObject({ when: '2030-05-03', reminder: '17:30' });
		const item = await anns.use('update_item', { id, when: '2030-05-04' });
		expect(item).toMatchObject({ when: '2030-05-04', reminder: '17:30' });
		await anns.use('update_item', { id, reminder: '8am' });
		expect(await saved(id)).toMatchObject({ when: '2030-05-04', reminder: '08:00' });
		await anns.use('update_item', { id, reminder: 'none' });
		expect(await saved(id)).toMatchObject({ when: '2030-05-04', reminder: null });

		await anns.use('update_item', { id, when: 'none' });
		expect(await anns.fail('update_item', { id, reminder: '17:30' })).toMatch(/needs a date/);
		expect(await anns.fail('update_item', { id, when: 'today', reminder: 'soon' })).toMatch(
			/not a time/
		);
		expect(await anns.fail('update_item', { id, deadline: 'fri 8pm' })).toMatch(/without a time/);
		expect(await anns.fail('create_project', { title: 'P', when: 'fri 8pm' })).toMatch(
			/no reminders/
		);
	});

	it('explains what it cannot do', async () => {
		await ann.put('todos/n', todo({ title: 'Idea', type: 'note' }));
		await ann.put('todos/a', todo({ title: 'Task' }));
		expect(await anns.fail('update_item', { id: 'n', when: 'today' })).toMatch(
			/Notes have no date/
		);
		expect(await anns.fail('set_status', { id: 'n', status: 'done' })).toMatch(/never completed/);
		expect(await anns.fail('update_item', { id: 'a', when: 'whenever' })).toMatch(/not a date/);
		expect(await anns.fail('update_item', { id: 'a', list: 'today' })).toMatch(/Set "when"/);
		expect(await anns.fail('update_item', { id: 'gone', title: 'x' })).toMatch(/no item/);
		expect(await anns.fail('create_item', { title: ' ' })).toMatch(/title is empty/);
	});

	it('completes, cancels and reopens', async () => {
		await ann.put('todos/a', todo({ title: 'Task' }));
		await anns.use('set_status', { id: 'a', status: 'done' });
		const done = await saved('a');
		expect(done.status).toBe('done');
		expect(done.completedAt).toBeGreaterThan(Date.now() - 60_000);
		await anns.use('set_status', { id: 'a', status: 'canceled' });
		expect((await saved('a')).status).toBe('canceled');
		await anns.use('set_status', { id: 'a', status: 'open' });
		expect(await saved('a')).toMatchObject({ status: 'open', completedAt: null });
	});

	it('schedules the next copy of a repeating to-do, and takes it back when reopened', async () => {
		const td = dateIn(ZONE);
		const repeat = { freq: 'daily' as const, interval: 1, mode: 'fixed' as const };
		await ann.put('todos/a', todo({ title: 'Plants', when: td, repeat }));
		const r = await anns.use('set_status', { id: 'a', status: 'done' });
		expect(r.next_copy).toMatchObject({ when: addDays(td, 1) });
		// Again changes nothing: there is still one copy.
		await anns.use('set_status', { id: 'a', status: 'done' });
		const all = (await ann.sync()).todos;
		expect(all.map((t) => [t.status, t.when]).sort()).toEqual([
			['done', td],
			['open', addDays(td, 1)]
		]);
		await anns.use('set_status', { id: 'a', status: 'open' });
		expect((await ann.sync()).todos.map((t) => t.id)).toEqual(['a']);
	});

	it('moves one of a series without its schedule, and resumes a paused one with a date', async () => {
		const td = dateIn(ZONE);
		const repeat = { freq: 'daily' as const, interval: 7, mode: 'fixed' as const };
		await ann.put('todos/a', todo({ title: 'Plants', when: td, repeat }));
		await anns.use('update_item', { id: 'a', when: addDays(td, 2) });
		expect((await saved('a')).repeat).toEqual({ ...repeat, day: td });

		await ann.put(
			'todos/a',
			todo({ title: 'Plants', when: td, repeat: { ...repeat, paused: true } })
		);
		expect((await anns.use('list_items', { list: 'today' })).total).toBe(0);
		const r = await anns.use('list_items', { list: 'repeating' });
		expect(r.groups).toMatchObject([
			{ group: 'Paused', items: [{ repeats: 'Every 7 days', repeat_paused: true }] }
		]);
		await anns.use('update_item', { id: 'a', when: 'today' });
		expect((await anns.use('list_items', { list: 'today' })).total).toBe(1);
	});

	it('moves deleted items to the Trash', async () => {
		await ann.put('todos/a', todo({ title: 'Oops' }));
		await anns.use('delete_item', { id: 'a' });
		expect((await ann.sync()).todos).toEqual([]);
		const trash = (await (await ann.call('GET', '/api/trash')).json()) as { todos: Todo[] };
		expect(trash.todos.map((t) => t.title)).toEqual(['Oops']);
	});

	it('adds a project to an area', async () => {
		await ann.put('areas/a1', { ...AREA_DEFAULTS, title: 'Home' });
		const p = await anns.use('create_project', { title: 'Attic', area: 'home' });
		expect((await ann.sync()).projects).toMatchObject([{ id: p.id, title: 'Attic', areaId: 'a1' }]);
	});

	it('is part of what other devices get on their next sync', async () => {
		await ann.put('todos/a', todo({ title: 'Before' }));
		await app.db
			.prepare('update todos set updated_at = ?')
			.bind(Date.now() - DAY)
			.run();
		const { cursor } = await ann.sync();
		await anns.use('update_item', { id: 'a', title: 'After' });
		expect((await ann.sync(cursor)).todos.map((t) => t.title)).toEqual(['After']);
	});

	it('keeps every change when several are made at once', async () => {
		const repeat = { freq: 'daily' as const, interval: 1, mode: 'fixed' as const };
		await ann.put('todos/a', todo({ title: 'Task', when: '2026-01-01', repeat }));
		await Promise.all([
			anns.use('update_item', { id: 'a', notes: 'Notes' }),
			anns.use('update_item', { id: 'a', tags: ['tag'] }),
			anns.use('set_status', { id: 'a', status: 'done' })
		]);
		expect(await saved('a')).toMatchObject({ notes: 'Notes', tags: ['tag'], status: 'done' });
		expect((await ann.sync()).todos).toHaveLength(2);
	});
});

describe('each connection only reaches one person', () => {
	it('for reading and changing', async () => {
		const bobs = await connect(bob);
		await ann.put('projects/p1', { ...PROJECT_DEFAULTS, title: 'Secret plan' });
		await ann.put('todos/a', todo({ title: 'Secret', tags: ['hush'], inbox: true }));

		expect((await bobs.use('list_items', { list: 'inbox' })).total).toBe(0);
		expect((await bobs.use('search_items', { query: 'secret' })).total).toBe(0);
		expect(await bobs.use('list_lists')).toEqual({ projects: [], areas: [], tags: [] });
		await bobs.fail('list_items', { list: 'p1' });
		await bobs.fail('get_item', { id: 'a' });
		await bobs.fail('update_item', { id: 'a', title: 'Hacked' });
		await bobs.fail('set_status', { id: 'a', status: 'done' });
		await bobs.fail('delete_item', { id: 'a' });
		await bobs.fail('create_item', { title: 'x', list: 'p1' });
		expect(await saved('a')).toMatchObject({ title: 'Secret', status: 'open' });
		expect((await bob.sync()).todos).toEqual([]);
	});
});

describe('settings', () => {
	it('only takes time zones that exist', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		for (const timeZone of ['Mars/Olympus', '', 5, null])
			expect((await bob.call('PUT', '/api/settings', { timeZone })).status).toBe(400);
		expect((await bob.call('PUT', '/api/settings', { timeZone: 'Europe/Warsaw' })).status).toBe(
			200
		);
	});
});
