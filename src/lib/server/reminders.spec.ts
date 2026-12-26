import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { TODO_DEFAULTS, type Todo } from '../types';
import { getDb } from './db';
import { publicKey, sendReminders } from './reminders';
import { startApp } from './test-app';
import { fromBase64Url, toBase64Url } from './web-push';

type App = Awaited<ReturnType<typeof startApp>>;
type Person = Awaited<ReturnType<App['signIn']>>;
let app: App;
let ann: Person;
let bob: Person;

/** What the push services were sent, and how they answer. */
let sent: { url: string; headers: Headers }[];
let answers: (number | 'offline')[];

const HERE = 'https://push.test/ann';
const keys = {
	p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
	auth: 'BTBZMqHH6r4Tts7J_aSIgg'
};
const at = (time: string) => Date.parse(`${time}Z`);
const db = () => getDb(app.db);
const run = (time: string) => sendReminders(db(), at(time), [0, 0]);
const sentTo = () => sent.map((s) => s.url);
const count = async () =>
	(await app.db.prepare('select count(*) n from push_subscriptions').first<{ n: number }>())!.n;

const save = (who: Person, id: string, o: Partial<Todo> = {}) =>
	who.put(`todos/${id}`, {
		...TODO_DEFAULTS,
		title: 'Milk',
		when: '2026-07-01',
		reminder: '17:30',
		...o
	});

beforeAll(async () => {
	app = await startApp();
	ann = await app.signIn('ann@example.com');
	bob = await app.signIn('bob@example.com');
});
afterAll(() => app.dispose());

beforeEach(async () => {
	for (const table of ['todos', 'settings', 'push_subscriptions', 'push_state'])
		await app.db.prepare(`delete from ${table}`).run();
	sent = [];
	answers = [];
	vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
		sent.push({ url, headers: new Headers(init.headers) });
		const status = answers.shift() ?? 201;
		if (status === 'offline') throw new TypeError('no connection');
		return new Response(null, { status });
	});
	await ann.put('settings', { timeZone: 'Europe/Warsaw' }); // UTC+2 in July
	await ann.put('notifications', { endpoint: HERE, keys });
	await publicKey(db());
	await app.db
		.prepare('update push_state set sent_up_to = ?')
		.bind(at('2026-07-01T15:00:00'))
		.run();
});
afterEach(() => vi.unstubAllGlobals());

describe('reminders', () => {
	it('are sent once, at the time where the person is', async () => {
		await save(ann, 'a');
		await run('2026-07-01T15:29:59');
		expect(sent).toEqual([]);
		await run('2026-07-01T15:30:02');
		expect(sentTo()).toEqual([HERE]);
		await run('2026-07-01T15:31:01');
		await run('2026-07-01T15:30:30');
		expect(sent).toHaveLength(1);
	});

	it('are sent once when two runs overlap', async () => {
		await save(ann, 'a');
		await Promise.all([run('2026-07-01T15:30:02'), run('2026-07-01T15:30:03')]);
		expect(sent).toHaveLength(1);
	});

	it('follow the person to another time zone', async () => {
		await save(ann, 'a');
		await ann.put('settings', { timeZone: 'America/New_York' }); // UTC-4
		await run('2026-07-01T15:30:02');
		expect(sent).toEqual([]);
		await run('2026-07-01T21:30:02');
		expect(sent).toHaveLength(1);
	});

	it.each([
		['Pacific/Kiritimati', '2026-07-01T15:40:00', { when: '2026-07-02', reminder: '05:40' }],
		['Pacific/Pago_Pago', '2026-07-01T15:40:00', { when: '2026-07-01', reminder: '04:40' }],
		['Pacific/Pago_Pago', '2026-07-02T10:30:00', { when: '2026-07-01', reminder: '23:30' }]
	])('work far from Greenwich: %s at %s', async (timeZone, time, o) => {
		await ann.put('settings', { timeZone });
		await save(ann, 'a', o);
		await run(time);
		expect(sent).toHaveLength(1);
	});

	it('are cancelled by completing, deleting, clearing, parking or pausing the to-do', async () => {
		await save(ann, 'done', { status: 'done' });
		await save(ann, 'note', { type: 'note' });
		await save(ann, 'cleared', { reminder: null });
		await save(ann, 'someday', { when: 'someday' });
		await save(ann, 'undated', { when: null });
		const repeat = { freq: 'daily', interval: 1, mode: 'fixed' } as const;
		await save(ann, 'paused', { repeat: { ...repeat, paused: true } });
		await save(ann, 'deleted');
		await ann.del('todos/deleted');
		await run('2026-07-01T15:30:02');
		expect(sent).toEqual([]);
	});

	it('move along when the to-do is rescheduled, also after they were sent', async () => {
		await save(ann, 'a');
		await run('2026-07-01T15:30:02');
		await save(ann, 'a', { when: '2026-07-02' });
		await run('2026-07-02T15:29:00');
		expect(sent).toHaveLength(1);
		await run('2026-07-02T15:30:00');
		expect(sent).toHaveLength(2);
	});

	it('are not sent for a time that was over when it was set', async () => {
		await run('2026-07-01T15:35:00');
		await save(ann, 'a');
		await run('2026-07-01T15:36:00');
		expect(sent).toEqual([]);
	});

	it('are sent late after a short interruption, but not after a long one', async () => {
		await save(ann, 'early', { reminder: '17:10' });
		await save(ann, 'later', { reminder: '18:30' });
		await run('2026-07-01T17:00:00');
		expect(sent).toHaveLength(1);
	});

	it('go to all browsers of the person, and to nobody else', async () => {
		await ann.put('notifications', { endpoint: `${HERE}-phone`, keys });
		await bob.put('notifications', { endpoint: 'https://push.test/bob', keys });
		await save(ann, 'a');
		await run('2026-07-01T15:30:02');
		expect(sentTo().sort()).toEqual([HERE, `${HERE}-phone`]);
	});
});

