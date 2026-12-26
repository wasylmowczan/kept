<script lang="ts">
	import { dim, vanish } from '../motion';
	import { onMount } from 'svelte';
	import { authClient, authError } from '../auth-client';
	import { notifications, turnOff, turnOn } from '../notifications.svelte';
	import { signOut } from '../store.svelte';
	import { ui } from '../ui.svelte';
	import type { Connection } from '../types';
	import Icon from './Icon.svelte';

	type Key = { id: string; name?: string | null; createdAt: string | Date; deviceType?: string };
	let user = $state<{ name: string; email: string; image?: string | null } | null>(null);
	let keys = $state<Key[]>([]);
	let apps = $state<Connection[]>([]);
	let msg = $state('');
	let appMsg = $state('');
	let busy = $state(false);
	let leaving = $state(false);
	const supported = typeof window !== 'undefined' && !!window.PublicKeyCredential;

	async function load() {
		const s = await authClient.getSession();
		user = s.data?.user ?? null;
		const k = await authClient.passkey.listUserPasskeys();
		keys = (k.data as Key[] | null) ?? [];
	}
	async function loadApps() {
		const res = await fetch('/api/connections').catch(() => null);
		if (res?.ok) apps = (await res.json()) as Connection[];
		else appMsg = 'Could not load the connected assistants.';
	}
	onMount(() => {
		void load();
		void loadApps();
	});

	async function disconnect(app: Connection) {
		const url = `/api/connections?id=${encodeURIComponent(app.id)}`;
		const res = await fetch(url, { method: 'DELETE' }).catch(() => null);
		appMsg = res?.ok ? `${app.name} is disconnected.` : `Could not disconnect ${app.name}.`;
		if (res?.ok) await loadApps();
	}

	function deviceName() {
		const ua = navigator.userAgent;
		if (/iPhone/.test(ua)) return 'iPhone';
		if (/iPad/.test(ua)) return 'iPad';
		if (/Macintosh/.test(ua)) return 'Mac';
		if (/Android/.test(ua)) return 'Android';
		if (/Windows/.test(ua)) return 'Windows';
		if (/Linux/.test(ua)) return 'Linux';
		return 'This device';
	}

	async function add() {
		busy = true;
		msg = '';
		const r = await authClient.passkey.addPasskey({ name: deviceName() });
		if (r?.error) msg = authError(r.error, 'Could not add a passkey.');
		else msg = 'Passkey added. Next time, choose “Sign in with a passkey”.';
		busy = false;
		await load();
	}

	async function del(id: string) {
		const r = await authClient.passkey.deletePasskey({ id });
		if (r?.error) msg = authError(r.error, 'Could not remove that passkey.');
		await load();
	}

	async function leave() {
		leaving = true;
		await signOut();
		leaving = false;
	}

	const when = (d: string | number | Date) =>
		new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	class="modal-layer"
	transition:dim
	onmousedown={(e) => {
		if (e.target === e.currentTarget) ui.modal = null;
	}}
