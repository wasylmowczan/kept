// Pointer-based dragging. A row can be picked up anywhere: with a mouse once it moves a few pixels,
// on a touch screen after holding it still for a moment (so swiping still scrolls). The grip starts
// a drag at once. The row lifts off the page, a gap opens where it would land, and it settles there
// on release, or shrinks into a list in the sidebar. The + button can be dragged the same way, to
// add a to-do at an exact spot.
import { tick } from 'svelte';
import { capture, itemId, itemsOf, play, reducedMotion, SPRING } from './motion';
import {
	data,
	dropOn,
	dropProjectOn,
	moveArea,
	moveHeading,
	moveHeadingTo,
	moveProject,
	takesProject
} from './store.svelte';
import { toast } from './toast.svelte';
import { reorderInto, ui } from './ui.svelte';
import { activeHeadings, isOpen, projectsIn, type BuiltinView } from './model';

/** Things inside a row that keep their own click behaviour. */
export const INTERACTIVE = 'button, input, textarea, select, a, label, [contenteditable]';
const MOUSE_THRESHOLD = 5;
const TOUCH_SLOP = 8;
const LONG_PRESS_MS = 350;
const GAP_MS = 240;
const LAND_MS = 280;
/** How far above or below a list the pointer may be and still drop into it. */
const REACH = 90;
const EDGE = 56;

interface Spot {
	list: HTMLElement;
	before: HTMLElement | null;
}

/** The browser follows a drag with a click; don't let it act on whatever is underneath. */
export function swallowClick() {
	const f = (ev: MouseEvent) => {
		ev.stopPropagation();
		ev.preventDefault();
	};
	addEventListener('click', f, { capture: true, once: true });
	setTimeout(() => removeEventListener('click', f, true), 0);
}

/** Follows one pointer from press to release. */
function track(
	e: PointerEvent,
	h: {
		hold: boolean;
		/** What scrolls when the pointer nears its edges. */
		scroller?: string;
		begin: () => void;
		move: (x: number, y: number) => void;
		end: (drop: boolean) => void;
	}
) {
	const { pointerId, clientX: sx, clientY: sy } = e;
	let x = sx;
	let y = sy;
	let active = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let frame = 0;

	const start = () => {
		active = true;
		document.body.classList.add('dragging');
		// While dragging on a touch screen, stop the page from scrolling under the finger.
		addEventListener('touchmove', block, { passive: false });
		h.begin();
		h.move(x, y);
		frame = requestAnimationFrame(autoScroll);
	};
	const autoScroll = () => {
		frame = requestAnimationFrame(autoScroll);
		const sc = document.querySelector<HTMLElement>(h.scroller ?? '.scroll');
		if (!sc) return;
		const r = sc.getBoundingClientRect();
		if (x < r.left || x > r.right) return;
		// The page's own list runs under the top bar.
		const up = r.top + EDGE + (h.scroller ? 0 : 40) - y;
		const down = y - (r.bottom - EDGE);
		const v = up > 0 ? -up : down > 0 ? down : 0;
		if (!v) return;
		const before = sc.scrollTop;
		sc.scrollTop += Math.max(-14, Math.min(14, v / 5));
		if (sc.scrollTop !== before) h.move(x, y);
	};
	const onMove = (ev: PointerEvent) => {
		if (ev.pointerId !== pointerId) return;
		x = ev.clientX;
		y = ev.clientY;
		if (!active) {
			const moved = Math.hypot(x - sx, y - sy);
			if (h.hold) {
				// Moving before the hold completes means the user is scrolling or swiping.
				if (moved > TOUCH_SLOP) stop(false);
				return;
			}
			if (moved < MOUSE_THRESHOLD) return;
			start();
			return;
		}
		ev.preventDefault();
		h.move(x, y);
	};
	const stop = (drop: boolean) => {
		clearTimeout(timer);
		cancelAnimationFrame(frame);
		removeEventListener('pointermove', onMove);
		removeEventListener('pointerup', onUp);
		removeEventListener('pointercancel', onCancel);
		removeEventListener('blur', onBlur);
		removeEventListener('keydown', onKey, true);
		removeEventListener('touchmove', block);
		removeEventListener('contextmenu', block, true);
		if (!active) return;
		active = false;
		document.body.classList.remove('dragging');
		h.end(drop);
	};
	const onUp = (ev: PointerEvent) => {
		if (ev.pointerId !== pointerId) return;
		if (active) swallowClick();
		stop(true);
	};
	const onCancel = (ev: PointerEvent) => {
		if (ev.pointerId === pointerId) stop(false);
	};
	const onBlur = () => stop(false);
	const onKey = (ev: KeyboardEvent) => {
		if (!active) return;
		// Shortcuts would change the list under the drag.
		ev.preventDefault();
		ev.stopPropagation();
		if (ev.key !== 'Escape') return;
		addEventListener('pointerup', swallowClick, { once: true });
		stop(false);
	};
	const block = (ev: Event) => ev.preventDefault();

	addEventListener('pointermove', onMove, { passive: false });
	addEventListener('pointerup', onUp);
	addEventListener('pointercancel', onCancel);
	addEventListener('blur', onBlur);
	addEventListener('keydown', onKey, true);
	if (h.hold) {
		// Long-pressing a row shouldn't open the context menu.
		addEventListener('contextmenu', block, true);
		timer = setTimeout(start, LONG_PRESS_MS);
	}
}

