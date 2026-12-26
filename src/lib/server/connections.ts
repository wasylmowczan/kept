// The assistants a person has connected. Each one has a row in oauth_consent, written when the person
// approves it on /connect; without that row its tokens are refused.
import { and, eq, lt, notExists } from 'drizzle-orm';
import type { Connection } from '../types';
import { READ, WRITE } from './auth-options';
import type { Db } from './db';
import { oauthAccessToken, oauthClient, oauthConsent, oauthRefreshToken } from './db/auth-schema';

/** Better Auth writes lists as JSON text, inside a column that is JSON already. */
const listOf = (v: unknown): string[] =>
	typeof v === 'string' ? (JSON.parse(v) as string[]) : ((v as string[] | null) ?? []);

const UNUSED_TTL = 30 * 24 * 60 * 60 * 1000;

/** What the person allows this assistant to do now. Empty once it is disconnected. */
export async function grantedScopes(db: Db, userId: string, clientId: string): Promise<string[]> {
	const rows = await db
		.select({ scopes: oauthConsent.scopes })
		.from(oauthConsent)
		.where(and(eq(oauthConsent.userId, userId), eq(oauthConsent.clientId, clientId)));
	return rows.flatMap((r) => listOf(r.scopes));
}

export async function connections(db: Db, userId: string): Promise<Connection[]> {
	const rows = await db
		.select({
			id: oauthConsent.id,
			name: oauthClient.name,
			scopes: oauthConsent.scopes,
			createdAt: oauthConsent.createdAt
		})
		.from(oauthConsent)
		.innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
		.where(eq(oauthConsent.userId, userId))
		.orderBy(oauthConsent.createdAt);
	return rows
		.map(({ scopes, ...r }) => ({ ...r, scopes: listOf(scopes) }))
		.filter((r) => r.scopes.includes(READ))
		.map((r) => ({
			id: r.id,
			name: r.name || 'Unnamed app',
			canWrite: r.scopes.includes(WRITE),
			createdAt: r.createdAt.getTime()
		}));
}

/** Ends a connection at once: access tokens stop working too, as the approval is checked every time. */
export async function disconnect(db: Db, userId: string, id: string) {
	const [consent] = await db
		.select({ clientId: oauthConsent.clientId })
		.from(oauthConsent)
		.where(and(eq(oauthConsent.userId, userId), eq(oauthConsent.id, id)));
	if (!consent) return;
	const theirs = <
		T extends typeof oauthConsent | typeof oauthRefreshToken | typeof oauthAccessToken
	>(
		t: T
	) => and(eq(t.userId, userId), eq(t.clientId, consent.clientId));
	await db.batch([
		db.delete(oauthConsent).where(theirs(oauthConsent)),
		db.delete(oauthAccessToken).where(theirs(oauthAccessToken)),
		db.delete(oauthRefreshToken).where(theirs(oauthRefreshToken))
	]);
}

/** Removes expired tokens, and apps that registered a while ago but are not connected to anyone. */
export async function purgeConnections(db: Db) {
	const now = Date.now();
	await db.batch([
		db.delete(oauthRefreshToken).where(lt(oauthRefreshToken.expiresAt, new Date(now))),
		db
			.delete(oauthClient)
			.where(
				and(
					lt(oauthClient.createdAt, new Date(now - UNUSED_TTL)),
					notExists(
						db
							.select({ id: oauthConsent.id })
							.from(oauthConsent)
							.where(eq(oauthConsent.clientId, oauthClient.clientId))
					)
				)
			)
	]);
}
