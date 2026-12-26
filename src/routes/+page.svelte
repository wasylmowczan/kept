<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { today } from '#lib/dates.ts';
	import { allTags, byOrder, headingsIn, isArchived, list, projectsIn } from '#lib/model.ts';
	import { startAdd } from '#lib/drag.ts';
	import { capture, play } from '#lib/motion.ts';
	import { checkNotifications } from '#lib/notifications.svelte.ts';
	import { listenForSwipes } from '#lib/swipe.ts';
	import { data, pinned, startSync, status, syncNow } from '#lib/store.svelte.ts';
	import { reportTimeZone } from '#lib/time-zone.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import AccountModal from '#lib/components/AccountModal.svelte';
	import Board from '#lib/components/Board.svelte';
	import FindModal from '#lib/components/FindModal.svelte';
	import HelpModal from '#lib/components/HelpModal.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import PopLayer from '#lib/components/pop/PopLayer.svelte';
	import SectionView from '#lib/components/Section.svelte';
	import Sidebar from '#lib/components/Sidebar.svelte';
	import Toasts from '#lib/components/Toasts.svelte';
	import Trash from '#lib/components/Trash.svelte';
	import ViewHeader from '#lib/components/ViewHeader.svelte';

	onMount(() => {
		startSync();
		void reportTimeZone();
		void checkNotifications();
		const stopReminders = listenForReminders();
		const tickDay = setInterval(() => {
			const td = today();
			if (td !== ui.td) ui.td = td;
		}, 60_000);
		const stopSwipes = listenForSwipes();
		return () => {
			clearInterval(tickDay);
			stopSwipes();
			stopReminders();
		};
	});

	/** The to-do of a reminder that was clicked, until it is here to be opened. */
	let wanted = $state<string | null>(null);
	function listenForReminders() {
		const url = new URL(location.href);
		wanted = url.searchParams.get('todo');
		if (wanted) history.replaceState(history.state, '', '/');
		const f = (e: MessageEvent) => {
			if (typeof e.data?.openTodo !== 'string') return;
			wanted = e.data.openTodo;
			void syncNow();
		};
		navigator.serviceWorker?.addEventListener('message', f);
		return () => navigator.serviceWorker?.removeEventListener('message', f);
	}
	$effect(() => {
		const id = wanted;
		if (!id || !status.loaded || !data.todos[id]) return;
		untrack(() => {
			wanted = null;
			ui.modal = null;
			void ui.reveal(id);
		});
	});

	// Keep the open/selected to-do in place until the view changes.
	$effect(() => {
		if (ui.openId && !pinned.has(ui.openId)) void ui.pin(ui.openId);
	});

	// Click outside the open card closes it.
	$effect(() => {
		if (!ui.openId) return;
		const f = (e: MouseEvent) => {
			if ((e.target as HTMLElement).closest('.card, .pop-layer, .modal-layer, .toast, .fab'))
				return;
			ui.closeCard();
		};
		document.addEventListener('mousedown', f);
		return () => document.removeEventListener('mousedown', f);
	});

	const v = $derived(ui.view);
	const built = $derived(ui.built);
	const tags = $derived(allTags(data));
	const viewTags = $derived(
		[...new Set(built.sections.flatMap((s) => s.items.flatMap((t) => t.tags)))].sort((a, b) =>
			a.localeCompare(b)
		)
	);
	const anyItems = $derived(
		built.sections.some((s) => s.items.length || s.projectsList?.length || s.loggedProjects?.length)
	);
	const loggedCount = $derived(
		v.type === 'project'
			? Object.values(data.todos).filter((t) => t.projectId === v.id && t.status !== 'open')
					.length + headingsIn(data, v.id).filter((h) => isArchived(data, h.id)).length
			: 0
	);
	const viewKey = $derived(v.type + ('id' in v ? v.id : 'tag' in v ? v.tag : ''));

	// Whenever items appear, move, open or go, animate from the old layout to the new one.
	const layoutKey = $derived(
		JSON.stringify([
			viewKey,
			status.loaded,
			ui.openId,
			ui.tagFilter,
			built.sections.map((s) => [
				s.key,
				s.items.map((t) => t.id),
				s.projectsList?.map((p) => p.id)
			]),
			// The sidebar's projects and areas.
			[null, ...list(data, 'areas').sort(byOrder)].map((a) => [
				a?.id,
				projectsIn(data, a?.id ?? null).map((p) => p.id)
			])
		])
	);
	$effect.pre(() => {
		void layoutKey;
		untrack(() => capture({ view: viewKey }));
	});
	$effect(() => {
		void layoutKey;
		untrack(() => play());
	});
