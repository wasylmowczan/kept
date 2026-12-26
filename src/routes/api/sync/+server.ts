import { json } from '@sveltejs/kit';
import { env, waitUntil } from 'cloudflare:workers';
import { purgeConnections } from '#lib/server/connections.ts';
import { getDb, purgeTombstones, sync } from '#lib/server/db/index.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, locals }) => {
	const userId = locals.user!.id;
	const db = getDb(env.DB);
	const since = Number(url.searchParams.get('since')) || 0;
	const res = await sync(db, userId, since);
	// Housekeeping on full syncs only, after the response is sent.
	if (res.full)
		waitUntil(Promise.all([purgeTombstones(db, userId), purgeConnections(db)]).catch(() => {}));
	return json(res, { headers: { 'cache-control': 'no-store' } });
};
