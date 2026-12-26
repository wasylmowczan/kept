import { expect, test as base, type Locator, type Page } from '@playwright/test';
import {
	AREA_DEFAULTS,
	HEADING_DEFAULTS,
	PROJECT_DEFAULTS,
	TODO_DEFAULTS,
	type Area,
	type Heading,
	type Project,
	type SyncResponse,
	type Todo
} from '../src/lib/types';
import { PER_WORKER, sessionCookie, userId, WORKERS } from './session.js';

export { expect };
export { addDays, today } from '../src/lib/dates';

type Seed = {
	todos?: Record<string, Partial<Todo>>;
	projects?: Record<string, Partial<Project>>;
	areas?: Record<string, Partial<Area>>;
	headings?: Record<string, Partial<Heading>>;
};

/** Things that are only on screen while something moves. None may stay behind. */
const PASSING = '.leaving, .drag-lift, .drop-gap, .swipe-under, .swiping, body.dragging';

export class Kept {
	constructor(readonly page: Page) {}

	/** Saves items on the server and opens a list. Titles default to the ids, in the given order. */
	async open(seed: Seed = {}, list = 'Today') {
		const put = async (path: string, data: object) =>
			expect((await this.page.request.put(`/api/${path}`, { data })).status()).toBe(200);
		const n = (i: number) => ({ order: (i + 1) * 1000, createdAt: i + 1 });
		await Promise.all([
			...Object.entries(seed.areas ?? {}).map(([id, a], i) =>
				put(`areas/${id}`, { ...AREA_DEFAULTS, title: id, ...n(i), ...a })
			),
			...Object.entries(seed.projects ?? {}).map(([id, p], i) =>
				put(`projects/${id}`, { ...PROJECT_DEFAULTS, title: id, ...n(i), ...p })
			),
			...Object.entries(seed.headings ?? {}).map(([id, h], i) =>
				put(`headings/${id}`, { ...HEADING_DEFAULTS, title: id, ...n(i), ...h })
			),
			...Object.entries(seed.todos ?? {}).map(([id, t], i) =>
				put(`todos/${id}`, { ...TODO_DEFAULTS, title: id, ...n(i), ...t })
			)
		]);
		await this.page.goto('/');
		await expect(this.page.locator('.sync')).toHaveText('Synced');
		if (list !== 'Today') await this.go(list);
	}

	nav = (list: string) =>
		this.page
			.locator('.side .nav-item')
			.filter({ has: this.page.getByText(list, { exact: true }) });
	async go(list: string) {
		await this.nav(list).click();
		await expect(this.page.locator('.vh')).toBeVisible();
	}

	row = (title: string) =>
		this.page
			.locator('.content .row:not(.leaving)')
			.filter({ has: this.page.getByText(title, { exact: true }) });
	/** Titles on screen, top to bottom. */
	titles = (within: Page | Locator = this.page) =>
		within.locator('.row:not(.leaving):not(.drag-lift) .row-title');
	toast = (text: string) => this.page.locator('.toast').filter({ hasText: text });
	button = (name: string) => this.page.getByRole('button', { name, exact: true });

	/** Adds a to-do with the keyboard. */
	async add(title: string) {
		await this.page.keyboard.press('n');
		await expect(this.page.locator('.card input').first()).toBeFocused();
		await this.page.keyboard.type(title);
		await this.page.keyboard.press('ControlOrMeta+Enter');
		await expect(this.row(title)).toBeVisible();
	}

	/** Drags with the mouse, to the middle of `to` or that far from it. Returns before letting go. */
	async carry(from: Locator, to: Locator, by = { x: 0, y: 0 }) {
		const { mouse } = this.page;
		const middle = async (l: Locator) => {
			const b = (await l.boundingBox())!;
			return [b.x + b.width / 2, b.y + b.height / 2] as const;
		};
		// Rows slide after a change; pressing where one just was would pick up nothing.
		await this.settled();
		await from.hover();
		const [x, y] = await middle(from);
		const [tx, ty] = await middle(to);
		await mouse.move(x, y);
		await mouse.down();
		await mouse.move(x + 4, y + 8, { steps: 4 });
		await mouse.move(tx + by.x, ty + by.y, { steps: 12 });
	}
	async drag(from: Locator, to: Locator, by?: { x: number; y: number }) {
		await this.carry(from, to, by);
		await this.page.mouse.up();
	}

	/** What the server has. */
	async saved() {
		const res = (await (await this.page.request.get('/api/sync')).json()) as SyncResponse;
		return Object.fromEntries(res.todos.map((t) => [t.title, t]));
	}
	async reload() {
		await expect(this.page.locator('.sync')).toHaveText('Synced');
		await this.page.reload();
		await expect(this.page.locator('.sync')).toHaveText('Synced');
	}
	settled = () => expect(this.page.locator(PASSING)).toHaveCount(0);
}

let used = 0;
export const test = base.extend<{ kept: Kept }>({
	kept: async ({ page, context, baseURL }, use, info) => {
		// Every test has an account of its own.
		if (info.workerIndex >= WORKERS || used >= PER_WORKER)
			throw new Error('Out of test accounts: raise WORKERS or PER_WORKER in session.js');
		const cookie = sessionCookie(userId(info.workerIndex, used++));
		await context.addCookies([{ ...cookie, url: baseURL, httpOnly: true, sameSite: 'Lax' }]);
		const errors: string[] = [];
		page.on('pageerror', (e) => errors.push(e.message));

		const kept = new Kept(page);
		await use(kept);

		expect(errors, 'errors on the page').toEqual([]);
		await kept.settled();
	}
});
