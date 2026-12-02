<!-- Rung 4: no Bridge components at all, only the client. -->
<script lang="ts">
	import { getBridge, errorMessage, translator, session } from '@nebulr-group/bridge-svelte';

	let email = $state('');
	let password = $state('');
	let message = $state<string | null>(null);

	let setupSent = $state(false);

	/** A link to set up a passkey on this device, from the client alone (the sign-in form offers none since TBP-1054). */
	async function requestSetupLink() {
		message = null;
		try {
			await getBridge().passkeys.setupLink.request(email.trim());
			setupSent = true;
		} catch (error) {
			message = errorMessage(error, translator());
		}
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		message = null;
		try {
			const step = await getBridge().signIn.start({ email, password });
			if (!step.done && step.next === 'workspace') await step.choose(step.workspaces[0].id);
		} catch (error) {
			message = errorMessage(error, translator());
		}
	}
</script>

<h1>Headless sign-in</h1>
{#if $session.status === 'signed-in'}
	<p data-testid="headless-done">Signed in as {$session.user.email}.</p>
{:else}
	<form onsubmit={submit} data-testid="headless-form">
		<input type="email" name="email" placeholder="Email" bind:value={email} />
		<input type="password" name="password" placeholder="Password" bind:value={password} />
		<button type="submit">Go</button>
		<button type="button" data-testid="headless-passkey-setup-link" onclick={requestSetupLink}>Email me a link to set up a passkey</button>
	</form>
	{#if setupSent}<p data-testid="headless-setup-sent">If this address has an account, a link to set up a passkey is on its way.</p>{/if}
	{#if message}<p role="alert" data-testid="headless-error">{message}</p>{/if}
{/if}