</script>

<svelte:window onkeydown={ui.onKey} />

<datalist id="all-tags">
	{#each tags as g (g)}<option value={g}></option>{/each}
</datalist>

<div class="app" class:nav-open={ui.navOpen} class:slim={ui.slim}>
	<Sidebar />
	<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
	<div class="scrim" onclick={() => (ui.navOpen = false)}></div>
	<main class="main">
		<div class="topbar">
			<button
				class="icon-btn menu-btn"
				title="Show lists (⌘/)"
				aria-label="Show lists"
				onclick={() => ui.showSidebar(true)}><Icon n="menu" /></button
			>
			<span class="sp"></span>
			{#if status.signedOut}
				<a class="pill warn" href="/login">Signed out. Sign in again</a>
			{/if}
			<button
				class="icon-btn"
				title="Quick Find (/)"
				aria-label="Quick Find"
				onclick={() => (ui.modal = 'find')}><Icon n="search" /></button
			>
			<button
				class="icon-btn"
				title="Keyboard shortcuts (?)"
				aria-label="Keyboard shortcuts"
				onclick={() => (ui.modal = 'help')}><Icon n="keys" /></button
			>
			<button
				class="icon-btn"
				title="Account"
				aria-label="Account"
				onclick={() => (ui.modal = 'account')}><Icon n="user" /></button
			>
		</div>
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			class="scroll"
			onmousedown={(e) => {
				if (!(e.target as HTMLElement).closest('.row, .card, button, input, textarea'))
					ui.sel = null;
			}}
		>
			<div class="content" class:wide={built.board}>
				{#if !status.loaded}
					<div class="empty"><b>Loading your lists…</b>Connecting to your saved to-dos.</div>
				{:else}
					{#key viewKey}<ViewHeader view={v} />{/key}
					{#if viewTags.length && v.type !== 'tag'}
						<div class="tagbar">
							{#if ui.tagFilter}<button class="tagchip" onclick={() => (ui.tagFilter = null)}
									>All</button
								>{/if}
							{#each viewTags as g (g)}
								<button
									class="tagchip"
									class:on={ui.tagFilter === g}
									onclick={() => (ui.tagFilter = ui.tagFilter === g ? null : g)}>{g}</button
								>
							{/each}
						</div>
					{/if}
					{#if built.board}
						{#each built.sections.filter((s) => !s.board) as s (s.key)}<SectionView {s} />{/each}
						<Board sections={built.sections.filter((s) => s.board)} />
					{:else}
						{#each built.sections as s (s.key)}<SectionView {s} />{/each}
					{/if}
					{#if v.type === 'trash'}<Trash />{/if}
					{#if !anyItems && built.empty}
						<div class="empty"><b>{built.empty[0]}</b>{built.empty[1]}</div>
					{:else if !anyItems && !built.board && !built.sections.some((s) => s.heading) && (v.type === 'project' || v.type === 'area')}
						<div class="empty">
							<b>No to-dos yet</b>Press N or the + button to add the first one.
						</div>
					{/if}
					{#if v.type === 'project' && !built.board && (loggedCount > 0 || ui.showLogged)}
						<button
							class="logged-toggle"
							data-flip="logged"
							onclick={() => (ui.showLogged = !ui.showLogged)}
						>
							{ui.showLogged
								? 'Hide logged items'
								: `Show ${loggedCount} logged item${loggedCount === 1 ? '' : 's'}`}
						</button>
					{/if}
				{/if}
			</div>
		</div>
	</main>
	{#if built.defaults && status.loaded}
		{@const noteView = v.type === 'notes'}
		<button
			class="fab"
			aria-label={noteView ? 'New note' : 'New to-do'}
			title={noteView ? 'New note (N)' : 'New to-do (N)'}
			onpointerdown={startAdd}
			onclick={() => ui.newTodo()}><Icon n="plus" /></button
		>
	{/if}
	{#if ui.pop}<PopLayer />{/if}
	{#if ui.modal === 'find'}<FindModal />{/if}
	{#if ui.modal === 'help'}<HelpModal />{/if}
	{#if ui.modal === 'account'}<AccountModal />{/if}
	<Toasts />
</div>
