import { json } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { connections, disconnect } from '#lib/server/connections.ts';
import { getDb } from '#lib/server/db/index.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals }) =>
	json(await connections(getDb(env.DB), locals.user!.id), {
		headers: { 'cache-control': 'no-store' }
	});

export const DELETE: RequestHandler = async ({ url, locals }) => {
	const id = url.searchParams.get('id');
	if (!id) return json({ error: 'id is missing' }, { status: 400 });
	await disconnect(getDb(env.DB), locals.user!.id, id);
	return json({ ok: true });
};
