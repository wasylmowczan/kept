<script lang="ts">
	import { isDate } from '../dates';
	import {
		byOrder,
		isInbox,
		isNote,
		isOpen,
		isToday,
		isWaiting,
		list,
		projectDone,
		projectsIn,
		projStats,
		VIEWS,
		type BuiltinView,
		type P
	} from '../model';
	import { isPaused } from '../repeat';
	import { startAreaDrag, startProjectDrag } from '../drag';
	import { data, status } from '../store.svelte';
	import { nudgeList, ui } from '../ui.svelte';
	import Icon from './Icon.svelte';
	import Pie from './Pie.svelte';
	import ViewIcon from './ViewIcon.svelte';

	const td = $derived(ui.td);
	const open = $derived(
		list(data, 'todos').filter(
			(t) => isOpen(t) && !isPaused(t) && !isNote(t) && !projectDone(data, t.projectId)
		)
	);
	const dated = $derived([...open, ...list(data, 'projects').filter((p) => p.status === 'open')]);
	const counts = $derived({
		inbox: open.filter(isInbox).length,
		today: dated.filter((t) => isToday(t, td)).length,
		due: dated.filter((t) => isDate(t.deadline) && t.deadline <= td).length
	});
	const areas = $derived(list(data, 'areas').sort(byOrder));
	const v = $derived(ui.view);

	/** ⌥↑/↓ reorder the focused project or area. */
	function onKey(e: KeyboardEvent, kind: 'project' | 'area', id: string) {
		if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
		e.preventDefault();
		e.stopPropagation();
		void nudgeList(kind, id, e.key === 'ArrowUp' ? -1 : 1);
	}
	/** Safari doesn't focus a button when it is clicked. */
	function openList(e: MouseEvent, type: 'project' | 'area', id: string) {
		(e.currentTarget as HTMLElement).focus({ preventScroll: true });
		ui.go({ type, id });
	}

	const sync = $derived.by(() => {
		if (status.signedOut) return { cls: 'err', txt: 'Signed out' };
		if (!status.loaded) return { cls: 'saving', txt: 'Connecting…' };
		if (status.offline) return { cls: 'local', txt: 'Offline' };
		if (status.saving) return { cls: 'saving', txt: 'Saving…' };
		return { cls: '', txt: 'Synced' };
	});
</script>

{#snippet viewItem(k: BuiltinView)}
	{@const c = k === 'inbox' ? counts.inbox : k === 'today' ? counts.today : 0}
	<button
		class="nav-item"
		class:active={v.type === k}
		data-drop={k === 'repeating' ? undefined : k}
		onclick={() => ui.go({ type: k })}
	>
		<ViewIcon v={k} />
		<span class="lbl">{VIEWS[k].title}</span>
		{#if k === 'today' && counts.due}<span class="cnt due">{counts.due}</span>{:else if c}<span
				class="cnt">{c}</span
			>{/if}
	</button>
{/snippet}

{#snippet projItem(p: P, indent: boolean)}
	{@const n = projStats(data, p.id).open}
	<button
		class="nav-item proj"
		class:indent
		class:waiting={isWaiting(p, td)}
		class:active={v.type === 'project' && v.id === p.id}
		data-project={p.id}
		data-flip={'sp:' + p.id}
		onpointerdown={(e) => startProjectDrag(e, p.id)}
		data-drop={'project:' + p.id}
		aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
		onkeydown={(e) => onKey(e, 'project', p.id)}
		onclick={(e) => openList(e, 'project', p.id)}
	>
		<Pie pid={p.id} />
		<span class="lbl">{p.title || 'New Project'}</span>
		{#if n}<span class="cnt">{n}</span>{/if}
	</button>
{/snippet}

<aside class="side" aria-label="Lists">
	<div class="side-scroll">
		<div class="brand"><span class="brand-mark"><Icon n="check" /></span>Kept</div>
		<div class="nav-group">{@render viewItem('inbox')}</div>
		<div class="nav-group">
			{#each ['today', 'upcoming', 'anytime', 'someday'] as const as k (k)}{@render viewItem(
					k
				)}{/each}
		</div>
		<div class="nav-group">
			{@render viewItem('notes')}{@render viewItem('repeating')}{@render viewItem(
				'logbook'
			)}{@render viewItem('trash')}
		</div>
		<div class="nav-group" data-projects>
			{#each projectsIn(data, null) as p (p.id)}{@render projItem(p, false)}{/each}
			{#each areas as a (a.id)}
				<button
					class="nav-item area"
					class:active={v.type === 'area' && v.id === a.id}
					data-area={a.id}
					onpointerdown={(e) => startAreaDrag(e, a.id)}
					data-flip={'sa:' + a.id}
					data-drop={'area:' + a.id}
					aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
					onkeydown={(e) => onKey(e, 'area', a.id)}
					onclick={(e) => openList(e, 'area', a.id)}
				>
					<Icon n="area" /><span class="lbl">{a.title || 'New Area'}</span>
				</button>
				{#each projectsIn(data, a.id) as p (p.id)}{@render projItem(p, true)}{/each}
			{/each}
		</div>
	</div>
	<div class="side-foot">
		<button
			class="side-btn"
			onclick={(e) => (ui.pop = { type: 'newlist', rect: e.currentTarget.getBoundingClientRect() })}
		>
			<Icon n="plus" />New List
		</button>
		<span class="sync {sync.cls}"><i></i>{sync.txt}</span>
	</div>
</aside>
