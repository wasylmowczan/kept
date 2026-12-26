<script lang="ts">
	import { fmtShort, isDate } from '../dates';
	import { startProjectRowDrag } from '../drag';
	import {
		isEvening,
		isFuture,
		isSomeday,
		isToday,
		projStats,
		type P,
		type Section
	} from '../model';
	import { data } from '../store.svelte';
	import { ui } from '../ui.svelte';
	import DeadlineTag from './DeadlineTag.svelte';
	import Icon from './Icon.svelte';
	import Pie from './Pie.svelte';

	let { p, s, logged = false }: { p: P; s: Section; logged?: boolean } = $props();
	const open = $derived(projStats(data, p.id).open);
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div
	class="row projrow"
	class:done={logged}
	data-flip={logged ? undefined : 'pr:' + p.id}
	onpointerdown={logged ? undefined : (e) => startProjectRowDrag(e, p.id)}
	onclick={() => ui.go({ type: 'project', id: p.id })}
>
	<span class="grip" style:visibility="hidden"></span>
	<Pie pid={p.id} />
	<div class="row-main">
		<div class="row-line">
			{#if !logged && s.showStar && isToday(p, ui.td)}
				{#if isEvening(p, ui.td)}
					<span class="moon" title="This Evening"><Icon n="moon" cls="sm" /></span>
				{:else}
					<span class="star" title="Today"><Icon n="star" cls="sm" /></span>
				{/if}
			{/if}
			{#if !logged && s.showWhen && isFuture(p, ui.td)}
				<span class="whenchip">{fmtShort(p.when!)}</span>
			{:else if !logged && s.showWhen && isSomeday(p)}
				<span class="whenchip">Someday</span>
			{/if}
			<span class="row-title" class:ph={!p.title} style:font-weight={logged ? 400 : 600}
				>{p.title || 'New Project'}</span
			>
			{#if logged}<span class="whenchip">Project</span>{/if}
		</div>
	</div>
	<div class="row-right">
		{#if !logged && isDate(p.deadline)}<DeadlineTag d={p.deadline} />{/if}
		{#if !logged && open}{open}{/if}
	</div>
</div>
