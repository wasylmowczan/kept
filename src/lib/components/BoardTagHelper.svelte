<script lang="ts">
	// Offers to turn "To Do" / "In Progress" tags (a common workaround before boards existed) into board columns.
	import { data, patch } from '../store.svelte';

	let { projectId }: { projectId: string } = $props();
	const DOING = /^(in[ -]?progress|doing|wip)$/i;
	const TODO = /^(to[ -]?do|todo|backlog)$/i;
	const KEY = 'kept-board-tags-dismissed';

	let dismissed = $state(readDismissed());
	function readDismissed(): string[] {
		try {
			return JSON.parse(localStorage.getItem(KEY) ?? '[]');
		} catch {
			return [];
		}
	}
	const tagged = $derived(
		Object.entries(data.todos).filter(
			([, t]) => t.projectId === projectId && t.tags.some((g) => DOING.test(g) || TODO.test(g))
		)
	);

	function convert() {
		for (const [id, t] of tagged) {
			const doing = t.tags.some((g) => DOING.test(g));
			patch('todos', id, {
				inProgress: doing || t.inProgress,
				tags: t.tags.filter((g) => !DOING.test(g) && !TODO.test(g))
			});
		}
	}
	function dismiss() {
		dismissed = [...dismissed, projectId];
		try {
			localStorage.setItem(KEY, JSON.stringify(dismissed));
		} catch {
			/* ignore */
		}
	}
</script>

{#if tagged.length && !dismissed.includes(projectId)}
	<div class="board-hint" role="status">
		<span
			>{tagged.length} to-do{tagged.length === 1 ? ' uses' : 's use'} “To Do” or “In Progress” tags. Move
			them into the matching columns and remove those tags?</span
		>
		<span class="board-hint-actions">
			<button class="btn primary" onclick={convert}>Move into columns</button>
			<button class="btn ghost" onclick={dismiss}>Keep tags</button>
		</span>
	</div>
{/if}
