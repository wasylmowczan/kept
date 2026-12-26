import { expect, test, today } from './app';

// The small browser Playwright uses by default can't show notifications.
test.use({
	channel: async ({ browserName }, use) => use(browserName === 'chromium' ? 'chromium' : undefined)
});

test('the service worker shows a reminder that is pushed', async ({ kept, page, browserName }) => {
	test.skip(browserName !== 'chromium', 'Only Chromium can be made to receive a push');
	await kept.open({ todos: { Call: { when: today(), reminder: '00:01' } } });
	await page.context().grantPermissions(['notifications']);
	const cdp = await page.context().newCDPSession(page);
	const registered = new Promise<string>((done) =>
		cdp.on('ServiceWorker.workerRegistrationUpdated', (e) => {
			if (e.registrations[0]) done(e.registrations[0].registrationId);
		})
	);
	await cdp.send('ServiceWorker.enable');
	await page.evaluate(async () => {
		await navigator.serviceWorker.register('/notifications.js');
		await navigator.serviceWorker.ready;
	});
	await cdp.send('ServiceWorker.deliverPushMessage', {
		origin: new URL(page.url()).origin,
		registrationId: await registered,
		data: JSON.stringify({ id: 'Call', title: 'Call', body: 'Reminder · 00:01' })
	});
	const shown = () =>
		page.evaluate(async () =>
			(await (await navigator.serviceWorker.ready).getNotifications()).map((n) => [n.title, n.body])
		);
	await expect.poll(shown).toEqual([['Call', 'Reminder · 00:01']]);
});
