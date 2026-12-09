<!--
  Every billing page from one file:

    src/routes/subscription/[...bridge]/+page.svelte
    <BridgeBillingRoutes />

  Serves, under `billing.base`:
    (the base)  the current plan, "Manage billing", "Add a card" while the
                workspace waits for one, this period's usage, the add-ons the
                app sells, the plans to change to, the billing details and
                the invoices
    invoices/<id>  one invoice's billing details, printable (not an invoice)
    plan        the paywall: where the route guard sends a workspace whose app
                is not active. Once a plan is active it goes on to the page the
                person was headed for.
    success     where checkouts of earlier versions returned: it goes on to the
                subscription page, with the checkout's details kept
    error       where a failed checkout lands
  Checkout returns to the subscription page itself, which confirms the payment
  there ("You're on Pro now") and shows the plan. A return from checkout is
  confirmed on any of the first three. An unknown page gets the app's own 404.
  Every page has a "Back" link to the app (`billing.back`, or the `back` prop).

  Customising, in rungs:
    1. `--bridge-*` CSS tokens restyle the pages.
    2. `frame(page, content)` replaces everything around the content on every
       page; `heading(page)` replaces each page's heading.
    3. To own one page, create it (`src/routes/subscription/plan/+page.svelte`):
       SvelteKit prefers the specific route, and the other pages keep working.
    4. Headless: PlanPicker, CurrentPlan, SubscriptionStatus,
       BillingPortalButton, AddCardButton, CurrentUsage, NextInvoice, Addons,
       BillingDetails, Invoices,
       InvoicePrint, CheckoutNotice and the `billing` and `plans` stores.
  `invoices`, `billingDetails`, `addCard`, `usage`, `nextInvoice` and `addons` set to false
  leave those sections off the subscription page.
-->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { readReturnTo, STANDARD_FLAGS } from '@nebulr-group/bridge-auth-core';
  import { peekConfig } from '../../core/client.js';
  import { flag } from '../../core/flags.js';
  import { translator, type BridgeMessageKey } from '../../core/i18n.js';
  import { billingInvoiceId, parseBillingPage, ROUTE_PARAM, type BillingPage } from '../../core/routes.js';
  import Spinner from '../shared/Spinner.svelte';
  import AddCardButton from './AddCardButton.svelte';
  import Addons from './Addons.svelte';
  import BillingDetails from './BillingDetails.svelte';
  import CheckoutNotice from './CheckoutNotice.svelte';
  import CurrentPlan from './CurrentPlan.svelte';
  import CurrentUsage from './CurrentUsage.svelte';
  import NextInvoice from './NextInvoice.svelte';
  import InvoicePrint from './InvoicePrint.svelte';
  import Invoices from './Invoices.svelte';
  import PlanPicker from './PlanPicker.svelte';

  interface Props {
    /** Replaces everything around the content, on every page. */
    frame?: Snippet<[BillingPage, Snippet]>;
    /** Replaces each page's heading. */
    heading?: Snippet<[BillingPage]>;
    /** Where the "Back" link goes, or `false` for no link. @default `billing.back`, else '/' */
    back?: string | false;
    /** Confirm and announce a return from checkout. `false` leaves it to your own CheckoutNotice. @default true */
    checkoutNotice?: boolean;
    /** Show the invoices on the subscription page. @default true */
    invoices?: boolean;
    /** Show the billing details (the buyer on invoices) on the subscription page. @default true */
    billingDetails?: boolean;
    /** Show "Add a card" while the workspace waits for a card. @default true */
    addCard?: boolean;
    /** The app's name, where the billing details say who sends invoices. @default 'the app' */
    appName?: string;
    /** Show the add-ons the app sells, with Add and Remove, on the subscription page (none sold: nothing shows). @default true */
    addons?: boolean;
    /** Show this period's usage of each metric the plan counts, with its cost (nothing counted: nothing shows). @default true */
    usage?: boolean;
    /** The metrics' names on the usage card, by key, such as `{ qr_codes: 'QR codes' }`, over their names in Bridge. @default the metric's name in Bridge, else the key as words */
    usageLabels?: Readonly<Record<string, string>>;
    /** Show what the next invoice comes to so far, under the usage (nothing billed: nothing shows). @default true */
    nextInvoice?: boolean;
  }

  let { frame, heading, back, checkoutNotice = true, invoices = true, billingDetails = true, addCard = true, appName, addons = true, usage = true, usageLabels, nextInvoice = true }: Props = $props();

  const t = translator();
  const config = peekConfig();
  const base = config?.billingBase ?? '/subscription';
  const manageHref = base || '/';
  const appActive = flag(config?.flagKeys.appActive ?? STANDARD_FLAGS.appActive);

  const current = $derived(parseBillingPage(page.params[ROUTE_PARAM]));
  const invoiceId = $derived(billingInvoiceId(page.params[ROUTE_PARAM]));
  const returnTo = $derived(readReturnTo(page.url.href, config?.returnToParam) ?? config?.afterSignIn ?? '/');
  // The "Back" link: the page the person was headed for when it is in the address, else the app's home.
  const backHref = $derived.by(() => {
    if (current === 'invoice') return manageHref;
    if (back === false || (back === undefined && config?.billingBack === null)) return null;
    return back ?? readReturnTo(page.url.href, config?.returnToParam) ?? config?.billingBack ?? '/';
  });

  const DEFAULT_HEADINGS: Record<BillingPage, BridgeMessageKey> = {
    manage: 'billing.routes.subscription',
    plan: 'billing.routes.choosePlan',
    success: 'billing.routes.subscription',
    error: 'billing.paymentNotConfirmed',
    invoice: 'billing.routes.invoice',
  };

  // An old checkout's return address, `/subscription/success`: on to the subscription page, with the checkout's details
  // kept so the payment is confirmed there.
  $effect(() => {
    if (current !== 'success') return;
    void goto(`${manageHref}${page.url.search}`, { replaceState: true });
  });

  // On the plan page: once a plan was chosen here and the app is active, go on.
  let chosen = $state(false);
  let leaving = false;

  $effect(() => {
    if (current !== 'plan' || !chosen || !$appActive || leaving) return;
    leaving = true;
    void goto(returnTo, { invalidateAll: true });
  });
