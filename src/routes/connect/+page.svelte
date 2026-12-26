<script lang="ts">
	// Where an assistant sends someone to approve a connection, once they are signed in. Better Auth
	// signs the address, so what is shown here is what gets approved.
	import { onMount } from 'svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { authClient, authError } from '#lib/auth-client.ts';
	import { reportTimeZone } from '#lib/time-zone.ts';

	const WRITE = 'todos:write';
	const query = new URLSearchParams(location.search);
	const asked = (query.get('scope') ?? '').split(' ').filter(Boolean);

	let name = $state('');
	let email = $state('');
	let access = $state<'write' | 'read'>(asked.includes(WRITE) ? 'write' : 'read');
	let busy = $state(false);
	let error = $state('');

	/** Where the approval is sent. Unlike the name, an app can't make this up. */
	const goesTo = (() => {
		try {
			const url = new URL(query.get('redirect_uri') ?? '');
			if (['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
				return 'an app on this computer';
			return url.protocol === 'https:' ? url.host : `an app on this device (${url.protocol})`;
		} catch {
			return 'an unknown address';
		}
	})();

	onMount(async () => {
		void reportTimeZone();
		const [client, session] = await Promise.all([
			authClient.$fetch<{ client_name?: string }>('/oauth2/public-client', {
				query: { client_id: query.get('client_id') ?? '' }
			}),
			authClient.getSession()
		]);
		email = session.data?.user.email ?? '';
		if (client.error) error = 'This link is not valid. Connect again from your assistant.';
		else name = client.data?.client_name || 'An unnamed app';
	});

	async function answer(accept: boolean) {
		busy = true;
		error = '';
		const scope = asked.filter((s) => access === 'write' || s !== WRITE).join(' ');
		// When this works, the auth client opens the address in the answer: back to the assistant.
		const r = await authClient.oauth2.consent(accept ? { accept, scope } : { accept });
		if (!r.error) return;
		error = authError(r.error, 'This took too long. Connect again from your assistant.');
		busy = false;
	}
</script>

<svelte:head><title>Connect an assistant · Kept</title></svelte:head>

<main class="connect">
	<div class="connect-card">
		<div class="brand"><span class="brand-mark"><Icon n="check" /></span>Kept</div>
		{#if name}
			<h1>Connect {name}?</h1>
			<p>
				It will use the to-dos, notes and projects of <b>{email}</b> until you disconnect it in the account
				menu.
			</p>
			{#if asked.includes(WRITE)}
				<fieldset disabled={busy}>
					<legend>It can</legend>
					<label
						><input type="radio" bind:group={access} value="write" /> Read and change them</label
					>
					<label><input type="radio" bind:group={access} value="read" /> Only read them</label>
				</fieldset>
			{:else}
				<p>It can only read them.</p>
			{/if}
			<p class="hint">
				Only continue if you started this yourself. You will go back to <b>{goesTo}</b>.
			</p>
			<div class="buttons">
				<button class="btn" onclick={() => answer(false)} disabled={busy}>Cancel</button>
				<button class="btn primary" onclick={() => answer(true)} disabled={busy}>Connect</button>
			</div>
		{/if}
		{#if error}<p class="err" role="alert">{error}</p>{/if}
	</div>
</main>

<style>
	.connect {
		min-height: 100%;
		display: grid;
		place-items: center;
		padding: 24px 16px;
	}
	.connect-card {
		width: min(400px, 100%);
		display: flex;
		flex-direction: column;
		gap: 12px;
		background: var(--card);
		border: 1px solid var(--line);
		border-radius: 14px;
		box-shadow: var(--shadow);
		padding: 22px;
		overflow-wrap: anywhere;
	}
	.brand {
		padding: 0;
	}
	h1 {
		margin: 0;
		font-size: 19px;
	}
	p {
		margin: 0;
	}
	fieldset {
		margin: 0;
		padding: 0;
		border: 0;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	legend {
		padding: 0 0 6px;
		color: var(--muted);
	}
	.hint {
		font-size: 13px;
		color: var(--muted);
	}
	.buttons {
		display: flex;
		justify-content: flex-end;
		gap: 8px;
	}
	.btn:disabled {
		opacity: 0.6;
		cursor: default;
	}
	.err {
		color: var(--danger);
		font-size: 13.5px;
	}
</style>
