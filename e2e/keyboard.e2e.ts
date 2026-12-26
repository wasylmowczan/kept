import type { Locator } from '@playwright/test';
import { expect, test, today } from './app';

const now = { when: today() };

test('select, schedule, move and tag', async ({ kept, page }) => {
	await kept.open({ projects: { Garden: {} }, todos: { One: now, Two: now, Three: now } });
	const press = (k: string) => page.keyboard.press(k);
	await press('ArrowDown');
	await press('Shift+ArrowDown');
	await press('o');
	await expect(kept.toast('Moved 2 items to Someday')).toBeVisible();
	await press('5');
	await expect(kept.titles()).toHaveText(['One', 'Two']);

	await press('ArrowDown');
	await press('s');
	await page.getByPlaceholder('When').fill('tomorrow');
	await press('Enter');
	await expect(page.locator('.pop')).toHaveCount(0);
	await press('3');
	await expect(kept.titles()).toHaveText(['One']);

	await press('ArrowDown');
	await press('m');
	await page.getByPlaceholder('Move to…').fill('gard');
	await press('Enter');
	await kept.go('Garden');
	await expect(kept.titles()).toHaveText(['One']);

	await press('ArrowDown');
	await press('#');
	await page.keyboard.type('shed');
	await press('Enter');
	await expect.poll(async () => (await kept.saved()).One.tags).toEqual(['shed']);
});

test('⌘Z takes back actions, but only typing inside a text field', async ({ kept, page }) => {
	await kept.open({ todos: { One: now, Two: now } });
	await kept.row('Two').click();
	await page.keyboard.press('Backspace');
	await expect(kept.titles()).toHaveText(['One']);
	await page.keyboard.press('n');
	const title = page.locator('.card input').first();
	await expect(title).toBeFocused();
	await page.keyboard.type('New');
	await page.keyboard.press('ControlOrMeta+z');
	await expect(title).not.toHaveValue('New');
	await expect(kept.titles()).toHaveText(['One']);

	await title.fill('New');
	await page.keyboard.press('ControlOrMeta+Enter');
	await page.keyboard.press('ControlOrMeta+z');
	await expect(kept.toast('Restored “Two”')).toBeVisible();
	await expect(kept.row('New')).toBeVisible();
	await expect(kept.row('Two')).toBeVisible();
});

test('Quick Find opens a list and a to-do', async ({ kept, page }) => {
	await kept.open({ projects: { Garden: {} }, todos: { Dig: { projectId: 'Garden' }, One: now } });
	const find = page.getByPlaceholder(/^Quick Find/);
	await page.keyboard.press('ControlOrMeta+k');
	await find.fill('dig');
	await page.keyboard.press('Enter');
	await expect(page.locator('#proj-title')).toHaveValue('Garden');
	await expect(page.locator('.card input').first()).toHaveValue('Dig');
	await page.keyboard.press('Escape');

	await page.keyboard.press('/');
	await find.fill('logb');
	await page.keyboard.press('Enter');
	await expect(page.getByRole('heading', { name: 'Logbook' })).toBeVisible();
	await page.keyboard.press('/');
	await page.keyboard.press('Escape');
	await expect(find).toHaveCount(0);
});

test('trackpad swipes', async ({ kept, page }) => {
	await kept.open({ todos: { One: now } });
	// All steps at once: a pause between them, as on a busy computer, would end the swipe early.
	const swipe = (on: Locator, dx: number) =>
		on.evaluate((el, deltaX) => {
			for (let i = 0; i < 5; i++)
				el.dispatchEvent(new WheelEvent('wheel', { deltaX, bubbles: true, cancelable: true }));
		}, dx / 5);
	await swipe(kept.row('One'), -100);
	await expect(page.getByPlaceholder('When')).toBeVisible();
	await page.keyboard.press('Escape');
	await kept.settled();
	await swipe(kept.row('One'), 100);
	await expect(page.getByPlaceholder('Move to…')).toBeVisible();
	await page.keyboard.press('Escape');
	await kept.settled();

	await swipe(page.locator('.scroll'), 120);
	await expect(page.locator('.app')).toHaveClass(/slim/);
});
