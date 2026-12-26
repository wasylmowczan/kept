<script lang="ts">
	import type { Parsed } from '../../dates';
	import { isSomeday, type Dated, type WhenChoice } from '../../model';
	import { ui } from '../../ui.svelte';
	import Icon from '../Icon.svelte';
	import Calendar from './Calendar.svelte';
	import NLInput from './NLInput.svelte';

	let {
		value,
		removable,
		keys = false,
		onSet,
		close
	}: {
		/** The current choice, or null if it differs between the items. */
		value: Pick<Dated, 'when' | 'evening'> | null;
		/** Offers to clear it. */
		removable: boolean;
		/** Shows the shortcuts, which only work on to-dos. */
		keys?: boolean;
		onSet: (p: WhenChoice) => void;
		close: () => void;
	} = $props();
	const td = $derived(ui.td);
	const apply = (p: WhenChoice) => {
		onSet(p);
		close();
	};
	const fromParsed = (p: Parsed) =>
		apply(p.someday ? { someday: true } : { date: p.date!, evening: p.evening });
</script>

{#snippet key(k: string)}
	{#if keys}<span class="kbd-r"><kbd>{k}</kbd></span>{/if}
{/snippet}

<NLInput id="when-in" placeholder="When" allowSomeday allowEvening onApply={fromParsed} />
<button
	class="opt"
	class:cur={value?.when === td && !value.evening}
	onclick={() => apply({ date: td })}
>
	<span class="star ic-wrap"><Icon n="star" /></span>Today{@render key('T')}
</button>
<button
	class="opt"
	class:cur={value?.when === td && value.evening}
	onclick={() => apply({ date: td, evening: true })}
>
	<span class="moon ic-wrap"><Icon n="moon" /></span>This Evening{@render key('E')}
</button>
<Calendar value={value?.when ?? null} min={td} onPick={(d) => apply({ date: d })} />
<button
	class="opt"
	class:cur={!!value && isSomeday(value)}
	onclick={() => apply({ someday: true })}
>
	<span class="ic-wrap" style:color="var(--c-some)"><Icon n="box" /></span>Someday{@render key('O')}
</button>
{#if removable}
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
