<script lang="ts">
	import { PATHS, type IconName } from '../icons';
	let { n, cls = '' }: { n: IconName; cls?: string } = $props();
</script>

<svg class="ic {cls}" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[n]} /></svg>
