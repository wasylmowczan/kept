import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError } from 'better-auth/api';
import { env } from 'cloudflare:workers';
import { eq } from 'drizzle-orm';
import { authOptions } from './auth-options';
import { getDb } from './db';
import * as authSchema from './db/auth-schema';
import { areas, projects, todos } from './db/schema';

/** Rows created by the earlier single-password version of the app. */
const LEGACY_OWNER_ID = 'owner';

export class AuthNotConfigured extends Error {}

const emails = (list: string | undefined) =>
	new Set(
		(list ?? '')
			.split(/[\s,;]+/)
			.map((e) => e.trim().toLowerCase())
			.filter(Boolean)
	);

function build(origin: string) {
	const e = env as Env & Record<string, string | undefined>;
	if (!e.BETTER_AUTH_SECRET) {
		throw new AuthNotConfigured(
			'BETTER_AUTH_SECRET is not set. Run `npx wrangler secret put BETTER_AUTH_SECRET`.'
		);
	}
	const google =
		e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET
			? { clientId: e.GOOGLE_CLIENT_ID, clientSecret: e.GOOGLE_CLIENT_SECRET }
			: undefined;
	const owner = (e.OWNER_EMAIL ?? '').trim().toLowerCase();
	// Empty ALLOWED_EMAILS = anyone with a Google account may sign up. The owner is always allowed.
	const allowed = emails(e.ALLOWED_EMAILS);
	if (allowed.size && owner) allowed.add(owner);
	const db = getDb(e.DB);

	return betterAuth({
		...authOptions({ origin, secret: e.BETTER_AUTH_SECRET, google }),
		database: drizzleAdapter(db, { provider: 'sqlite', schema: authSchema }),
		databaseHooks: {
			user: {
				create: {
					// ALLOWED_EMAILS (plus OWNER_EMAIL) limits who can create an account. Empty = anyone.
					before: async (user) => {
						if (allowed.size && !allowed.has(user.email.toLowerCase())) {
							// The code makes Better Auth return to the sign-in page, which explains it.
							throw new APIError('FORBIDDEN', {
								code: 'invite_only',
								message: 'This app is invite-only.'
							});
						}
					},
					// The owner's first sign-in takes over the to-dos from the single-password version.
					after: async (user) => {
						if (!owner || user.email.toLowerCase() !== owner) return;
						await db.batch([
							db.update(todos).set({ userId: user.id }).where(eq(todos.userId, LEGACY_OWNER_ID)),
							db
								.update(projects)
								.set({ userId: user.id })
								.where(eq(projects.userId, LEGACY_OWNER_ID)),
							db.update(areas).set({ userId: user.id }).where(eq(areas.userId, LEGACY_OWNER_ID))
						]);
					}
				}
			}
		}
	});
}

const instances = new Map<string, ReturnType<typeof build>>();

/** One Better Auth instance per public origin (localhost in dev, workers.dev or your domain in production). */
export function getAuth(origin: string) {
	let auth = instances.get(origin);
	if (!auth) {
		auth = build(origin);
		instances.set(origin, auth);
	}
	return auth;
}
