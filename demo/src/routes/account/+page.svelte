<script lang="ts">
	let { data } = $props();
</script>

<h1>Your account</h1>
<p data-testid="account-email">Signed in as {data.email}</p>
<p data-testid="account-workspace">Workspace: {data.workspace}</p>
