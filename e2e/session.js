// Made-up accounts for the browser tests. serve.js puts them straight into a throwaway local
// database, so the app itself needs no way around signing in.
import { createHmac } from 'node:crypto';

/** Set E2E_PORT to run the tests of two checkouts at the same time. */
export const PORT = Number(process.env.E2E_PORT ?? 4174);
export const SECRET = 'only-for-browser-tests-0123456789abcdef';
export const WORKERS = 60;
export const PER_WORKER = 60;

/** @param {number} worker @param {number} n */
export const userId = (worker, n) => `user-${worker}-${n}`;
/** @param {string} user */
const token = (user) => `token-${user}`;

/** The session cookie Better Auth would set for `user`. @param {string} user */
export function sessionCookie(user) {
	const signature = createHmac('sha256', SECRET).update(token(user)).digest('base64');
	return {
		name: 'better-auth.session_token',
		value: encodeURIComponent(`${token(user)}.${signature}`)
	};
}

/** SQL that creates every account, each signed in. */
export function accountsSql() {
	const now = Date.now();
	const users = Array.from({ length: WORKERS }, (_, w) =>
		Array.from({ length: PER_WORKER }, (_, n) => userId(w, n))
	);
	return users
		.flatMap((ids) => [
			`insert into user (id, name, email, email_verified, created_at, updated_at) values ${ids
				.map((u) => `('${u}', 'Test Person', '${u}@example.com', 1, ${now}, ${now})`)
				.join(', ')};`,
			`insert into session (id, token, user_id, expires_at, created_at, updated_at) values ${ids
				.map((u) => `('s-${u}', '${token(u)}', '${u}', ${now + 86_400_000}, ${now}, ${now})`)
				.join(', ')};`
		])
		.join('\n');
}
