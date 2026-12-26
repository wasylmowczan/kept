import { json } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { emptyTrash, getDb, trash } from '#lib/server/db/index.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals }) =>
	json(await trash(getDb(env.DB), locals.user!.id), { headers: { 'cache-control': 'no-store' } });

/** Erases what was deleted up to `upTo`, so nothing goes that the person has not seen in the list. */
export const DELETE: RequestHandler = async ({ url, locals }) => {
	const upTo = Number(url.searchParams.get('upTo'));
	if (!Number.isFinite(upTo) || upTo <= 0)
		return json({ error: 'upTo must be a time' }, { status: 400 });
	await emptyTrash(getDb(env.DB), locals.user!.id, upTo);
	return json({ ok: true });
};
