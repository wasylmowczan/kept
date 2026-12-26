// Used only by `npm run auth:schema` to generate src/lib/server/db/auth-schema.ts.
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { authOptions } from '../src/lib/server/auth-options.ts';

export const auth = betterAuth({
	...authOptions({
		origin: 'http://localhost',
		secret: 'schema-only',
		google: { clientId: 'x', clientSecret: 'x' }
	}),
	database: drizzleAdapter({} as never, { provider: 'sqlite' })
});
