<script lang="ts">
	import { untrack } from 'svelte';
	import { fmtShort, isDate, MOL, WDL } from '../../dates';
	import type { T } from '../../model';
	import {
		dayOf,
		isPaused,
		nextOccurrence,
		pause,
		repeatOf,
		resume,
		setRule,
		upcomingDays
	} from '../../repeat';
	import { patch } from '../../store.svelte';
	import type { Repeat, RepeatDay } from '../../types';
	import { ui } from '../../ui.svelte';
	import Icon from '../Icon.svelte';

	let { t, close }: { t: T; close: () => void } = $props();
	const initial: Repeat = untrack(() =>
		t.repeat ? repeatOf(t) : { freq: 'weekly', interval: 1, mode: 'fixed' }
	);
	/** The day a new choice starts out with. */
	const start = untrack(() => initial.day ?? (isDate(t.when) ? t.when : ui.td));
	let freq = $state(initial.freq);
	let interval = $state(initial.interval);
	let mode = $state(initial.mode);
	/** Kept for each frequency, so that switching back and forth loses nothing. */
	const on = $state({
		daily: [] as RepeatDay[],
		weekly: dayOf(start, 'weekly'),
		monthly: dayOf(start, 'monthly'),
		yearly: dayOf(start, 'yearly'),
		...(initial.on?.length ? { [initial.freq]: initial.on } : {})
	});
	let due = $state(initial.early !== undefined);
	let early = $state(initial.early ?? 0);
	const units = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' };
	const NTH = [
		[1, 'First'],
		[2, 'Second'],
		[3, 'Third'],
		[4, 'Fourth'],
		[-1, 'Last']
	] as const;
	/** Weekdays, Monday first. */
	const WEEK = [1, 2, 3, 4, 5, 6, 0];

	const whole = (v: unknown, min: number) =>
		Math.max(min, Math.min(365, Math.round(Number(v)) || min));
	const rule: Repeat = $derived({
		freq,
		interval: whole(interval, 1),
		mode,
		...(mode === 'fixed' && freq !== 'daily' ? { on: $state.snapshot(on[freq]) } : {}),
		...(due ? { early: whole(early, 0) } : {})
	});
	const next = $derived.by(() => {
		const f = setRule(t, rule, ui.td);
		const first = f.repeat!.day!;
		if (mode === 'after') return [first, nextOccurrence({ ...t, ...f }, ui.td)].slice(1);
		return upcomingDays(first, rule, 3);
	});

	function toggle(weekday: number) {
		const rest = on.weekly.filter((o) => o.weekday !== weekday);
		if (rest.length === on.weekly.length) on.weekly.push({ weekday });
		else if (rest.length) on.weekly = rest;
	}
	/** The kind of day: a number, or which of the weekdays in the month. */
	function setKind(o: RepeatDay, nth: number): RepeatDay {
		const month = o.month ? { month: o.month } : {};
		if (!nth) return { ...month, day: Math.max(1, o.day ?? 1) };
		// "Last" goes with "day" too.
		return nth !== -1 && o.day !== undefined
			? { ...month, nth, weekday: 1 }
			: o.day !== undefined
				? { ...month, day: -1 }
				: { ...month, nth, weekday: o.weekday };
	}
	const kindOf = (o: RepeatDay) => (o.day === -1 ? -1 : (o.nth ?? 0));
	function setDay(o: RepeatDay, v: number): RepeatDay {
		const month = o.month ? { month: o.month } : {};
		const kind = kindOf(o);
		if (!kind || v === -1) return { ...month, day: v };
		return { ...month, nth: kind, weekday: v };
	}
	function addDay(f: 'monthly' | 'yearly') {
		const last = on[f].at(-1)!;
		on[f].push(
			f === 'monthly'
				? { day: ((last.day ?? 0) > 0 ? last.day! % 31 : 0) + 1 }
				: { month: (last.month! % 12) + 1, day: 1 }
		);
	}

	function apply(f: Partial<T>) {
		patch('todos', t.id, f);
		close();
	}
</script>

