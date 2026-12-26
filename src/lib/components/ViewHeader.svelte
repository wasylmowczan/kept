<script lang="ts">
	import { focusOnMount } from '../focus';
	import { fmtLong, fmtShort, isDate } from '../dates';
	import {
		isBuiltin,
		isEvening,
		isSomeday,
		projStats,
		scheduled,
		VIEWS,
		type View
	} from '../model';
	import { completeProject, data, deleteArea, deleteProject, patch } from '../store.svelte';
	import { toast } from '../toast.svelte';
	import { ui } from '../ui.svelte';
	import BoardTagHelper from './BoardTagHelper.svelte';
	import Icon from './Icon.svelte';
	import Notes from './Notes.svelte';
	import Pie from './Pie.svelte';
	import ViewIcon from './ViewIcon.svelte';

	let { view }: { view: View } = $props();
	let arm = $state<'complete' | 'delete' | null>(null);
	$effect(() => {
		if (!arm) return;
		const x = setTimeout(() => (arm = null), 3500);
		return () => clearTimeout(x);
	});
	const rect = (e: MouseEvent) => (e.currentTarget as HTMLElement).getBoundingClientRect();
	/** Leaves the page of something just deleted; Undo restores it and returns to its page. */
	function leaveDeleted(msg: string, undo: () => void) {
		const page = $state.snapshot(view) as View;
		ui.go({ type: 'today' });
		toast(msg, {
			label: 'Undo',
			fn: () => {
				undo();
				ui.go(page);
			}
		});
	}
	const blurOnEnter = (e: KeyboardEvent) => {
		if (e.key === 'Enter' || e.key === 'Escape') (e.currentTarget as HTMLElement).blur();
	};
</script>

