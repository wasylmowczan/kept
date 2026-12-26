// Layout motion: measure where everything is before a change, let the DOM update, then animate
// each thing from where it was to where it is now. Only transforms, opacity and clipping are
// animated, so the page is laid out once per change rather than once per frame.
//
// The page calls `capture` before the DOM updates and `play` after. Drag code does the same around
// its own DOM changes. A capture that is already waiting is never replaced, so a caller that knows
// more (such as "this row is being carried by the pointer") can take it first.

export const SPRING = 'cubic-bezier(0.32, 0.72, 0, 1)';
const LAYOUT_MS = 340;
const LEAVE_MS = 170;
const ENTER_MS = 220;

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Rows and open cards of a list, skipping the fading copies left behind by `play`. */
export const itemsOf = (list: HTMLElement) => [
	...list.querySelectorAll<HTMLElement>(':scope > .row[data-id], :scope > .card[data-card]')
];
export const itemId = (el: HTMLElement) => el.dataset.id ?? el.dataset.card ?? '';

type Kind = 'item' | 'paper' | 'plain';
interface Snap {
	el: HTMLElement;
	kind: Kind;
	card: boolean;
	rect: DOMRect;
	title: DOMRect | null;
	parent: HTMLElement | null;
}
interface Pending {
	snaps: Map<string, Snap>;
	/** Key of something not to animate, because the pointer is moving it. */
	skip?: string;
	/** A new item grows out of this rectangle. */
	enterFrom?: DOMRect;
	/** Only the `data-slide` items of this list move. */
	within?: HTMLElement;
}

let pending: Pending | null = null;
let lastView: string | null = null;
let viewChanged = false;
const running = new Set<Animation>();

const content = () => document.querySelector<HTMLElement>('.content');

function collect(within?: HTMLElement): Map<string, { el: HTMLElement; kind: Kind }> {
	const out = new Map<string, { el: HTMLElement; kind: Kind }>();
	if (within) {
		for (const el of within.querySelectorAll<HTMLElement>(':scope > [data-slide]'))
			out.set('s:' + el.dataset.slide, { el, kind: 'plain' });
		return out;
	}
	const root = content();
	if (!root) return out;
	for (const el of root.querySelectorAll<HTMLElement>(
		'.row[data-id], .card[data-card], .list[data-key], [data-flip]'
	)) {
		if (el.dataset.id) out.set('t:' + el.dataset.id, { el, kind: 'item' });
		else if (el.dataset.card) out.set('t:' + el.dataset.card, { el, kind: 'item' });
		else if (el.dataset.key) out.set('l:' + el.dataset.key, { el, kind: 'paper' });
		else
			out.set('f:' + el.dataset.flip, {
				el,
				kind: el.classList.contains('col') ? 'paper' : 'plain'
			});
	}
	for (const el of document.querySelectorAll<HTMLElement>('.side [data-flip]'))
		out.set('f:' + el.dataset.flip, { el, kind: 'plain' });
	return out;
}

const titleRect = (el: HTMLElement) =>
	el.querySelector('.row-title, .card-title')?.getBoundingClientRect() ?? null;

const onScreen = (r: DOMRect) => r.bottom > -80 && r.top < innerHeight + 80;

/** Remember where everything is. `view` identifies the list on screen; a new list isn't morphed. */
export function capture(
	opts: { view?: string; skip?: string; enterFrom?: DOMRect; within?: HTMLElement } = {}
) {
	if (opts.view !== undefined && opts.view !== lastView) {
		lastView = opts.view;
		viewChanged = true;
		pending = null;
		return;
	}
	if (pending || reducedMotion()) return;
	const snaps = new Map<string, Snap>();
	for (const [key, { el, kind }] of collect(opts.within)) {
		const rect = el.getBoundingClientRect();
		if (!rect.width) continue;
		snaps.set(key, {
			el,
			kind,
			card: !!el.dataset.card,
			rect,
			title: kind === 'item' && onScreen(rect) ? titleRect(el) : null,
			parent: el.parentElement
		});
	}
	pending = { snaps, skip: opts.skip, enterFrom: opts.enterFrom, within: opts.within };
}

