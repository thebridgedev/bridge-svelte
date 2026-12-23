# Flags and route guards

Every gate in your app is a flag: a page, a link, a button. The flag's rule, set in Bridge, says why it is on for someone: a privilege, a plan feature, a rollout. Your code reads the flag, never the plan, and who sees what can be changed in Bridge, without a deploy. The signed-in person's role and privileges are also available to app code, for display and your own choices. On the page they are never a security check: your server must check again (with a flag or the server Actor's privileges).

A flag Bridge has no result for is off (or gives the fallback you pass), so gates fail closed.

## Guarding routes

```ts
// src/routes/+layout.ts
export const load = bridgeBootstrap({
  rules: [
    { match: '/', public: true },
    { match: '/docs/*', public: true },
    { match: '/reports', featureFlag: 'reports', redirectTo: '/' },
    { match: /^\/admin(\/|$)/, featureFlag: { all: ['admin-area', 'reports'] } },
  ],
});
```

- The first rule whose `match` fits the path decides. `match` is an exact path, a path with `*`, or a RegExp.
- `public: true` opens a route to visitors. Routes no rule matches need a signed-in person, unless `defaultAccess: 'public'`. A public route that no flag gates also skips the sign-in startup work (the stored sign-in, its renewal and the flag results), so marking your landing and marketing pages public is the faster choice: they show at once.
- A sign-in or flag problem at startup never breaks a page, marked or not: the visitor is treated as signed out and flags have their default values. A page that needs sign-in sends the visitor to sign in; a public page shows.
- `featureFlag` names one flag, `{ any: [...] }` or `{ all: [...] }`. While it is off, the person goes to `redirectTo` (default: your home page after sign-in).
- The guard runs again when the session or the flags change, so a flag turned off in Bridge closes an open page within a second.

For one page, in its own load function:

```ts
import { requireFlag } from '@nebulr-group/bridge-svelte';

export const load = async ({ parent }) => {
  await parent();
  await requireFlag('reports', { redirectTo: '/' });
};
```

## Showing and hiding

```svelte
<script lang="ts">
  import { FeatureFlag } from '@nebulr-group/bridge-svelte';
</script>

<FeatureFlag key="reports">
  <a href="/reports">Reports</a>
</FeatureFlag>
```

When a feature is off because the workspace's plan lacks it, `<FeatureFlag upgrade>` shows a small upgrade prompt in its place, which opens the upgrade dialog. For your own wording, use `fallback`:

```svelte
<FeatureFlag key="reports">
  <Reports />
  {#snippet fallback(_value, { reason, entitlement, openUpgrade })}
    {#if reason === 'plan'}<button onclick={openUpgrade}>Upgrade for reports</button>{/if}
  {/snippet}
</FeatureFlag>
```

## In your code

```ts
import { useFlag, flag } from '@nebulr-group/bridge-svelte';

const reports = useFlag('reports');          // reports.value, reports.reason
const theme = flag('theme', 'light');        // a store: $theme
```

`flags` is the store of every result, and `flagsStatus` says whether they have loaded.

## The standard flags

Bridge keeps three flags for every app, and the plugin's own screens gate on them. Their rules are yours to change in Bridge.

| Flag | On means | Used by |
|---|---|---|
| `bridge-billing-manage` | may choose a plan and open the billing portal | the plan picker, the portal button, the upgrade dialog |
| `bridge-team-manage` | may invite, change roles and remove members | the team panel |
| `bridge-app-active` | the app is active for this workspace | the paywall: while it is off, signed-in people go to the plan page |

To gate them on your own flags instead:

```ts
bridgeBootstrap({ flags: { billingManage: 'can-pay', teamManage: 'can-admin', appActive: 'subscribed' } });
```

`canManageBilling()` and `canManageTeam()` give the first two as stores, for your own screens.

## Hints

A rule may read a hint: a fact your app knows, such as "this workspace is in the beta". Hints that decide a route come from two functions, one on the server and one in the browser. `setHints` is for things that change on a page.

The example: a beta dashboard. The flag `dashboard-preview` has the rule `betaEnrolled eq true`, and your database knows which workspaces are in the beta.

```ts
// src/lib/bridge.rules.ts
export const rules = [{ match: '/dashboard-preview', featureFlag: 'dashboard-preview', redirectTo: '/dashboard' }];
```

**On the server** (`hooks.server.ts`). This decides the route before the page loads, and it is the one that protects data:

```ts
import { bridgeHandle } from '@nebulr-group/bridge-svelte/server';
import { rules } from '$lib/bridge.rules';
import { db } from '$lib/server/db';

// Runs for every request a flag rule decides: keep it a quick lookup, cached per workspace.
const beta = new Map<string, { value: boolean; until: number }>();
async function isBetaEnrolled(workspaceId: string): Promise<boolean> {
  const kept = beta.get(workspaceId);
  if (kept !== undefined && kept.until > Date.now()) return kept.value;
  const value = await db.isBetaEnrolled(workspaceId);
  beta.set(workspaceId, { value, until: Date.now() + 60_000 });
  return value;
}

export const handle = bridgeHandle({
  rules,
  session: true,
  hints: async (event, actor) => ({ betaEnrolled: actor?.workspaceId ? await isBetaEnrolled(actor.workspaceId) : false }),
});
```

`actor` is the verified caller, or null for a visitor. The function runs at most once per request, and only when something reads flags. Its answer decides the page and API-route rules, and it is the default hints of `require`, `requireFlag`, `flagsFor` and `locals.bridge.flags()` in that request. Hints you pass to those add to it, and win on the same key.

For a visitor: Signed-out visitors see only flags with no rule; any rule waits for sign-in. Hints change nothing for a visitor. A rule like `{ match: '/api/beta', public: true, featureFlag: 'beta' }` lets a visitor through only while `beta` is on with no rule; when it is off, the route answers 403 `FEATURE_OFF`, as for a signed-in caller.

**In the browser** (`+layout.ts`). This decides the guard for an app without SSR, and what the page shows:

```ts
export const load = bridgeBootstrap({
  rules,
  hints: async ({ workspace }) => ({ betaEnrolled: workspace !== null && (await api.isBetaEnrolled(workspace.id)) }),
});
```

`workspace` is `{ id }`, or null for a visitor. The function is called before the first flag load, so the first route decision already has its answer (the guard waits for it). It is called again at every workspace switch, and the old workspace's hints are dropped at once. Fixed values work too (`hints: { country: 'SE' }`), and also go with the first load.

**On a page**, `getBridge().flags.setHints({ tab: 'charts' })` adds the page's own hints over these, for the page's own flag reads. Each call replaces the page's hints only. It never changes a route decision: the guard reads the results for the app's hints alone (`flags.forRoutes()`).

Rules that always hold:

- **Who the person is always comes from the token.** So does the workspace. Never from a hint.
- **The browser is the visitor's.** Anything a page sends can be changed by the person using it. A route that protects data is decided on the server, with the server's hints.
- **Fail closed.** If a hints function throws or takes longer than `hintsTimeoutMs` (2000 by default), flags are read without your hints: a flag that needs one stays off, so the route is refused. A `[bridge]` warning says so once.
- **Keys starting with `bridge:`** are The Bridge's own facts. They are left out of every hint you give.
