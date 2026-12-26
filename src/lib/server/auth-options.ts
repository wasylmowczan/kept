// Better Auth options shared by the Worker (auth.ts) and the schema generator (scripts/auth-schema.ts).
// Keep this file free of Cloudflare-only imports so the CLI can load it.
import { cimd } from '@better-auth/cimd';
import { mcp } from '@better-auth/mcp';
import { passkey } from '@better-auth/passkey';
import type { BetterAuthOptions } from 'better-auth';
import { jwt } from 'better-auth/plugins';

/** What a connected assistant may do. Read-only connections only get the first. */
export const READ = 'todos:read';
export const WRITE = 'todos:write';
/** Lets an app renew its access by itself, until the person disconnects it. */
export const OFFLINE = 'offline_access';

/** The address assistants connect to. Their access tokens are only valid there. */
export const mcpUrl = (origin: string) => `${origin}/mcp`;

/** Connecting assistants needs HTTPS, except on this computer. Without it the rest of Kept still works. */
export const canConnect = (origin: string) => {
	const { protocol, hostname } = new URL(origin);
	return protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
};

export interface AuthSettings {
	/** Public origin of the app, e.g. https://kept.example.workers.dev (no trailing slash). */
	origin: string;
	secret: string;
	google?: { clientId: string; clientSecret: string };
}

/** Lets assistants sign in with OAuth: they send people to /login and /connect, and get tokens for /mcp. */
const assistants = (origin: string) => [
	// Signs the access tokens. Its own /token endpoint hands out tokens Kept has no use for.
	jwt({ disableSettingJwtHeader: true }),
	mcp({
		resource: mcpUrl(origin),
		loginPage: '/login',
		consentPage: '/connect',
		scopes: [READ, WRITE, OFFLINE],
		grantTypes: ['authorization_code', 'refresh_token'],
		// Assistants introduce themselves, either like this or with a public document (cimd below).
		// That gives no access: the person still has to sign in and approve the connection.
		allowDynamicClientRegistration: true,
		allowUnauthenticatedClientRegistration: true,
		// Many apps on the person's own computer don't say that they are, and would be refused.
		clientRegistrationDefaultApplicationType: 'infer'
	}),
	cimd({
		metadataProfile: 'mcp-2026-07-28',
		// Workers can only reach public addresses, so this needs no DNS checks of its own.
		fetchClientMetadataResource: (input, init) => fetch(input, { ...init, redirect: 'manual' })
	})
];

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
		plugins: [
			passkey({ rpID: url.hostname, rpName: 'Kept', origin: url.origin }),
			...(canConnect(url.origin) ? assistants(url.origin) : [])
		],
		disabledPaths: ['/token'],
		rateLimit: { enabled: true },
		advanced: { ipAddress: { ipAddressHeaders: ['cf-connecting-ip'] } },
		session: {
			expiresIn: 60 * 60 * 24 * 90, // 90 days
			updateAge: 60 * 60 * 24, // refresh the expiry at most once a day
			// Lets most requests skip the session lookup in D1.
			cookieCache: { enabled: true, maxAge: 5 * 60 }
		}
	} satisfies BetterAuthOptions;
}
