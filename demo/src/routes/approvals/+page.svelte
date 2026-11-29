<!--
  Approval requests (TBP-876): agents acting for the signed-in person (an AI assistant connected to the app, its CLI)
  ask before a sensitive action, such as sending 230 invoices. The ready-made Approvals, as an app puts it in its own
  pages: each request names the agent, the action and the workspace, with Approve and Deny.
-->
<script lang="ts">
	import { Approvals } from "@nebulr-group/bridge-svelte";
</script>

<h1>Approvals</h1>
<Approvals />