function run(
	el: HTMLElement,
	frames: Keyframe[],
	duration: number,
	opts: KeyframeAnimationOptions = {}
) {
	const a = el.animate(frames, { duration, easing: SPRING, fill: 'backwards', ...opts });
	running.add(a);
	const drop = () => running.delete(a);
	a.addEventListener('finish', drop);
	a.addEventListener('cancel', drop);
	return a;
}

const px = (n: number) => `${Math.round(n * 100) / 100}px`;

/** Slide `el` in from (dx, dy). */
function slide(el: HTMLElement, dx: number, dy: number, duration: number) {
	if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
	run(el, [{ transform: `translate(${px(dx)}, ${px(dy)})` }, { transform: 'none' }], duration);
}

/** The background sheet (::before) of a card, list or column, drawn as if it filled `r`. */
const sheet = (r: DOMRect, own: DOMRect) => ({
	top: px(r.top - own.top),
	right: px(own.right - r.right),
	bottom: px(own.bottom - r.bottom),
	left: px(r.left - own.left)
});
const FULL = { top: '0px', right: '0px', bottom: '0px', left: '0px' };

function openCard(card: HTMLElement, to: DOMRect, from: DOMRect, fromTitle: DOMRect | null) {
	run(
		card,
		[
			{ ...sheet(from, to), opacity: 0 },
			{ opacity: 1, offset: 0.35 },
			{ ...FULL, opacity: 1 }
		],
		LAYOUT_MS,
		{ pseudoElement: '::before' }
	);
	const top = card.querySelector<HTMLElement>('.card-top');
	const title = titleRect(card);
	if (top && title && fromTitle)
		slide(top, fromTitle.left - title.left, fromTitle.top - title.top, LAYOUT_MS);
	const body = card.querySelector<HTMLElement>('.card-body');
	if (body) {
		const cut = Math.max(0, to.bottom - from.bottom);
		run(
			body,
			[
				{ clipPath: `inset(-4px -30px ${px(cut)} -60px)`, opacity: 0 },
				{ clipPath: 'inset(-4px -30px -10px -60px)', opacity: 1 }
			],
			LAYOUT_MS
		);
	}
}

/** Keep a removed element on screen, out of the way, while it goes. */
function ghost(s: Snap): HTMLElement | null {
	const root = content();
	if (!root) return null;
	const host = s.parent?.isConnected ? s.parent : root;
	const g = s.el;
	for (const el of [g, ...g.querySelectorAll<HTMLElement>('[id]')]) el.removeAttribute('id');
	for (const k of ['id', 'card', 'flip', 'key']) delete g.dataset[k];
	g.classList.add('leaving');
	g.classList.remove('sel');
	g.inert = true;
	g.setAttribute('aria-hidden', 'true');
	const h = host.getBoundingClientRect();
	Object.assign(g.style, {
		position: 'absolute',
		margin: '0',
		left: px(s.rect.left - h.left),
		top: px(s.rect.top - h.top),
		width: px(s.rect.width),
		height: px(s.rect.height)
	});
	host.appendChild(g);
	return g;
}

function closeCard(s: Snap, to: DOMRect) {
	const g = ghost(s);
	if (!g) return;
	const top = g.querySelector<HTMLElement>('.card-top');
	if (top) top.style.visibility = 'hidden';
	g.animate(
		[
			{ ...FULL, opacity: 1 },
			{ opacity: 1, offset: 0.4 },
			{ ...sheet(to, s.rect), opacity: 0 }
		],
		{ duration: LAYOUT_MS, easing: SPRING, fill: 'forwards', pseudoElement: '::before' }
	).onfinish = () => g.remove();
	const body = g.querySelector('.card-body');
	// Cut the contents off at the sheet's edge as it shrinks, so they never cover the rows below.
	body?.animate(
		[
			{ clipPath: 'inset(-4px -30px -10px -60px)' },
			{ clipPath: `inset(-4px -30px ${px(Math.max(0, s.rect.bottom - to.bottom))} -60px)` }
		],
		{ duration: LAYOUT_MS, easing: SPRING, fill: 'forwards' }
	);
	body?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 130, fill: 'forwards' });
}