>
	<div class="modal" out:vanish role="dialog" aria-label="Account">
		<div class="acct">
			<div class="who">
				{#if user?.image}<img src={user.image} alt="" referrerpolicy="no-referrer" />{:else}<span
						class="avatar">{(user?.name || user?.email || '?')[0].toUpperCase()}</span
					>{/if}
				<div class="who-text">
					<b>{user?.name ?? '…'}</b>
					<span>{user?.email ?? ''}</span>
				</div>
			</div>

			<h4>Passkeys</h4>
			<p class="sub">
				Sign in with Face ID, Touch ID, Windows Hello or a security key instead of Google.
			</p>
			{#each keys as k (k.id)}
				<div class="key">
					<Icon n="key" />
					<span class="key-name">{k.name || 'Passkey'}<small>Added {when(k.createdAt)}</small></span
					>
					<button
						class="icon-btn"
						aria-label={'Remove ' + (k.name || 'passkey')}
						title="Remove"
						onclick={() => del(k.id)}><Icon n="trash" /></button
					>
				</div>
			{/each}
			{#if supported}
				<button class="btn" onclick={add} disabled={busy}
					><Icon n="plus" cls="sm" />
					{busy ? 'Follow your device’s prompt…' : 'Add a passkey on this device'}</button
				>
			{:else}
				<p class="sub">This browser does not support passkeys.</p>
			{/if}
			{#if msg}<p class="msg" role="status">{msg}</p>{/if}

			<h4>Reminders</h4>
			{#if notifications.state === 'unsupported'}
				<p class="sub">This browser can’t show reminders from Kept.</p>
			{:else if notifications.state === 'blocked'}
				<p class="sub">
					Notifications from Kept are blocked. Allow them in this browser’s settings for this site,
					then reload the page.
				</p>
			{:else}
				<p class="sub">
					{notifications.state === 'on'
						? 'This browser notifies you when a reminder is due, also when Kept is not open in a tab.'
						: 'Get a notification in this browser when a reminder is due.'}
				</p>
				<button
					class="btn"
					class:ghost={notifications.state === 'on'}
					disabled={notifications.busy}
					onclick={notifications.state === 'on' ? turnOff : turnOn}
					><Icon n="bell" cls="sm" />
					{notifications.state === 'on'
						? 'Turn off notifications'
						: 'Turn on notifications'}</button
				>
			{/if}

			<h4>Assistants</h4>
			<p class="sub">
				Let Claude or another AI assistant work with your to-dos. In its settings, add a connector
				(MCP server) with this address:
			</p>
			<code class="address">{location.origin}/mcp</code>
			{#each apps as a (a.id)}
				<div class="key">
					<Icon n="link" />
					<span class="key-name"
						>{a.name}<small
							>{a.canWrite ? 'Can read and change' : 'Can only read'} · Connected {when(
								a.createdAt
							)}</small
						></span
					>
					<button
						class="btn ghost"
						aria-label={'Disconnect ' + a.name}
						onclick={() => disconnect(a)}>Disconnect</button
					>
				</div>
			{/each}
			{#if appMsg}<p class="msg" role="status">{appMsg}</p>{/if}

			<div class="foot">
				<button class="btn ghost" onclick={leave} disabled={leaving}
					><Icon n="logout" cls="sm" /> {leaving ? 'Signing out…' : 'Sign out'}</button
				>
			</div>
		</div>
	</div>
</div>

<style>
	.acct {
		padding: 18px 20px;
		display: flex;
		flex-direction: column;
		gap: 8px;
		overflow-y: auto;
	}
	.who {
		display: flex;
		align-items: center;
		gap: 12px;
		padding-bottom: 12px;
		border-bottom: 1px solid var(--line);
		margin-bottom: 6px;
	}
	.who img,
	.avatar {
		width: 40px;
		height: 40px;
		border-radius: 50%;
		flex: none;
	}
	.avatar {
		display: grid;
		place-items: center;
		background: var(--accent);
		color: var(--accent-ink);
		font-weight: 700;
	}
	.who-text {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	.who-text span {
		color: var(--muted);
		font-size: 13px;
		overflow-wrap: anywhere;
	}
	h4 {
		margin: 6px 0 0;
		font-size: 12px;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--muted);
	}
	.sub {
		margin: 0;
		color: var(--muted);
		font-size: 13px;
	}
	.key {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 6px 0;
		border-bottom: 1px solid var(--line);
	}
	.key-name {
		flex: 1;
		display: flex;
		flex-direction: column;
		font-weight: 500;
	}
	.key-name small {
		color: var(--muted);
		font-weight: 400;
	}
	.btn {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		align-self: flex-start;
	}
	.btn:disabled {
		opacity: 0.6;
	}
	.msg {
		margin: 0;
		font-size: 13px;
		color: var(--accent);
	}
	.address {
		align-self: flex-start;
		padding: 4px 8px;
		border: 1px solid var(--line);
		border-radius: 6px;
		font-size: 13px;
		user-select: all;
		overflow-wrap: anywhere;
	}
	.foot {
		border-top: 1px solid var(--line);
		margin-top: 10px;
		padding-top: 12px;
	}
</style>
