<script lang="ts">
	import type { Section } from '../model';
	import { ui } from '../ui.svelte';
	import Icon from './Icon.svelte';
	import TodoCard from './TodoCard.svelte';
	import TodoRow from './TodoRow.svelte';

	let { sections }: { sections: Section[] } = $props();
	const filtered = (s: Section) =>
		ui.tagFilter ? s.items.filter((t) => t.tags.includes(ui.tagFilter!)) : s.items;
</script>

<div class="board">
	{#each sections as s (s.key)}
		{@const items = filtered(s)}
		<section class="col col-{s.section}" data-flip={'c:' + s.key} aria-label={s.title}>
			<header class="col-h">
				<span class="col-dot"></span><span>{s.title}</span><span class="col-n">{items.length}</span>
			</header>
			<div
				class="list"
				data-key={s.key}
				data-scope={s.scope}
				data-section={s.section}
				data-field={s.field}
			>
				{#each items as t (t.id)}
					{#if ui.openId === t.id}<TodoCard {t} />{:else}<TodoRow {t} {s} />{/if}
				{/each}
			</div>
			{#if s.section !== 'done'}
				<button
					class="col-add"
					data-flip={'a:' + s.key}
					onclick={() => {
						ui.sel = null;
						ui.newTodo({ inProgress: s.section === 'doing' });
					}}><Icon n="plus" cls="sm" />Add to-do</button
				>
			{:else if !items.length}
				<p class="col-empty">Drag a card here or tick its checkbox to finish it.</p>
			{/if}
		</section>
	{/each}
</div>
