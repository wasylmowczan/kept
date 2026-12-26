// Writes wrangler.deploy.jsonc: wrangler.jsonc with your own settings filled in, so they don't have to
// be committed. `npm run deploy` runs this first. Values come from the environment (GitHub Actions
// secrets, or a local .env); anything not set there keeps what wrangler.jsonc says.
// Never print the values: Actions logs of a public repo are public.
import { readFileSync, writeFileSync } from 'node:fs';

/** Environment variable → key in wrangler.jsonc */
const SETTINGS = {
	CLOUDFLARE_DATABASE_ID: 'database_id',
	GOOGLE_CLIENT_ID: 'GOOGLE_CLIENT_ID',
	OWNER_EMAIL: 'OWNER_EMAIL',
	ALLOWED_EMAILS: 'ALLOWED_EMAILS'
};

const root = new URL('../', import.meta.url);
let config = readFileSync(new URL('wrangler.jsonc', root), 'utf8');
const problems = [];

for (const [name, key] of Object.entries(SETTINGS)) {
	const line = new RegExp(`^(\\s*"${key}":\\s*)"([^"]*)"`, 'm');
	const found = config.match(line);
	if (!found) {
		problems.push(`wrangler.jsonc has no "${key}" setting.`);
		continue;
	}
	const value = process.env[name]?.trim();
	if (value) config = config.replace(line, (_, start) => start + JSON.stringify(value));
	else if (found[2].startsWith('YOUR_'))
		problems.push(
			`${name} is not set. Put it in wrangler.jsonc ("${key}"), .env or the environment.`
		);
}

if (problems.length) {
	console.error(
		`Can't deploy yet:\n${problems.map((p) => `  - ${p}`).join('\n')}\nSee README → Deploy.`
	);
	process.exit(1);
}
writeFileSync(new URL('wrangler.deploy.jsonc', root), config);
