import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { data, put } from '../store.svelte';
import { toasts } from '../toast.svelte';
import { AREA_DEFAULTS, PROJECT_DEFAULTS, TODO_DEFAULTS } from '../types';
import { ui } from '../ui.svelte';
import ViewHeader from './ViewHeader.svelte';

let page: ReturnType<typeof mount>;
beforeEach(() => {
	put('areas', 'home', { ...AREA_DEFAULTS, title: 'Home' });
	put('projects', 'p', { ...PROJECT_DEFAULTS, title: 'Garden', areaId: 'home' });
	put('todos', 'a', { ...TODO_DEFAULTS, title: 'Dig', projectId: 'p' });
	page = mount(ViewHeader, {
		target: document.body,
		props: {
			get view() {
				return ui.view;
			}
		}
	});
});
afterEach(() => unmount(page));

const click = (text: string) => {
	const button = [...document.querySelectorAll('button')].find((b) =>
		b.textContent?.trim().startsWith(text)
	);
	button!.click();
	flushSync();
};

describe('deleting from a page', () => {
	it.each([
		[{ type: 'project', id: 'p' }, 'projects', 'Delete', 'Click again', 'project and 1 item'],
		[{ type: 'area', id: 'home' }, 'areas', 'Delete area', 'Click again', 'Area deleted']
	] as const)('offers Undo, which returns to the page: %o', (view, kind, first, second, msg) => {
		vi.stubGlobal('scrollTo', () => {});
		ui.go(view);
		flushSync();
		click(first);
		expect(data[kind][view.id]).toBeDefined();
		click(second);
		expect(data[kind][view.id]).toBeUndefined();
		expect(ui.view).toEqual({ type: 'today' });

		const shown = toasts.at(-1)!;
		expect(shown.msg).toContain(msg);
		shown.action!.fn();
		flushSync();
		expect(data[kind][view.id]).toBeDefined();
		expect(data.todos.a.projectId).toBe('p');
		expect(data.projects.p.areaId).toBe('home');
		expect(ui.view).toEqual(view);
		expect(document.querySelector<HTMLInputElement>('.title-input')?.value).toMatch(/Garden|Home/);
	});
});
