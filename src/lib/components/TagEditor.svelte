<script lang="ts">
	import { focusOnMount } from '../focus';
	import { type T } from '../model';
	import { patch } from '../store.svelte';
	import Icon from './Icon.svelte';

	let { t, autofocus = false }: { t: T; autofocus?: boolean } = $props();
	let v = $state('');

	function add(raw: string) {
		const g = raw.replace(/^#/, '').trim();
		if (g && !t.tags.includes(g)) patch('todos', t.id, { tags: [...t.tags, g] });
		v = '';
	}
</script>

<div class="tags-ed">
	{#each t.tags as g (g)}
		<span class="mini-tag"
			>{g}<button
				aria-label={'Remove tag ' + g}
				onclick={() => patch('todos', t.id, { tags: t.tags.filter((x) => x !== g) })}
				><Icon n="x" cls="sm" /></button
			></span
		>
	{/each}
	<input
		id={'tag-in-' + t.id}
		list="all-tags"
		placeholder="Add tag"
		{@attach focusOnMount(autofocus)}
		value={v}
		oninput={(e) => {
			const x = e.currentTarget.value;
			if (x.endsWith(',')) add(x.slice(0, -1));
			else v = x;
		}}
		onkeydown={(e) => {
			if (e.key === 'Enter') {
				e.preventDefault();
				e.stopPropagation();
				add(v);
			} else if (e.key === 'Backspace' && !v && t.tags.length) {
				patch('todos', t.id, { tags: t.tags.slice(0, -1) });
			}
		}}
		onblur={() => add(v)}
	/>
</div>
