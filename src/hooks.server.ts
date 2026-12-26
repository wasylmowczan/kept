import type { Handle } from '@sveltejs/kit/hooks';
import { AuthNotConfigured, getAuth } from '#lib/server/auth.ts';

export const handle: Handle = async ({ event, resolve }) => {
	const { pathname, origin } = event.url;

	let auth: ReturnType<typeof getAuth>;
	try {
		auth = getAuth(origin);
	} catch (e) {
		if (e instanceof AuthNotConfigured) return new Response(e.message, { status: 500 });
		throw e;
	}

	// Better Auth's own endpoints: Google redirect and callback, passkeys, sessions, sign-out.
	if (pathname.startsWith('/api/auth/')) return auth.handler(event.request);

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
	if (cookies.length) {
		response = new Response(response.body, response);
		for (const c of cookies) response.headers.append('set-cookie', c);
	}
	return response;
};