/** The space held open where the item would land. */
class Gap {
	el = document.createElement('div');
	private size: number;
	/** `within` keeps the sliding to one list, such as a checklist inside a card. */
	constructor(
		height: number,
		marginTop = 0,
		private within?: HTMLElement
	) {
		this.size = height + marginTop;
		this.el.className = 'drop-gap';
		this.el.style.height = height + 'px';
		this.el.style.marginTop = marginTop + 'px';
	}

	/** Open the gap at `s`, sliding everything else out of the way. */
	move(s: Spot | null) {
		if (!s) {
			if (!this.el.isConnected) return;
			capture({ within: this.within });
			this.el.remove();
			play(GAP_MS);
			return;
		}
		const next = s.before ?? s.list.querySelector<HTMLElement>(':scope > .leaving');
		if (this.el.parentElement === s.list && this.after() === s.before) return;
		capture({ within: this.within });
		s.list.insertBefore(this.el, next);
		play(GAP_MS);
	}

	/** The item right after the gap. */
	private after() {
		let n = this.el.nextElementSibling as HTMLElement | null;
		while (n && (n.classList.contains('leaving') || n.style.display === 'none'))
			n = n.nextElementSibling as HTMLElement | null;
		return n;
	}

	/**
	 * Corrects a vertical position in `list` to where it would be if the gap were closed, so opening
	 * the gap never changes the answer. Use with offsetTop, which ignores transforms, so that things
	 * still sliding don't change it either.
	 */
	closed(list: HTMLElement) {
		const host = this.el.parentElement;
		if (!host) return (v: number) => v;
		const r = host.getBoundingClientRect();
		const top = r.top + this.el.offsetTop;
		const size = this.size + (parseFloat(getComputedStyle(host).rowGap) || 0);
		const sameColumn = Math.abs(r.left - list.getBoundingClientRect().left) < 10;
		return (v: number) => (sameColumn && v >= top + size - 1 ? v - size : v);
	}

	/** The landing spot whose top edge is closest to `top`, for a pointer at (x, y). */
	nearest(
		lists: HTMLElement[],
		x: number,
		y: number,
		top: number,
		onlyTop: (l: HTMLElement) => boolean = () => false,
		reach = REACH
	) {
		let best: (Spot & { d: number }) | null = null;
		for (const list of lists) {
			const col = list.closest<HTMLElement>('.col');
			const lr = list.getBoundingClientRect();
			const zone = (col ?? list).getBoundingClientRect();
			if (x < zone.left - 24 || x > zone.right + 24) continue;
			const closed = this.closed(list);
			const items = itemsOf(list).filter((r) => r.style.display !== 'none');
			const spots: [number, HTMLElement | null][] = items.map((r) => [
				closed(lr.top + r.offsetTop),
				r
			]);
			const last = items.at(-1);
			spots.push([
				last ? closed(lr.top + last.offsetTop + last.offsetHeight) : closed(lr.top),
				null
			]);
			const first = spots[0][0];
			const end = Math.max(spots.at(-1)![0], col ? zone.bottom : 0);
			if (y < first - reach || y > end + reach) continue;
			for (const [v, before] of onlyTop(list) ? spots.slice(0, 1) : spots) {
				const d = Math.abs(v - top);
				if (!best || d < best.d) best = { list, before, d };
			}
		}
		return best;
	}
}

