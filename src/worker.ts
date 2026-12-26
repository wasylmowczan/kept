// What runs on Cloudflare: the app that `vite build` made, plus a job that runs every minute (see
// `triggers` in wrangler.jsonc). SvelteKit has no place for such a job, so Wrangler is given this file.
// @ts-ignore: only there after a build
import app from '../.svelte-kit/cloudflare/_worker.js';
import { getDb } from './lib/server/db';
import { sendReminders } from './lib/server/reminders';

export default {
	fetch: app.fetch as unknown as ExportedHandlerFetchHandler<Env>,
	async scheduled(_event, env) {
		await sendReminders(getDb(env.DB));
	}
} satisfies ExportedHandler<Env>;
