// The service worker behind reminders. It only shows notifications and opens the to-do when one is
// clicked: it does not store the app or answer its requests. Registered when notifications are
// turned on, see src/lib/notifications.svelte.ts.

addEventListener('push', (event) => {
	const { id, title, body } = event.data.json();
	event.waitUntil(registration.showNotification(title, { body, tag: id, data: { id } }));
});

addEventListener('notificationclick', (event) => {
	event.notification.close();
	event.waitUntil(open(event.notification.data.id));
});

async function open(id) {
	const tabs = await clients.matchAll({ type: 'window', includeUncontrolled: true });
	// Not the sign-in page, or the one where an assistant is approved.
	const tab = tabs.find((t) => new URL(t.url).pathname === '/');
	if (!tab) return clients.openWindow('/?todo=' + encodeURIComponent(id));
	tab.postMessage({ openTodo: id });
	return tab.focus();
}