function leave(s: Snap) {
	const g = ghost(s);
	if (!g) return;
	g.animate([{ opacity: 1 }, { opacity: 0, transform: 'scale(0.97)' }], {
		duration: LEAVE_MS,
		easing: 'ease-out',
		fill: 'forwards'
	}).onfinish = () => g.remove();
}

/** Animate from the captured positions to the current ones. */
export function play(duration = LAYOUT_MS) {
	if (viewChanged) {
		viewChanged = false;
		pending = null;
		const root = content();
		if (root && !reducedMotion())
			run(root, [{ opacity: 0, transform: 'translateY(6px)' }, {}], ENTER_MS);
		return;
	}
	const p = pending;
	pending = null;
	if (!p) return;
	for (const a of [...running]) a.cancel();

	// Read everything first, then animate, so the browser lays out the page once.
	const now = [...collect(p.within)].map(([key, v]) => ({
		key,
		...v,
		rect: v.el.getBoundingClientRect(),
		title: p.snaps.get(key)?.card ? titleRect(v.el) : null
	}));
	const seen = new Set(now.map((n) => n.key));

	for (const { key, el, kind, rect, title } of now) {
		if (key === p.skip || !rect.width) continue;
		const was = p.snaps.get(key);
		if (!was) {
			if (kind === 'paper' || !onScreen(rect)) continue;
			if (el.dataset.card)
				openCard(el, rect, p.enterFrom ?? new DOMRect(rect.left, rect.top, rect.width, 0), null);
			else run(el, [{ opacity: 0, transform: 'translateY(-6px)' }, {}], ENTER_MS);
			continue;
		}
		if (!onScreen(was.rect) && !onScreen(rect)) continue;
		if (kind === 'paper') {
			const a = was.rect;
			if (
				Math.abs(a.top - rect.top) > 0.5 ||
				Math.abs(a.bottom - rect.bottom) > 0.5 ||
				Math.abs(a.left - rect.left) > 0.5
			)
				run(el, [sheet(a, rect), FULL], duration, { pseudoElement: '::before' });
			continue;
		}
		const card = !!el.dataset.card;
		if (card && !was.card) openCard(el, rect, was.rect, was.title);
		else if (!card && was.card) {
			closeCard(was, rect);
			if (title && was.title)
				slide(el, was.title.left - title.left, was.title.top - title.top, duration);
		} else slide(el, was.rect.left - rect.left, was.rect.top - rect.top, duration);
	}

	for (const [key, s] of p.snaps)
		if (s.kind === 'item' && !seen.has(key) && key !== p.skip && !s.el.isConnected)
			if (onScreen(s.rect)) leave(s);
}

// ------------------------------------------------------------ Svelte transitions

const ms = (n: number) => (reducedMotion() ? 0 : n);
const out = (t: number) => 1 - (1 - t) ** 3;
const phone = () => innerWidth <= 760;

/** Keeps a wrapper mounted while its contents animate out. */
export const hold = (_: Element, { duration = 150 } = {}) => ({ duration: ms(duration) });

/** Dims the page behind a dialog. Animates the colour, not opacity, so frosted glass keeps working. */
export const dim = (_: Element) => ({
	duration: ms(phone() ? 260 : 180),
	css: (t: number) =>
		`background-color: color-mix(in srgb, var(--scrim) ${Math.round(t * 100)}%, transparent)`
});

/** Popovers and dialogs shrink away; on phones they slide back down. */
export const vanish = (el: Element) => {
	const down = el.classList.contains('sheet') || (phone() && el.classList.contains('modal'));
	return {
		duration: ms(down ? 240 : 140),
		easing: out,
		css: (t: number, u: number) =>
			down
				? `animation: none; transform: translateY(${u * 100}%)`
				: `animation: none; opacity: ${t}; transform: scale(${1 - u * 0.04})`
	};
};

/** Opens and closes a row by height, so whatever is below moves with it. */
export const unfold = (el: Element) => {
	const h = (el as HTMLElement).offsetHeight;
	const pad = parseFloat(getComputedStyle(el).paddingTop) || 0;
	return {
		duration: ms(200),
		easing: out,
		css: (t: number) =>
			`overflow: hidden; min-height: 0; height: ${t * h}px; opacity: ${t}; padding-block: ${t * pad}px`
	};
};
