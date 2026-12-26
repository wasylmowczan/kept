import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { applyMigration, emptyDatabase, migrations, startApp } from './test-app';

let app: Awaited<ReturnType<typeof startApp>>;
let run = 0;

beforeAll(async () => {
	app = await startApp();
});
afterAll(() => app?.dispose());
beforeEach(async () => {
	for (const t of ['user', 'todos', 'projects', 'areas'])
		await app.db.prepare(`delete from ${t}`).run();
});

/** The app reads its settings once per address, so each set of rules gets its own address. */
function withRules(rules: { OWNER_EMAIL?: string; ALLOWED_EMAILS?: string }) {
	Object.assign(app.env, { OWNER_EMAIL: undefined, ALLOWED_EMAILS: undefined, ...rules });
	const origin = `http://rules-${++run}.test`;
	return (email: string) => app.signIn(email, origin);
}
const users = async () =>
	(await app.db.prepare('select email from user order by email').all()).results.map((r) => r.email);

describe('who can sign up', () => {
	it('is anyone when ALLOWED_EMAILS is not set, even with an owner', async () => {
		const signIn = withRules({ OWNER_EMAIL: 'owner@example.com' });
		const someone = await signIn('someone@example.com');
		expect(await users()).toEqual(['someone@example.com']);
		expect((await someone.call('GET', '/api/sync')).status).toBe(200);
	});

	it('is only the listed people and the owner when ALLOWED_EMAILS is set', async () => {
		const signIn = withRules({
			OWNER_EMAIL: 'Owner@example.com',
			ALLOWED_EMAILS: 'Friend@Example.com, other@example.com'
		});
		await signIn('friend@example.com');
		await signIn('other@example.com');
		await signIn('owner@example.com');
		const stranger = await signIn('stranger@example.com');
		expect(await users()).toEqual(['friend@example.com', 'other@example.com', 'owner@example.com']);
		expect((await stranger.call('GET', '/api/sync')).status).toBe(401);
		// Back to the sign-in page, which explains it.
		expect(stranger.status).toBe(302);
		expect(stranger.location).toMatch(/^\/login\?error=invite_only&/);
	});

	it('does not lock out people who already have an account', async () => {
		await withRules({})('early@example.com');
		const early = await withRules({ ALLOWED_EMAILS: 'friend@example.com' })('early@example.com');
		expect((await early.call('GET', '/api/sync')).status).toBe(200);
	});
});

describe('to-dos from the single-password version', () => {
	beforeEach(async () => {
		for (const t of ['todos', 'projects', 'areas'])
			await app.db
				.prepare(
					`insert into ${t} (user_id, id, title, updated_at) values ('owner', 'x', 'Old', 1)`
				)
				.run();
	});

	it('go to the owner, and to nobody else', async () => {
		const signIn = withRules({ OWNER_EMAIL: 'owner@example.com' });
		const other = await (await signIn('other@example.com')).sync();
		expect([other.todos, other.projects, other.areas]).toEqual([[], [], []]);
		const mine = await (await signIn('owner@example.com')).sync();
		for (const list of [mine.todos, mine.projects, mine.areas])
			expect(list.map((r) => r.title)).toEqual(['Old']);
	});
});

describe('migrations', () => {
	it('apply to an empty database and keep existing to-dos', async () => {
		const { db, dispose } = await emptyDatabase();
		try {
			expect(
				(await db.prepare("select name from sqlite_master where name = 'todos'").all()).results
			).toEqual([]);
			await applyMigration(db, migrations[0]);
			await db
				.prepare(
					"insert into todos (user_id, id, title, updated_at) values ('u', 't', 'Still here', 1)"
				)
				.run();
			for (const tag of migrations.slice(1)) await applyMigration(db, tag);
			expect(await db.prepare('select title, type, in_progress from todos').first()).toEqual({
				title: 'Still here',
				type: 'todo',
				in_progress: 0
			});
		} finally {
			await dispose();
		}
	});
});
