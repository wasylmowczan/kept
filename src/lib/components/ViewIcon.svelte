<script lang="ts">
	import { VIEWS, type BuiltinView } from '../model';
	import Icon from './Icon.svelte';
	let { v, cls = '' }: { v: BuiltinView; cls?: string } = $props();
</script>

<span class:star={v === 'today'} style:color={VIEWS[v].color} style:display="inline-flex">
	<Icon n={VIEWS[v].icon as 'inbox'} {cls} />
</span>
