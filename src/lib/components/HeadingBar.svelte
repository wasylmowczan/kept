<script lang="ts">
	import { startHeadingDrag } from '../drag';
	import { focusOnMount } from '../focus';
	import { nudgeHeading, ui } from '../ui.svelte';
	import Icon from './Icon.svelte';

	/** `archived` ones are only shown among the logged items, and stay where they are. */
	let { id, title, archived }: { id: string; title: string; archived: boolean } = $props();
	const editing = $derived(ui.editHeading === id);
	let cancelled = false;

	function onkeydown(e: KeyboardEvent) {
		// The button acts on these itself; they are not for the selected to-do.
		if (e.key === 'Enter' || e.key === ' ') return e.stopPropagation();
		if (archived || !e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
		e.preventDefault();
		e.stopPropagation();
		void nudgeHeading(id, e.key === 'ArrowUp' ? -1 : 1);
	}
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	class="sec-h heading"
	class:archived
	id={'heading-' + id}
	data-heading={archived ? undefined : id}
	data-flip={'hd:' + id}
	onpointerdown={(e) => {
		if (!archived && !editing) startHeadingDrag(e, id);
	}}
>
	{#if editing}
		<input
			class="title-input"
			aria-label="Heading"
			placeholder="New Heading"
			value={title}
			{@attach focusOnMount()}
			onfocus={(e) => {
				cancelled = false;
				e.currentTarget.select();
			}}
			onkeydown={(e) => {
				if (e.key !== 'Enter' && e.key !== 'Escape') return;
				cancelled = e.key === 'Escape';
				e.currentTarget.blur();
			}}
			onblur={(e) => ui.nameHeading(id, cancelled ? title : e.currentTarget.value)}
		/>
	{:else}
		<button
			class="name"
			title={archived ? undefined : 'Click to rename, drag to move'}
			aria-keyshortcuts={archived ? undefined : 'Alt+ArrowUp Alt+ArrowDown'}
			{onkeydown}
			onclick={() => (ui.editHeading = id)}>{title || 'New Heading'}</button
		>
	{/if}
	{#if archived}
		<span class="sub">Archived</span>
	{:else}
		<button
			class="icon-btn"
			title="New to-do under this heading"
			aria-label={`New to-do under ${title || 'New Heading'}`}
			onclick={() => ui.newTodoUnder(id)}><Icon n="plus" cls="sm" /></button
		>
	{/if}
	<button
		class="icon-btn"
		title="More"
		aria-label={`More for ${title || 'New Heading'}`}
		onclick={(e) =>
			(ui.pop = { type: 'heading', heading: id, rect: e.currentTarget.getBoundingClientRect() })}
		><Icon n="more" cls="sm" /></button
	>
</div>

<style>
	.heading {
		align-items: center;
		gap: 2px;
		padding-bottom: 2px;
		-webkit-touch-callout: none;
		user-select: none;
		-webkit-user-select: none;
	}
	.name,
	.title-input {
		flex: 1;
		min-width: 0;
		font: inherit;
		letter-spacing: inherit;
		text-align: left;
		color: var(--accent);
	}
	.name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		text-transform: inherit;
	}
	.title-input {
		user-select: text;
		-webkit-user-select: text;
	}
	.archived .name {
		color: var(--muted);
	}
	.icon-btn {
		flex: none;
		width: 28px;
		height: 28px;
	}
	@media (pointer: coarse) {
		.icon-btn {
			width: 40px;
			height: 36px;
		}
	}
</style>
