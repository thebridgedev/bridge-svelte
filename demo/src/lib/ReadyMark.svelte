<script lang="ts">
	// The page says when it is ready (TBP-M65): its route's loads have finished and it is drawn, inside the signed-in frame. Bridge's
	// end-to-end tests open a page and wait for html[data-ready] (e2e/helpers/open.ts) instead of guessing with a time. Cleared when a
	// navigation starts, set again (to the path) when it ends; nothing else reads it.
	import { afterNavigate, beforeNavigate } from '$app/navigation';
	import { onMount } from 'svelte';

	const mark = () => document.documentElement.setAttribute('data-ready', location.pathname);
	onMount(mark);
	afterNavigate(mark);
	beforeNavigate(() => document.documentElement.removeAttribute('data-ready'));
</script>
