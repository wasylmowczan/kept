<script lang="ts">
	import { untrack } from 'svelte';
	import { focusOnMount } from '../focus';
	import { fmtShort, isDate } from '../dates';
	import { isNote, isSomeday, reminderOf, scheduled, type T } from '../model';
	import { isPaused, repeatLabel } from '../repeat';
	import { completeTodo, deleteTodo, patch, setType, setWhen, uid } from '../store.svelte';
	import { ui } from '../ui.svelte';
	import Check from './Check.svelte';
	import Checklist from './Checklist.svelte';
	import Icon from './Icon.svelte';
	import Notes from './Notes.svelte';
	import TagEditor from './TagEditor.svelte';

	let { t }: { t: T } = $props();
	const td = $derived(ui.td);
	const note = $derived(isNote(t));
	let showTags = $state(false);
	const tagsVisible = $derived(showTags || t.tags.length > 0 || ui.focusField === 'tags');

	const openPop = (type: 'when' | 'deadline' | 'repeat' | 'move', e: MouseEvent) =>
		(ui.pop = { type, id: t.id, rect: (e.currentTarget as HTMLElement).getBoundingClientRect() });

	function addChecklist() {
		const n = { id: uid(), title: '', done: false };
		patch('todos', t.id, { checklist: [...t.checklist, n] });
		setTimeout(() => document.getElementById('cl-' + n.id)?.focus(), 30);
	}

	const whenTxt = $derived(
		isSomeday(t)
			? 'Someday'
			: scheduled(t)
				? t.when === td
					? t.evening
						? 'This Evening'
						: 'Today'
					: fmtShort(t.when!)
				: null
	);
	const whenIc = $derived(
		isSomeday(t) ? 'box' : scheduled(t) && t.when! <= td ? (t.evening ? 'moon' : 'star') : 'cal'
	);
	// Decided once when the card opens, so typing never moves focus.
	const focusTitle = untrack(
		() => ui.focusField === 'title' || (!t.title && ui.focusField !== 'tags')
	);
</script>

