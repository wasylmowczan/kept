import { json } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { getDb, softDelete, upsert } from '#lib/server/db/index.ts';
import {
	InvalidBody,
	isId,
	isKind,
	parseArea,
	parseProject,
	parseTodo
} from '#lib/server/validate.ts';
import type { RequestHandler } from './$types';

const MAX_BODY = 256 * 1024;
const bad = (message: string, status = 400) => json({ error: message }, { status });

export const PUT: RequestHandler = async ({ params, request, locals }) => {
	const { kind, id } = params;
	if (!isKind(kind)) return bad('Unknown collection', 404);
	if (!isId(id)) return bad('Invalid id');

	const text = await request.text();
	if (text.length > MAX_BODY) return bad('Document is too large', 413);
	let body: unknown;
	try {
		body = JSON.parse(text);
	} catch {
		return bad('Body must be JSON');
	}
	if (!body || typeof body !== 'object' || Array.isArray(body))
		return bad('Body must be an object');

	try {
		const o = body as Record<string, unknown>;
		const doc =
			kind === 'todos' ? parseTodo(o) : kind === 'projects' ? parseProject(o) : parseArea(o);
		const updatedAt = await upsert(getDb(env.DB), locals.user!.id, kind, id, doc);
		return json({ updatedAt });
	} catch (e) {
		if (e instanceof InvalidBody) return bad(e.message);
		throw e;
	}
};

export const DELETE: RequestHandler = async ({ params, locals }) => {
	const { kind, id } = params;
	if (!isKind(kind)) return bad('Unknown collection', 404);
	if (!isId(id)) return bad('Invalid id');
	const updatedAt = await softDelete(getDb(env.DB), locals.user!.id, kind, id);
	return json({ updatedAt });
};
