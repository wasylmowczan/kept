<script lang="ts">
	import { untrack } from 'svelte';
	import { addDays, clock, isDate, type Parsed } from '../../dates';
	import { isSomeday, type WhenChoice } from '../../model';
	import type { Todo } from '../../types';
	import { ui } from '../../ui.svelte';
	import Icon from '../Icon.svelte';
	import Calendar from './Calendar.svelte';
	import NLInput from './NLInput.svelte';

	let {
		value,
		removable,
		todos = false,
		onSet,
		close
	}: {
		/** The current choice, or null if it differs between the items. */
		value: (Pick<Todo, 'when' | 'evening'> & { reminder?: string | null }) | null;
		/** Offers to clear it. */
		removable: boolean;
		/** For to-dos: offers a reminder, and shows the shortcuts. */
		todos?: boolean;
		onSet: (p: WhenChoice) => void;
		close: () => void;
	} = $props();
	const td = $derived(ui.td);
	const current = $derived(value?.reminder ?? '');
	/** The time as it is being typed. Empty until it is complete. */
	let time = $state(untrack(() => current));

	const apply = (p: WhenChoice) => {
		// A time that was typed but not set yet belongs to the date that is picked next.
		if (p && 'date' in p && !p.reminder && time && time !== current) p = { ...p, reminder: time };
		onSet(p);
		close();
	};
	const fromParsed = (p: Parsed) =>
		apply(
			p.someday
				? { someday: true }
				: { date: p.date, evening: p.evening, ...(p.reminder ? { reminder: p.reminder } : {}) }
		);
	/** Keeps the date, unless it has none or it is over: then it is the next time the clock says so. */
	function remind(reminder: string | null) {
		if (value && isDate(value.when) && (value.when >= td || !reminder))
			apply({ date: value.when, evening: value.evening, reminder });
		else if (reminder)
			apply({ date: reminder > clock() ? td : addDays(td, 1), evening: false, reminder });
	}
</script>

{#snippet key(k: string)}
	{#if todos}<span class="kbd-r"><kbd>{k}</kbd></span>{/if}
{/snippet}

<NLInput
	id="when-in"
	placeholder="When"
	allowSomeday
	allowEvening
	allowTime={todos}
	onApply={fromParsed}
/>
<button
	class="opt"
	class:cur={value?.when === td && !value.evening}
	onclick={() => apply({ date: td })}
>
	<span class="star ic-wrap"><Icon n="star" /></span>Today{@render key('T')}
</button>
<button
	class="opt"
	class:cur={value?.when === td && value.evening}
	onclick={() => apply({ date: td, evening: true })}
>
	<span class="moon ic-wrap"><Icon n="moon" /></span>This Evening{@render key('E')}
</button>
<Calendar value={value?.when ?? null} min={td} onPick={(d) => apply({ date: d })} />
<button
	class="opt"
	class:cur={!!value && isSomeday(value)}
	onclick={() => apply({ someday: true })}
>
	<span class="ic-wrap" style:color="var(--c-some)"><Icon n="box" /></span>Someday{@render key('O')}
</button>
{#if todos && value}
	<div class="remind">
		<Icon n="bell" />
		<label for="remind-in">Reminder</label>
		<input
			id="remind-in"
			class="pop-input"
			type="time"
			bind:value={time}
			onkeydown={(e) => {
				if (e.key !== 'Enter' || !time) return;
				e.preventDefault();
				remind(time);
			}}
		/>
		{#if time && time !== current}
			<button class="btn" onclick={() => remind(time)}>Set</button>
		{:else if current}
			<button class="icon-btn" aria-label="Remove reminder" onclick={() => remind(null)}
				><Icon n="x" cls="sm" /></button
			>
		{/if}
	</div>
{/if}
{#if removable}
	<div class="pop-sep"></div>
	<button class="opt" onclick={() => apply(null)}><Icon n="x" />Clear</button>
{/if}

<style>
	.ic-wrap {
		display: inline-flex;
	}
	.remind {
		display: flex;
		align-items: center;
		gap: 9px;
		padding: 4px 8px;
		min-height: 38px;
	}
	.remind label {
		flex: 1;
	}
	.remind input {
		width: auto;
		padding-block: 4px;
	}
	.kbd-r {
		margin-left: auto;
	}
</style>
