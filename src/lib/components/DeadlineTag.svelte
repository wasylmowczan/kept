<script lang="ts">
	import { diffDays, fmtShort, today } from '../dates';
	import Icon from './Icon.svelte';
	let { d }: { d: string } = $props();
	const n = $derived(diffDays(today(), d));
	const txt = $derived(
		n < 0
			? `${-n}d overdue`
			: n === 0
				? 'Due today'
				: n <= 7
					? `${n} day${n === 1 ? '' : 's'} left`
					: fmtShort(d)
	);
</script>

<span class="dl" class:over={n <= 0}><Icon n="flag" cls="sm" />{txt}</span>
