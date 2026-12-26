import { json } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { getDb } from '#lib/server/db/index.ts';
import { publicKey, subscribe, unsubscribe } from '#lib/server/reminders.ts';
import { areValidKeys } from '#lib/server/web-push.ts';
import type { RequestHandler } from './$types';

type Body = { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null;
const bad = (message: string) => json({ error: message }, { status: 400 });

const isAddress = (v: unknown): v is string =>
	typeof v === 'string' && v.length <= 2000 && URL.canParse(v) && v.startsWith('https://');

/** The key to subscribe with. */
export const GET: RequestHandler = async () =>
	json({ publicKey: await publicKey(getDb(env.DB)) }, { headers: { 'cache-control': 'no-store' } });

/** Turns on reminders for a browser. The body is its PushSubscription. */
export const PUT: RequestHandler = async ({ request, locals, url }) => {
	const body = (await request.json().catch(() => null)) as Body;
	if (!isAddress(body?.endpoint)) return bad('endpoint must be an https address');
	const { p256dh, auth } = body.keys ?? {};
	if (typeof p256dh !== 'string' || typeof auth !== 'string' || !(await areValidKeys(p256dh, auth)))
		return bad('keys are missing or invalid');
	await subscribe(getDb(env.DB), locals.user!.id, {
		endpoint: body.endpoint,
		p256dh,
		auth,
		origin: url.origin
	});
	return json({ ok: true });
};

/** Turns them off again. */
export const DELETE: RequestHandler = async ({ request, locals }) => {
	const body = (await request.json().catch(() => null)) as Body;
	if (typeof body?.endpoint !== 'string') return bad('endpoint is missing');
	await unsubscribe(getDb(env.DB), locals.user!.id, body.endpoint);
	return json({ ok: true });
};
