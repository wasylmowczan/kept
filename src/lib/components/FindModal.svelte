<script lang="ts">
	import { dim, vanish } from '../motion';
	import { focusOnMount } from '../focus';
	import {
		allTags,
		BUILTIN,
		homeLabel,
		isNote,
		isOpen,
		list,
		VIEWS,
		type BuiltinView,
		type View
	} from '../model';
	import { data } from '../store.svelte';
	import { ui } from '../ui.svelte';
	import Icon from './Icon.svelte';
	import Pie from './Pie.svelte';
	import ViewIcon from './ViewIcon.svelte';

	let q = $state('');
	let hi = $state(0);
	type Res = {
		key: string;
		label: string;
		kind: string;
		icon: 'view' | 'area' | 'project' | 'heading' | 'tag' | 'todo' | 'note' | 'logged';
		ref: string;
		go: () => void;
	};

	const res = $derived.by(() => {
		const ql = q.trim().toLowerCase();
		const out: Res[] = [];
		const go = (v: View) => () => ui.go(v);
		BUILTIN.forEach((k: BuiltinView) => {
			if (!ql || VIEWS[k].title.toLowerCase().includes(ql))
				out.push({
					key: 'v' + k,
					label: VIEWS[k].title,
					kind: 'List',
					icon: 'view',
					ref: k,
					go: go({ type: k })
				});
		});
		if (!ql) return out;
		list(data, 'areas').forEach((a) => {
			if (a.title.toLowerCase().includes(ql))
				out.push({
					key: 'a' + a.id,
					label: a.title,
					kind: 'Area',
					icon: 'area',
					ref: a.id,
					go: go({ type: 'area', id: a.id })
				});
		});
		list(data, 'projects').forEach((p) => {
			if (p.title.toLowerCase().includes(ql))
				out.push({
					key: 'p' + p.id,
					label: p.title,
					kind: p.status === 'open' ? 'Project' : 'Completed project',
					icon: 'project',
					ref: p.id,
					go: go({ type: 'project', id: p.id })
				});
		});
		list(data, 'headings').forEach((h) => {
			const p = data.projects[h.projectId];
			if (p && h.title.toLowerCase().includes(ql))
				out.push({
					key: 'h' + h.id,
					label: h.title,
					kind: `Heading in ${p.title || 'New Project'}`,
					icon: 'heading',
					ref: h.id,
					go: () => void ui.revealHeading(h.id)
				});
		});
		const tq = ql.replace(/^#/, '');
		allTags(data).forEach((g) => {
			if (g.toLowerCase().includes(tq))
				out.push({
					key: 'g' + g,
					label: g,
					kind: 'Tag',
					icon: 'tag',
					ref: g,
					go: go({ type: 'tag', tag: g })
				});
		});
		list(data, 'todos')
			.filter((t) => (t.title + ' ' + t.notes).toLowerCase().includes(ql))
			.sort((a, b) => Number(isOpen(b)) - Number(isOpen(a)) || b.createdAt - a.createdAt)
			.slice(0, 30)
			.forEach((t) =>
				out.push({
					key: 't' + t.id,
					label: t.title || (isNote(t) ? 'New Note' : 'New To-Do'),
					kind: !isOpen(t) ? 'Logged' : homeLabel(data, t) || (isNote(t) ? 'Note' : 'To-do'),
					icon: !isOpen(t) ? 'logged' : isNote(t) ? 'note' : 'todo',
					ref: t.id,
					go: () => void ui.reveal(t.id)
				})
			);
		return out;
	});

	const pick = (r: Res) => {
		ui.modal = null;
		r.go();
	};
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	class="modal-layer"
	transition:dim
	onmousedown={(e) => {
		if (e.target === e.currentTarget) ui.modal = null;
	}}
>
	<div class="modal" out:vanish role="dialog" aria-label="Quick Find">
		<div class="find-in">
			<Icon n="search" />
			<input
				id="find-in"
				{@attach focusOnMount()}
				placeholder="Quick Find: lists, projects, headings, tags, to-dos, notes"
				value={q}
				oninput={(e) => {
					q = e.currentTarget.value;
					hi = 0;
				}}
				onkeydown={(e) => {
					if (e.key === 'ArrowDown') {
						e.preventDefault();
						hi = Math.min(res.length - 1, hi + 1);
					} else if (e.key === 'ArrowUp') {
						e.preventDefault();
						hi = Math.max(0, hi - 1);
					} else if (e.key === 'Enter' && res[hi]) {
						e.preventDefault();
						pick(res[hi]);
					} else if (e.key === 'Escape') ui.modal = null;
				}}
			/>
		</div>
		<div class="find-res">
			{#each res as r, i (r.key)}
				<button
					class="opt"
					class:hi={i === hi}
					onmouseenter={() => (hi = i)}
					onclick={() => pick(r)}
				>
					{#if r.icon === 'view'}<ViewIcon v={r.ref as BuiltinView} />
					{:else if r.icon === 'project'}<Pie pid={r.ref} />
					{:else if r.icon === 'area'}<Icon n="area" />
					{:else if r.icon === 'heading'}<Icon n="heading" />
					{:else if r.icon === 'tag'}<Icon n="tag" />
					{:else if r.icon === 'note'}<span class="ic-wrap" style:color="var(--c-notes)"
							><Icon n="note" /></span
						>
					{:else}<span
							class="ic-wrap"
							style:color={r.icon === 'todo' ? 'var(--faint)' : 'var(--c-log)'}
							><Icon n={r.icon === 'todo' ? 'list' : 'log'} /></span
						>{/if}
					<span class="ellip">{r.label}</span>
					<span class="kind">{r.kind}</span>
				</button>
			{/each}
			{#if !res.length}<div class="nl-prev empty-res">Nothing matches “{q}”.</div>{/if}
		</div>
	</div>
</div>

<style>
	.ellip {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.ic-wrap {
		display: inline-flex;
	}
	.empty-res {
		padding: 10px;
	}
</style>
