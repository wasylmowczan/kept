import { addDays, expect, test, today, type Kept } from './app';

const project = async (kept: Kept, title: string) => {
	const res = await kept.page.request.get('/api/sync');
	const { projects } = (await res.json()) as {
		projects: { title: string; when: string | null; evening: boolean; order: number }[];
	};
	return projects.find((p) => p.title === title)!;
};

test('schedule a project from its page', async ({ kept, page }) => {
	await kept.open({ projects: { Garden: {} }, todos: { Dig: { projectId: 'Garden' } } }, 'Garden');
	const when = page.locator('.pill[title="When it starts"]');
	await when.click();
	await page.getByRole('button', { name: 'This Evening' }).click();
	await expect(when).toHaveText('This Evening');
	await expect(page.locator('.pop')).toHaveCount(0);
	await kept.go('Today');
	await expect(page.locator('.sec-h.eve')).toBeVisible();
	await expect(kept.titles()).toHaveText(['Garden']);
	await kept.row('Garden').click();

	await when.click();
	await page.getByPlaceholder('When').fill('someday');
	await page.keyboard.press('Enter');
	await expect(when).toHaveText('Someday');
	await expect(kept.nav('Garden')).toHaveClass(/waiting/);
	await kept.go('Anytime');
	await expect(kept.titles()).toHaveText([]);
	await kept.go('Someday');
	await expect(kept.titles()).toHaveText(['Garden']);
	await kept.reload();
	await expect(kept.titles()).toHaveText(['Garden']);
	await expect.poll(async () => (await project(kept, 'Garden')).when).toBe('someday');
});

test('a project that is due shows up in Today', async ({ kept }) => {
	await kept.open({
		projects: { Garden: { deadline: addDays(today(), -2) }, House: {} },
		todos: { Call: { when: today() } }
	});
	await expect(kept.titles()).toHaveText(['Garden', 'Call']);
	await expect(kept.row('Garden')).toContainText('2d overdue');
	await expect(kept.nav('Today').locator('.cnt')).toHaveText('1');
});

test('drag projects onto lists to schedule them', async ({ kept, page }) => {
	await kept.open({ projects: { Garden: {}, House: {}, Trip: { when: 'someday' } } }, 'Someday');
	const lists = page.locator('[data-projects] .nav-item:not(.leaving) .lbl');
	await kept.drag(kept.nav('Garden'), kept.nav('Upcoming'));
	await expect(kept.toast('Scheduled for Tomorrow')).toBeVisible();
	await kept.settled();
	await kept.drag(kept.nav('House'), kept.nav('Today'));
	await expect(kept.toast('Scheduled for Today')).toBeVisible();
	await kept.settled();
	// From its row in a list, which cannot be reordered there.
	await kept.drag(kept.row('Trip'), kept.nav('Anytime'));
	await expect(kept.titles()).toHaveText([]);
	await kept.settled();
	await expect(lists).toHaveText(['Garden', 'House', 'Trip']);
	await expect.poll(async () => (await project(kept, 'Trip')).when).toBe(null);
	expect((await project(kept, 'Garden')).when).toBe(addDays(today(), 1));
	expect((await project(kept, 'House')).when).toBe(today());

	await page.keyboard.press('ControlOrMeta+z');
	await expect(kept.titles()).toHaveText(['Trip']);
});