</script>

{#snippet body(p: BillingPage)}
  {#if checkoutNotice && p !== 'error' && p !== 'invoice'}
    <CheckoutNotice onConfirmed={p === 'plan' ? () => (chosen = true) : undefined} />
  {/if}
  {#if backHref !== null}
    <a class="bridge-billing-back" href={backHref} data-bridge-billing-back>
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M10 3.5 5.5 8l4.5 4.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
      {t('billing.routes.back')}
    </a>
  {/if}
  {#if heading}
    {@render heading(p)}
  {:else}
    <h1 class="bridge-billing-heading">{t(DEFAULT_HEADINGS[p])}</h1>
  {/if}

  {#if p === 'manage'}
    <p class="bridge-billing-text">{t('billing.routes.manageIntro')}</p>
    <CurrentPlan />
    {#if addCard}
      <AddCardButton class="bridge-billing-action" />
    {/if}
    {#if usage}
      <CurrentUsage labels={usageLabels} />
    {/if}
    {#if nextInvoice}
      <NextInvoice labels={usageLabels} />
    {/if}
    {#if addons}
      <Addons />
    {/if}
    <PlanPicker heading={t('billing.routes.changePlan')} />
    {#if billingDetails}
      <BillingDetails {appName} />
    {/if}
    {#if invoices}
      <Invoices />
    {/if}
  {:else if p === 'invoice' && invoiceId}
    <InvoicePrint id={invoiceId} />
  {:else if p === 'plan'}
    <p class="bridge-billing-text">{t('billing.routes.planIntro')}</p>
    <PlanPicker onChanged={() => (chosen = true)} />
  {:else if p === 'success'}
    <Spinner />
  {:else if p === 'error'}
    <p class="bridge-billing-text">
      {t('billing.routes.errorText')}
    </p>
    <a class="bridge-btn-primary bridge-billing-action" href={manageHref}>{t('billing.routes.backToSubscription')}</a>
  {/if}
{/snippet}

{#if current}
  {@const p = current}
  {#snippet content()}
    {@render body(p)}
  {/snippet}
  <div data-bridge-billing-route={p} style="display: contents">
    {#if frame}
      {@render frame(p, content)}
    {:else}
      <div class="bridge-billing-page">
        {@render content()}
      </div>
    {/if}
  </div>
{/if}

<style>
  /* In the `bridge` layer with the stylesheet, so any CSS of the app wins. */
  @layer bridge {
    .bridge-billing-page {
      display: flex;
      flex-direction: column;
      gap: 1.25rem;
      max-width: var(--bridge-billing-page-width, 60rem);
      margin: 0 auto;
      padding: var(--bridge-billing-page-padding, 3rem 1rem);
    }
  }
</style>