<div class="card" class:note data-card={t.id}>
	<div class="card-top">
		{#if note}
			<span class="note-ic" title="Note"><Icon n="note" /></span>
		{:else}
			<Check status={t.status} onToggle={(e) => completeTodo(t.id, e.altKey)} />
		{/if}
		<input
			id={'title-' + t.id}
			class="card-title"
			placeholder={note ? 'New Note' : 'New To-Do'}
			value={t.title}
			{@attach focusOnMount(focusTitle)}
			oninput={(e) => patch('todos', t.id, { title: e.currentTarget.value }, 500)}
			onkeydown={(e) => {
				if (e.key === 'Enter' && !e.shiftKey) {
					e.preventDefault();
					ui.closeCard();
				}
			}}
		/>
	</div>
	<div class="card-body">
		<Notes
			id={'notes-' + t.id}
			cls={note ? 'note-body' : ''}
			placeholder={note ? 'Write anything you want to keep…' : 'Notes'}
			value={t.notes}
			onchange={(notes) => patch('todos', t.id, { notes }, 700)}
		/>
		{#if t.checklist.length}<Checklist {t} />{/if}
		{#if tagsVisible}<TagEditor
				{t}
				autofocus={ui.focusField === 'tags' || (showTags && !t.tags.length)}
			/>{/if}
		<div class="card-bar">
			<div class="chips">
				{#if whenTxt}
					<span class="chip">
						<button class="chip-btn" onclick={(e) => openPop('when', e)}>
							<span class:star={whenIc === 'star'} class:moon={whenIc === 'moon'} class="ic-wrap"
								><Icon n={whenIc as 'cal'} cls="sm" /></span
							>{whenTxt}{#if reminderOf(t)}<span class="remind"
									><Icon n="bell" cls="sm" />{reminderOf(t)}</span
								>{/if}
						</button>
						<button class="x" aria-label="Clear date" onclick={() => setWhen(t.id, null)}
							><Icon n="x" cls="sm" /></button
						>
					</span>
				{/if}
				{#if isDate(t.deadline)}
					<span class="chip dlc">
						<button class="chip-btn" onclick={(e) => openPop('deadline', e)}
							><Icon n="flag" cls="sm" />Deadline: {fmtShort(t.deadline)}</button
						>
						<button
							class="x"
							aria-label="Clear deadline"
							onclick={() => patch('todos', t.id, { deadline: null })}
							><Icon n="x" cls="sm" /></button
						>
					</span>
				{/if}
				{#if t.inProgress && t.status === 'open'}
					<span class="chip progress">
						<span class="chip-btn"><Icon n="half" cls="sm" />In Progress</span>
						<button
							class="x"
							aria-label="Move back to To Do"
							onclick={() => patch('todos', t.id, { inProgress: false })}
							><Icon n="x" cls="sm" /></button
						>
					</span>
				{/if}
				{#if t.repeat}
					<span class="chip">
						<button class="chip-btn" onclick={(e) => openPop('repeat', e)}
							><Icon n="repeat" cls="sm" />{isPaused(t) ? 'Paused: ' : ''}{repeatLabel(
								t.repeat
							)}</button
						>
						<button
							class="x"
							aria-label="Stop repeating"
							onclick={() => patch('todos', t.id, { repeat: null })}><Icon n="x" cls="sm" /></button
						>
					</span>
				{/if}
			</div>
			<div class="tools">
				{#if !whenTxt && !note}
					<button
						class="icon-btn"
						title="When (S)"
						aria-label="When"
						onclick={(e) => openPop('when', e)}><Icon n="cal" /></button
					>
				{/if}
				<button
					class="icon-btn"
					title="Tags (#)"
					aria-label="Tags"
					onclick={() => {
						showTags = true;
						setTimeout(() => document.getElementById('tag-in-' + t.id)?.focus(), 30);
					}}><Icon n="tag" /></button
				>
				<button
					class="icon-btn"
					title="Checklist"
					aria-label="Add checklist item"
					onclick={addChecklist}><Icon n="checklist" /></button
				>
				{#if !isDate(t.deadline) && !note}
					<button
						class="icon-btn"
						title="Deadline (D)"
						aria-label="Deadline"
						onclick={(e) => openPop('deadline', e)}><Icon n="flag" /></button
					>
				{/if}
				{#if !t.repeat && !note}
					<button
						class="icon-btn"
						title="Repeat"
						aria-label="Repeat"
						onclick={(e) => openPop('repeat', e)}><Icon n="repeat" /></button
					>
				{/if}
				{#if !t.inProgress && t.status === 'open' && !note}
					<button
						class="icon-btn"
						title="Mark In Progress (P)"
						aria-label="Mark In Progress"
						onclick={() => patch('todos', t.id, { inProgress: true })}><Icon n="half" /></button
					>
				{/if}
				<button
					class="icon-btn"
					title={note ? 'Turn into a to-do' : 'Turn into a note'}
					aria-label={note ? 'Turn into a to-do' : 'Turn into a note'}
					onclick={() => setType(t.id, note ? 'todo' : 'note')}
					><Icon n={note ? 'check' : 'note'} /></button
				>
				<button
					class="icon-btn"
					title="Move (M)"
					aria-label="Move"
					onclick={(e) => openPop('move', e)}><Icon n="move" /></button
				>
				<button
					class="icon-btn"
					title="Delete"
					aria-label="Delete"
					onclick={() => {
						ui.closeCard(true);
						deleteTodo(t.id);
					}}><Icon n="trash" /></button
				>
			</div>
		</div>
	</div>
</div>

<style>
	.chip-btn {
		display: inline-flex;
		gap: 5px;
		align-items: center;
	}
	.remind {
		display: inline-flex;
		gap: 3px;
		align-items: center;
	}
	.ic-wrap {
		display: inline-flex;
	}
	.note :global(.note-body) {
		min-height: 6.5em;
	}
</style>
