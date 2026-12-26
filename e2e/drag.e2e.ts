import { addDays, expect, test, today } from './app';

const now = { when: today() };

test('reorder a list', async ({ kept }) => {
	await kept.open({ todos: { One: now, Two: now, Three: now } });
	await kept.drag(kept.row('Three'), kept.row('One'), { x: 0, y: -6 });
	await expect(kept.titles()).toHaveText(['Three', 'One', 'Two']);
	await kept.settled();
	await kept.reload();
	await expect(kept.titles()).toHaveText(['Three', 'One', 'Two']);
});

test('several to-dos move together', async ({ kept, page }) => {
	await kept.open({ todos: { One: now, Two: now, Three: now, Four: now } });
	await kept.row('One').click();
	await kept.row('Two').click({ modifiers: ['Shift'] });
	await kept.drag(kept.row('One'), kept.row('Four'), { x: 0, y: 14 });
	await expect(kept.titles()).toHaveText(['Three', 'Four', 'One', 'Two']);
	await page.keyboard.press('ControlOrMeta+z');
	await expect(kept.titles()).toHaveText(['One', 'Two', 'Three', 'Four']);
});

test('to another day in Upcoming', async ({ kept, page }) => {
	const [tomorrow, later] = [addDays(today(), 1), addDays(today(), 3)];
	await kept.open({ todos: { Call: { when: tomorrow }, Meet: { when: later } } }, 'Upcoming');
	await kept.drag(kept.row('Call'), kept.row('Meet'), { x: 0, y: -6 });
	// Picking a row up can shift the days below it, so the exact spot in the day is left open.
	await expect(kept.titles(page.locator(`[data-key="up:${later}"]`))).toHaveCount(2);
	await expect.poll(async () => (await kept.saved()).Call.when).toBe(later);
});

test('across the board, and back out of Done', async ({ kept, page }) => {
	await kept.open(
		{
			projects: { Garden: { view: 'board' } },
			todos: { Dig: { projectId: 'Garden' }, Rake: { projectId: 'Garden' } }
		},
		'Garden'
	);
	const column = (name: string) => page.getByRole('region', { name });
	await kept.drag(kept.row('Dig'), column('In Progress'));
	await expect(kept.titles(column('In Progress'))).toHaveText(['Dig']);
	await expect.poll(async () => (await kept.saved()).Dig.inProgress).toBe(true);
	await kept.settled();

	await kept.drag(kept.row('Dig'), column('Done'));
	await expect(kept.titles(column('Done'))).toHaveText(['Dig']);
	await expect.poll(async () => (await kept.saved()).Dig.status).toBe('done');
	await kept.settled();

	await kept.drag(kept.row('Dig'), column('To Do'));
	await expect(kept.titles(column('Done'))).toHaveText([]);
	await expect
		.poll(async () => (await kept.saved()).Dig)
		.toMatchObject({ status: 'open', inProgress: false });
});

test('onto lists in the sidebar', async ({ kept }) => {
	await kept.open({ projects: { Garden: {} }, todos: { Dig: now, Rake: now, Old: now } });
	await kept.drag(kept.row('Dig'), kept.nav('Garden'));
	await kept.drag(kept.row('Rake'), kept.nav('Someday'));
	await kept.drag(kept.row('Old'), kept.nav('Trash'));
	await expect(kept.toast('Deleted “Old”')).toBeVisible();
	await kept.go('Garden');
	await expect(kept.titles()).toHaveText(['Dig']);
	await expect
		.poll(async () => Object.values(await kept.saved()).map((t) => [t.title, t.projectId, t.when]))
		.toEqual(
			expect.arrayContaining([
				['Dig', 'Garden', today()],
				['Rake', null, 'someday']
			])
		);
});

test('a project into an area', async ({ kept, page }) => {
	await kept.open({ areas: { Home: {}, Work: {} }, projects: { Garden: {}, Report: {} } });
	const lists = page.locator('[data-projects] .nav-item:not(.leaving) .lbl');
	await expect(lists).toHaveText(['Garden', 'Report', 'Home', 'Work']);
	await kept.drag(kept.nav('Garden'), kept.nav('Work'), { x: 0, y: 10 });
	await expect(lists).toHaveText(['Report', 'Home', 'Work', 'Garden']);
	await kept.settled();
	await kept.reload();
	await kept.go('Work');
	await expect(kept.titles()).toHaveText(['Garden']);
});

test('the + button to an exact spot', async ({ kept, page }) => {
	await kept.open({ todos: { One: now, Two: now } });
	await kept.drag(page.locator('.fab'), kept.row('Two'), { x: 0, y: -10 });
	await expect(page.locator('.card input').first()).toBeFocused();
	await page.keyboard.type('Between');
	await page.keyboard.press('ControlOrMeta+Enter');
	await expect(kept.titles()).toHaveText(['One', 'Between', 'Two']);
});

test('Escape cancels a drag and leaves nothing behind', async ({ kept, page }) => {
	await kept.open({ projects: { Garden: {} }, todos: { One: now, Two: now, Three: now } });
	for (const to of [kept.row('One'), kept.nav('Garden')]) {
		await kept.carry(kept.row('Three'), to);
		await expect(page.locator('.drag-lift')).toBeVisible();
		await page.keyboard.press('Escape');
		await page.mouse.up();
		await kept.settled();
		await expect(kept.titles()).toHaveText(['One', 'Two', 'Three']);
	}
	await expect(kept.row('Three')).toBeVisible();
	expect((await kept.saved()).Three.projectId).toBe(null);
});
