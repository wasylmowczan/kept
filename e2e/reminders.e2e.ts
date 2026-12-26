import { addDays, expect, test, today } from './app';

test('set a reminder in words, move it to another day, and remove it', async ({ kept, page }) => {
	await kept.open({ todos: { Call: { when: today() } } });
	await kept.row('Call').click();
	await page.keyboard.press('s');
	await page.locator('#when-in').fill('tomorrow 5:30pm');
	await expect(page.locator('.nl-prev')).toContainText('17:30');
	await page.keyboard.press('Enter');
	await kept.go('Upcoming');
	await expect(kept.row('Call')).toContainText('17:30');
	const saved = async () => (await kept.saved()).Call;
	await expect.poll(saved).toMatchObject({ when: addDays(today(), 1), reminder: '17:30' });

	await kept.row('Call').click();
	await page.keyboard.press('t');
	await expect.poll(saved).toMatchObject({ when: today(), reminder: '17:30' });

	await page.keyboard.press('s');
	await expect(page.getByLabel('Reminder', { exact: true })).toHaveValue('17:30');
	await kept.button('Remove reminder').click();
	await expect.poll(saved).toMatchObject({ when: today(), reminder: null });
	await page.keyboard.press('ControlOrMeta+z');
	await expect.poll(saved).toMatchObject({ when: today(), reminder: '17:30' });
});

test('set a reminder with the time field', async ({ kept, page }) => {
	const day = addDays(today(), 3);
	await kept.open({ todos: { Call: { when: day } } }, 'Upcoming');
	await kept.row('Call').dblclick();
	await page.locator('.card .chip-btn').first().click();
	await page.getByLabel('Reminder', { exact: true }).fill('08:15');
	await kept.button('Set').click();
	await expect(page.locator('.card .chip-btn').first()).toContainText('08:15');
	await expect
		.poll(async () => (await kept.saved()).Call)
		.toMatchObject({ when: day, reminder: '08:15' });
});

test('a reminder opens its to-do, also from another list', async ({ kept, page }) => {
	await kept.open({ todos: { Call: { when: addDays(today(), 3) }, Milk: { when: today() } } });
	await page.goto('/?todo=Call');
	await expect(page.locator('.card .card-title')).toHaveValue('Call');
	await expect(page).toHaveURL(/\/$/);
});
