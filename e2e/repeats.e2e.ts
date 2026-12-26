import { addDays, expect, test, today } from './app';
import { dayOf } from '../src/lib/repeat';

const weekday = (date: string) => dayOf(date, 'weekly')[0].weekday!;
const NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

test('repeat on two weekdays, with the deadline on that day', async ({ kept, page }) => {
	await kept.open({ todos: { Bins: { when: today() } } });
	const saved = async () => (await kept.saved()).Bins;
	const pop = page.locator('.pop');
	const other = addDays(today(), 2);
	await kept.row('Bins').dblclick();
	await kept.button('Repeat').click();
	await pop.getByRole('button', { name: NAMES[weekday(other)] }).click();
	await pop.getByLabel('Deadline on the day it repeats').check();
	await pop.getByLabel('Show it').fill('1');
	await pop.getByRole('button', { name: 'Save' }).click();
	await expect.poll(saved).toMatchObject({
		when: today(),
		deadline: today(),
		repeat: {
			on: [{ weekday: weekday(today()) }, { weekday: weekday(other) }],
			day: today(),
			early: 1
		}
	});
	await page.keyboard.press('Escape');
	await kept.row('Bins').getByRole('button', { name: 'Complete' }).click();
	await expect
		.poll(async () => {
			const res = await (await page.request.get('/api/sync')).json();
			return res.todos.filter((t: { status: string }) => t.status === 'open');
		})
		.toMatchObject([{ when: addDays(today(), 1), deadline: other }]);
});

test('repeat on the last day and the first Monday of the month', async ({ kept, page }) => {
	await page.setViewportSize({ width: 1200, height: 560 });
	await kept.open({ todos: { Rent: { when: today() } } });
	const pop = page.locator('.pop');
	await kept.row('Rent').dblclick();
	await kept.button('Repeat').click();
	await pop.getByRole('button', { name: 'Monthly' }).click();
	await pop.getByLabel('Which').selectOption('Last');
	await expect(pop.getByLabel('Day', { exact: true })).toHaveValue('-1');
	await pop.getByRole('button', { name: 'Add another day' }).click();
	await pop.getByLabel('Which').nth(1).selectOption('First');
	await expect(pop.getByLabel('Day', { exact: true }).nth(1)).toHaveValue('1');
	await expect(pop.getByRole('button', { name: 'Save' })).toBeInViewport({ ratio: 1 });
	await pop.getByRole('button', { name: 'Save' }).click();
	await expect(page.locator('.card')).toContainText('Monthly on the last day, the first Mon');
	await expect
		.poll(async () => (await kept.saved()).Rent.repeat?.on)
		.toEqual([{ day: -1 }, { nth: 1, weekday: 1 }]);
});

test('move one of a series, then the schedule too', async ({ kept, page }) => {
	const repeat = { freq: 'daily', interval: 7, mode: 'fixed' } as const;
	await kept.open({ todos: { Plants: { when: addDays(today(), 3), repeat } } }, 'Upcoming');
	const saved = async () => (await kept.saved()).Plants;
	await kept.row('Plants').click();
	await page.keyboard.press('t');
	await expect
		.poll(saved)
		.toMatchObject({ when: today(), repeat: { ...repeat, day: addDays(today(), 3) } });
	await kept.toast('The next one keeps its day').getByRole('button').click();
	await expect.poll(saved).toMatchObject({ when: today(), repeat: { ...repeat, day: today() } });
});

test('pause and resume from the list of what repeats', async ({ kept, page }) => {
	const repeat = { freq: 'daily', interval: 7, mode: 'fixed' } as const;
	await kept.open({
		todos: {
			Later: { when: addDays(today(), 3), repeat },
			Plants: { when: addDays(today(), -1), repeat }
		}
	});
	const change = async (name: string) => {
		await kept.row('Plants').dblclick();
		await page.locator('.card').getByText('Every 7 days').click();
		await page.locator('.pop').getByRole('button', { name }).click();
		await page.keyboard.press('Escape');
	};
	await kept.go('Repeating');
	await expect(kept.titles()).toHaveText(['Plants', 'Later']);
	await change('Pause');
	await kept.go('Today');
	await expect(kept.titles()).toHaveCount(0);
	await kept.go('Repeating');
	await expect(kept.titles()).toHaveText(['Later', 'Plants']);
	await expect(page.locator('.sec-h')).toHaveText('Paused');
	await change('Resume');
	await expect
		.poll(async () => (await kept.saved()).Plants)
		.toMatchObject({ when: addDays(today(), 6), repeat: { ...repeat, day: addDays(today(), 6) } });
});
