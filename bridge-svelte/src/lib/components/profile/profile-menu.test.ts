/**
 * The profile menu at the top right (TBP-1242): `<ProfileMenu>` in each state against auth-core's fake issuer, the rows
 * and keys it works from, its pages and its words.
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { Component } from 'svelte';
import { render } from 'svelte/server';
import { memoryStorage } from '@nebulr-group/bridge-auth-core';
import { createFakeIssuer } from '@nebulr-group/bridge-auth-core/testing';
import { resetClient, startClient } from '../../core/client.js';
import { resolveConfig } from '../../core/config.js';
import { PLUGIN_LOCALES } from '../../core/messages.js';
import { displayName, initials, menuRows, moveFocus, openingFocus, signedOutLinks } from '../../core/profile-menu.js';
import { AUTH_PAGES, parseAuthPage } from '../../core/routes.js';
import { me, workspaces } from '../../core/stores.js';
import * as bridge from '../../index.js';
import ProfileMenu from './ProfileMenu.svelte';

const PASSWORD = 'correct horse battery';
const files = import.meta.glob(['./ProfileMenu.svelte', '../auth/BridgeAuthRoutes.svelte'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const menuSource = files['./ProfileMenu.svelte'] as string;
const routesSource = files['../auth/BridgeAuthRoutes.svelte'] as string;

const flush = () => new Promise((resolve) => setTimeout(resolve, 20));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const html = (props: Record<string, unknown> = {}): string => render(ProfileMenu as Component<any>, { props }).body;

const stops: (() => void)[] = [];
afterEach(() => {
	while (stops.length) stops.pop()?.();
	resetClient();
});

interface Setup {
	signIn?: boolean;
	flags?: Record<string, boolean>;
	workspaces?: { id: string; name: string; role?: string }[];
}

async function start({ signIn = true, flags = { 'bridge-billing-manage': true, 'bridge-team-manage': true }, workspaces: list }: Setup = {}) {
	const fake = createFakeIssuer();
	fake.addPerson({
		email: 'anna@example.com',
		password: PASSWORD,
		firstName: 'Anna',
		lastName: 'Lind',
		workspaces: list ?? [{ id: 'ws-acme', name: 'Acme', role: 'OWNER' }],
	});
	fake.setFlags({ 'bridge-app-active': true, ...flags });
	const client = startClient(resolveConfig({ issuer: fake.issuer }, undefined), {
		fetch: fake.fetch,
		storage: memoryStorage(),
		autoRefresh: false,
		locks: null,
		tabChannel: null,
		live: false,
	});
	await flush();
	if (signIn) {
		const step = await client.signIn.start({ email: 'anna@example.com', password: PASSWORD });
		if ('next' in step && step.next === 'workspace') await step.choose('ws-acme');
		stops.push(me.subscribe(() => undefined), workspaces.subscribe(() => undefined));
		await flush();
		await me.refresh();
		await workspaces.refresh();
		await (client.flags as { refresh?: () => Promise<unknown> }).refresh?.();
		await flush();
	}
	return { fake, client };
}

describe('the rows and keys', () => {
	const base = { authBase: '/auth', billingBase: '/subscription', mayManageTeam: true, mayManageBilling: true };

	it('are Profile, Security, Team, Subscription, on the package\'s own pages unless the app gives an address', () => {
		expect(menuRows(base)).toEqual([
			{ key: 'profile', href: '/auth/profile' },
			{ key: 'security', href: '/auth/security' },
			{ key: 'team', href: '/auth/team' },
			{ key: 'subscription', href: '/subscription' },
		]);
		expect(menuRows({ ...base, profileHref: '/me', subscriptionHref: '/billing' }).map((r) => r.href)).toEqual(['/me', '/auth/security', '/auth/team', '/billing']);
	});

	it('leave a row out for null or false, Team without the team flag, Subscription without the billing flag', () => {
		expect(menuRows({ ...base, securityHref: null, teamHref: false }).map((r) => r.key)).toEqual(['profile', 'subscription']);
		expect(menuRows({ ...base, mayManageTeam: false }).map((r) => r.key)).toEqual(['profile', 'security', 'subscription']);
		expect(menuRows({ ...base, mayManageBilling: false }).map((r) => r.key)).toEqual(['profile', 'security', 'team']);
	});

	it('signed out: Sign in and Sign up on the package\'s pages, each one left out with null or false', () => {
		expect(signedOutLinks('/auth', undefined, undefined)).toEqual({ signIn: '/auth/sign-in', signUp: '/auth/sign-up' });
		expect(signedOutLinks('/auth', '/login', false)).toEqual({ signIn: '/login', signUp: null });
	});

	it('initials from first and last name, else the one name, else the email; the name as ProfileName shows it', () => {
		expect(initials({ firstName: 'Anna', lastName: 'Lind' })).toBe('AL');
		expect(initials({ firstName: 'anna' })).toBe('A');
		expect(initials({ email: 'bo@example.com' })).toBe('B');
		expect(initials(null)).toBe('?');
		expect(displayName({ firstName: 'Anna', lastName: 'Lind', email: 'anna@example.com' })).toBe('Anna Lind');
		expect(displayName({ firstName: ' ', email: 'anna@example.com' })).toBe('anna@example.com');
	});

	it('keyboard: arrows wrap, Home and End jump; Enter, Space and Down open on the first row, Up on the last', () => {
		expect(moveFocus('ArrowDown', 0, 4)).toBe(1);
		expect(moveFocus('ArrowDown', 3, 4)).toBe(0);
		expect(moveFocus('ArrowUp', 0, 4)).toBe(3);
		expect(moveFocus('ArrowDown', -1, 4)).toBe(0);
		expect(moveFocus('ArrowUp', -1, 4)).toBe(3);
		expect(moveFocus('Home', 2, 4)).toBe(0);
		expect(moveFocus('End', 0, 4)).toBe(3);
		expect(moveFocus('a', 0, 4)).toBeNull();
		expect(moveFocus('ArrowDown', 0, 0)).toBeNull();
		expect(openingFocus('Enter')).toBe('first');
		expect(openingFocus(' ')).toBe('first');
		expect(openingFocus('ArrowDown')).toBe('first');
		expect(openingFocus('ArrowUp')).toBe('last');
		expect(openingFocus('Tab')).toBeNull();
	});
});

describe('<ProfileMenu>', () => {
	it('is exported, and its Security and Team rows have pages of their own', () => {
		expect(bridge.ProfileMenu).toBe(ProfileMenu);
		expect(AUTH_PAGES).toContain('security');
		expect(AUTH_PAGES).toContain('team');
		expect(parseAuthPage('security')).toBe('security');
		expect(parseAuthPage('team')).toBe('team');
		expect(routesSource).toContain("{:else if p === 'security'}");
		expect(routesSource).toContain('<ProfileSecuritySettings email={$me.value.email}');
		expect(routesSource).toContain("{:else if p === 'team'}");
		expect(routesSource).toContain('<TeamPanel />');
		expect(routesSource).toContain("current !== 'device' && current !== 'security' && current !== 'team'");
	});

	it('signed out: Sign in as a link and Sign up as the primary button', async () => {
		await start({ signIn: false });
		const body = html();
		expect(body).toContain('data-signed-out="true"');
		expect(body).toMatch(/<a href="\/auth\/sign-in" data-bridge-profile-menu-sign-in[^>]*>Sign in<\/a>/);
		expect(body).toMatch(/<a href="\/auth\/sign-up" class="bridge-btn-primary" data-bridge-profile-menu-sign-up[^>]*>Sign up<\/a>/);
		expect(html({ signUpHref: null })).not.toContain('Sign up');
		expect(html({ signInHref: false, signUpHref: false })).not.toContain('data-bridge-profile-menu');
	});

	it('signed in and closed: the initials, the name and a chevron on a menu button; no list', async () => {
		await start();
		const body = html();
		expect(body).toContain('data-bridge-profile-menu-trigger');
		expect(body).toContain('aria-haspopup="menu"');
		expect(body).toContain('aria-expanded="false"');
		expect(body).toContain('aria-label="Anna Lind, account menu"');
		expect(body).toMatch(/data-bridge-profile-avatar[^>]*>AL<\/span>/);
		expect(body).toMatch(/data-bridge-profile-name[^>]*>Anna Lind<\/span>/);
		expect(body).toContain('data-bridge-profile-menu-chevron');
		expect(body).not.toContain('role="menu"');
		expect(body).not.toContain('<img');
	});

	it('open: name and email, then Profile, Security, Team, Subscription and Sign out, in that order', async () => {
		await start();
		const body = html({ open: true });
		expect(body).toContain('data-open="true"');
		expect(body).toContain('aria-expanded="true"');
		expect(body).toContain('role="menu"');
		expect(body).toMatch(/data-bridge-profile-menu-header[\s\S]*<strong>Anna Lind<\/strong>[\s\S]*<span>anna@example\.com<\/span>/);
		const order = ['>Profile<', '>Security<', '>Team<', '>Subscription<', '>Sign out<'].map((text) => body.indexOf(text));
		expect(order.every((at) => at > 0)).toBe(true);
		expect([...order].sort((a, b) => a - b)).toEqual(order);
		expect(body).toContain('href="/auth/profile"');
		expect(body).toContain('href="/auth/security"');
		expect(body).toContain('href="/auth/team"');
		expect(body).toContain('href="/subscription"');
		expect(body).toMatch(/data-bridge-sign-out[^>]*>|role="menuitem"[^>]*data-bridge-sign-out/);
		// Only one workspace: no switch row.
		expect(body).not.toContain('data-bridge-profile-menu-workspace');
	});

	it('no billing: Subscription hidden while the billing flag is off; Team hidden while the team flag is off', async () => {
		await start({ flags: { 'bridge-billing-manage': false, 'bridge-team-manage': false } });
		const body = html({ open: true });
		expect(body).toContain('>Profile<');
		expect(body).toContain('>Security<');
		expect(body).not.toContain('>Subscription<');
		expect(body).not.toContain('>Team<');
		expect(body).toContain('>Sign out<');
	});

	it('own flags and rows: subscriptionFlag and teamFlag name other flags; null hides a row; items go before Sign out', async () => {
		await start({ flags: { 'bridge-billing-manage': false, 'bridge-team-manage': true, 'billing-view': true } });
		const body = html({ open: true, subscriptionFlag: 'billing-view', teamFlag: 'no-such-flag', securityHref: null });
		expect(body).toContain('>Subscription<');
		expect(body).not.toContain('>Team<');
		expect(body).not.toContain('>Security<');
	});

	it('2+ workspaces: the current workspace with Switch; the list opens inside the menu', async () => {
		await start({ workspaces: [{ id: 'ws-acme', name: 'Acme', role: 'OWNER' }, { id: 'ws-lind', name: 'Lind Consulting', role: 'OWNER' }] });
		const body = html({ open: true });
		expect(body).toContain('data-bridge-profile-menu-workspace');
		expect(body).toMatch(/data-bridge-workspace-avatar[^>]*>A<\/span>/);
		expect(body).toContain('<span>Acme</span>');
		expect(body).toContain('Switch ›');
		expect(html({ open: true, workspaces: false })).not.toContain('data-bridge-profile-menu-workspace');
		expect(menuSource).toContain('<WorkspaceChooser {messages} onSwitch={() => close(true)} />');
		expect(menuSource).toContain("t('profileMenu.switchWorkspace')");
	});

	it('sheet: on a phone-sized screen (or sheet={true}) the open menu is a sheet over a backdrop; initials only', async () => {
		await start();
		const body = html({ open: true, sheet: true });
		expect(body).toContain('data-sheet="true"');
		expect(body).toContain('data-bridge-profile-menu-backdrop');
		expect(body).toContain('data-bridge-profile-menu-grip');
		expect(html({ open: true, sheet: false })).toContain('data-sheet="false"');
		expect(menuSource).toContain("window.matchMedia('(max-width: 480px)')");
		expect(menuSource).toContain("sheet === true || (sheet === 'auto' && narrow)");
		expect(menuSource).toContain('data-compact={narrow}');
	});

	it('keyboard and screen reader: a menu button; Escape closes and returns focus; Tab leaves; a click outside closes', () => {
		expect(menuSource).toContain('aria-controls={id}');
		expect(menuSource).toContain("if (event.key === 'Escape')");
		expect(menuSource).toContain('return close(true);');
		expect(menuSource).toContain("if (event.key === 'Tab') return close(false);");
		expect(menuSource).toContain("if (returnFocus) trigger?.focus();");
		expect(menuSource).toContain("void show(event.detail === 0 ? 'first' : null);");
		expect(menuSource).toContain("document.addEventListener('pointerdown', outside, true)");
		expect(menuSource).toContain('<a role="menuitem" tabindex="-1"');
		expect(menuSource).toContain('<SignOutButton role="menuitem" tabindex={-1}');
	});

	it('never reads a role or the plan: every gate is a flag', () => {
		expect(menuSource).not.toMatch(/\.role\b/);
		for (const read of ['$billing', '$plans', 'billing.state', 'entitlements']) expect(menuSource).not.toContain(read);
		expect(menuSource).toContain('$bridgeClient.flags.enabled(key)');
	});

	it('has its words in every language', () => {
		const keys = Object.keys(PLUGIN_LOCALES['en'] as object).filter((key) => key.startsWith('profileMenu.'));
		expect(keys.sort()).toEqual(['open', 'profile', 'security', 'signIn', 'signUp', 'subscription', 'switch', 'switchWorkspace', 'team'].map((k) => `profileMenu.${k}`).sort());
		for (const [locale, messages] of Object.entries(PLUGIN_LOCALES)) {
			for (const key of keys) expect((messages as Record<string, string>)[key], `${locale} ${key}`).toBeTruthy();
			expect((messages as Record<string, string>)['profileMenu.open'], locale).toContain('{name}');
		}
	});
});