{#if isBuiltin(view)}
	<div class="vh">
		<ViewIcon v={view.type} cls="lg" />
		<h1>{VIEWS[view.type].title}</h1>
	</div>
	{#if view.type === 'today'}<div class="vh-sub">{fmtLong(ui.td)}</div>{/if}
	{#if view.type === 'upcoming'}<div class="vh-sub">Scheduled to-dos and deadlines ahead</div>{/if}
	{#if view.type === 'notes'}<div class="vh-sub">
			Things to keep. Notes never get checked off.
		</div>{/if}
	{#if view.type === 'repeating'}<div class="vh-sub">
			Every to-do that repeats, by its next date
		</div>{/if}
	{#if view.type === 'trash'}<div class="vh-sub">Deleted items are kept for 30 days.</div>{/if}
{:else if view.type === 'tag'}
	<div class="vh">
		<span class="accent"><Icon n="tag" cls="lg" /></span>
		<h1>{view.tag}</h1>
	</div>
{:else if view.type === 'project' && data.projects[view.id]}
	{@const id = view.id}
	{@const p = data.projects[id]}
	{@const st = projStats(data, id)}
	{@const eve = isEvening(p, ui.td)}
	{@const due = scheduled(p) && p.when! <= ui.td}
	{@const area = p.areaId ? data.areas[p.areaId] : undefined}
	<div class="vh">
		<span class="pie-wrap"><Pie pid={id} size={24} /></span>
		<input
			id="proj-title"
			class="title-input"
			placeholder="New Project"
			value={p.title}
			{@attach focusOnMount(!p.title)}
			oninput={(e) => patch('projects', id, { title: e.currentTarget.value }, 500)}
			onkeydown={blurOnEnter}
		/>
		<div class="viewswitch" role="group" aria-label="Show as">
			<button
				class:on={p.view !== 'board'}
				aria-label="List"
				aria-pressed={p.view !== 'board'}
				onclick={() => patch('projects', id, { view: 'list' })}
				><Icon n="list" cls="sm" /><span>List</span></button
			>
			<button
				class:on={p.view === 'board'}
				aria-label="Board"
				aria-pressed={p.view === 'board'}
				onclick={() => patch('projects', id, { view: 'board' })}
				><Icon n="board" cls="sm" /><span>Board</span></button
			>
		</div>
	</div>
	<div class="vh-notes">
		<Notes
			id="proj-notes"
			placeholder="Notes"
			value={p.notes}
			onchange={(notes) => patch('projects', id, { notes }, 700)}
		/>
	</div>
	<div class="vh-actions">
		{#if p.status !== 'open'}
			<button
				class="pill on"
				onclick={() => patch('projects', id, { status: 'open', completedAt: null })}
				><Icon n="undo" cls="sm" />Reopen project</button
			>
		{:else}
			<button
				class="pill"
				class:warn={arm === 'complete'}
				onclick={() => {
					if (st.open && arm !== 'complete') return (arm = 'complete');
					completeProject(id);
					toast(`Completed “${p.title || 'New Project'}”`);
					arm = null;
				}}
				><Icon n="check" cls="sm" />{arm === 'complete'
					? `Also complete ${st.open} open to-do${st.open === 1 ? '' : 's'}?`
					: 'Complete project'}</button
			>
		{/if}
		<button
			class="pill"
			title="When it starts"
			onclick={(e) => (ui.pop = { type: 'when', project: id, rect: rect(e) })}
		>
			<span class="when" class:star={due && !eve} class:moon={eve}
				><Icon n={isSomeday(p) ? 'box' : eve ? 'moon' : due ? 'star' : 'cal'} cls="sm" /></span
			>{isSomeday(p) ? 'Someday' : eve ? 'This Evening' : p.when ? fmtShort(p.when) : 'When'}
		</button>
		<button
			class="pill"
			class:warn={isDate(p.deadline)}
			onclick={(e) => (ui.pop = { type: 'deadline', project: id, rect: rect(e) })}
		>
			<Icon n="flag" cls="sm" />{isDate(p.deadline)
				? 'Deadline: ' + fmtShort(p.deadline)
				: 'Deadline'}
		</button>
		{#if p.view !== 'board'}
			<button class="pill" title="New heading (H)" onclick={() => ui.newHeading()}
				><Icon n="heading" cls="sm" />New heading</button
			>
		{/if}
		<button class="pill" onclick={() => ui.newNote()}><Icon n="note" cls="sm" />New note</button>
		<button
			class="pill"
			onclick={(e) => (ui.pop = { type: 'projArea', project: id, rect: rect(e) })}
		>
			<Icon n="area" cls="sm" />{area ? area.title || 'New Area' : 'No area'}
		</button>
		<button
			class="pill"
			class:warn={arm === 'delete'}
			onclick={() => {
				if (arm !== 'delete') return (arm = 'delete');
				const { count: n, undo } = deleteProject(id);
				leaveDeleted(`Deleted project and ${n} item${n === 1 ? '' : 's'}`, undo);
			}}
			><Icon n="trash" cls="sm" />{arm === 'delete'
				? 'Click again to delete project with its to-dos and notes'
				: 'Delete'}</button
		>
	</div>
	{#if p.view === 'board'}<BoardTagHelper projectId={id} />{/if}
{:else if view.type === 'area' && data.areas[view.id]}
	{@const id = view.id}
	{@const a = data.areas[id]}
	<div class="vh">
		<span class="accent"><Icon n="area" cls="lg" /></span>
		<input
			id="area-title"
			class="title-input"
			placeholder="New Area"
			value={a.title}
			{@attach focusOnMount(!a.title)}
			oninput={(e) => patch('areas', id, { title: e.currentTarget.value }, 500)}
			onkeydown={blurOnEnter}
		/>
	</div>
	<div class="vh-actions">
		<button class="pill" onclick={() => ui.newProject(id)}
			><Icon n="plus" cls="sm" />New project here</button
		>
		<button class="pill" onclick={() => ui.newNote()}><Icon n="note" cls="sm" />New note</button>
		<button
			class="pill"
			class:warn={arm === 'delete'}
			onclick={() => {
				if (arm !== 'delete') return (arm = 'delete');
				const { undo } = deleteArea(id);
				leaveDeleted('Area deleted. Its projects and to-dos were kept.', undo);
			}}
			><Icon n="trash" cls="sm" />{arm === 'delete'
				? 'Click again to delete area'
				: 'Delete area'}</button
		>
	</div>
{/if}

<style>
	.accent {
		color: var(--accent);
		display: inline-flex;
	}
	.when {
		display: inline-flex;
	}
	.pie-wrap {
		width: 28px;
		display: grid;
		place-items: center;
	}
</style>
