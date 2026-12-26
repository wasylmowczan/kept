<script lang="ts">
	import { isArchived } from '../../model';
	import { archiveHeading, data, deleteHeading, patch } from '../../store.svelte';
	import { toast } from '../../toast.svelte';
	import { ui } from '../../ui.svelte';
	import Icon from '../Icon.svelte';

	let { hid, close }: { hid: string; close: () => void } = $props();
	const archived = $derived(isArchived(data, hid));
	const name = () => data.headings[hid]?.title || 'New Heading';
	const items = (n: number) => `${n} to-do${n === 1 ? '' : 's'}`;

	function archive() {
		const title = name();
		close();
		const { count, undo } = archiveHeading(hid);
		toast(`Archived “${title}”` + (count ? ` and completed ${items(count)}` : ''), {
			label: 'Undo',
			fn: undo
		});
	}
	function del() {
		const title = name();
		close();
		const { count, undo } = deleteHeading(hid);
		toast(`Deleted “${title}”` + (count ? `. Its ${items(count)} stayed in the project.` : ''), {
			label: 'Undo',
			fn: undo
		});
	}
</script>

{#if archived}
	<button
		class="opt"
		onclick={() => {
			close();
			patch('headings', hid, { archivedAt: null });
		}}><Icon n="undo" />Bring back</button
	>
{:else}
	<button
		class="opt"
		onclick={() => {
			close();
			ui.editHeading = hid;
		}}><Icon n="list" />Rename</button
	>
	<button class="opt" onclick={archive}
		><Icon n="check" /><span
			>Archive<br /><span class="sub">Completes its to-dos and puts it away</span></span
		></button
	>
{/if}
<button class="opt" onclick={del}
	><Icon n="trash" /><span>Delete<br /><span class="sub">Keeps its to-dos</span></span></button
>

<style>
	.sub {
		color: var(--muted);
		font-size: 12.5px;
		font-weight: 400;
	}
</style>
