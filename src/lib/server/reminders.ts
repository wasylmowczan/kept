// Reminders: which browsers get them, and sending the ones that are due. Runs every minute, see
// worker.ts.
import { and, between, eq, isNotNull } from 'drizzle-orm';
import { dateIn, timeIn } from '../dates';
import { isPaused } from '../repeat';
import type { Db } from './db';
import { pushState, pushSubscriptions, settings, todos } from './db/schema';
import { newKeys, push, type Keys, type Subscription } from './web-push';

const HOUR = 60 * 60 * 1000;
/** Reminders that could not be sent in time are still sent this much later. */
const LATE = HOUR;
/** Titles can be longer than what fits in a message. */
const MAX_TITLE = 200;

async function stateOf(db: Db) {
	const [row] = await db.select().from(pushState).where(eq(pushState.id, 1));
	return row as typeof row | undefined;
}

/** The key a browser needs to accept messages from this copy of Kept. */
export async function publicKey(db: Db): Promise<string> {
	const state = await stateOf(db);
	if (state) return state.publicKey;
	// If two people get here at once, both must end up with the same key.
	await db
		.insert(pushState)
		.values({ id: 1, ...(await newKeys()), sentUpTo: Date.now() })
		.onConflictDoNothing();
	return (await stateOf(db))!.publicKey;
}

/** Sends this person's reminders to a browser, and nobody else's. */
export async function subscribe(db: Db, userId: string, s: Subscription) {
	const { endpoint, ...rest } = s;
	await db
		.insert(pushSubscriptions)
		.values({ endpoint, ...rest, userId, createdAt: Date.now() })
		.onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: { ...rest, userId } });
}

export async function unsubscribe(db: Db, userId: string, endpoint: string) {
	await db
		.delete(pushSubscriptions)
		.where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, endpoint)));
}

/** The local date and time, in a form that can be compared: '2026-12-24T17:30'. */
const localTime = (timeZone: string, at: number) =>
	`${dateIn(timeZone, new Date(at))}T${timeIn(timeZone, new Date(at))}`;

/** Sends every reminder that became due since the last time. */
export async function sendReminders(db: Db, now = Date.now(), retryAfter = [2_000, 10_000]) {
	const state = await stateOf(db);
	// Nobody has turned on notifications yet, or another run was faster.
	if (!state || state.sentUpTo >= now) return;
	const since = Math.max(state.sentUpTo, now - LATE);

	// Local dates are up to 12 hours behind UTC and 14 ahead. The exact time is checked below.
	const from = dateIn('UTC', new Date(since - 12 * HOUR));
	const to = dateIn('UTC', new Date(now + 14 * HOUR));
	const rows = await db
		.select({
			id: todos.id,
			title: todos.title,
			when: todos.whenDate,
			reminder: todos.reminder,
			repeat: todos.repeat,
			timeZone: settings.timeZone,
			to: pushSubscriptions
		})
		.from(todos)
		.innerJoin(pushSubscriptions, eq(pushSubscriptions.userId, todos.userId))
		.leftJoin(settings, eq(settings.userId, todos.userId))
		.where(
			and(
				isNotNull(todos.reminder),
				between(todos.whenDate, from, to),
				eq(todos.type, 'todo'),
				eq(todos.status, 'open'),
				eq(todos.deleted, false)
			)
		);
	const due = rows.filter((r) => {
		if (isPaused(r)) return false;
		const at = `${r.when}T${r.reminder}`;
		const zone = r.timeZone ?? 'UTC';
		return localTime(zone, since) < at && at <= localTime(zone, now);
	});

	// Before sending, so that a reminder is never sent twice.
	const claimed = await db
		.update(pushState)
		.set({ sentUpTo: now })
		.where(and(eq(pushState.id, 1), eq(pushState.sentUpTo, state.sentUpTo)));
	if (!claimed.meta.changes) return;

	await Promise.all(
		due.map((r) => {
			const title = [...(r.title || 'New To-Do')].slice(0, MAX_TITLE).join('');
			const message = JSON.stringify({ id: r.id, title, body: `Reminder · ${r.reminder}` });
			return deliver(db, r.to, message, state, retryAfter);
		})
	);
}

async function deliver(
	db: Db,
	to: Subscription,
	message: string,
	keys: Keys,
	[wait, ...later]: number[]
): Promise<void> {
	const res = await push(to, message, keys).catch(() => null);
	if (res?.ok) return;
	if (res?.status === 404 || res?.status === 410) {
		// Notifications were turned off in the browser.
		await db.delete(pushSubscriptions).where(eq(pushSubscriptions.endpoint, to.endpoint));
		return;
	}
	const temporary = !res || res.status === 429 || res.status >= 500;
	if (temporary && wait !== undefined) {
		await new Promise((r) => setTimeout(r, wait));
		return deliver(db, to, message, keys, later);
	}
	// Not the whole address: whoever has it can send messages to the browser.
	const { host } = new URL(to.endpoint);
	console.error(`${host} did not take a reminder: ${res ? res.status : 'no connection'}`);
}
