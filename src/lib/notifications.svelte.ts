// Whether this browser shows reminders. The server sends them (server/reminders.ts), and the service
// worker in static/notifications.js shows them, also when no tab is open.
import { toast } from './toast.svelte';

type State =
	| 'off'
	| 'on'
	/** The person said no when the browser asked. Only the browser's settings can change that. */
	| 'blocked'
	| 'unsupported';

export const notifications = $state({ state: 'off' as State, busy: false });

const supported = () =>
	'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

const subscription = async () =>
	(await (await navigator.serviceWorker.getRegistration('/'))?.pushManager.getSubscription()) ??
	null;

async function send(method: 'PUT' | 'DELETE', sub: PushSubscription) {
	const res = await fetch('/api/notifications', {
		method,
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(sub)
	});
	if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

/** Finds out if they are on. If so, tells the server whose reminders this browser shows now. */
export async function checkNotifications() {
	if (!supported()) return void (notifications.state = 'unsupported');
	if (Notification.permission === 'denied') return void (notifications.state = 'blocked');
	const sub = await subscription().catch(() => null);
	notifications.state = sub ? 'on' : 'off';
	// If this fails, it is sent again the next time Kept is opened.
	if (sub) await send('PUT', sub).catch(() => {});
}

/** Asks for permission if needed, so it has to be called from a click. */
export async function turnOn() {
	if (notifications.busy) return;
	notifications.busy = true;
	try {
		const permission = await Notification.requestPermission();
		if (permission !== 'granted') {
			notifications.state = permission === 'denied' ? 'blocked' : 'off';
			return;
		}
		await navigator.serviceWorker.register('/notifications.js');
		const { pushManager } = await navigator.serviceWorker.ready;
		const res = await fetch('/api/notifications');
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		const { publicKey } = (await res.json()) as { publicKey: string };
		// One that is left over may be for another key.
		await (await pushManager.getSubscription())?.unsubscribe();
		const sub = await pushManager.subscribe({
			userVisibleOnly: true,
			applicationServerKey: publicKey
		});
		try {
			await send('PUT', sub);
		} catch (e) {
			await sub.unsubscribe();
			throw e;
		}
		notifications.state = 'on';
	} catch {
		toast('Could not turn on notifications. Check your connection and try again.');
	} finally {
		notifications.busy = false;
	}
}

export async function turnOff() {
	if (notifications.busy) return;
	notifications.busy = true;
	try {
		const sub = await subscription();
		await sub?.unsubscribe();
		notifications.state = 'off';
		// If this fails, the server finds out when it sends the next reminder.
		if (sub) await send('DELETE', sub).catch(() => {});
	} catch {
		toast('Could not turn off notifications. Try again.');
	} finally {
		notifications.busy = false;
	}
}

/** After signing out, this browser must not show that person's reminders any more. */
export async function forgetNotifications() {
	if (supported()) await (await subscription())?.unsubscribe();
}

let offered = false;
/** Offers to turn them on after setting a reminder, once per visit. */
export function offerNotifications() {
	if (offered || notifications.state !== 'off') return;
	offered = true;
	toast('Get reminders on this browser?', { label: 'Turn on', fn: () => void turnOn() });
}
