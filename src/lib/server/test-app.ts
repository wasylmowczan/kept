// Test helper: runs the real request handler and API routes against an empty, in-memory D1
// database, with a stand-in for Google. Nothing here touches a stored or remote database.
import { readFileSync } from 'node:fs';
import { vi } from 'vitest';
import { getPlatformProxy } from 'wrangler';
import type { SyncResponse } from '../types';
import { env } from './test-workers';

const readDrizzle = (file: string) =>
	readFileSync(new URL(`../../../drizzle/${file}`, import.meta.url), 'utf8');

export const migrations = (
	JSON.parse(readDrizzle('meta/_journal.json')) as { entries: { tag: string }[] }
).entries.map((e) => e.tag);

export async function applyMigration(db: D1Database, tag: string) {
	for (const sql of readDrizzle(`${tag}.sql`).split('--> statement-breakpoint'))
		if (sql.trim()) await db.prepare(sql).run();
}

export async function emptyDatabase() {
	const proxy = await getPlatformProxy<{ DB: D1Database }>({
		configPath: 'wrangler.jsonc',
		persist: false,
		envFiles: [],
		remoteBindings: false
	});
	return { db: proxy.env.DB, dispose: proxy.dispose };
}

export async function startApp() {
	const { db, dispose } = await emptyDatabase();
	for (const tag of migrations) await applyMigration(db, tag);
	Object.assign(env, {
		DB: db,
		BETTER_AUTH_SECRET: 'a-secret-that-is-only-used-in-tests',
		GOOGLE_CLIENT_ID: 'test-client',
		GOOGLE_CLIENT_SECRET: 'test-secret'
	});

	const { handle } = await import('../../hooks.server');
	const doc = await import('../../routes/api/[kind]/[id]/+server');
	const trashRoute = await import('../../routes/api/trash/+server');
	const syncRoute = await import('../../routes/api/sync/+server');
	const settingsRoute = await import('../../routes/api/settings/+server');
	const notificationsRoute = await import('../../routes/api/notifications/+server');
	const connectionsRoute = await import('../../routes/api/connections/+server');

	/** Sends a request through hooks.server.ts and then to the matching route. */
	async function request(url: string, init: RequestInit = {}): Promise<Response> {
		const req = new Request(url, init);
		const event = { url: new URL(url), request: req, locals: {}, params: {} };
		const resolve = async () => {
			const { pathname } = event.url;
			if (pathname === '/api/sync') return syncRoute.GET(event as never);
			if (pathname === '/api/trash')
				return req.method === 'DELETE'
					? trashRoute.DELETE(event as never)
					: trashRoute.GET(event as never);
			if (pathname === '/api/settings') return settingsRoute.PUT(event as never);
			if (pathname === '/api/notifications')
				return notificationsRoute[req.method as 'GET' | 'PUT' | 'DELETE'](event as never);
			if (pathname === '/api/connections')
				return req.method === 'DELETE'
					? connectionsRoute.DELETE(event as never)
					: connectionsRoute.GET(event as never);
			const m = pathname.match(/^\/api\/([^/]+)\/([^/]+)$/);
			if (!m) return new Response('page');
			event.params = { kind: m[1], id: decodeURIComponent(m[2]) };
			if (req.method === 'PUT') return doc.PUT(event as never);
			if (req.method === 'DELETE') return doc.DELETE(event as never);
			return new Response(null, { status: 405 });
		};
		return handle({ event, resolve } as never);
	}

	let people = 0;

	/**
	 * Signs in with Google as `email`, creating the account if the sign-up rules allow it.
	 * `oauthQuery` is the query of the sign-in page when an assistant sent the person there.
	 */
	async function signIn(email: string, origin = 'http://kept.test', oauthQuery?: string) {
		const jar = new Map<string, string>();
		const keep = (res: Response) => {
			for (const c of res.headers.getSetCookie()) {
				const [pair] = c.split(';');
				const at = pair.indexOf('=');
				jar.set(pair.slice(0, at), pair.slice(at + 1));
			}
		};
		// Everyone comes from their own address, as sign-ins are limited per address.
		const ip = `203.0.113.${++people}`;
		const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');

		const start = await request(`${origin}/api/auth/sign-in/social`, {
			method: 'POST',
			headers: { 'content-type': 'application/json', origin, 'cf-connecting-ip': ip },
			body: JSON.stringify({
				provider: 'google',
				callbackURL: '/',
				errorCallbackURL: '/login',
				oauth_query: oauthQuery
			})
		});
		keep(start);
		const { url } = (await start.json()) as { url: string };
		const state = new URL(url).searchParams.get('state')!;

		vi.stubGlobal('fetch', fakeGoogle(email));
		let landed: Response;
		try {
			landed = await request(`${origin}/api/auth/callback/google?code=test&state=${state}`, {
				headers: {
					cookie: cookie(),
					'cf-connecting-ip': ip,
					'sec-fetch-mode': 'navigate'
				}
			});
		} finally {
			vi.unstubAllGlobals();
		}
		keep(landed);

		const call = (method: string, path: string, body?: unknown) =>
			request(origin + path, {
				method,
				headers: {
					cookie: cookie(),
					'content-type': 'application/json',
					'cf-connecting-ip': ip,
					origin
				},
				body:
					body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)
			});
		return {
			/** Status of Google's redirect back to the app: 302 when signed in. */
			status: landed.status,
			/** Where that redirect goes. */
			location: landed.headers.get('location'),
			call,
			put: (path: string, body: unknown) => call('PUT', `/api/${path}`, body),
			del: (path: string) => call('DELETE', `/api/${path}`),
			sync: async (since = 0) =>
				(await (await call('GET', `/api/sync?since=${since}`)).json()) as SyncResponse
		};
	}

	return { db, env, request, signIn, dispose };
}

/** Answers Google's token endpoint with an ID token for `email`; any other request fails. */
function fakeGoogle(email: string) {
	const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
	const now = Math.floor(Date.now() / 1000);
	const idToken = [
		part({ alg: 'RS256', typ: 'JWT' }),
		part({
			iss: 'https://accounts.google.com',
			aud: 'test-client',
			sub: `google-${email.toLowerCase()}`,
			email,
			email_verified: true,
			name: 'Test Person',
			iat: now,
			exp: now + 3600
		}),
		'signature'
	].join('.');
	return async (input: RequestInfo | URL) => {
		const url = input instanceof Request ? input.url : String(input);
		if (url !== 'https://oauth2.googleapis.com/token') throw new Error(`Unexpected fetch: ${url}`);
		return Response.json({
			access_token: 'token',
			token_type: 'Bearer',
			expires_in: 3600,
			scope: 'openid email profile',
			id_token: idToken
		});
	};
}