/** Highlights the sidebar list or board column under the pointer. */
class Highlight {
	private el: HTMLElement | null = null;
	constructor(private cls: string) {}
	set(el: HTMLElement | null) {
		if (this.el === el) return;
		this.el?.classList.remove(this.cls);
		this.el = el;
		el?.classList.add(this.cls);
	}
}

const dropAt = (x: number, y: number, ok: (target: string) => boolean = () => true) => {
	const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-drop]') ?? null;
	return el && ok(el.dataset.drop!) ? el : null;
};

/** The copy that follows the pointer. */
function lift(from: HTMLElement, x: number, y: number) {
	const r = from.getBoundingClientRect();
	const cs = getComputedStyle(from);
	const el = from.cloneNode(true) as HTMLElement;
	for (const k of ['id', 'scope', 'nodnd', 'flip', 'drop', 'project', 'area', 'heading', 'slide'])
		delete el.dataset[k];
	for (const x of [el, ...el.querySelectorAll('[id]')]) x.removeAttribute('id');
	el.classList.add('drag-lift');
	el.setAttribute('aria-hidden', 'true');
	const dx = x - r.left;
	const dy = y - r.top;
	Object.assign(el.style, {
		width: r.width + 'px',
		height: r.height + 'px',
		padding: cs.padding,
		fontSize: cs.fontSize,
		transformOrigin: `${dx}px ${dy}px`,
		translate: `${r.left}px ${r.top}px`
	});
	// Over the sidebar a row becomes a small label beside the pointer.
	el.style.setProperty('--aside', `translate(${dx + 14}px, ${dy + 10}px)`);
	document.body.appendChild(el);
	// Next frame, so the lift itself is animated.
	requestAnimationFrame(() => el.classList.add('up'));
	const at = (px: number, py: number) => (el.style.translate = `${px - dx}px ${py - dy}px`);
	return { el, rect: r, dy, at };
}

function flyTo(el: HTMLElement, to: { left: number; top: number }, done: () => void) {
	el.classList.remove('up', 'over');
	if (reducedMotion()) {
		el.remove();
		return done();
	}
	const from = el.style.translate;
	const translate = `${to.left}px ${to.top}px`;
	el.style.translate = translate;
	el.animate([{ translate: from }, { translate }], { duration: LAND_MS, easing: SPRING }).onfinish =
		() => {
			el.remove();
			done();
		};
}

/** Settle onto the real element, which stays hidden until the copy arrives. */
function land(held: HTMLElement, selector: string) {
	const el = document.querySelector<HTMLElement>(selector);
	if (!el) return held.remove();
	el.style.visibility = 'hidden';
	flyTo(held, el.getBoundingClientRect(), () => (el.style.visibility = ''));
}

/** Shrink into a sidebar list, which gives a small nod. */
function flyInto(el: HTMLElement, target: HTMLElement) {
	if (reducedMotion()) return el.remove();
	const icon = target.querySelector('svg') ?? target;
	const t = icon.getBoundingClientRect();
	const [ox, oy] = el.style.transformOrigin.split(' ').map(parseFloat);
	const translate = `${t.left + t.width / 2 - ox}px ${t.top + t.height / 2 - oy}px`;
	const now = getComputedStyle(el);
	el.animate(
		[
			{ translate: el.style.translate, scale: now.scale, opacity: now.opacity },
			{ translate, scale: 0.08, opacity: 0.2 }
		],
		{ duration: 230, easing: 'cubic-bezier(0.4, 0, 0.6, 1)', fill: 'forwards' }
	).onfinish = () => el.remove();
	icon.animate([{ scale: 1 }, { scale: 1.3 }, { scale: 1 }], {
		duration: 280,
		delay: 170,
		easing: 'ease-out'
	});
}

