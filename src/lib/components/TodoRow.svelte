<script lang="ts">
	import { fmtShort, isDate } from '../dates';
	import { startDrag } from '../drag';
	import {
		headingOf,
		homeLabel,
		isEvening,
		isNote,
		isOpen,
		isSomeday,
		isToday,
		reminderOf,
		scheduled,
		type Section,
		type T
	} from '../model';
	import { isPaused, repeatLabel } from '../repeat';
	import { completeTodo, data } from '../store.svelte';
	import { startTouchSwipe } from '../swipe';
	import { ui } from '../ui.svelte';
	import Check from './Check.svelte';
	import DeadlineTag from './DeadlineTag.svelte';
	import Grip from './Grip.svelte';
	import Icon from './Icon.svelte';

	let { t, s }: { t: T; s: Section } = $props();
	const td = $derived(ui.td);
	const open = $derived(isOpen(t));
	const note = $derived(isNote(t));
	/** First line of a note's text, shown under its title. */
	const preview = $derived(note ? (t.notes.trim().split('\n')[0] ?? '') : '');
	/** Where it belongs, when the list doesn't say: its project, or on a board its heading. */
	const home = $derived(
		s.showProject
			? homeLabel(data, t)
			: s.board
				? (data.headings[headingOf(data, t) ?? '']?.title ?? '')
				: ''
	);
	const paused = $derived(isPaused(t));
	/** In the list of what repeats, this says how. */
	const rule = $derived(ui.view.type === 'repeating' ? repeatLabel(t.repeat) : '');
	const clDone = $derived(t.checklist.filter((c) => c.done).length);
	const draggable = $derived(s.dnd && (open || !!s.board));
	function onclick(e: MouseEvent) {
		if (e.shiftKey) ui.extend(t.id);
		else if (e.metaKey || e.ctrlKey) ui.toggle(t.id);
		else if (coarse()) ui.openTodo(t.id);
		else ui.select(t.id);
	}
	const coarse = () => matchMedia('(pointer: coarse)').matches;
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div
	class="row"
	class:sel={ui.picked.has(t.id)}
	class:done={!open}
	data-id={t.id}
	data-scope={s.scope}
	data-drag={draggable ? '1' : undefined}
	data-nodnd={s.dnd ? undefined : '1'}
	{onclick}
	ondblclick={(e) => {
		if (!e.shiftKey && !e.metaKey && !e.ctrlKey) ui.openTodo(t.id);
	}}
	onpointerdown={(e) => {
		if (draggable) startDrag(e, t.id, true);
		startTouchSwipe(e);
	}}
>
	{#if draggable}
		<span
			class="grip"
			title="Drag to reorder or drop on a list"
			onpointerdown={(e) => startDrag(e, t.id)}><Grip /></span
		>
	{:else}
		<span class="grip" style:visibility="hidden"></span>
	{/if}
	{#if note}
		<span class="note-ic" title="Note"><Icon n="note" /></span>
	{:else}
		<Check status={t.status} onToggle={(e) => completeTodo(t.id, e.altKey)} />
	{/if}
	<div class="row-main">
		<div class="row-line">
			{#if s.showStar && open && isToday(t, td) && !isEvening(t, td)}
				<span class="star" title="Today"><Icon n="star" cls="sm" /></span>
			{/if}
			{#if open && isEvening(t, td) && s.key !== 'evening'}
				<span class="moon" title="This Evening"><Icon n="moon" cls="sm" /></span>
			{/if}
			{#if s.showWhen && open && !paused && scheduled(t) && t.when! > td}
				<span class="whenchip">{fmtShort(t.when!)}</span>
			{/if}
			{#if s.showWhen && open && paused && s.key !== 'paused'}
				<span class="whenchip">Paused</span>
			{/if}
			{#if s.showWhen && open && !paused && isSomeday(t) && ui.view.type !== 'someday'}
				<span class="whenchip">Someday</span>
			{/if}
			<span class="row-title" class:ph={!t.title}
				>{t.title || (note ? 'New Note' : 'New To-Do')}</span
			>
			{#if open && reminderOf(t)}<span class="meta-ic remind" title="Reminder"
					><Icon n="bell" cls="sm" />{reminderOf(t)}</span
				>{/if}
			{#if t.repeat}<span class="meta-ic" title={repeatLabel(t.repeat)}
					><Icon n="repeat" cls="sm" /></span
				>{/if}
			{#if t.notes.trim() && !note}<span class="meta-ic" title="Has notes"
					><Icon n="note" cls="sm" /></span
				>{/if}
			{#if t.checklist.length}
				<span class="meta-ic cl-count" title="Checklist"
					><Icon n="checklist" cls="sm" />{clDone}/{t.checklist.length}</span
				>
			{/if}
			{#if open && t.inProgress && !s.board}<span class="stagechip">In progress</span>{/if}
			{#each t.tags as g (g)}<span class="mini-tag">{g}</span>{/each}
		</div>
		{#if preview}<div class="row-sub note-prev">{preview}</div>{/if}
		{#if rule}<div class="row-sub rule">{home ? `${rule} · ${home}` : rule}</div>
		{:else if home}<div class="row-sub">{home}</div>{/if}
	</div>
	<div class="row-right">
		{#if open && !paused && isDate(t.deadline)}<DeadlineTag d={t.deadline} />{/if}
	</div>
</div>

<style>
	.note-prev {
		display: block;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.cl-count,
	.remind {
		font-size: 12px;
		gap: 3px;
		align-items: center;
	}
</style>
