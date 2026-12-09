// TBP-1229 — Bridge 2027's forgot-password step takes no credential and refuses one, so the
// fetch wrapper never adds the person's token there (auth-core 0.8.1's team panel calls it).
import { describe, expect, it, vi } from 'vitest';

vi.mock('./bridge-instance.js', async () => {
  const { writable } = await import('svelte/store');
  return { tokenStore: writable(null), getBridgeAuth: () => ({ getTokens: () => ({ accessToken: 'tok' }) }) };
});
vi.mock('../client/stores/config.store.js', () => ({ getConfig: () => ({}) }));

import { isCredentialFreeBridgeRoute, wrapFetchWithBridgeAuth } from './bridge-fetch.js';

const API = 'https://api.example.test';

describe('bridge fetch wrapper — credential-free Bridge 2027 routes', () => {
  it('also knows discovery, key sets, Live config and today\'s sign-in steps (TBP-918)', () => {
    expect(isCredentialFreeBridgeRoute(`${API}/identity-access/apps/app1/.well-known/openid-configuration`)).toBe(true);
    expect(isCredentialFreeBridgeRoute(`${API}/v2/identity-access/apps/app1/jwks.json`)).toBe(true);
    expect(isCredentialFreeBridgeRoute(`${API}/auth/token`, API)).toBe(true);
    expect(isCredentialFreeBridgeRoute(`${API}/auth/authenticate`, API)).toBe(true);
    expect(isCredentialFreeBridgeRoute(`${API}/realtime/config`, API)).toBe(true);
    expect(isCredentialFreeBridgeRoute('https://host.test/base/auth/token', 'https://host.test/base')).toBe(true);
    expect(isCredentialFreeBridgeRoute(`${API}/billing/state`, API)).toBe(false);
    expect(isCredentialFreeBridgeRoute(`${API}/account/auth/app-config`, API)).toBe(false);
    expect(isCredentialFreeBridgeRoute(`${API}/v2/accounts/authors`, API)).toBe(false);
  });

  it('knows the forgot-password step', () => {
    expect(isCredentialFreeBridgeRoute(`${API}/v2/identity-access/apps/app1/password/forgot`)).toBe(true);
    expect(isCredentialFreeBridgeRoute(`${API}/identity-access/apps/app1/password/forgot`)).toBe(true);
    expect(isCredentialFreeBridgeRoute(`${API}/v2/accounts/members`)).toBe(false);
    expect(isCredentialFreeBridgeRoute(`${API}/v2/identity-access/apps/app1/password/forgot/verify`)).toBe(false);
    expect(isCredentialFreeBridgeRoute('not a url')).toBe(false);
  });

  it('sends no token there, and the token everywhere else on the API', async () => {
    const sent: Array<string | null> = [];
    const base = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      sent.push(new Headers(init?.headers).get('Authorization'));
      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    const wrapped = wrapFetchWithBridgeAuth(base as unknown as typeof fetch, API);
    await wrapped(`${API}/v2/identity-access/apps/app1/password/forgot`, { method: 'POST', body: '{}' });
    await wrapped(`${API}/v2/accounts/members`);
    await wrapped(`${API}/identity-access/apps/app1/.well-known/openid-configuration`);
    await wrapped(`${API}/auth/token`, { method: 'POST', body: '{}' });
    expect(sent).toEqual([null, 'Bearer tok', null, null]);
  });
});