export function startDrag(e: PointerEvent, id: string, fromRow = false) {
	if (e.button !== 0 || !e.isPrimary) return;
	if (fromRow && (e.target as HTMLElement).closest(INTERACTIVE)) return;
	if (!fromRow) {
		// Grip: take over straight away (the grip has touch-action: none).
		e.preventDefault();
		e.stopPropagation();
	}
	const row = (e.currentTarget as HTMLElement).closest<HTMLElement>('.row');
	if (!row || !data.todos[id]) return;
	const scope = row.dataset.scope!;
	const { clientX: sx, clientY: sy } = e;
	const hold = fromRow && e.pointerType === 'touch';
	const over = new Highlight('drop-over');
	const zone = new Highlight('drop-target');
	let held: ReturnType<typeof lift>;
	let gap: Gap;
	let home: Spot;
	let spot: Spot | null = null;
	let target: HTMLElement | null = null;
	/** Everything being dragged, top to bottom: this item, or the selection it is part of. */
	let ids = [id];
	let rows = [row];
	/** Items from different kinds of lists can only go to the sidebar together. */
	let mixed = false;

	track(e, {
		hold,
		begin() {
			const all = ui.withSelected(id);
			if (all.length > 1) {
				rows = [...document.querySelectorAll<HTMLElement>('.content .row[data-id]')].filter(
					(r) => all.includes(itemId(r)) && r.dataset.drag
				);
				ids = rows.map(itemId);
				mixed = rows.some((r) => r.dataset.scope !== scope);
			} else ui.select(id);
			held = lift(row, sx, sy);
			if (ids.length > 1) {
				held.el.classList.add('stack');
				held.el.dataset.count = String(ids.length);
				capture();
			}
			const list = row.parentElement!;
			const items = itemsOf(list);
			const after = items.slice(items.indexOf(row) + 1);
			home = { list, before: after.find((r) => !rows.includes(r)) ?? null };
			gap = new Gap(held.rect.height);
			list.insertBefore(gap.el, row);
			for (const r of rows) r.style.display = 'none';
			if (ids.length > 1) play(GAP_MS);
			if (hold) navigator.vibrate?.(10);
		},
		move(x, y) {
			held.at(x, y);
			target = dropAt(x, y);
			over.set(target);
			held.el.classList.toggle('over', !!target);
			spot = null;
			if (!target && !mixed) {
				const done = ids.every((x) => data.todos[x] && !isOpen(data.todos[x]));
				const lists = [
					...document.querySelectorAll<HTMLElement>(`.list[data-scope="${CSS.escape(scope)}"]`)
				]
					// Finished cards are sorted by date, so there is nothing to reorder there.
					.filter((l) => !(done && l.dataset.section === 'done'));
				spot = gap.nearest(lists, x, y, y - held.dy, (l) => l.dataset.section === 'done');
			}
			zone.set(spot?.list.closest<HTMLElement>('.col') ?? null);
			gap.move(spot ?? home);
		},
		end(drop) {
			over.set(null);
			zone.set(null);
			capture({ skip: 't:' + id });
			gap.el.remove();
			for (const r of rows) r.style.display = '';
			const into = drop ? target : null;
			// Several items gather where they are dropped, even around the one that was picked up.
			const moved =
				drop && spot && (ids.length > 1 || spot.list !== home.list || spot.before !== home.before);
			// Some may have been deleted on another device meanwhile.
			const left = ids.filter((x) => data.todos[x]);
			if (into) dropOn(left, into.dataset.drop!);
			else if (moved) reorderInto(left, spot!.list, spot!.before);
			void tick().then(() => {
				play(GAP_MS);
				if (into) return flyInto(held.el, into);
				land(held.el, `.row[data-id="${CSS.escape(id)}"]`);
			});
		}
	});
}

/**
 * Drag a project in the sidebar: reorder it, move it into or out of an area, or schedule it by dropping
 * it on Today, Upcoming, Anytime or Someday.
 */
