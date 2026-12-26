<script lang="ts" module>
	/** Whether a finger or mouse button is down. */
	let pressed = false;
</script>

<script lang="ts">
	// Notes with their Markdown styled and links that work. Clicking anywhere else, or tabbing to
	// them, turns them into a plain text field with the cursor in the same place.
	import { flushSync } from 'svelte';
	import { continueList, markdown, toggleStyle, type Edit } from '../markdown';

	let {
		id,
		value,
		cls = '',
		placeholder,
		onchange
	}: {
		id: string;
		value: string;
		cls?: string;
		placeholder: string;
		onchange: (value: string) => void;
	} = $props();

	let editing = $state(false);
	let field: HTMLTextAreaElement | undefined = $state();
	let view: HTMLElement | undefined = $state();
	const styled = $derived(!editing && !!value.trim());

	$effect(() => {
		void value;
		if (!field) return;
		field.style.height = 'auto';
		field.style.height = field.scrollHeight + 'px';
	});

	function edit(from = value.length, to = from) {
		editing = true;
		flushSync();
		field?.setSelectionRange(from, to);
		field?.focus();
	}

	/** Styles the text again, but not before a click is over: the button under it could move away. */
	function leave() {
		if (pressed) window.addEventListener('pointerup', leave, { once: true });
		else setTimeout(() => (editing = !!field && document.activeElement === field), 50);
	}

	/** The place in the text of a place on the page. */
	function offset(node: Node, at: number) {
		const el = node instanceof Element ? node : node.parentElement;
		const line = el?.closest<HTMLElement>('[data-at]');
		if (!line || !view?.contains(line)) return value.length;
		const before = document.createRange();
		before.setStart(line, 0);
		before.setEnd(node, at);
		return Number(line.dataset.at) + before.toString().length;
	}

	function click(e: MouseEvent) {
		if ((e.target as Element).closest('a')) return;
		const s = getSelection();
		if (s && !s.isCollapsed && view?.contains(s.anchorNode) && view.contains(s.focusNode)) {
			const r = s.getRangeAt(0);
			edit(offset(r.startContainer, r.startOffset), offset(r.endContainer, r.endOffset));
			return;
		}
		// Older versions of Safari only have the second one.
		const p = document.caretPositionFromPoint?.(e.clientX, e.clientY);
		const r = p ? null : document.caretRangeFromPoint?.(e.clientX, e.clientY);
		if (p) edit(offset(p.offsetNode, p.offset));
		else if (r) edit(offset(r.startContainer, r.startOffset));
		else edit();
	}

	/** Changes the text the way typing does, so that ⌘Z in the field takes it back. */
	function apply({ from, to, insert, sel }: Edit) {
		if (!field) return;
		field.setSelectionRange(from, to);
		if (!document.execCommand(insert ? 'insertText' : 'delete', false, insert)) {
			field.setRangeText(insert, from, to, 'end');
			onchange(field.value);
		}
		field.setSelectionRange(...sel);
	}

	function keydown(e: KeyboardEvent) {
		if (e.isComposing || e.shiftKey || e.altKey || !field) return;
		const { selectionStart: from, selectionEnd: to } = field;
		const text = field.value;
		let change: Edit | null = null;
		if (e.metaKey || e.ctrlKey) {
			const mark = ({ b: '**', i: '*' } as const)[e.key.toLowerCase()];
			if (mark) change = toggleStyle(text, from, to, mark);
		} else if (e.key === 'Enter' && from === to) change = continueList(text, from);
		if (!change) return;
		e.preventDefault();
		apply(change);
	}
</script>

<svelte:window
	onpointerdowncapture={() => (pressed = true)}
	onpointerupcapture={() => (pressed = false)}
	onpointercancelcapture={() => (pressed = false)}
/>

{#if styled}
	<!-- The button after it is for the keyboard. -->
	<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
	<div bind:this={view} class="notes styled {cls}" onclick={click}>
		{#each markdown(value) as line (line.at)}
			<div class="line {line.cls}" data-at={line.at}>
				{#each line.spans as s, i (i)}{#if s.href}<a
							class={s.cls}
							href={s.href}
							target="_blank"
							rel="noopener noreferrer"
							onkeydown={(e) => e.key === 'Enter' && e.stopPropagation()}>{s.text}</a
						>{:else}<span class={s.cls}>{s.text}</span>{/if}{/each}
			</div>
		{/each}
	</div>
	<button class="to-edit" onfocus={() => edit()} onclick={() => edit()}>Edit notes</button>
{:else}
	<textarea
		bind:this={field}
		{id}
		class="notes {cls}"
		rows="1"
		{placeholder}
		{value}
		oninput={(e) => onchange(e.currentTarget.value)}
		onfocus={() => (editing = true)}
		onblur={leave}
		onkeydown={keydown}></textarea>
{/if}

<style>
	.notes {
		display: block;
	}
	.styled {
		cursor: text;
		white-space: pre-wrap;
		overflow-wrap: break-word;
	}
	.line {
		min-height: 1.5em;
	}
	.h1,
	.h2,
	.h3 {
		font-weight: 650;
	}
	.h1 {
		font-size: 1.25em;
	}
	.h2 {
		font-size: 1.12em;
	}
	.quote {
		color: var(--muted);
		font-style: italic;
	}
	.done > span:not(.mark) {
		color: var(--muted);
		text-decoration: line-through;
	}
	.pre,
	.code {
		font-family: var(--f-mono);
		font-size: 0.9em;
	}
	.pre,
	.code {
		background: var(--hover);
	}
	.pre {
		padding-inline: 8px;
	}
	.code {
		border-radius: 4px;
	}
	.mark {
		color: var(--faint);
	}
	.b {
		font-weight: 700;
	}
	.i {
		font-style: italic;
	}
	.s {
		text-decoration: line-through;
	}
	.hl {
		background: color-mix(in srgb, var(--c-today) 32%, transparent);
		border-radius: 3px;
	}
	a {
		color: var(--accent);
		text-decoration: underline;
		text-underline-offset: 2px;
		cursor: pointer;
	}
	.to-edit {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
</style>