describe('sending', () => {
	it('is signed with the key browsers subscribed with', async () => {
		await save(ann, 'a');
		await run('2026-07-01T15:30:02');
		const { publicKey } = (await (await ann.call('GET', '/api/notifications')).json()) as {
			publicKey: string;
		};
		const header = sent[0].headers.get('authorization')!;
		const [, token, k] = header.match(/^vapid t=(.+), k=(.+)$/)!;
		expect(k).toBe(publicKey);
		const [head, claims, signature] = token.split('.');
		const key = await crypto.subtle.importKey(
			'raw',
			fromBase64Url(publicKey),
			{ name: 'ECDSA', namedCurve: 'P-256' },
			false,
			['verify']
		);
		const ok = await crypto.subtle.verify(
			{ name: 'ECDSA', hash: 'SHA-256' },
			key,
			fromBase64Url(signature),
			new TextEncoder().encode(`${head}.${claims}`)
		);
		expect(ok).toBe(true);
		expect(JSON.parse(atob(claims))).toMatchObject({
			aud: 'https://push.test',
			sub: 'http://kept.test'
		});
	});

	it.each([[503], [429], ['offline' as const]])('is tried again after %s', async (answer) => {
		answers = [answer];
		await save(ann, 'a');
		await run('2026-07-01T15:30:02');
		expect(sent).toHaveLength(2);
		expect(await count()).toBe(1);
	});

	it('gives up in the end, and carries on with the next reminder', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		answers = [500, 500, 500];
		await save(ann, 'a');
		await run('2026-07-01T15:30:02');
		expect(sent).toHaveLength(3);
		// The address is a secret.
		expect(error.mock.calls).toEqual([['push.test did not take a reminder: 500']]);
		await save(ann, 'b', { reminder: '17:31' });
		await run('2026-07-01T15:31:02');
		expect(sent).toHaveLength(4);
		error.mockRestore();
	});

	it.each([404, 410])('stops for a browser that is gone (%i)', async (answer) => {
		answers = [answer];
		await save(ann, 'a');
		await run('2026-07-01T15:30:02');
		expect(sent).toHaveLength(1);
		expect(await count()).toBe(0);
	});
});

describe('turning notifications on and off', () => {
	it('moves a browser to whoever signs in there next', async () => {
		await bob.put('notifications', { endpoint: HERE, keys });
		await save(ann, 'a');
		await run('2026-07-01T15:30:02');
		expect(sent).toEqual([]);
		expect(await count()).toBe(1);
	});

	it('only turns off your own', async () => {
		await bob.call('DELETE', '/api/notifications', { endpoint: HERE });
		expect(await count()).toBe(1);
		await ann.call('DELETE', '/api/notifications', { endpoint: HERE });
		expect(await count()).toBe(0);
	});

	it('always gives out the same key', async () => {
		await app.db.prepare('delete from push_state').run();
		const [a, b] = await Promise.all([publicKey(db()), publicKey(db())]);
		expect(a).toBe(b);
		expect(fromBase64Url(a)).toHaveLength(65);
		expect(toBase64Url(fromBase64Url(a))).toBe(a);
	});

	it.each([
		['no body', undefined],
		['http', { endpoint: 'http://push.test/a', keys }],
		['no address', { endpoint: 'https://', keys }],
		['no keys', { endpoint: HERE }],
		['bad keys', { endpoint: HERE, keys: { ...keys, p256dh: 'abcd' } }]
	])('refuses %s', async (_, body) => {
		expect((await ann.put('notifications', body)).status).toBe(400);
	});

	it('needs someone to be signed in', async () => {
		expect((await app.request('http://kept.test/api/notifications')).status).toBe(401);
	});
});

it('refuses an impossible reminder', async () => {
	for (const reminder of ['24:00', '8:00', '17:60', 5])
		expect((await save(ann, 'x', { reminder: reminder as string })).status).toBe(400);
});
