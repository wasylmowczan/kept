import { oauthProviderClient } from '@better-auth/oauth-provider/client';
import { passkeyClient } from '@better-auth/passkey/client';
import { createAuthClient } from 'better-auth/client';

export const authClient = createAuthClient({
	basePath: '/api/auth',
	// The second one passes on what an assistant asked for, so signing in continues with /connect.
	plugins: [passkeyClient(), oauthProviderClient()]
});

/** Readable error text from a Better Auth client result. */
export function authError(
	e: { message?: string; code?: string; status?: number } | null | undefined,
	fallback: string
) {
	if (!e) return fallback;
	if (e.code === 'AUTH_CANCELLED' || /cancel|NotAllowedError|timed out/i.test(e.message ?? ''))
		return 'Cancelled. Try again when you are ready.';
	return e.message || fallback;
}
