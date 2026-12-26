<script lang="ts">
	import { tick } from 'svelte';
	import { clock } from '../../dates';
	import { hold, vanish } from '../../motion';
	import { offerNotifications } from '../../notifications.svelte';
	import { data, patch, setProjectWhen, setWhen } from '../../store.svelte';
	import { toast } from '../../toast.svelte';
	import { ui, type Pop } from '../../ui.svelte';
	import DeadlinePop from './DeadlinePop.svelte';
	import HeadingPop from './HeadingPop.svelte';
	import MovePop from './MovePop.svelte';
	import NewListPop from './NewListPop.svelte';
	import ProjAreaPop from './ProjAreaPop.svelte';
	import RepeatPop from './RepeatPop.svelte';
	import WhenPop from './WhenPop.svelte';

	/** Kept while it animates out, when `ui.pop` is already null. */
	let last: Pop = ui.pop!;
	const pop = $derived(ui.pop ? (last = ui.pop) : last);
	const close = () => (ui.pop = null);
	const todoId = $derived('id' in pop && pop.id ? pop.id : null);
	/** Everything it applies to. */
	const ids = $derived('ids' in pop && pop.ids ? pop.ids : todoId ? [todoId] : []);
	const t = $derived(todoId && data.todos[todoId] ? { ...data.todos[todoId], id: todoId } : null);
	const projectId = $derived('project' in pop && pop.project ? pop.project : null);

	const headingId = $derived('heading' in pop ? pop.heading : null);

	function afterReminder(date: string, time: string) {
		if (date === ui.td && time <= clock()) toast(`It is already past ${time} today`);
		else offerNotifications();
	}

	let el: HTMLDivElement | undefined = $state();
	let pos = $state<{ left: number; top: number } | 'sheet' | null>(null);
	/** Grows out of the control that opened it. */
	let origin = $state('top left');

	$effect(() => {
		void pop.type;
		void todoId;
		void projectId;
		void headingId;
		pos = null;
		void tick().then(() => {
			if (!el) return;
			const r = pop.rect;
			if (innerWidth < 600) return (pos = 'sheet');
			const w = el.offsetWidth;
			const h = el.offsetHeight;
			const left = Math.min(Math.max(8, r.left), innerWidth - w - 8);
			let top = Math.max(8, r.bottom + 6);
			if (top + h > innerHeight - 8) top = Math.max(8, r.top - h - 6);
			origin = `${Math.max(0, Math.min(w, r.left + Math.min(r.width, 40) / 2 - left))}px ${top < r.top ? 'bottom' : 'top'}`;
			pos = { left, top };
		});
	});

	/** Moves up when it grows, so that its buttons stay on screen. */
	$effect(() => {
		if (!el) return;
		const box = el;
		const grown = new ResizeObserver(() => {
			if (!pos || pos === 'sheet') return;
			const top = Math.max(8, Math.min(pos.top, innerHeight - box.offsetHeight - 8));
			if (top !== pos.top) pos = { ...pos, top };
		});
		grown.observe(box);
		return () => grown.disconnect();
	});
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	class="pop-layer"
	out:hold={{ duration: 240 }}
	onmousedown={(e) => {
		if (e.target === e.currentTarget) close();
	}}
	ontouchstart={(e) => {
		if (e.target === e.currentTarget) close();
	}}
>
	<div
		bind:this={el}
		class="pop"
		out:vanish
		class:sheet={pos === 'sheet'}
		style:left={pos && pos !== 'sheet' ? pos.left + 'px' : pos ? undefined : '0px'}
		style:top={pos && pos !== 'sheet' ? pos.top + 'px' : pos ? undefined : '0px'}
		style:transform-origin={pos === 'sheet' ? undefined : origin}
		style:opacity={pos ? 1 : 0}
		role="dialog"
	>
		{#if pop.type === 'when' && t}
			{@const all = ids.flatMap((id) => data.todos[id] ?? [])}
			<WhenPop
				value={all.every((x) => x.when === t.when && x.evening === t.evening)
					? { ...t, reminder: all.every((x) => x.reminder === t.reminder) ? t.reminder : null }
					: null}
				removable={all.some((x) => x.when)}
				todos
				onSet={(p) => {
					ids.forEach((id) => setWhen(id, p));
					if (p && 'date' in p && p.reminder) afterReminder(p.date, p.reminder);
				}}
				{close}
			/>
		{:else if pop.type === 'when' && projectId && data.projects[projectId]}
			<WhenPop
				value={data.projects[projectId]}
				removable={!!data.projects[projectId].when}
				onSet={(p) => setProjectWhen(projectId, p)}
				{close}
			/>
		{:else if pop.type === 'deadline' && t}
			<DeadlinePop
				value={ids.every((id) => data.todos[id]?.deadline === t.deadline) ? t.deadline : null}
				removable={ids.some((id) => data.todos[id]?.deadline)}
				onSet={(d) => ids.forEach((id) => data.todos[id] && patch('todos', id, { deadline: d }))}
				{close}
			/>
		{:else if pop.type === 'deadline' && projectId && data.projects[projectId]}
			<DeadlinePop
				value={data.projects[projectId].deadline}
				onSet={(d) => patch('projects', projectId, { deadline: d })}
				{close}
			/>
		{:else if pop.type === 'repeat' && t}
			<RepeatPop {t} {close} />
		{:else if pop.type === 'move' && t}
			<MovePop {t} {ids} {close} />
		{:else if pop.type === 'projArea' && projectId && data.projects[projectId]}
			<ProjAreaPop pid={projectId} {close} />
		{:else if headingId}
			<HeadingPop hid={headingId} {close} />
		{:else if pop.type === 'newlist'}
			<NewListPop {close} />
		{/if}
	</div>
</div>
