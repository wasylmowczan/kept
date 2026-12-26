<script lang="ts">
	import { isDate } from '../../dates';
	import Icon from '../Icon.svelte';
	import Calendar from './Calendar.svelte';
	import NLInput from './NLInput.svelte';

	let {
		value,
		removable = isDate(value),
		onSet,
		close
	}: {
		value: string | null;
		/** Offers to remove it. */
		removable?: boolean;
		onSet: (d: string | null) => void;
		close: () => void;
	} = $props();
	const apply = (d: string | null) => {
		onSet(d);
		close();
	};
</script>

<h4>Deadline</h4>
<NLInput id="dl-in" placeholder="Deadline" onApply={(p) => apply(p.date ?? null)} />
<Calendar {value} onPick={apply} />
{#if removable}
	<div class="pop-sep"></div>
	<button class="opt" onclick={() => apply(null)}><Icon n="x" />Remove deadline</button>
{/if}
