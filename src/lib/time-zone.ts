/** Tells the server which time zone this browser is in, so assistants know when "today" is. */
export async function reportTimeZone() {
	const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
	// Not worth bothering anyone with if it fails: it is sent again whenever Kept is opened.
	await fetch('/api/settings', {
		method: 'PUT',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ timeZone })
	}).catch(() => {});
}