export function startProjectDrag(e: PointerEvent, id: string) {
	if (e.button !== 0 || !e.isPrimary) return;
	const item = e.currentTarget as HTMLElement;
	const list = item.closest<HTMLElement>('[data-projects]');
	if (!list || !data.projects[id]) return;
	const { clientX: sx, clientY: sy } = e;
	const into = new Highlight('drop-target');
	const over = new Highlight('drop-over');
	let target: HTMLElement | null = null;
	/** Areas and the other projects, top to bottom. */
	const entries = () =>
		[...list.querySelectorAll<HTMLElement>(':scope > .nav-item')].filter((el) => el !== item);
	/** The area a project dropped before `before` would belong to. */
	const areaAt = (before: HTMLElement | null) => {
		const all = entries();
		const end = before ? all.indexOf(before) : all.length;
		return all.slice(0, end).findLast((el) => el.dataset.area) ?? null;
	};
	let held: ReturnType<typeof lift>;
	let gap: Gap;
	let home: HTMLElement | null;
	let before: HTMLElement | null;

	track(e, {
		hold: e.pointerType === 'touch',
		scroller: '.side-scroll',
		begin() {
			held = lift(item, sx, sy);
			held.el.style.padding = '';
			const all = [...list.querySelectorAll<HTMLElement>(':scope > .nav-item')];
			home = before = all[all.indexOf(item) + 1] ?? null;
			gap = new Gap(held.rect.height);
			list.insertBefore(gap.el, item);
			item.style.display = 'none';
			if (e.pointerType === 'touch') navigator.vibrate?.(10);
		},
		move(x, y) {
			held.at(x, y);
			target = dropAt(x, y, takesProject);
			over.set(target);
			const side = list.getBoundingClientRect();
			before = home;
			// Anywhere below the last item counts as the end.
			if (!target && x < side.right + 40 && y > side.top - REACH) {
				const all = entries();
				const closed = gap.closed(list);
				const edge = y - held.dy;
				// Projects trade places after half a row, up or down. An area takes the project in as
				// soon as it is reached, so dropping on its name works.
				const i = all.findIndex((el) => {
					const top = closed(side.top + el.offsetTop);
					return el.dataset.area
						? edge + held.rect.height / 2 < top
						: edge < top + el.offsetHeight / 2;
				});
				before = i < 0 ? null : all[i];
			}
			const area = areaAt(before);
			into.set(area);
			held.el.classList.toggle('indent', !!area);
			gap.move({ list, before });
		},
		end(drop) {
			into.set(null);
			over.set(null);
			const list = drop ? target : null;
			capture({ skip: 'f:sp:' + id });
			gap.el.remove();
			const area = areaAt(before);
			const all = entries();
			const above = all.slice(
				area ? all.indexOf(area) + 1 : 0,
				before ? all.indexOf(before) : undefined
			);
			item.style.display = '';
			if (list) dropProjectOn(id, list.dataset.drop!);
			else if (drop && before !== home) moveProject(id, area?.dataset.area ?? null, above.length);
			void tick().then(() => {
				play(GAP_MS);
				if (list) flyInto(held.el, list);
				else land(held.el, `[data-project="${CSS.escape(id)}"]`);
			});
		}
	});
}

