/**
 * The team panel speaks the screen's language (TBP-1247): its texts come from the plugin's catalogue, and the English
 * stays word for word what it was. Rendered on the server renderer, which needs no DOM.
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { Component } from 'svelte';
import { render } from 'svelte/server';
import { setAppCopy } from '../../core/i18n.js';
import { PLUGIN_LOCALES } from '../../core/messages.js';
import { whatOf, whoOf, type WordsEvent } from './activity-words.js';
import ConfirmDialog from './ConfirmDialog.svelte';

const sv = PLUGIN_LOCALES['sv']!;
/** The rendered text without Svelte's markers. */
const html = (component: Component<Record<string, unknown>>, props: Record<string, unknown> = {}) =>
	render(component, { props }).body.replace(/<!--[^>]*-->/g, '');
const escaped = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');

afterEach(() => setAppCopy(undefined, {}));

describe('the team panel in the screen\'s language', () => {
	it('shows the confirm dialog\'s defaults in English, word for word, when the app names no language', () => {
		const body = html(ConfirmDialog as Component<Record<string, unknown>>, { open: true });
		expect(body).toContain('>Confirm</h3>');
		expect(body).toContain('>Are you sure?</p>');
		expect(body).toMatch(/>\s*Cancel\s*</);
	});

	it('shows them in Swedish for a Swedish app, and an app\'s own title still wins', () => {
		setAppCopy('sv', {});
		const body = html(ConfirmDialog as Component<Record<string, unknown>>, { open: true });
		expect(body).toContain(`>${escaped(sv['team.confirm.title'])}</h3>`);
		expect(body).toContain(`>${escaped(sv['team.confirm.message'])}</p>`);
		expect(body).toContain(escaped(sv['team.cancel']));
		expect(sv['team.confirm.message']).not.toBe('Are you sure?');
		expect(html(ConfirmDialog as Component<Record<string, unknown>>, { open: true, title: 'Ta bort Anna?' })).toContain('>Ta bort Anna?</h3>');
	});

	it('words the activity log in the screen\'s language, with the person named in front when someone else did it', () => {
		const joined: WordsEvent = { type: 'accounts.member_joined', actor: { kind: 'service', id: 'accounts' }, data: { user: 'u-anna', firstName: 'Anna', via: 'company_login', role: 'ADMIN' } };
		expect(whatOf(joined)).toBe('Anna joined as Admin');
		expect(whoOf({ type: 'x', actor: { kind: 'app_key', id: null } })).toBe('A key');
		setAppCopy('sv', {});
		const sentence = sv['team.words.joinedAs'].replace('{role}', 'Admin');
		expect(whatOf(joined)).toBe(`Anna ${sentence.charAt(0).toLowerCase()}${sentence.slice(1)}`);
		expect(whoOf({ type: 'x', actor: { kind: 'app_key', id: null } })).toBe(sv['team.words.aKey']);
	});
});
