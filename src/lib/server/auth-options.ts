// Better Auth options shared by the Worker (auth.ts) and the schema generator (scripts/auth-schema.ts).
// Keep this file free of Cloudflare-only imports so the CLI can load it.
import { passkey } from '@better-auth/passkey';
import type { BetterAuthOptions } from 'better-auth';

export interface AuthSettings {
	/** Public origin of the app, e.g. https://kept.example.workers.dev (no trailing slash). */
	origin: string;
	secret: string;
	google?: { clientId: string; clientSecret: string };
}

export function authOptions(s: AuthSettings) {
	const url = new URL(s.origin);
	return {
		appName: 'Kept',
		baseURL: url.origin,
		basePath: '/api/auth',
		secret: s.secret,
		trustedOrigins: [url.origin],
		// Accounts are created with Google; passkeys are added to an account afterwards.
		emailAndPassword: { enabled: false },
		socialProviders: s.google
			? {
					google: {
						clientId: s.google.clientId,
						clientSecret: s.google.clientSecret,
						prompt: 'select_account'
					}
				}
			: {},
		plugins: [passkey({ rpID: url.hostname, rpName: 'Kept', origin: url.origin })],
		session: {
			expiresIn: 60 * 60 * 24 * 90, // 90 days
			updateAge: 60 * 60 * 24, // refresh the expiry at most once a day
			// Lets most requests skip the session lookup in D1.
			cookieCache: { enabled: true, maxAge: 5 * 60 }
		}
	} satisfies BetterAuthOptions;
}
