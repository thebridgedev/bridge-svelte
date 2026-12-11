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

  it('knows Live\'s config and the realtime status report, at the root and under /legacy (TBP-1279)', () => {
    for (const base of [API, `${API}/legacy`]) {
      expect(isCredentialFreeBridgeRoute(`${API}/legacy/realtime/config`, base)).toBe(true);
      expect(isCredentialFreeBridgeRoute(`${API}/legacy/account/auth/realtime-status`, base)).toBe(true);
      expect(isCredentialFreeBridgeRoute(`${API}/legacy/account/auth/app-config`, base)).toBe(false);
      expect(isCredentialFreeBridgeRoute(`${API}/legacy/cloud-views/flags/bulkEvaluate/app1`, base)).toBe(false);
    }
    expect(isCredentialFreeBridgeRoute(`${API}/realtime/config`, API)).toBe(true);
    expect(isCredentialFreeBridgeRoute(`${API}/account/auth/realtime-status`, API)).toBe(true);
    expect(isCredentialFreeBridgeRoute(`${API}/account/auth/realtime-status/x`, API)).toBe(false);
  });

  it('adds no Authorization to Live\'s config or the realtime status report, root or /legacy base', async () => {
    for (const base of [API, `${API}/legacy`]) {
      const sent: Array<string | null> = [];
      const fetchFn = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        sent.push(new Headers(init?.headers).get('Authorization'));
        return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
      });
      const wrapped = wrapFetchWithBridgeAuth(fetchFn as unknown as typeof fetch, base);
      await wrapped(`${API}/legacy/realtime/config`);
      await wrapped(`${API}/legacy/account/auth/realtime-status`, { method: 'POST', headers: { 'x-app-id': 'app1' }, body: '{}' });
      await wrapped(`${API}/legacy/cloud-views/flags/bulkEvaluate/app1`, { method: 'POST', body: '{}' });
      expect(sent).toEqual([null, null, 'Bearer tok']);
    }
    const rootSent: Array<string | null> = [];
    const rootFetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      rootSent.push(new Headers(init?.headers).get('Authorization'));
      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    const rootWrapped = wrapFetchWithBridgeAuth(rootFetch as unknown as typeof fetch, API);
    await rootWrapped(`${API}/realtime/config`);
    await rootWrapped(`${API}/account/auth/realtime-status`, { method: 'POST', body: '{}' });
    expect(rootSent).toEqual([null, null]);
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
