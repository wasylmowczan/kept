import type { Page } from '@playwright/test';
import { expect, test, today } from './app';

const now = { when: today() };
const NOTES = '# Plan\n\nCall **Ann** about [the shed](https://shed.test/a)\n- wood\n- [x] nails';
const styled = (page: Page) => page.locator('.card .styled');
const field = (page: Page) => page.locator('.card textarea');

test('notes are styled, and stay exactly as written', async ({ kept, page }) => {
	await kept.open({ todos: { Shed: { ...now, notes: NOTES } } });
	await kept.row('Shed').dblclick();
	await expect(styled(page).locator('.h1')).toHaveText('# Plan');
	await expect(styled(page).locator('.b')).toHaveText('Ann');
	await expect(styled(page).locator('.done')).toHaveText('- [x] nails');

	// A click puts the cursor in the same place of the plain text.
	await styled(page).locator('.b').click();
	await expect(field(page)).toBeFocused();
	await expect(field(page)).toHaveValue(NOTES);
	const at = await field(page).evaluate((e: HTMLTextAreaElement) => e.selectionStart);
	expect(at).toBeGreaterThanOrEqual(NOTES.indexOf('Ann'));
	expect(at).toBeLessThanOrEqual(NOTES.indexOf('Ann') + 3);

	await page.locator('.card input').first().click();
	await expect(styled(page)).toBeVisible();
	await page.keyboard.press('ControlOrMeta+Enter');
	await kept.reload();
	expect((await kept.saved()).Shed.notes).toBe(NOTES);
});

test('a link opens in a new tab instead of starting to edit', async ({ kept, page, context }) => {
	await context.route('https://shed.test/**', (r) => r.fulfill({ body: 'The shed' }));
	await kept.open({ todos: { Shed: { ...now, notes: NOTES } } });
	await kept.row('Shed').dblclick();
	const opened = context.waitForEvent('page');
	await styled(page).getByRole('link', { name: 'the shed' }).click();
	const tab = await opened;
	await expect(tab).toHaveURL('https://shed.test/a');
	expect(await tab.evaluate(() => window.opener)).toBe(null);
	await expect(styled(page)).toBeVisible();
});

test('nothing in a note runs', async ({ kept, page }) => {
	const notes = '<img src=x onerror="document.title=1">\n[x](javascript:document.title=2)';
	await kept.open({ todos: { Bad: { ...now, notes } } });
	const title = await page.title();
	await kept.row('Bad').dblclick();
	await expect(styled(page)).toContainText('<img src=x');
	await expect(styled(page).locator('img, a')).toHaveCount(0);
	expect(await page.title()).toBe(title);
});

test('lists continue, and ⌘B can be undone', async ({ kept, page }) => {
	await kept.open({ todos: { Shed: now } });
	await kept.row('Shed').dblclick();
	await field(page).click();
	await page.keyboard.type('- wood');
	await page.keyboard.press('Enter');
	await page.keyboard.type('nails');
	await page.keyboard.press('Enter');
	await expect(field(page)).toHaveValue('- wood\n- nails\n- ');
	await page.keyboard.press('Enter');
	await page.keyboard.type('soon');
	await expect(field(page)).toHaveValue('- wood\n- nails\nsoon');

	for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+ArrowLeft');
	await page.keyboard.press('ControlOrMeta+b');
	await expect(field(page)).toHaveValue('- wood\n- nails\n**soon**');
	// How much typing goes with it is up to the browser.
	await page.keyboard.press('ControlOrMeta+z');
	await expect(field(page)).not.toHaveValue(/\*/);

	await field(page).fill('- wood\n- nails\nsoon');
	for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+ArrowLeft');
	await page.keyboard.press('ControlOrMeta+i');
	await expect(field(page)).toHaveValue('- wood\n- nails\n*soon*');
	await expect.poll(async () => (await kept.saved()).Shed.notes).toBe('- wood\n- nails\n*soon*');
});

test('Tab goes to the notes, and typing just works', async ({ kept, page }) => {
	await kept.open({ todos: { Shed: { ...now, notes: 'Two **planks**' } } });
	await kept.row('Shed').dblclick();
	await page.locator('.card input').first().focus();
	await page.keyboard.press('Tab');
	await expect(field(page)).toBeFocused();
	await page.keyboard.type(' and glue');
	await expect(field(page)).toHaveValue('Two **planks** and glue');
	await page.keyboard.press('Shift+Tab');
	await expect(page.locator('.card input').first()).toBeFocused();
	await expect(styled(page)).toHaveText('Two **planks** and glue');
});

test('leaving the notes for a button still presses it', async ({ kept, page }) => {
	const notes = Array.from({ length: 6 }, (_, i) => `# Heading ${i}`).join('\n');
	await kept.open({ todos: { Shed: { ...now, notes } } });
	await kept.row('Shed').dblclick();
	await styled(page).click();
	await expect(field(page)).toBeFocused();
	// Waits until the button can be clicked: it is hidden at first while the card opens.
	await page.locator('.card').getByRole('button', { name: 'Tags' }).hover();
	await page.mouse.down();
	await page.waitForTimeout(200);
	await page.mouse.up();
	await expect(page.locator('.card input[id^="tag-in-"]')).toBeVisible();
	await expect(styled(page)).toBeVisible();
});

test('the notes of a project are styled too', async ({ kept, page }) => {
	await kept.open({ projects: { Garden: { notes: 'See www.garden.test' } } }, 'Garden');
	await expect(page.locator('.vh-notes').getByRole('link')).toHaveAttribute(
		'href',
		'https://www.garden.test/'
	);
});
