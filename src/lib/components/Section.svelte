<script lang="ts">
	import type { Section } from '../model';
	import { ui } from '../ui.svelte';
	import Icon from './Icon.svelte';
	import Pie from './Pie.svelte';
	import ProjectRow from './ProjectRow.svelte';
	import TodoCard from './TodoCard.svelte';
	import TodoRow from './TodoRow.svelte';

	let { s }: { s: Section } = $props();
	const items = $derived(
		ui.tagFilter ? s.items.filter((t) => t.tags.includes(ui.tagFilter!)) : s.items
	);
	const show = $derived(
		items.length > 0 ||
			s.keepEmpty ||
			!!s.projectsList?.length ||
			!!s.loggedProjects?.length ||
			s.section === 'today'
	);
</script>

{#if show}
	<div class="section">
		{#if s.day}
			<div class="sec-h" data-flip={'h:' + s.key}>
				<span class="daynum">{s.day.num}</span><span>{s.day.label}</span>
			</div>
		{/if}
		{#if s.title}
			{#if s.link}
				<button class="sec-h link" data-flip={'h:' + s.key} onclick={() => ui.go(s.link!)}>
					{#if s.pie}<Pie pid={s.pie} size={14} />{/if}{#if s.areaIcon}<Icon
							n="area"
							cls="sm"
						/>{/if}<span>{s.title}</span>
				</button>
			{:else}
				<div class="sec-h" class:eve={s.eve} data-flip={'h:' + s.key}>
					{#if s.eve}<Icon n="moon" cls="sm" />{/if}<span>{s.title}</span>
				</div>
			{/if}
		{/if}
		{#if s.projectsList?.length}
			<div class="proj-list">
				{#each s.projectsList as p (p.id)}<ProjectRow {p} />{/each}
			</div>
		{/if}
		{#each s.loggedProjects ?? [] as p (p.id)}<ProjectRow {p} logged />{/each}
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
	</div>
{/if}

<style>
	button.sec-h {
		width: 100%;
		text-align: left;
	}
	.proj-list {
		position: relative;
		margin-bottom: 10px;
	}
</style>
