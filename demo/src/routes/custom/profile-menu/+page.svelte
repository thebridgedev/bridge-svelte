<!-- A customised profile menu (TBP-1242), as in the guide's "Customise the profile menu": two rows renamed, Team and
     the built-in Security row hidden, Security and Help centre added as the app's own rows, purple through the tokens. -->
<script lang="ts">
	import { ProfileMenu } from '@nebulr-group/bridge-svelte';
</script>

<h1>A customised profile menu</h1>

<div class="acme-account" data-testid="custom-profile-menu">
	<ProfileMenu
		teamHref={false}
		securityHref={null}
		messages={{ 'profileMenu.profile': 'My account', 'profileMenu.subscription': 'Plan and invoices' }}
	>
		{#snippet items()}
			<a href="/settings/security" role="menuitem" tabindex="-1" data-bridge-profile-menu-item>Security</a>
			<a href="/help" role="menuitem" tabindex="-1" data-bridge-profile-menu-item>Help centre</a>
		{/snippet}
	</ProfileMenu>
</div>

<style>
	.acme-account {
		--bridge-primary: #7c3aed;
		--bridge-card-radius: 4px;
		display: flex;
		justify-content: flex-end;
		min-height: 24rem;
	}
</style>
