<script lang="ts">
	import type { Status } from '../types';
	import Icon from './Icon.svelte';
	let { status, onToggle }: { status: Status; onToggle: (e: MouseEvent) => void } = $props();
</script>

<button
	class="check"
	class:done={status === 'done'}
	class:canceled={status === 'canceled'}
	aria-label={status === 'open' ? 'Complete' : 'Mark as open'}
	onmousedown={(e) => e.stopPropagation()}
	onclick={(e) => {
		e.stopPropagation();
		onToggle(e);
	}}
>
	<Icon n={status === 'canceled' ? 'x' : 'check'} />
</button>
