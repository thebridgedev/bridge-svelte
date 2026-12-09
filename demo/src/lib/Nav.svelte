<script lang="ts">
	import { FeatureFlag, ProfileMenu } from '@nebulr-group/bridge-svelte';
</script>

<!-- The top right is the ready-made profile menu (TBP-1242): Sign in and Sign up signed out; signed in, the person's
     menu with Profile, Security, Team, Subscription and Sign out on the package's own pages. -->
<nav class="nav" data-testid="nav">
	<a href="/" class="nav-brand">Bridge Demo</a>
	<a href="/tickets" class="nav-link">Tickets</a>
	<FeatureFlag key="reports">
		<a href="/reports" class="nav-link" data-testid="nav-reports">Reports</a>
	</FeatureFlag>
	<a href="/settings/team" class="nav-link">Team</a>
	<span class="nav-spacer"></span>
	<ProfileMenu data-testid="profile-menu" />
</nav>

<style>
	.nav {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 1rem;
		padding: 0.75rem 1.5rem;
		border-bottom: 1px solid var(--app-border);
		background: var(--app-surface);
	}
	.nav-brand {
		font-weight: 700;
		color: var(--app-accent);
		text-decoration: none;
	}
	.nav-link {
		color: inherit;
		text-decoration: none;
	}
	.nav-spacer {
		flex: 1;
	}
	@media (max-width: 480px) {
		.nav {
			padding: 0.625rem 1rem;
			gap: 0.75rem;
		}
		.nav-link {
			display: none;
		}
	}
</style>
