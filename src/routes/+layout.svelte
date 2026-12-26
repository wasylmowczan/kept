<script lang="ts">
	import '../app.css';
	// Look and feel. Swap for '../theme-classic.css' to get the original style back.
	import '../theme-apple.css';
	import favicon from '#lib/assets/favicon.svg';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

{@render children()}
