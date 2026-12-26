// Swipes. On a to-do: right for When, left for Move, with two fingers on a trackpad or one on a
// touch screen. Anywhere else, a two-finger swipe hides or shows the sidebar.
import { INTERACTIVE, swallowClick } from './drag';
import { PATHS } from './icons';
import { isNote, isOpen } from './model';
import { reducedMotion, SPRING } from './motion';
import { data } from './store.svelte';
import { ui } from './ui.svelte';

/** Distance at which letting go does something. */
const ARM = 58;
const MAX = 84;
const SIDEBAR = 70;
/** A trackpad says nothing when fingers lift; a pause this long ends the gesture. */
const IDLE_MS = 110;

/** Follows the fingers up to MAX, then resists. */
const stretch = (x: number) =>
	Math.sign(x) * (Math.min(Math.abs(x), MAX) + Math.max(0, Math.abs(x) - MAX) * 0.15);

class RowSwipe {
	private x = 0;
	private under = document.createElement('div');
	private id: string;
	private canSchedule: boolean;
	constructor(private row: HTMLElement) {
		this.id = row.dataset.id!;
		this.canSchedule = !isNote(data.todos[this.id]);
		this.under.setAttribute('aria-hidden', 'true');
		this.under.innerHTML = `<svg class="ic" viewBox="0 0 24 24"><path /></svg>`;
		row.appendChild(this.under);
		row.classList.add('swiping');
	}
	get armed() {
		return Math.abs(this.x) >= ARM && (this.x < 0 || this.canSchedule);
	}
	to(raw: number) {
		// Notes have no date: let the row give a little, but no more.
		this.x = raw > 0 && !this.canSchedule ? Math.min(14, raw * 0.15) : stretch(raw);
		const right = this.x > 0;
		this.row.style.transform = `translateX(${this.x}px)`;
		this.under.className = `swipe-under ${right ? 'when' : 'move'}${this.armed ? ' armed' : ''}`;
		this.under.style.width = Math.max(0, Math.abs(this.x) - 6) + 'px';
		this.under.style.opacity = String(Math.min(1, Math.abs(this.x) / 30));
		this.under.querySelector('path')!.setAttribute('d', right ? PATHS.cal : PATHS.move);
	}
	end(commit: boolean) {
		const act = commit && this.armed ? (this.x > 0 ? 'when' : 'move') : null;
		const { row, under, x } = this;
		row.style.transform = '';
		const done = () => {
			under.remove();
			row.classList.remove('swiping');
		};
		if (act && data.todos[this.id]) {
			if (ui.withSelected(this.id).length < 2) ui.select(this.id);
			ui.popFor(act, this.id);
		}
		if (reducedMotion() || !x) return done();
		const opts = { duration: 300, easing: SPRING };
		under.animate([{ width: under.style.width }, { width: '0px', opacity: 0 }], {
			...opts,
			fill: 'forwards'
		});
		row.animate([{ transform: `translateX(${x}px)` }, { transform: 'none' }], opts).onfinish = done;
	}
}

const swipeable = (el: Element | null) => {
	const row = el?.closest<HTMLElement>('.list > .row[data-id]') ?? null;
	const t = row && data.todos[row.dataset.id!];
	return t && isOpen(t) && !row.classList.contains('swiping') ? row : null;
};

// ------------------------------------------------------------ trackpad

/** Listens for two-finger swipes. Returns a function that stops. */
export function listenForSwipes() {
	let mode: 'row' | 'sidebar' | 'ignore' | null = null;
	let swipe: RowSwipe | null = null;
	let total = 0;
	let peak = 0;
	let fading = 0;
	let idle: ReturnType<typeof setTimeout> | undefined;

	const finish = (commit: boolean) => {
		swipe?.end(commit);
		swipe = null;
		// What is left of this gesture is momentum.
		mode = 'ignore';
	};
	const onWheel = (e: WheelEvent) => {
		// Pinches, and mouse wheels turned sideways, aren't swipes.
		if (e.ctrlKey || e.shiftKey || e.deltaMode !== 0) return;
		clearTimeout(idle);
		idle = setTimeout(() => {
			finish(true);
			mode = null;
		}, IDLE_MS);

		if (mode === null) {
			if (!e.deltaX && !e.deltaY) return;
			total = peak = fading = 0;
			const el = e.target as Element;
			const board = el.closest<HTMLElement>('.board');
			if (
				Math.abs(e.deltaX) <= Math.abs(e.deltaY) ||
				ui.pop ||
				ui.modal ||
				document.body.classList.contains('dragging') ||
				(board && board.scrollWidth > board.clientWidth)
			)
				mode = 'ignore';
			else {
				const row = swipeable(el);
				if (row) swipe = new RowSwipe(row);
				mode = row ? 'row' : el.closest('.card, .row') ? 'ignore' : 'sidebar';
			}
		}
		if (mode === 'ignore') return;
		if (e.cancelable) e.preventDefault();
		total -= e.deltaX;
		if (mode === 'sidebar') {
			if (Math.abs(total) < SIDEBAR) return;
			ui.showSidebar(total > 0);
			mode = 'ignore';
			return;
		}
		swipe!.to(total);
		// Steadily shrinking steps mean the fingers have lifted and momentum has taken over.
		const step = Math.abs(e.deltaX);
		peak = Math.max(peak, step);
		fading = step < peak * 0.6 ? fading + 1 : 0;
		if (fading >= 4) finish(true);
	};
	addEventListener('wheel', onWheel, { passive: false });
	return () => {
		clearTimeout(idle);
		removeEventListener('wheel', onWheel);
	};
}

// ------------------------------------------------------------ touch

export function startTouchSwipe(e: PointerEvent) {
	if (e.pointerType !== 'touch' || !e.isPrimary) return;
	if ((e.target as Element).closest(INTERACTIVE + ', .grip, .board')) return;
	const row = swipeable(e.currentTarget as Element);
	if (!row) return;
	const { pointerId, clientX: sx, clientY: sy } = e;
	let swipe: RowSwipe | null = null;
	const move = (ev: PointerEvent) => {
		if (ev.pointerId !== pointerId) return;
		const dx = ev.clientX - sx;
		const dy = ev.clientY - sy;
		if (!swipe) {
			if (document.body.classList.contains('dragging')) return stop(false);
			if (Math.hypot(dx, dy) < 10) return;
			if (Math.abs(dx) < Math.abs(dy) * 1.2) return stop(false);
			swipe = new RowSwipe(row);
		}
		swipe.to(dx - Math.sign(dx) * 10);
	};
	const stop = (commit: boolean) => {
		removeEventListener('pointermove', move);
		removeEventListener('pointerup', up);
		removeEventListener('pointercancel', cancel);
		swipe?.end(commit);
	};
	const up = (ev: PointerEvent) => {
		if (ev.pointerId !== pointerId) return;
		if (swipe) swallowClick();
		stop(true);
	};
	const cancel = (ev: PointerEvent) => {
		if (ev.pointerId === pointerId) stop(false);
	};
	addEventListener('pointermove', move);
	addEventListener('pointerup', up);
	addEventListener('pointercancel', cancel);
}
