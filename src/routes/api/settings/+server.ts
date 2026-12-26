import { json } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { dateIn } from '#lib/dates.ts';
import { getDb, saveTimeZone } from '#lib/server/db/index.ts';
import type { RequestHandler } from './$types';

export const PUT: RequestHandler = async ({ request, locals }) => {
	const body = (await request.json().catch(() => null)) as { timeZone?: unknown } | null;
	const timeZone = body?.timeZone;
	const bad = () => json({ error: 'timeZone must be a time zone name' }, { status: 400 });
	if (typeof timeZone !== 'string' || !timeZone) return bad();
	try {
		dateIn(timeZone);
	} catch {
		return bad();
	}
	await saveTimeZone(getDb(env.DB), locals.user!.id, timeZone);
	return json({ ok: true });
};