/** Drag an area in the sidebar to reorder it. Its projects fold away meanwhile and come along. */
export function startAreaDrag(e: PointerEvent, id: string) {
	if (e.button !== 0 || !e.isPrimary) return;
	const item = e.currentTarget as HTMLElement;
	const list = item.closest<HTMLElement>('[data-projects]');
	if (!list || !data.areas[id]) return;
	const { clientX: sx, clientY: sy } = e;
	let held: ReturnType<typeof lift>;
	let gap: Gap;
	/** The area and its projects. */
	let own: HTMLElement[];
	/** The other areas, each with its projects. */
	let blocks: HTMLElement[][];
	let home: HTMLElement | null;
	let before: HTMLElement | null;

	track(e, {
		hold: e.pointerType === 'touch',
		scroller: '.side-scroll',
		begin() {
			held = lift(item, sx, sy);
			held.el.style.padding = '';
			const all: HTMLElement[][] = [];
			for (const el of list.querySelectorAll<HTMLElement>(':scope > .nav-item')) {
				if (el.dataset.area) all.push([el]);
				else all.at(-1)?.push(el);
			}
			const i = all.findIndex((b) => b[0] === item);
			own = all[i];
			home = before = all[i + 1]?.[0] ?? null;
			blocks = all.filter((b) => b !== own);
			gap = new Gap(held.rect.height, parseFloat(getComputedStyle(item).marginTop) || 0);
			capture();
			list.insertBefore(gap.el, item);
			for (const el of own) el.style.display = 'none';
			play(GAP_MS);
			if (e.pointerType === 'touch') navigator.vibrate?.(10);
		},
		move(x, y) {
			held.at(x, y);
			const side = list.getBoundingClientRect();
			before = home;
			// Anywhere below the last item counts as the end.
			if (x < side.right + 40 && y > side.top - REACH) {
				const closed = gap.closed(list);
				// Halfway past another area, projects included, means after it.
				const next = blocks.find((b) => {
					const last = b.at(-1)!;
					const top = closed(side.top + b[0].offsetTop);
					const bottom = closed(side.top + last.offsetTop) + last.offsetHeight;
					return y - held.dy < (top + bottom) / 2;
				});
				before = next?.[0] ?? null;
			}
			gap.move({ list, before });
		},
		end(drop) {
			capture({ skip: 'f:sa:' + id });
			gap.el.remove();
			for (const el of own) el.style.display = '';
			const at = before ? blocks.findIndex((b) => b[0] === before) : blocks.length;
			if (drop && before !== home && at >= 0) moveArea(id, at);
			void tick().then(() => {
				play(GAP_MS);
				land(held.el, `[data-area="${CSS.escape(id)}"]`);
			});
		}
	});
}

/**
 * Drag a heading in its project to reorder it, or onto another project in the sidebar. Its to-dos fold
 * away meanwhile and come along.
 */
export function startHeadingDrag(e: PointerEvent, id: string) {
	if (e.button !== 0 || !e.isPrimary || !data.headings[id]) return;
	if ((e.target as HTMLElement).closest('.icon-btn')) return;
	const bar = e.currentTarget as HTMLElement;
	const own = bar.closest<HTMLElement>('.section');
	const list = own?.parentElement;
	if (!own || !list) return;
	const { projectId } = data.headings[id];
	const { clientX: sx, clientY: sy } = e;
	const over = new Highlight('drop-over');
	const headingId = (s: HTMLElement) =>
		s.querySelector<HTMLElement>(':scope > [data-heading]')!.dataset.heading!;
	/** The headings on screen, each with its to-dos. */
	const all = () =>
		[...list.querySelectorAll<HTMLElement>(':scope > .section')].filter((s) =>
			s.querySelector(':scope > [data-heading]')
		);
	/** The first thing on the page after all headings. */
	const end = () => {
		let n = others.at(-1)?.nextElementSibling ?? own.nextElementSibling;
		while (
			n instanceof HTMLElement &&
			(n === gap.el || n.style.display === 'none' || n.classList.contains('leaving'))
		)
			n = n.nextElementSibling;
		return n as HTMLElement | null;
	};
	let held: ReturnType<typeof lift>;
	let gap: Gap;
	let others: HTMLElement[];
	let home: HTMLElement | null;
	let before: HTMLElement | null;
	let target: HTMLElement | null = null;

	track(e, {
		hold: e.pointerType === 'touch',
		begin() {
			held = lift(bar, sx, sy);
			const now = all();
			home = before = now[now.indexOf(own) + 1] ?? null;
			others = now.filter((s) => s !== own);
			gap = new Gap(held.rect.height, parseFloat(getComputedStyle(own).marginTop) || 0);
			capture();
			list.insertBefore(gap.el, own);
			own.style.display = 'none';
			play(GAP_MS);
			if (e.pointerType === 'touch') navigator.vibrate?.(10);
		},
		move(x, y) {
			held.at(x, y);
			target = dropAt(x, y, (t) => t.startsWith('project:') && t !== 'project:' + projectId);
			over.set(target);
			held.el.classList.toggle('over', !!target);
			const r = list.getBoundingClientRect();
			before = home;
			if (!target && x > r.left - 60 && x < r.right + 60) {
				const closed = gap.closed(list);
				// Halfway past another heading, to-dos included, means after it.
				before =
					others.find((s) => {
						const top = closed(r.top + s.offsetTop);
						return y - held.dy < top + s.offsetHeight / 2;
					}) ?? null;
			}
			gap.move({ list, before: before ?? end() });
		},
		end(drop) {
			over.set(null);
			capture({ skip: 'f:hd:' + id });
			gap.el.remove();
			own.style.display = '';
			const into = drop ? target : null;
			if (into) {
				const pid = into.dataset.drop!.slice('project:'.length);
				moveHeadingTo(id, pid);
				toast(`Moved to ${data.projects[pid]?.title || 'New Project'}`);
			} else if (drop && before !== home) {
				// By id, as a tag filter can hide some of them.
				const ids = activeHeadings(data, projectId)
					.map((h) => h.id)
					.filter((x) => x !== id);
				const at = before
					? ids.indexOf(headingId(before))
					: ids.indexOf(headingId(others.at(-1)!)) + 1;
				if (at >= 0) moveHeading(id, at);
			}
			void tick().then(() => {
				play(GAP_MS);
				if (into) flyInto(held.el, into);
				else land(held.el, `[data-heading="${CSS.escape(id)}"]`);
			});
		}
	});
}

