<script lang="ts">
	import { FeatureFlag, ProfileName, SignOutButton } from '@nebulr-group/bridge-svelte';
</script>

<h1 data-testid="account">Signed in as <ProfileName /></h1>
<FeatureFlag key="beta-reports">
	<p>Beta reports</p>
</FeatureFlag>
<SignOutButton />
