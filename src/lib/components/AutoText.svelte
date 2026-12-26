<script lang="ts">
	import type { HTMLTextareaAttributes } from 'svelte/elements';
	let { value, ...rest }: HTMLTextareaAttributes & { value: string } = $props();
	let el: HTMLTextAreaElement | undefined = $state();
	$effect(() => {
		void value;
		if (!el) return;
		el.style.height = 'auto';
		el.style.height = el.scrollHeight + 'px';
	});
</script>

<textarea bind:this={el} rows="1" {value} {...rest}></textarea>
