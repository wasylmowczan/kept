<script lang="ts">
	import { projStats } from '../model';
	import { data } from '../store.svelte';
	let { pid, size = 16 }: { pid: string; size?: number } = $props();

	const f = $derived.by(() => {
		const { done, total } = projStats(data, pid);
		return total ? done / total : 0;
	});
</script>

<svg class="pie" width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
	<circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" stroke-width="1.5" />
	<!-- A stroke as thick as the circle's radius fills it like a pie, and its length can be animated. -->
	<circle
		class="fill"
		cx="8"
		cy="8"
		r="3.1"
		fill="none"
		stroke="currentColor"
		stroke-width="6.2"
		pathLength="100"
		stroke-dasharray="100 100"
		stroke-dashoffset={100 - f * 100}
		opacity={f ? 1 : 0}
	/>
</svg>

<style>
	.pie {
		flex: none;
		color: var(--accent);
	}
	.fill {
		transform: rotate(-90deg);
		transform-origin: 8px 8px;
		transition:
			stroke-dashoffset 0.4s var(--spring, ease),
			opacity 0.2s;
	}
</style>
