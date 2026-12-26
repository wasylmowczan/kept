export interface Toast {
	id: number;
	msg: string;
	action?: { label: string; fn: () => void };
}

export const toasts: Toast[] = $state([]);
let seq = 0;

export function toast(msg: string, action?: Toast['action']) {
	const id = ++seq;
	toasts.push({ id, msg, action });
	while (toasts.length > 3) toasts.shift();
	setTimeout(() => dismiss(id), action ? 6000 : 3200);
}

export function dismiss(id: number) {
	const i = toasts.findIndex((t) => t.id === id);
	if (i >= 0) toasts.splice(i, 1);
}
