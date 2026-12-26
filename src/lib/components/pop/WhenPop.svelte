<script lang="ts">
	import type { Parsed } from '../../dates';
	import { isSomeday, type T } from '../../model';
	import { data, setWhen, type WhenChoice } from '../../store.svelte';
	import { ui } from '../../ui.svelte';
	import Icon from '../Icon.svelte';
	import Calendar from './Calendar.svelte';
	import NLInput from './NLInput.svelte';

	let { t, ids, close }: { t: T; ids: string[]; close: () => void } = $props();
	const all = $derived(ids.flatMap((id) => data.todos[id] ?? []));
	/** Mark the current date only if it is the same for all of them. */
	const same = $derived(all.every((x) => x.when === t.when && x.evening === t.evening));
	const td = $derived(ui.td);
	const apply = (p: WhenChoice) => {
		for (const id of ids) setWhen(id, p);
		close();
	};
	const fromParsed = (p: Parsed) =>
		apply(p.someday ? { someday: true } : { date: p.date!, evening: p.evening });
</script>

<NLInput id="when-in" placeholder="When" allowSomeday allowEvening onApply={fromParsed} />
<button
	class="opt"
	class:cur={same && t.when === td && !t.evening}
	onclick={() => apply({ date: td })}
>
	<span class="star ic-wrap"><Icon n="star" /></span>Today<span class="kbd-r"><kbd>T</kbd></span>
</button>
<button
	class="opt"
	class:cur={same && t.when === td && t.evening}
	onclick={() => apply({ date: td, evening: true })}
>
	<span class="moon ic-wrap"><Icon n="moon" /></span>This Evening<span class="kbd-r"
		><kbd>E</kbd></span
	>
</button>
<Calendar value={same ? t.when : null} min={td} onPick={(d) => apply({ date: d })} />
<button class="opt" class:cur={same && isSomeday(t)} onclick={() => apply({ someday: true })}>
	<span class="ic-wrap" style:color="var(--c-some)"><Icon n="box" /></span>Someday<span
		class="kbd-r"><kbd>O</kbd></span
	>
</button>
{#if all.some((x) => x.when)}
	<div class="pop-sep"></div>
	<button class="opt" onclick={() => apply(null)}><Icon n="x" />Clear</button>
{/if}

<style>
	.ic-wrap {
		display: inline-flex;
	}
	.kbd-r {
		margin-left: auto;
	}
</style>