/** Drag an item up or down within its own list. */
function dragInList(
	e: PointerEvent,
	item: HTMLElement,
	o: {
		hold: boolean;
		/** Selects the items of the list among its children. */
		items: string;
		/** Selects this item once it has moved. */
		self: string;
		/** The item's key in `capture`. */
		key: string;
		/** Limits the sliding to this list. */
		within?: HTMLElement;
		/** Gets the new position among the other items. Without it, the item can only go elsewhere. */
		onMove?: (at: number) => void;
		/** Sidebar lists that take the item, and what dropping it there does. */
		accepts?: (target: string) => boolean;
		onInto?: (target: string) => void;
	}
) {
	const list = item.parentElement!;
	const { clientX: sx, clientY: sy } = e;
	const over = new Highlight('drop-over');
	const all = () => [...list.querySelectorAll<HTMLElement>(`:scope > ${o.items}`)];
	const others = () => all().filter((el) => el !== item);
	let held: ReturnType<typeof lift>;
	let gap: Gap;
	let home: HTMLElement | null;
	let before: HTMLElement | null;
	let target: HTMLElement | null = null;

	track(e, {
		hold: o.hold,
		begin() {
			held = lift(item, sx, sy);
			const now = all();
			home = before = now[now.indexOf(item) + 1] ?? null;
			gap = new Gap(held.rect.height, 0, o.within);
			list.insertBefore(gap.el, item);
			item.style.display = 'none';
			if (o.hold) navigator.vibrate?.(10);
		},
		move(x, y) {
			held.at(x, y);
			target = o.accepts ? dropAt(x, y, o.accepts) : null;
			over.set(target);
			held.el.classList.toggle('over', !!target);
			const r = list.getBoundingClientRect();
			before = home;
			if (
				o.onMove &&
				!target &&
				x > r.left - 60 &&
				x < r.right + 60 &&
				y > r.top - REACH &&
				y < r.bottom + REACH
			) {
				const closed = gap.closed(list);
				// Items trade places after half a row, up or down.
				const edge = y - held.dy;
				before =
					others().find((el) => edge < closed(r.top + el.offsetTop) + el.offsetHeight / 2) ?? null;
			}
			gap.move({ list, before });
		},
		end(drop) {
			over.set(null);
			capture({ within: o.within, skip: o.key });
			gap.el.remove();
			const rest = others();
			item.style.display = '';
			const into = drop ? target : null;
			if (into) o.onInto?.(into.dataset.drop!);
			else if (drop && before !== home) o.onMove?.(before ? rest.indexOf(before) : rest.length);
			void tick().then(() => {
				play(GAP_MS);
				if (into) flyInto(held.el, into);
				else land(held.el, o.self);
			});
		}
	});
}

/** Drag a checklist item by its grip. `onMove` gets its new position among the other items. */
export function startItemDrag(e: PointerEvent, onMove: (at: number) => void) {
	if (e.button !== 0 || !e.isPrimary) return;
	const item = (e.currentTarget as HTMLElement).closest<HTMLElement>('[data-slide]');
	if (!item?.parentElement) return;
	// Keep the keyboard focus where it is, and the page from scrolling.
	e.preventDefault();
	const key = item.dataset.slide!;
	dragInList(e, item, {
		hold: false,
		items: '[data-slide]',
		self: `[data-slide="${CSS.escape(key)}"]`,
		key: 's:' + key,
		within: item.parentElement,
		onMove
	});
}

