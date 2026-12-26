import { expect, test, type Kept } from './app';

const inGarden = { projectId: 'Garden' };
const seed = {
	projects: { Garden: {}, House: {} },
	headings: { Spring: inGarden, Autumn: inGarden },
	todos: {
		Plan: inGarden,
		Sow: { ...inGarden, headingId: 'Spring' },
		Water: { ...inGarden, headingId: 'Spring' },
		Rake: { ...inGarden, headingId: 'Autumn' }
	}
};
const heading = (kept: Kept, name: string) =>
	kept.page.locator('.sec-h.heading:not(.drag-lift)').filter({ hasText: name });
/** Headings and to-dos, top to bottom. */
const outline = (kept: Kept) =>
	kept.page.locator(
		'.content .heading .name, .content .row:not(.leaving):not(.drag-lift) .row-title'
	);

test('add headings with the keyboard, and to-dos under them', async ({ kept, page }) => {
	await kept.open({ projects: { Garden: {} }, todos: { Plan: inGarden } }, 'Garden');
	for (const name of ['Spring', 'Autumn']) {
		await page.keyboard.press('h');
		await expect(page.getByLabel('Heading', { exact: true })).toBeFocused();
		await page.keyboard.type(name);
		await page.keyboard.press('Enter');
	}
	await kept.button('New to-do under Spring').click();
	await expect(page.locator('.card input').first()).toBeFocused();
	await page.keyboard.type('Sow');
	await page.keyboard.press('ControlOrMeta+Enter');
	await kept.add('Water'); // follows the selected one, under the same heading
	await expect(outline(kept)).toHaveText(['Plan', 'Spring', 'Sow', 'Water', 'Autumn']);

	await heading(kept, 'Autumn').getByRole('button', { name: 'Autumn', exact: true }).click();
	await page.keyboard.type('Late autumn');
	await page.keyboard.press('Enter');
	await kept.reload();
	await expect(outline(kept)).toHaveText(['Plan', 'Spring', 'Sow', 'Water', 'Late autumn']);
});

test('drag a to-do under another heading', async ({ kept }) => {
	await kept.open(seed, 'Garden');
	await kept.drag(kept.row('Plan'), kept.row('Rake'), { x: 0, y: 14 });
	await expect(outline(kept)).toHaveText(['Spring', 'Sow', 'Water', 'Autumn', 'Rake', 'Plan']);
	await expect.poll(async () => (await kept.saved()).Plan.headingId).toBe('Autumn');
	await kept.settled();
	await kept.drag(kept.row('Sow'), heading(kept, 'Spring'), { x: 0, y: -26 });
	await expect(outline(kept)).toHaveText(['Sow', 'Spring', 'Water', 'Autumn', 'Rake', 'Plan']);
	await expect.poll(async () => (await kept.saved()).Sow.headingId).toBe(null);
});

test('drag a heading with its to-dos', async ({ kept, page }) => {
	await kept.open(seed, 'Garden');
	await kept.drag(heading(kept, 'Autumn'), heading(kept, 'Spring'), { x: 0, y: -10 });
	const moved = ['Plan', 'Autumn', 'Rake', 'Spring', 'Sow', 'Water'];
	await expect(outline(kept)).toHaveText(moved);
	await kept.settled();
	await kept.reload();
	await expect(outline(kept)).toHaveText(moved);

	await kept.drag(heading(kept, 'Autumn'), kept.row('Water'), { x: 0, y: 20 });
	await expect(outline(kept)).toHaveText(['Plan', 'Spring', 'Sow', 'Water', 'Autumn', 'Rake']);
	await kept.settled();

	await kept.carry(heading(kept, 'Autumn'), heading(kept, 'Spring'), { x: 0, y: -10 });
	await page.keyboard.press('Escape');
	await page.mouse.up();
	await kept.settled();
	await expect(outline(kept)).toHaveText(['Plan', 'Spring', 'Sow', 'Water', 'Autumn', 'Rake']);

	await kept.drag(heading(kept, 'Spring'), kept.nav('House'));
	await expect(kept.toast('Moved to House')).toBeVisible();
	await expect(outline(kept)).toHaveText(['Plan', 'Autumn', 'Rake']);
	await kept.go('House');
	await expect(outline(kept)).toHaveText(['Spring', 'Sow', 'Water']);
});

test('archive and delete a heading', async ({ kept, page }) => {
	await kept.open(seed, 'Garden');
	await kept.button('More for Spring').click();
	await page.getByRole('button', { name: 'Archive' }).click();
	await expect(kept.toast('Archived “Spring” and completed 2 to-dos')).toBeVisible();
	await expect(outline(kept)).toHaveText(['Plan', 'Autumn', 'Rake']);
	await page.getByRole('button', { name: 'Show 3 logged items' }).click();
	await expect(outline(kept)).toHaveText([
		'Plan',
		'Autumn',
		'Rake',
		'Spring',
		/Sow|Water/,
		/Sow|Water/
	]);
	await kept.button('More for Spring').click();
	await kept.button('Bring back').click();
	await expect(outline(kept).nth(1)).toHaveText('Spring');

	await kept.button('More for Autumn').click();
	await page.getByRole('button', { name: 'Delete Keeps its to-dos' }).click();
	await expect(kept.toast('Deleted “Autumn”. Its 1 to-do stayed')).toBeVisible();
	await expect(outline(kept).first()).toHaveText('Plan');
	await expect(outline(kept).nth(1)).toHaveText('Rake');
	await page.keyboard.press('ControlOrMeta+z');
	await expect(heading(kept, 'Autumn')).toBeVisible();
});

test('move under a heading, and find it', async ({ kept, page }) => {
	await kept.open({ ...seed, todos: { ...seed.todos, Loose: { inbox: true } } }, 'Inbox');
	await kept.row('Loose').click();
	await page.keyboard.press('m');
	await page.keyboard.type('autumn');
	await page.keyboard.press('Enter');
	await expect(kept.toast('Moved to Autumn')).toBeVisible();
	await expect(page.locator('.pop')).toHaveCount(0);
	await page.keyboard.press('/');
	await page.keyboard.type('autumn');
	await page.keyboard.press('Enter');
	await expect(outline(kept)).toHaveText([
		'Plan',
		'Spring',
		'Sow',
		'Water',
		'Autumn',
		'Rake',
		'Loose'
	]);
});
