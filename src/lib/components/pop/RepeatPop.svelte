<script lang="ts">
	import { untrack } from 'svelte';
	import { today } from '../../dates';
	import { scheduled, type T } from '../../model';
	import { patch } from '../../store.svelte';
	import type { Repeat, Todo } from '../../types';

	let { t, close }: { t: T; close: () => void } = $props();
	const initial: Repeat = untrack(() =>
		t.repeat ? { ...t.repeat } : { freq: 'weekly', interval: 1, mode: 'fixed' }
	);
	let freq = $state(initial.freq);
	let interval = $state(initial.interval);
	let mode = $state(initial.mode);
	const units = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' };

	function save() {
		const n = Math.max(1, Math.min(365, Math.round(Number(interval)) || 1));
		const f: Partial<Todo> = { repeat: { freq, interval: n, mode } };
		if (!scheduled(t)) {
			f.when = today();
			f.inbox = false;
		}
		patch('todos', t.id, f);
		close();
	}
</script>

<h4>Repeat</h4>
<div class="seg">
	{#each ['daily', 'weekly', 'monthly', 'yearly'] as const as f (f)}
		<button class:on={freq === f} onclick={() => (freq = f)}
			>{f[0].toUpperCase() + f.slice(1)}</button
		>
	{/each}
</div>
<label class="rep-every" for="rep-n">
	Every <input id="rep-n" type="number" min="1" max="365" bind:value={interval} />
	{units[freq]}{(Number(interval) || 1) === 1 ? '' : 's'}
</label>
<div class="seg">
	<button class:on={mode === 'fixed'} onclick={() => (mode = 'fixed')}>On schedule</button>
	<button class:on={mode === 'after'} onclick={() => (mode = 'after')}>After completion</button>
</div>
<p class="hint">
	{mode === 'after'
		? 'The next one is created when you complete this one, counted from that day.'
		: 'The next one is created on schedule when you complete this one.'}
</p>
<div class="pop-actions">
	{#if t.repeat}
		<button
			class="btn ghost"
			onclick={() => {
				patch('todos', t.id, { repeat: null });
				close();
			}}>Stop repeating</button
		>
	{:else}<span></span>{/if}
	<button class="btn primary" onclick={save}>Save</button>
</div>

<style>
	.hint {
		font-size: 12.5px;
		color: var(--muted);
		margin: 0 2px 8px;
	}
</style>
