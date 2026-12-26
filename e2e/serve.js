// Runs the built Worker for the browser tests, with its own empty database in a temporary folder.
// It never touches your local or live data, and ignores .dev.vars.
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { accountsSql, PORT, SECRET } from './session.js';

const dir = mkdtempSync(join(tmpdir(), 'kept-e2e-'));
const env = join(dir, 'vars');
const sql = join(dir, 'accounts.sql');
process.env.WRANGLER_HIDE_BANNER = 'true';
writeFileSync(env, `BETTER_AUTH_SECRET=${SECRET}\nGOOGLE_CLIENT_ID=x\nGOOGLE_CLIENT_SECRET=x\n`);
writeFileSync(sql, accountsSql());

const wrangler = join('node_modules', 'wrangler', 'bin', 'wrangler.js');
const local = ['--persist-to', join(dir, 'state')];
/** @param {string[]} args */
const run = (...args) =>
	execFileSync(process.execPath, [wrangler, ...args, ...local], {
		stdio: ['ignore', 'ignore', 'inherit']
	});
run('d1', 'migrations', 'apply', 'kept', '--local');
run('d1', 'execute', 'kept', '--local', '--file', sql);

const dev = spawn(
	process.execPath,
	[
		wrangler,
		'dev',
		'src/worker.ts',
		'--port',
		String(PORT),
		'--inspector-port',
		'0',
		'--env-file',
		env
	].concat(local, ['--log-level', 'warn', '--show-interactive-dev-session=false']),
	{ stdio: 'inherit' }
);
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => dev.kill('SIGTERM'));
dev.on('exit', (code) => {
	rmSync(dir, { recursive: true, force: true });
	process.exit(code ?? 0);
});
