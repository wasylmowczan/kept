<script lang="ts">
	import { tick } from 'svelte';
	import { type T } from '../model';
	import { startItemDrag } from '../drag';
	import { capture, play, unfold } from '../motion';
	import { patch, uid } from '../store.svelte';
	import type { ChecklistItem } from '../types';
	import Check from './Check.svelte';
	import Grip from './Grip.svelte';

	let { t }: { t: T } = $props();
	const items = $derived(t.checklist);
	const set = (list: ChecklistItem[], delay = 0) =>
		patch('todos', t.id, { checklist: list }, delay);

	let el: HTMLDivElement | undefined = $state();

	/** Move an item to position `at`, counted without the item itself. */
	function move(id: string, at: number) {
		const item = items.find((x) => x.id === id);
		if (!item) return;
		const l = items.filter((x) => x.id !== id);
		l.splice(at, 0, item);
		set(l);
	}

	async function nudge(c: ChecklistItem, at: number) {
		if (at < 0 || at >= items.length) return;
		capture({ within: el });
		move(c.id, at);
		await focusItem(c.id);
		play();
	}

	async function focusItem(id: string | undefined) {
		if (!id) return;
		await tick();
		const el = document.getElementById('cl-' + id) as HTMLInputElement | null;
		if (el) {
			el.focus();
			el.setSelectionRange(el.value.length, el.value.length);
		}
	}

	function onKey(e: KeyboardEvent, c: ChecklistItem, i: number) {
		if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) {
			e.preventDefault();
			const n = { id: uid(), title: '', done: false };
			const l = [...items];
			l.splice(i + 1, 0, n);
			set(l);
			void focusItem(n.id);
		} else if (e.key === 'Backspace' && !c.title) {
			e.preventDefault();
			set(items.filter((x) => x.id !== c.id));
			void focusItem(items[i - 1]?.id);
		} else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
			e.preventDefault();
			void nudge(c, e.key === 'ArrowUp' ? i - 1 : i + 1);
		} else if (e.key === 'ArrowUp' && i > 0) {
			e.preventDefault();
			void focusItem(items[i - 1].id);
		} else if (e.key === 'ArrowDown' && i < items.length - 1) {
			e.preventDefault();
			void focusItem(items[i + 1].id);
		}
	}
</script>

<div class="cl" bind:this={el}>
	{#each items as c, i (c.id)}
		<div class="cl-item" class:done={c.done} data-slide={c.id} transition:unfold>
			<Check
				status={c.done ? 'done' : 'open'}
				onToggle={() => set(items.map((x) => (x.id === c.id ? { ...x, done: !x.done } : x)))}
			/>
			<input
				id={'cl-' + c.id}
				value={c.title}
				placeholder="Checklist item"
				oninput={(e) =>
					set(
						items.map((x) => (x.id === c.id ? { ...x, title: e.currentTarget.value } : x)),
						500
					)}
				onkeydown={(e) => onKey(e, c, i)}
			/>
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<span
				class="grip"
				title="Drag to reorder (⌥↑ ⌥↓)"
				onpointerdown={(e) => startItemDrag(e, (at) => move(c.id, at))}><Grip /></span
			>
		</div>
	{/each}
</div>
