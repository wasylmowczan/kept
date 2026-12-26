<script lang="ts">
	import { flip } from 'svelte/animate';
	import { reducedMotion, vanish } from '../motion';
	import { dismiss, toasts } from '../toast.svelte';
</script>

<div class="toasts" role="status" aria-live="polite">
	{#each toasts as t (t.id)}
		<div class="toast" out:vanish animate:flip={{ duration: () => (reducedMotion() ? 0 : 220) }}>
			<span>{t.msg}</span>
			{#if t.action}
				<button
					onclick={() => {
						t.action!.fn();
						dismiss(t.id);
					}}>{t.action.label}</button
				>
			{/if}
		</div>
	{/each}
</div>
