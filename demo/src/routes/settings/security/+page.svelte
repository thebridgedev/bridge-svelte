<!--
  The signed-in person's sign-in security: two-step verification (an authenticator app, recovery codes, remembered devices) and changing
  their password (TBP-848, TBP-851), their passkeys (add, rename, remove) and their password, which they may remove once they have a
  passkey (TBP-861, TBP-862), their connected tools: AI assistants and command-line tools signed in to their account (TBP-854), and deleting
  their account (TBP-985). The ready-made SecuritySettings (with changing the password), PasskeyManager, ConnectedTools and DeleteAccount,
  as an app puts them in its own settings.
-->
<script lang="ts">
	import { ConnectedTools, DeleteAccount, PasskeyManager, SecuritySettings } from "@nebulr-group/bridge-svelte";
</script>

<h1>Security</h1>
<SecuritySettings />
<PasskeyManager />
<ConnectedTools />
<DeleteAccount />
