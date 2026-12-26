/**
 * Focuses an element when it mounts. Unlike the `autofocus` attribute, this also works
 * when another element (such as the button that opened a popover) currently has focus.
 */
export const focusOnMount =
	(enabled: boolean = true) =>
	(el: HTMLElement) => {
		if (enabled) queueMicrotask(() => el.focus({ preventScroll: true }));
	};
