<script lang="ts">
	import { focusOnMount } from '../../focus';
	import { activeHeadings, byOrder, headingOf, isInbox, isNote, list, type T } from '../../model';
	import { data, dropOn } from '../../store.svelte';
	import { ui } from '../../ui.svelte';
	import Icon from '../Icon.svelte';
	import Pie from '../Pie.svelte';
	import ViewIcon from '../ViewIcon.svelte';

	let { t, ids, close }: { t: T; ids: string[]; close: () => void } = $props();
	const one = $derived(ids.length < 2);
	const allNotes = $derived(ids.every((id) => !data.todos[id] || isNote(data.todos[id])));
	let q = $state('');
	let hi = $state(0);

	type Opt = {
		k: string;
		label: string;
		kind: 'inbox' | 'notes' | 'project' | 'area' | 'heading';
		ref?: string;
		cur: boolean;
		indent?: boolean;
		/** For a heading: its project. */
		of?: string;
	};
	const opts = $derived.by(() => {
		const out: Opt[] = allNotes
			? [{ k: 'notes', label: 'Notes', kind: 'notes', cur: !t.projectId && !t.areaId }]
			: [{ k: 'inbox', label: 'Inbox', kind: 'inbox', cur: isInbox(t) }];
		const areas = list(data, 'areas').sort(byOrder);
		const projects = list(data, 'projects')
			.filter((p) => p.status === 'open')
			.sort(byOrder);
		const under = headingOf(data, t);
		const proj = (p: (typeof projects)[number], indent = false): Opt[] => [
			{
				k: 'project:' + p.id,
				label: p.title || 'New Project',
				kind: 'project',
				ref: p.id,
				cur: t.projectId === p.id && !under,
				indent
			},
			// Notes are listed above the headings.
			...(allNotes ? [] : activeHeadings(data, p.id)).map((h): Opt => ({
				k: 'heading:' + h.id,
				label: h.title || 'New Heading',
				kind: 'heading',
				cur: under === h.id,
				indent,
				of: p.title || 'New Project'
			}))
		];
		projects.filter((p) => !p.areaId || !data.areas[p.areaId]).forEach((p) => out.push(...proj(p)));
		areas.forEach((a) => {
			out.push({
				k: 'area:' + a.id,
				label: a.title || 'New Area',
				kind: 'area',
				cur: t.areaId === a.id && !t.projectId
			});
			projects.filter((p) => p.areaId === a.id).forEach((p) => out.push(...proj(p, true)));
		});
		const ql = q.trim().toLowerCase();
		// Other projects' headings show up once you search, also by the name of their project.
		if (!ql)
			return out.filter(
				(o) => o.kind !== 'heading' || data.headings[idOf(o)]?.projectId === t.projectId
			);
		return out.filter((o) => `${o.label}\n${o.of ?? ''}`.toLowerCase().includes(ql));
	});

	const idOf = (o: Opt) => o.k.slice(o.k.indexOf(':') + 1);

	function pick(o: Opt) {
		dropOn(ids, o.k);
		if (ui.openId && ids.includes(ui.openId)) ui.closeCard(true);
		close();
	}
	const autofocus = !matchMedia('(pointer: coarse)').matches;
</script>

<input
	id="move-in"
	class="pop-input"
	{@attach focusOnMount(autofocus)}
	placeholder="Move to…"
	value={q}
	oninput={(e) => {
		q = e.currentTarget.value;
		hi = 0;
	}}
	onkeydown={(e) => {
		if (e.key === 'ArrowDown') {
			e.preventDefault();
			hi = Math.min(opts.length - 1, hi + 1);
		} else if (e.key === 'ArrowUp') {
			e.preventDefault();
			hi = Math.max(0, hi - 1);
		} else if (e.key === 'Enter' && opts[hi]) {
			e.preventDefault();
			pick(opts[hi]);
		}
	}}
/>
<div class="move-list">
	{#each opts as o, i (o.k)}
		<button
			class="opt"
			class:hi={i === hi}
			class:cur={one && o.cur}
			class:indent={o.indent}
			class:heading={o.kind === 'heading'}
			onclick={() => pick(o)}
		>
			{#if o.kind === 'inbox' || o.kind === 'notes'}<ViewIcon
					v={o.kind}
				/>{:else if o.kind === 'project'}<Pie pid={o.ref!} />{:else if o.kind === 'heading'}<Icon
					n="heading"
					cls="sm"
				/>{:else}<Icon n="area" />{/if}
			<span class="ellip">{o.label}</span>
			{#if o.of && q.trim()}<span class="of">{o.of}</span>{/if}
		</button>
	{/each}
	{#if !opts.length}<div class="nl-prev">No matching lists</div>{/if}
</div>

<style>
	.move-list {
		margin-top: 6px;
	}
	.indent {
		padding-left: 26px;
	}
	.heading {
		padding-left: 34px;
	}
	.heading.indent {
		padding-left: 52px;
	}
	.of {
		margin-left: auto;
		max-width: 45%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--muted);
		font-size: 12.5px;
		font-weight: 400;
	}
	.ellip {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
</style>
