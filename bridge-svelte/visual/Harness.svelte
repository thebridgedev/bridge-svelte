<script lang="ts">
  import '../src/lib/styles.css';
  import './hosted-frame.css';
  import SignInForm from '../src/lib/components/auth/SignInForm.svelte';
  import SignUpForm from '../src/lib/components/auth/SignUpForm.svelte';
  import ProviderButtons from '../src/lib/components/auth/ProviderButtons.svelte';
  import type { SignInOptions } from '@nebulr-group/bridge-auth-core';

  const q = new URLSearchParams(location.search);
  const scheme = q.get('scheme') ?? 'light';
  const form = q.get('form') ?? 'sign-in';
  // The hosted page's "dark" branding (apps/sign-in branding.ts PALETTES.dark), or Bridge's light defaults.
  const dark = '--bridge-bg:#1e1c2a;--bridge-card-bg:#1e1c2a;--bridge-foreground:#ecebf5;--bridge-muted:#a7a4bd;--bridge-border:#3a3750;--bridge-primary:#818cf8;--bridge-primary-fg:#14131c;color-scheme:dark;';
  // A developer's theme (mockup "How a developer's theme changes them"): navy, amber primary, 14 px corners, Lora.
  const themed = '--bridge-bg:#131a2e;--bridge-card-bg:#131a2e;--bridge-foreground:#f1f5f9;--bridge-muted:#9aa6c0;--bridge-border:#3d4b75;--bridge-primary:#f59e0b;--bridge-primary-fg:#000;--bridge-border-radius:14px;--bridge-font-family:Georgia,serif;color-scheme:dark;';
  document.documentElement.setAttribute('style', scheme === 'dark' ? dark : scheme === 'themed' ? themed : '');
  document.documentElement.dataset.scheme = scheme === 'light' ? 'light' : 'dark';
  const options: SignInOptions = {
    app: { id: 'demo', name: 'Acme' },
    signUp: true,
    methods: ['password', 'magicLink', 'passkeys'],
    social: ['google', 'linkedin', 'facebook', 'github', 'azure', 'apple'],
    companyLogin: true
  } as SignInOptions;
</script>

<main>
  <div class="card">
    {#if form === 'sign-up'}
      <SignUpForm preview={options} />
    {:else if form === 'no-account'}
      <div data-bridge-auth-form><ProviderButtons providers={['google', 'apple', 'azure', 'facebook']} intent="sign-up" wording="sign-up" /></div>
    {:else}
      <SignInForm preview={options} />
    {/if}
  </div>
</main>
