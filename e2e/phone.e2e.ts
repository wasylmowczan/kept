import type { Locator } from '@playwright/test';
import { expect, test, today } from './app';

const now = { when: today() };

/** One finger: down on `from`, along `path` (offsets from there), and up. `hold` waits first. */
async function finger(from: Locator, path: [number, number][], hold = 0) {
	await from.evaluate(
		async (el, { path, hold }) => {
			const r = el.getBoundingClientRect();
			const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
			const send = (type: string, dx: number, dy: number, target: EventTarget) =>
				target.dispatchEvent(
					new PointerEvent(type, {
						pointerId: 7,
						pointerType: 'touch',
						isPrimary: true,
						button: type === 'pointermove' ? -1 : 0,
						clientX: x + dx,
						clientY: y + dy,
						bubbles: true,
						cancelable: true
					})
				);
			const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
			send('pointerdown', 0, 0, el);
			await wait(hold);
			let [px, py] = [0, 0];
			for (const [dx, dy] of path) {
				for (let i = 1; i <= 8; i++) {
					send('pointermove', px + ((dx - px) * i) / 8, py + ((dy - py) * i) / 8, document.body);
					await wait(16);
				}
				[px, py] = [dx, dy];
			}
			send('pointerup', px, py, document.body);
		},
		{ path, hold }
	);
}

test('tap to open, and find lists behind the menu', async ({ kept, page }) => {
	await kept.open({ todos: { One: now, Later: { when: 'someday' } } });
	await kept.row('One').tap();
	await expect(page.locator('.card input').first()).toHaveValue('One');
	await page.locator('.card textarea').first().fill('From my phone');
	await kept.button('Show lists').tap();
	await kept.nav('Someday').tap();
	await expect(page.locator('.app')).not.toHaveClass(/nav-open/);
	await expect(kept.titles()).toHaveText(['Later']);
	await expect.poll(async () => (await kept.saved()).One.notes).toBe('From my phone');
});

test('tap styled notes to edit them', async ({ kept, page }) => {
	await kept.open({ todos: { One: { ...now, notes: 'Two **planks**' } } });
	await kept.row('One').tap();
	await page.locator('.card .styled').getByText('planks').tap();
	await expect(page.locator('.card textarea')).toBeFocused();
	await expect(page.locator('.card textarea')).toHaveValue('Two **planks**');
});

test('swipe right for When and left for Move', async ({ kept, page }) => {
	await kept.open({ projects: { Garden: {} }, todos: { One: now, Two: now } });
	const title = (t: string) => kept.row(t).locator('.row-title');
	await finger(title('One'), [[110, 0]]);
	await page
		.locator('.pop')
		.getByRole('button', { name: /^Someday/ })
		.tap();
	await expect.poll(async () => (await kept.saved()).One.when).toBe('someday');
	await kept.settled();

	await finger(title('Two'), [[-110, 0]]);
	await page.locator('.pop').getByRole('button', { name: 'Garden' }).tap();
	await expect(kept.toast('Moved to Garden')).toBeVisible();
});

test('a short swipe does nothing', async ({ kept, page }) => {
	await kept.open({ todos: { One: now } });
	await finger(kept.row('One').locator('.row-title'), [[40, 0]]);
	await kept.settled();
	await expect(page.locator('.pop')).toHaveCount(0);
});

test('hold, then drag to reorder', async ({ kept }) => {
	await kept.open({ todos: { One: now, Two: now, Three: now } });
	const [a, c] = [await kept.row('One').boundingBox(), await kept.row('Three').boundingBox()];
	await finger(kept.row('Three').locator('.row-title'), [[0, a!.y - c!.y - 6]], 450);
	await expect(kept.titles()).toHaveText(['Three', 'One', 'Two']);
});

test('fits the screen', async ({ kept, page }) => {
	const long = 'A rather long to-do that will not fit on one line of a phone '.repeat(2).trim();
	await kept.open({ todos: { One: { ...now, title: long, tags: ['errands', 'weekend'] } } });
	const overflow = () =>
		page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth
		);
	expect(await overflow()).toBeLessThanOrEqual(0);
	await kept.button('Account').tap();
	await expect(kept.button('Sign out')).toBeInViewport();
	expect(await overflow()).toBeLessThanOrEqual(0);
});

test('set the date of a to-do that has a reminder', async ({ kept, page }) => {
	await kept.open({ todos: { Call: { when: today(), reminder: '17:30' } } });
	await kept.row('Call').tap();
	await page.locator('.card .chip-btn').first().tap();
	await expect(page.getByLabel('Reminder', { exact: true })).toHaveValue('17:30');
});
