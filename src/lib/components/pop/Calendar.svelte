<script lang="ts">
	import { untrack } from 'svelte';
	import { ds, isDate, MOL, pd, today } from '../../dates';
	import Icon from '../Icon.svelte';

	let { value, min, onPick }: { value: string | null; min?: string; onPick: (d: string) => void } =
		$props();
	const td = today();
	const init = untrack(() => (isDate(value) ? pd(value) : pd(td)));
	let y = $state(init.getFullYear());
	let m = $state(init.getMonth());

	const cells = $derived.by(() => {
		const off = (new Date(y, m, 1).getDay() + 6) % 7;
		const n = new Date(y, m + 1, 0).getDate();
		const out: (string | null)[] = Array(off).fill(null);
		for (let d = 1; d <= n; d++) out.push(ds(new Date(y, m, d)));
		return out;
	});
	function shift(k: number) {
		const d = new Date(y, m + k, 1);
		y = d.getFullYear();
		m = d.getMonth();
	}
</script>

<div class="cal">
	<div class="cal-h">
		<button class="icon-btn" aria-label="Previous month" onclick={() => shift(-1)}
			><Icon n="chevL" /></button
		>
		<span>{MOL[m]} {y}</span>
		<button class="icon-btn" aria-label="Next month" onclick={() => shift(1)}
			><Icon n="chevR" /></button
		>
	</div>
	<div class="cal-g">
		{#each ['M', 'T', 'W', 'T', 'F', 'S', 'S'] as w, i (i)}<span class="wd">{w}</span>{/each}
		{#each cells as c, i (c ?? 'b' + i)}
			{#if c}
				<button
					class="cal-d"
					class:td={c === td}
					class:sel={c === value}
					class:past={c < td}
					disabled={!!min && c < min}
					onclick={() => onPick(c)}>{pd(c).getDate()}</button
				>
			{:else}<span></span>{/if}
		{/each}
	</div>
</div>
