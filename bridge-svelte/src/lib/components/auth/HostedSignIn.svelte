<!--
  Hosted mode (`hosted` in the config), the sign-in page: starts a sign-in
  request at Bridge and sends the browser to the page Bridge hosts for the
  app. `HostedCallback` finishes it when the person comes back.
-->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { onDestroy, onMount } from 'svelte';
  import { page } from '$app/state';
  import { BridgeError, readReturnTo, stashReturnTo } from '@nebulr-group/bridge-auth-core';
  import { hostedPageOn, startServerSignIn } from '../../core/server-sign-in.js';
  import { getBridge, peekConfig } from '../../core/client.js';
  import { leaveFor } from '../../core/leave.js';
  import type { BridgeMessages } from '../../core/config.js';
  import { errorMessage, translator } from '../../core/i18n.js';
  import AuthFormWrapper from '../shared/AuthFormWrapper.svelte';
  import Alert from '../shared/Alert.svelte';
  import Spinner from '../shared/Spinner.svelte';

  interface Props {
    headingSnippet?: Snippet;
    messages?: BridgeMessages;
    /** Open Bridge's page on its sign-up form. @default 'sign-in' */
    page?: 'sign-in' | 'sign-up';
    /** Where Bridge's page sends the person back. @default the config's `hosted.redirectUri`, else `<origin><auth base>/callback` */
    redirectUri?: string;
  }

  let { headingSnippet, messages, page: form = 'sign-in', redirectUri: given = undefined }: Props = $props();
  const t = $derived(translator(messages));
  const config = peekConfig();
  let failure = $state<string | null>(null);
  // A page left in this tab without a reload (back, a link) stops asking for the hosted page again.
  let stopLeaving: (() => void) | null = null;
  onDestroy(() => stopLeaving?.());

  onMount(async () => {
    try {
      // Server session mode (TBP-1318): the app's server starts the sign-in on Bridge's page and finishes it at its callback.
      if (config?.serverSession) {
        const started = await startServerSignIn(config.serverSession, readReturnTo(page.url.href, config.returnToParam) ?? config.afterSignIn);
        const to = hostedPageOn(started, form);
        if (to === null) throw new BridgeError('misconfigured', 'Bridge lists no hosted sign-in page for this app.');
        stopLeaving = leaveFor(to);
        return;
      }
      const hosted = config?.hosted ?? {};
      const redirectUri = given ?? hosted.redirectUri ?? new URL(`${config?.authBase ?? '/auth'}/callback`, location.origin).toString();
      // Where to go once signed in survives the trip to Bridge's page, in this tab.
      stashReturnTo(readReturnTo(page.url.href, config?.returnToParam));
      // Asked again while this page is still here: WebKit sometimes never finishes the hop to the hosted page (TBP-987, core/leave.ts).
      stopLeaving = leaveFor(await getBridge().hosted.start({ redirectUri, ...(form === 'sign-up' ? { page: 'sign-up' as const } : {}), ...(hosted.linkAddress === undefined ? {} : { linkAddress: hosted.linkAddress }) }));
    } catch (error) {
      failure = errorMessage(error, t, 'error.unavailable');
    }
  });
</script>

{#if failure === null}
  <AuthFormWrapper heading={null} data-bridge-hosted="starting">
    <div class="bridge-auth-settling" data-bridge-auth-settling>
      <Spinner size={24} />
    </div>
  </AuthFormWrapper>
{:else}
  <AuthFormWrapper heading={t('login.heading')} {headingSnippet} data-bridge-hosted="failed">
    <Alert variant="error">{failure}</Alert>
  </AuthFormWrapper>
{/if}
