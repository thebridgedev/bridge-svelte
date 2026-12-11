<script lang="ts">
	import '@nebulr-group/bridge-svelte/styles';
	import { BridgeBootstrap } from '@nebulr-group/bridge-svelte';
	import ReadyMark from '../lib/ReadyMark.svelte';

	let { children } = $props();
</script>

<BridgeBootstrap>
	<ReadyMark />
	<main>{@render children()}</main>
</BridgeBootstrap>
