<script lang="ts">
	import { ds, fmtShort } from '../dates';
	import { homeLabel, homeView } from '../model';
	import { data, restore, status } from '../store.svelte';
	import { toast } from '../toast.svelte';
	import { trashEntries, type TrashEntry } from '../trash';
	import type { SyncRow, TrashResponse } from '../types';
	import { ui } from '../ui.svelte';
	import Icon from './Icon.svelte';

	let res = $state.raw<TrashResponse | null>(null);
	let failed = $state(false);
	let emptying = $state(false);
	let armed = $state(false);
	/** Leaves out what is back, for example after ⌘Z. */
	const entries = $derived(
		res && res.userId === status.user ? trashEntries(res).filter((e) => !data[e.kind][e.id]) : null
	);

	let latest = 0;
	async function load() {
		const mine = ++latest;
		try {
			const r = await fetch('/api/trash', { cache: 'no-store' });
			if (!r.ok) throw new Error(`HTTP ${r.status}`);
			const body = (await r.json()) as TrashResponse;
			if (mine !== latest) return;
			res = body;
			failed = false;
		} catch {
			if (mine === latest) failed = true;
		}
	}
	// Once everything is saved, so that what was just deleted is in the list.
	$effect(() => {
		void status.user;
		if (!status.saving || status.offline || status.signedOut) void load();
	});
	$effect(() => {
		if (!armed) return;
		const x = setTimeout(() => (armed = false), 3500);
		return () => clearTimeout(x);
	});

	function bringBack(e: TrashEntry) {
		restore(e);
		toast(`Restored “${e.title}”`, {
			label: 'Show',
			fn: () => {
				if (e.kind === 'todos') {
					if (data.todos[e.id]) ui.go(homeView(data, e.id, ui.td));
				} else ui.go({ type: e.kind === 'projects' ? 'project' : 'area', id: e.id });
			}
		});
	}

	async function empty() {
		if (!res) return;
		if (!armed) return void (armed = true);
		armed = false;
		emptying = true;
		const times = [...res.todos, ...res.projects, ...res.areas, ...res.headings].map(
			(r) => r.updatedAt
		);
		try {
			const r = await fetch(`/api/trash?upTo=${Math.max(...times)}`, { method: 'DELETE' });
			if (!r.ok) throw new Error(`HTTP ${r.status}`);
			toast('Trash emptied');
			await load();
		} catch {
			toast('Could not empty the Trash. Check your connection and try again.');
		} finally {
			emptying = false;
		}
	}

	const icon = (e: TrashEntry) =>
		e.kind === 'projects'
			? 'list'
			: e.kind === 'areas'
				? 'area'
				: (e.row as SyncRow<'todos'>).type === 'note'
					? 'note'
					: 'log';
	function about(e: TrashEntry) {
		const n = e.inside.length;
		const day = fmtShort(ds(new Date(e.deletedAt)), ui.td).replace(/^(To|Yester)day$/, (d) =>
			d.toLowerCase()
		);
		const what =
			e.kind === 'projects'
				? `Project with ${n} item${n === 1 ? '' : 's'}`
				: e.kind === 'areas'
					? 'Area'
					: homeLabel(data, e.row as SyncRow<'todos'>);
		return [what, `Deleted ${day}`].filter(Boolean).join(' · ');
	}
</script>

{#if entries?.length}
	<div class="vh-actions">
		<button class="pill" class:warn={armed} disabled={emptying} onclick={empty}
			><Icon n="trash" cls="sm" />{emptying
				? 'Emptying…'
				: armed
					? 'Click again to delete everything here for good'
					: 'Empty Trash'}</button
		>
	</div>
	<ul>
		{#each entries as e (e.kind + e.id)}
			<li>
				<span class="ic"><Icon n={icon(e)} /></span>
				<div class="what">
					<span class="name">{e.title}</span>
					<span class="sub">{about(e)}</span>
				</div>
				<button class="pill" aria-label={`Restore ${e.title}`} onclick={() => bringBack(e)}
					><Icon n="undo" cls="sm" />Restore</button
				>
			</li>
		{/each}
	</ul>
{/if}
{#if failed}
	<div class="empty">
		<b>The Trash could not be loaded</b>It needs a connection.
		<button class="again" onclick={load}>Try again</button>
	</div>
{:else if !entries}
	<div class="empty">Loading…</div>
{:else if !entries.length}
	<div class="empty">
		<b>Trash is empty</b>Deleted to-dos, notes, projects and areas are kept here for 30 days.
	</div>
{/if}

<style>
	ul {
		list-style: none;
		margin: 0 0 0 40px;
		padding: 0;
	}
	li {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 8px 0;
		border-bottom: 1px solid var(--line);
	}
	.ic {
		color: var(--muted);
		display: inline-flex;
	}
	.what {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}
	.name,
	.sub {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.sub {
		color: var(--muted);
		font-size: 12.5px;
	}
	.pill {
		flex: none;
	}
	.again {
		color: var(--accent);
		font-weight: 600;
	}
	@media (max-width: 760px) {
		ul {
			margin-left: 0;
		}
	}
</style>
