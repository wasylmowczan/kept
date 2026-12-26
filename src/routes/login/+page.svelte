<script lang="ts">
	import { onMount } from 'svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { authClient, authError } from '#lib/auth-client.ts';

	let busy = $state<'google' | 'passkey' | null>(null);
	let error = $state('');

	/** Opens Kept, unless an assistant sent the person here: then the auth client goes on to /connect. */
	function signedIn(data: object) {
		if (!('redirect' in data && data.redirect)) location.replace('/');
	}

	onMount(() => {
		const e = new URLSearchParams(location.search).get('error');
		if (e)
			error =
				e === 'access_denied'
					? 'Google sign-in was cancelled.'
					: e === 'invite_only'
						? 'This Kept is invite-only, and that Google account is not on the list. Ask its owner to add you, or try another account.'
						: 'Sign-in failed. ' + e.replaceAll('_', ' ');
		// Offer saved passkeys in the browser's autofill without a click, where supported.
		if (
			typeof PublicKeyCredential !== 'undefined' &&
			'isConditionalMediationAvailable' in PublicKeyCredential
		) {
			void PublicKeyCredential.isConditionalMediationAvailable().then((ok) => {
				if (ok)
					void authClient.signIn.passkey({ autoFill: true }).then((r) => {
						if (r?.data) signedIn(r.data);
					});
			});
		}
	});

	async function google() {
		busy = 'google';
		error = '';
		const r = await authClient.signIn.social({
			provider: 'google',
			callbackURL: '/',
			errorCallbackURL: '/login'
		});
		if (r?.error) {
			error = authError(r.error, 'Google sign-in is not available right now.');
			busy = null;
		}
	}

	async function withPasskey() {
		busy = 'passkey';
		error = '';
		const r = await authClient.signIn.passkey();
		if (r?.data) return signedIn(r.data);
		error = authError(r?.error, 'No passkey for this site was found on this device.');
		busy = null;
	}
</script>

<svelte:head><title>Sign in · Kept</title></svelte:head>

<main class="login">
	<div class="login-card">
		<div class="brand"><span class="brand-mark"><Icon n="check" /></span>Kept</div>
		<p class="lede">Sign in to see your to-dos on any device.</p>
		<button class="btn primary big" onclick={google} disabled={!!busy}>
			<svg viewBox="0 0 24 24" aria-hidden="true" class="g"
				><path
					fill="currentColor"
					d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.4a4.6 4.6 0 01-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.3zM12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6A10 10 0 0012 22zM6.4 14c-.2-.6-.3-1.3-.3-2s.1-1.4.3-2V7.4H3.1a10 10 0 000 9.2L6.4 14zM12 6c1.5 0 2.8.5 3.8 1.5l2.9-2.9A10 10 0 003.1 7.4L6.4 10C7.2 7.7 9.4 6 12 6z"
				/></svg
			>
			{busy === 'google' ? 'Opening Google…' : 'Continue with Google'}
		</button>
		<button class="btn big" onclick={withPasskey} disabled={!!busy}>
			<Icon n="key" />{busy === 'passkey' ? 'Waiting for your passkey…' : 'Sign in with a passkey'}
		</button>
		<!-- Lets the browser offer saved passkeys as autofill suggestions. -->
		<input
			class="autofill"
			id="passkey-autofill"
			autocomplete="username webauthn"
			aria-hidden="true"
			tabindex="-1"
		/>
		{#if error}<p class="err" role="alert">{error}</p>{/if}
		<p class="hint">
			New here? Continue with Google to create your account, then add a passkey from the account
			menu for faster sign-in.
		</p>
	</div>
</main>

<style>
	.login {
		min-height: 100%;
		display: grid;
		place-items: center;
		padding: 24px 16px;
	}
	.login-card {
		width: min(360px, 100%);
		display: flex;
		flex-direction: column;
		gap: 10px;
		background: var(--card);
		border: 1px solid var(--line);
		border-radius: 14px;
		box-shadow: var(--shadow);
		padding: 22px;
	}
	.brand {
		padding: 0;
	}
	.lede {
		margin: 0 0 6px;
		color: var(--muted);
	}
	.big {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		padding: 10px 12px;
		font-size: 14.5px;
	}
	.btn:disabled {
		opacity: 0.6;
		cursor: default;
	}
	.g {
		width: 18px;
		height: 18px;
	}
	.err {
		margin: 2px 0 0;
		color: var(--danger);
		font-size: 13.5px;
	}
	.hint {
		margin: 6px 0 0;
		font-size: 12.5px;
		color: var(--muted);
	}
	.autofill {
		position: absolute;
		width: 1px;
		height: 1px;
		opacity: 0;
		pointer-events: none;
	}
</style>
