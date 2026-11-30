<script lang="ts">
	import '@nebulr-group/bridge-svelte/styles';
	import '../app.css';
	import { BridgeBootstrap, BillingNotice } from '@nebulr-group/bridge-svelte';
	import Nav from '$lib/Nav.svelte';
	import ReadyMark from '$lib/ReadyMark.svelte';

	let { children } = $props();
</script>

<BridgeBootstrap>
	<ReadyMark />
	<Nav />
	<BillingNotice />
	<main>{@render children()}</main>
</BridgeBootstrap>
