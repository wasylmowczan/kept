import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import adapter from '@sveltejs/adapter-cloudflare';
import { sveltekit } from '@sveltejs/kit/vite';

export default defineConfig({
	plugins: [
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			// hooks.server.ts checks this itself, as assistants must be able to get their tokens.
			csrf: { trustedOrigins: ['*'] },
			// Tests bring their own database, so they don't start the adapter's local Worker bindings.
			adapter: process.env.VITEST ? undefined : adapter()
		})
	],
	test: {
		expect: { requireAssertions: true },
		projects: [
			{
				extends: './vite.config.ts',
				resolve: {
					alias: {
						'cloudflare:workers': fileURLToPath(
							new URL('./src/lib/server/test-workers.ts', import.meta.url)
						)
					}
				},
				test: {
					name: 'server',
					// Otherwise there are two copies of Better Auth that don't share a request's state.
					server: { deps: { inline: [/better-auth/] } },
					environment: 'node',
					include: ['src/**/*.{test,spec}.{js,ts}'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}']
				}
			},
			{
				// Code that uses Svelte's reactivity and browser APIs.
				extends: './vite.config.ts',
				resolve: { conditions: ['browser'] },
				test: {
					name: 'client',
					environment: 'jsdom',
					include: ['src/**/*.svelte.{test,spec}.{js,ts}']
				}
			}
		]
	}
});
