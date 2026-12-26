import type { Handle } from '@sveltejs/kit/hooks';
import { canConnect, OFFLINE } from '#lib/server/auth-options.ts';
import { AuthNotConfigured, getAuth } from '#lib/server/auth.ts';
import { serveMcp } from '#lib/server/mcp.ts';

/** Called by assistants, not browsers: no page to come from, and no cookies that could be misused. */
const NO_ORIGIN = ['/api/auth/oauth2/token', '/api/auth/oauth2/revoke'];

/**
 * Whether another website may be behind this request, sent with the person's cookies. SvelteKit has
 * the same check, but without exceptions, so it is turned off in vite.config.ts.
 */
function isCrossSiteForm(request: Request, url: URL) {
	if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return false;
	if (request.headers.get('origin') === url.origin || NO_ORIGIN.includes(url.pathname))
		return false;
	const type = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
	// Browsers send these to other sites without asking first.
	return (
		!type ||
		type === 'application/x-www-form-urlencoded' ||
		type === 'multipart/form-data' ||
		type.startsWith('text/')
	);
}

/**
 * Lets an app that starts signing in stay connected. Without `offline_access` it gets no refresh token
 * and is signed out after an hour, but many apps only ask for the scopes listed for /mcp, and MCP says
 * not to list this one there. Apps that can't use refresh tokens still don't get any.
 */
function stayConnected(request: Request, url: URL) {
	const scopes = url.searchParams.get('scope')?.split(' ').filter(Boolean);
	// Without any scopes, Better Auth gives all of them.
	if (request.method !== 'GET' || !scopes?.length || scopes.includes(OFFLINE)) return request;
	const to = new URL(url);
	to.searchParams.set('scope', [...scopes, OFFLINE].join(' '));
	return new Request(to, request);
}

export const handle: Handle = async ({ event, resolve }) => {
	const { pathname, origin } = event.url;

	let auth: ReturnType<typeof getAuth>;
	try {
		auth = getAuth(origin);
	} catch (e) {
		if (e instanceof AuthNotConfigured) return new Response(e.message, { status: 500 });
		throw e;
	}

	if (pathname === '/mcp') {
		if (canConnect(origin)) return serveMcp(event.request, auth);
		return new Response('Connecting an assistant needs HTTPS.', { status: 404 });
	}
	if (isCrossSiteForm(event.request, event.url))
		return Response.json({ error: 'Cross-site requests are not allowed' }, { status: 403 });

	if (pathname === '/api/auth/oauth2/authorize')
		return auth.handler(stayConnected(event.request, event.url));

	// Better Auth's own endpoints: Google redirect and callback, passkeys, sessions, sign-out, and
	// OAuth for assistants, which starts from the two /.well-known documents.
	if (pathname.startsWith('/api/auth/') || pathname.startsWith('/.well-known/oauth-'))
		return auth.handler(event.request);

	const { response: session, headers } = await auth.api.getSession({
		headers: event.request.headers,
		returnHeaders: true
	});

	let response: Response;
	if (session) {
		event.locals.user = { id: session.user.id, email: session.user.email, name: session.user.name };
		response =
			pathname === '/login'
				? new Response(null, { status: 303, headers: { location: '/' } })
				: await resolve(event);
	} else if (pathname === '/login') {
		response = await resolve(event);
	} else if (pathname.startsWith('/api/')) {
		response = Response.json({ error: 'Sign in required' }, { status: 401 });
	} else {
		response = new Response(null, { status: 303, headers: { location: '/login' } });
	}

	// Pass on refreshed session cookies.
	const cookies = headers.getSetCookie();
	if (cookies.length || pathname === '/connect') {
		response = new Response(response.body, response);
		for (const c of cookies) response.headers.append('set-cookie', c);
		// No other site may show the page that gives access, or trick someone into clicking on it.
		if (pathname === '/connect')
			response.headers.set('content-security-policy', "frame-ancestors 'none'");
	}
	return response;
};