/**
 * Drag a project's row onto an area or a list in the sidebar. On its area's page it can also be
 * reordered; other lists follow the order of the sidebar.
 */
export function startProjectRowDrag(e: PointerEvent, id: string) {
	if (e.button !== 0 || !e.isPrimary) return;
	if (!data.projects[id]) return;
	const { areaId } = data.projects[id];
	const key = 'pr:' + id;
	dragInList(e, e.currentTarget as HTMLElement, {
		hold: e.pointerType === 'touch',
		items: '.projrow',
		self: `[data-flip="${CSS.escape(key)}"]`,
		key: 'f:' + key,
		onMove: ui.view.type === 'area' ? (at) => moveProject(id, areaId, at) : undefined,
		accepts: (t) => takesProject(t) || (t.startsWith('area:') && t !== 'area:' + areaId),
		onInto(t) {
			if (takesProject(t)) return dropProjectOn(id, t);
			const to = t.slice('area:'.length);
			moveProject(id, to, projectsIn(data, to).filter((p) => p.id !== id).length);
			toast(`Moved to ${data.areas[to]?.title || 'New Area'}`);
		}
	});
}

/** Drag the + button into a list, or onto one in the sidebar, to add a to-do right there. */
export function startAdd(e: PointerEvent) {
	if (e.button !== 0 || !e.isPrimary) return;
	const fab = e.currentTarget as HTMLElement;
	const { clientX: sx, clientY: sy } = e;
	const over = new Highlight('drop-over');
	const zone = new Highlight('drop-target');
	const gap = new Gap(34);
	let empty = false;
	let held: ReturnType<typeof lift>;
	let spot: Spot | null = null;
	let target: HTMLElement | null = null;

	track(e, {
		hold: false,
		begin() {
			held = lift(fab, sx, sy);
			fab.style.visibility = 'hidden';
		},
		move(x, y) {
			held.at(x, y);
			target = dropAt(x, y, (t) => t !== 'logbook');
			over.set(target);
			held.el.classList.toggle('over', !!target);
			const lists = [...document.querySelectorAll<HTMLElement>('.list[data-key]')].filter((l) =>
				ui.canAddTo(ui.sectionOf(l))
			);
			spot = target ? null : gap.nearest(lists, x, y, y - 17, undefined, Infinity);
			// A view with no lists yet, such as an empty Someday: dropping on the page adds the first item.
			empty = !lists.length && !!document.elementFromPoint(x, y)?.closest('.scroll');
			zone.set(spot?.list.closest<HTMLElement>('.col') ?? null);
			gap.move(spot);
		},
		end(drop) {
			over.set(null);
			zone.set(null);
			fab.style.visibility = '';
			const from = gap.el.isConnected ? gap.el.getBoundingClientRect() : undefined;
			capture({ enterFrom: from });
			gap.el.remove();
			if (drop && target) {
				const [type, id] = target.dataset.drop!.split(':');
				ui.go(type === 'project' || type === 'area' ? { type, id } : { type: type as BuiltinView });
				ui.newTodo();
				flyInto(held.el, target);
			} else if (drop && (spot || empty)) {
				if (spot) ui.newTodoAt(spot.list, spot.before);
				else ui.newTodo();
				const el = held.el;
				if (reducedMotion()) el.remove();
				else
					el.animate([{}, { scale: 0.3, opacity: 0 }], {
						duration: 160,
						fill: 'forwards'
					}).onfinish = () => el.remove();
				if (!reducedMotion())
					fab.animate([{ scale: 0, opacity: 0 }, {}], {
						duration: 300,
						delay: 80,
						easing: SPRING,
						fill: 'backwards'
					});
			} else {
				fab.style.visibility = 'hidden';
				flyTo(held.el, fab.getBoundingClientRect(), () => (fab.style.visibility = ''));
			}
			void tick().then(() => play());
		}
	});
}
