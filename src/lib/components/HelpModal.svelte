<script lang="ts">
	import { dim, vanish } from '../motion';
	import { ui } from '../ui.svelte';
	const SHORTCUTS: [string, string][] = [
		['New to-do', 'N'],
		['New note', '⇧N'],
		['New heading in a project', 'H'],
		['Quick Find', '/  or  ⌘K'],
		['Open selected', 'Enter'],
		['Close / deselect', 'Esc'],
		['Select next / previous', '↓ ↑  or  J K'],
		['Select several', '⇧↑ ⇧↓  or  ⌘ / ⇧ click'],
		['Select all', '⌘A'],
		['Move selected, or focused list or heading', '⌥↑ ⌥↓'],
		['Complete', 'X'],
		['Cancel (on checkbox)', '⌥ click'],
		['Today', 'T'],
		['This Evening', 'E'],
		['Someday', 'O'],
		['When…', 'S'],
		['Deadline…', 'D'],
		['Move to list…', 'M'],
		['Edit tags', '#'],
		['In Progress on / off', 'P'],
		['Delete', '⌫'],
		['Undo last change', '⌘Z'],
		['Go to Inbox … Notes', '1 – 7'],
		['Bold / italic in notes', '⌘B / ⌘I'],
		['Save & close card', '⌘Enter'],
		['Hide / show sidebar', '⌘/'],
		['Show shortcuts', '?']
	];
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	class="modal-layer"
	transition:dim
	onmousedown={(e) => {
		if (e.target === e.currentTarget) ui.modal = null;
	}}
>
	<div class="modal" out:vanish role="dialog" aria-label="Keyboard shortcuts">
		<div class="help">
			<h3>Keyboard shortcuts</h3>
			<div class="help-grid">
				{#each SHORTCUTS as [a, k] (a)}<div class="help-row">
						<span>{a}</span><kbd>{k}</kbd>
					</div>{/each}
			</div>
			<p>
				Dates understand plain words: today, tonight, tmr, fri, next week, in 3 days, 2w, 24 dec,
				24.12, someday. Add a time to a to-do’s date to be reminded: fri 8pm, tomorrow 17:30.
			</p>
			<p>
				Notes understand Markdown: # heading, **bold**, *italic*, ~~strikethrough~~, ==highlight==,
				`code`, > quote, - list, - [ ] task and [link](https://…).
			</p>
			<p>
				Drag a to-do to reorder it, onto another day in Upcoming, into another project or area in
				Anytime, Someday and Notes, under another heading in a project, or onto a list in the
				sidebar. Select several to drag them together. Drag projects and areas in the sidebar to
				reorder them, and projects to move them between areas, or onto Today, Upcoming, Anytime or
				Someday to schedule them. Drag a heading to move it with its to-dos, also onto another
				project. Checklist items have a handle on the right for reordering. Drag the + button to add
				a to-do exactly where you drop it. Swipe a to-do right for When or left for Move, and swipe
				anywhere else with two fingers to hide or show the sidebar.
			</p>
		</div>
	</div>
</div>
