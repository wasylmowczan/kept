import { defineConfig } from 'drizzle-kit';

// `npm run db:generate` only needs the schema; it writes SQL migrations to ./drizzle,
// which Wrangler applies with `npm run db:migrate:local` / `npm run db:migrate:remote`.
// `drizzle-kit studio` against the remote database additionally needs the three CLOUDFLARE_* variables.
const { CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_DATABASE_ID, CLOUDFLARE_D1_TOKEN } = process.env;
const remote = CLOUDFLARE_ACCOUNT_ID && CLOUDFLARE_DATABASE_ID && CLOUDFLARE_D1_TOKEN;

export default defineConfig({
	schema: ['./src/lib/server/db/schema.ts', './src/lib/server/db/auth-schema.ts'],
	out: './drizzle',
	dialect: 'sqlite',
	...(remote
		? {
				driver: 'd1-http' as const,
				dbCredentials: {
					accountId: CLOUDFLARE_ACCOUNT_ID,
					databaseId: CLOUDFLARE_DATABASE_ID,
					token: CLOUDFLARE_D1_TOKEN
				}
			}
		: {}),
	verbose: true,
	strict: true
});
