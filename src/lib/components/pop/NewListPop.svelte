<script lang="ts">
	import { ui } from '../../ui.svelte';
	import Icon from '../Icon.svelte';
	let { close }: { close: () => void } = $props();
</script>

<button
	class="opt"
	onclick={() => {
		close();
		ui.newProject(null);
	}}
>
	<span class="pie-ic"><Icon n="log" /></span>
	<span><b>New Project</b><br /><span class="sub">A goal with an end, made of to-dos</span></span>
</button>
<button
	class="opt"
	onclick={() => {
		close();
		ui.newArea();
	}}
>
	<Icon n="area" />
	<span
		><b>New Area</b><br /><span class="sub">An ongoing part of life, like Work or Home</span></span
	>
</button>

<style>
	.sub {
		color: var(--muted);
		font-size: 12.5px;
		font-weight: 400;
	}
	.pie-ic {
		display: inline-flex;
		color: var(--accent);
	}
</style>
