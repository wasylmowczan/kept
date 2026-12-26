import { defineConfig, devices } from '@playwright/test';
import { PORT } from './e2e/session.js';

const url = `http://localhost:${PORT}`;
const desktop = { viewport: { width: 1200, height: 800 } };

export default defineConfig({
	testDir: 'e2e',
	testMatch: '*.e2e.ts',
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	// A test that only passes sometimes should be noticed, not retried until it passes.
	retries: 0,
	workers: process.env.CI ? 4 : undefined,
	timeout: 20_000,
	expect: { timeout: 5_000 },
	reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
	use: { baseURL: url, trace: 'retain-on-failure' },
	projects: [
		{
			name: 'chromium',
			testIgnore: 'phone.e2e.ts',
			use: { ...devices['Desktop Chrome'], ...desktop }
		},
		{
			name: 'webkit',
			testIgnore: 'phone.e2e.ts',
			use: { ...devices['Desktop Safari'], ...desktop }
		},
		{
			name: 'reduced motion',
			testMatch: ['drag.e2e.ts', 'todos.e2e.ts'],
			use: {
				...devices['Desktop Chrome'],
				...desktop,
				contextOptions: { reducedMotion: 'reduce' }
			}
		},
		{ name: 'phone', testMatch: 'phone.e2e.ts', use: devices['iPhone 14'] }
	],
	webServer: {
		command: 'node e2e/serve.js',
		url: `${url}/login`,
		timeout: 60_000,
		gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 }
	}
});
