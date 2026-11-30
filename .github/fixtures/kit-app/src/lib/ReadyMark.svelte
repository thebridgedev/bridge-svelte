<script lang="ts">
	// The page says when it is ready, as in Bridge's own demo: the smoke test waits for html[data-ready], never for a time.
	import { afterNavigate, beforeNavigate } from '$app/navigation';
	import { onMount } from 'svelte';

	const mark = () => document.documentElement.setAttribute('data-ready', location.pathname);
	onMount(mark);
	afterNavigate(mark);
	beforeNavigate(() => document.documentElement.removeAttribute('data-ready'));
</script>
