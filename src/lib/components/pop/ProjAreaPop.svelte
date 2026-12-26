<script lang="ts">
	import { byOrder, list } from '../../model';
	import { data, patch } from '../../store.svelte';
	import Icon from '../Icon.svelte';

	let { pid, close }: { pid: string; close: () => void } = $props();
	const areas = $derived(list(data, 'areas').sort(byOrder));
	const cur = $derived(data.projects[pid]?.areaId ?? null);
	const pick = (a: string | null) => {
		patch('projects', pid, { areaId: a });
		close();
	};
</script>

<h4>Area</h4>
<button class="opt" class:cur={!cur} onclick={() => pick(null)}><Icon n="x" />No area</button>
{#each areas as a (a.id)}
	<button class="opt" class:cur={cur === a.id} onclick={() => pick(a.id)}
		><Icon n="area" />{a.title || 'New Area'}</button
	>
{/each}
{#if !areas.length}<div class="nl-prev">Create an area from “New List” in the sidebar.</div>{/if}
