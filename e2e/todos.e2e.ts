import { expect, test, today } from './app';

test('add, edit, complete, delete and undo a to-do', async ({ kept, page }) => {
	await kept.open();
	await kept.add('Milk');
	await kept.add('Eggs');
	await expect(kept.titles()).toHaveText(['Milk', 'Eggs']);

	await kept.row('Milk').dblclick();
	const title = page.locator('.card input').first();
	await title.fill('Oat milk');
	await page.locator('.card textarea').first().fill('The blue one');
	await page.keyboard.press('ControlOrMeta+Enter');
	await kept.reload();
	expect((await kept.saved())['Oat milk']).toMatchObject({ notes: 'The blue one', when: today() });

	await kept.row('Eggs').click();
	await page.keyboard.press('Backspace');
	await expect(kept.titles()).toHaveText(['Oat milk']);
	await kept.toast('Deleted “Eggs”').getByRole('button', { name: 'Undo' }).click();
	await expect(kept.titles()).toHaveText(['Oat milk', 'Eggs']);

	await kept.row('Oat milk').getByRole('button', { name: 'Complete' }).click();
	await kept.go('Logbook');
	await expect(kept.titles()).toHaveText(['Oat milk']);
	await kept.go('Today');
	await expect(kept.titles()).toHaveText(['Eggs']);
	await kept.reload();
	await expect(kept.titles()).toHaveText(['Eggs']);
});

test('sign out from the account menu', async ({ kept, page }) => {
	await kept.open({ todos: { Milk: { when: today() } } });
	await kept.button('Account').click();
	await kept.button('Sign out').click();
	await expect(page).toHaveURL(/\/login$/);
	expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('Milk');
	await page.goto('/');
	await expect(page).toHaveURL(/\/login$/);
});

test('stop a to-do from repeating', async ({ kept, page }) => {
	const repeat = { freq: 'weekly', interval: 1, mode: 'fixed' } as const;
	await kept.open({ todos: { Bins: { when: today(), repeat } } });
	await kept.row('Bins').dblclick();
	await page.locator('.card').getByText('Weekly').click();
	await page.locator('.pop').getByRole('button', { name: 'Stop repeating' }).click();
	await expect(page.locator('.pop')).toHaveCount(0);
	await expect.poll(async () => (await kept.saved()).Bins.repeat).toBe(null);
});

test('delete a project and restore it from the Trash', async ({ kept, page }) => {
	await kept.open({ projects: { Garden: {} }, todos: { Dig: { projectId: 'Garden' } } }, 'Garden');
	await page.getByRole('button', { name: 'Delete' }).click();
	await page.getByRole('button', { name: /^Click again/ }).click();
	await expect(kept.nav('Garden')).toHaveCount(0);
	await kept.go('Trash');
	await kept.button('Restore Garden').click();
	await kept.go('Garden');
	await expect(kept.titles()).toHaveText(['Dig']);
});

test('changes made offline are kept, and reach another device', async ({ kept, page, context }) => {
	await kept.open();
	await context.setOffline(true);
	await kept.add('Milk');
	await expect(page.locator('.sync')).toHaveText('Offline');
	await context.setOffline(false);
	await expect(page.locator('.sync')).toHaveText('Synced', { timeout: 10_000 });

	const other = await context.newPage();
	await other.goto('/');
	await expect(kept.titles(other)).toHaveText(['Milk']);
});

test('nothing is left behind after many quick actions', async ({ kept, page }) => {
	const names = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6'];
	await kept.open({ todos: Object.fromEntries(names.map((n) => [n, { when: today() }])) });
	await kept.row('a1').click();
	for (let i = 0; i < 4; i++) await page.keyboard.press('Backspace');
	for (let i = 0; i < 4; i++) await page.keyboard.press('ControlOrMeta+z');
	for (const k of ['1', '2', '3', '2']) await page.keyboard.press(k);
	await expect(kept.titles()).toHaveText(names);
	await kept.settled();
	await kept.reload();
	await expect(kept.titles()).toHaveText(names);
});