<h4>Repeat</h4>
<div class="seg">
	{#each ['daily', 'weekly', 'monthly', 'yearly'] as const as f (f)}
		<button class:on={freq === f} aria-pressed={freq === f} onclick={() => (freq = f)}
			>{f[0].toUpperCase() + f.slice(1)}</button
		>
	{/each}
</div>
<label class="rep-every" for="rep-n">
	Every <input id="rep-n" type="number" min="1" max="365" bind:value={interval} />
	{units[freq]}{(Number(interval) || 1) === 1 ? '' : 's'}
</label>
<div class="seg">
	<button
		class:on={mode === 'fixed'}
		aria-pressed={mode === 'fixed'}
		onclick={() => (mode = 'fixed')}>On schedule</button
	>
	<button
		class:on={mode === 'after'}
		aria-pressed={mode === 'after'}
		onclick={() => (mode = 'after')}>After completion</button
	>
</div>
{#if mode === 'fixed' && freq === 'weekly'}
	<div class="week" role="group" aria-label="Days of the week">
		{#each WEEK as w (w)}
			{@const picked = on.weekly.some((o) => o.weekday === w)}
			<button class:on={picked} aria-pressed={picked} aria-label={WDL[w]} onclick={() => toggle(w)}
				>{WDL[w][0]}</button
			>
		{/each}
	</div>
{:else if mode === 'fixed' && (freq === 'monthly' || freq === 'yearly')}
	{@const f = freq}
	{#each on[f] as o, i (i)}
		{@const kind = kindOf(o)}
		<div class="day">
			{#if f === 'yearly'}
				<select
					class="pop-input"
					aria-label="Month"
					value={o.month}
					onchange={(e) => (on[f][i] = { ...o, month: Number(e.currentTarget.value) })}
				>
					{#each MOL as m, j (m)}<option value={j + 1}>{m.slice(0, 3)}</option>{/each}
				</select>
			{/if}
			<select
				class="pop-input"
				aria-label="Which"
				value={kind}
				onchange={(e) => (on[f][i] = setKind(o, Number(e.currentTarget.value)))}
			>
				<option value={0}>Day</option>
				{#each NTH as [n, word] (n)}<option value={n}>{word}</option>{/each}
			</select>
			<select
				class="pop-input"
				aria-label="Day"
				value={o.day ?? o.weekday}
				onchange={(e) => (on[f][i] = setDay(o, Number(e.currentTarget.value)))}
			>
				{#if kind}
					{#if kind === -1}<option value={-1}>day</option>{/if}
					{#each WEEK as w (w)}<option value={w}>{WDL[w]}</option>{/each}
				{:else}
					{#each { length: 31 } as _, d (d)}<option value={d + 1}>{d + 1}</option>{/each}
				{/if}
			</select>
			{#if on[f].length > 1}
				<button class="icon-btn" aria-label="Remove day" onclick={() => on[f].splice(i, 1)}
					><Icon n="x" cls="sm" /></button
				>
			{/if}
		</div>
	{/each}
	{#if on[f].length < 31}
		<button class="opt" onclick={() => addDay(f)}><Icon n="plus" cls="sm" />Add another day</button>
	{/if}
{/if}
<label class="due"><input type="checkbox" bind:checked={due} />Deadline on the day it repeats</label
>
{#if due}
	<label class="rep-every" for="rep-early">
		Show it <input id="rep-early" type="number" min="0" max="365" bind:value={early} />
		day{Number(early) === 1 ? '' : 's'} before
	</label>
{/if}
<p class="hint">
	{#if mode === 'after'}
		Counted from the day you complete it. If that is today, the next one is {fmtShort(next[0])}.
	{:else}
		{next.map((d) => fmtShort(d)).join(', ')}…
	{/if}
</p>
{#if t.repeat}
	<div class="pop-sep"></div>
	{#if isPaused(t)}
		<button class="opt" onclick={() => apply(resume(t, ui.td))}><Icon n="repeat" />Resume</button>
	{:else}
		<button
			class="opt"
			title="Keeps it out of Today and Upcoming until you resume it"
			onclick={() => apply(pause(t))}><Icon n="pause" />Pause</button
		>
	{/if}
{/if}
<div class="pop-actions">
	{#if t.repeat}
		<button class="btn ghost" onclick={() => apply({ repeat: null })}>Stop repeating</button>
	{:else}<span></span>{/if}
	<button class="btn primary" onclick={() => apply(setRule(t, rule, ui.td))}>Save</button>
</div>

<style>
	.hint {
		font-size: 12.5px;
		color: var(--muted);
		margin: 0 2px 8px;
	}
	.week {
		display: flex;
		justify-content: space-between;
		margin: 0 0 10px;
	}
	.week button {
		width: 32px;
		height: 32px;
		border-radius: 50%;
		background: var(--hover);
		font-size: 13px;
		font-weight: 500;
	}
	.week button.on {
		background: var(--accent);
		color: var(--accent-ink);
	}
	.day {
		display: flex;
		gap: 4px;
		margin-bottom: 6px;
	}
	.day select {
		flex: 1;
		min-width: 0;
		padding-inline: 6px;
	}
	.due {
		display: flex;
		align-items: center;
		gap: 8px;
		margin: 8px 2px 10px;
		font-size: 14px;
	}
</style>
