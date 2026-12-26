<script lang="ts">
	import { focusOnMount } from '../../focus';
	import { nlLabel, parseNL, type Parsed } from '../../dates';
	let {
		id,
		placeholder,
		allowSomeday = false,
		allowEvening = false,
		allowTime = false,
		onApply
	}: {
		id: string;
		placeholder: string;
		allowSomeday?: boolean;
		allowEvening?: boolean;
		/** Lets a time set a reminder. */
		allowTime?: boolean;
		onApply: (p: Parsed) => void;
	} = $props();

	let v = $state('');
	const p = $derived(parseNL(v));
	const ok = $derived(
		!!p &&
			(!p.someday || allowSomeday) &&
			(!p.evening || allowEvening) &&
			(!p.reminder || allowTime)
	);
	const autofocus = !matchMedia('(pointer: coarse)').matches;
</script>

<div>
	<input
		{id}
		class="pop-input"
		{@attach focusOnMount(autofocus)}
		{placeholder}
		bind:value={v}
		onkeydown={(e) => {
			if (e.key === 'Enter' && ok && p) {
				e.preventDefault();
				onApply(p);
			}
		}}
	/>
	<div class="nl-prev" class:ok>
		{ok
			? '→ ' + nlLabel(p)
			: v
				? 'Not a date I know yet'
				: allowTime
					? 'Try “fri 8pm”, “in 3 days”, “24 dec”'
					: 'Try “fri”, “in 3 days”, “24 dec”'}
	</div>
</div>
