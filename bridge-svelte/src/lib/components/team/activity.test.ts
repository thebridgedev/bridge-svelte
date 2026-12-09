import { describe, expect, it } from 'vitest';
import { activityCsv, activitySearch, activityWhen, dayEnd, dayStart } from './activity.js';
import { personWord, roleWord, whatOf, whoOf, type WordsEvent, type WordsLookup } from './activity-words.js';
import { PLUGIN_EN } from '../../core/messages.js';

/** The team panel's Activity tab (TBP-73): the workspace's audit log in plain words. */

const files = import.meta.glob('./*.svelte', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const panel = files['./TeamPanel.svelte'] as string;
const list = files['./ActivityList.svelte'] as string;

const ANNA = 'u-anna';
const BOB = 'u-bob';
const lookup: WordsLookup = {
	person: (id) => ({ [ANNA]: 'Anna Berg', [BOB]: 'Bob Lind' })[id] ?? null,
	role: (key) => ({ VIEWER: 'Viewer' })[key] ?? null,
	key: (id) => ({ 'k-1': 'prod-backend' })[id] ?? null,
};
const by = (actor: string | null, type: string, data: Record<string, unknown> = {}): WordsEvent => ({ type, actor: actor === null ? { kind: 'service', id: 'accounts' } : { kind: 'person', id: actor }, data });

describe('the Activity tab', () => {
	it('is off unless the app turns it on, and sits after Invites', () => {
		expect(panel).toMatch(/showActivityTab = false,/);
		// Only to those who may read the workspace's activity: the auditRead flag (TBP-1098), never a role.
		expect(panel).toMatch(/showActivityTab && \$canRead && \(\{ id: 'activity', label: t\('team\.tab\.activity'\) \} as Tab\)/);
		expect(panel).toMatch(/const canRead = canReadActivity\(\);/);
		expect(panel).not.toMatch(/\brole\s*===|privileges\./);
		expect(panel.indexOf("id: 'invites'")).toBeLessThan(panel.indexOf("id: 'activity'"));
		expect(panel).toMatch(/<ActivityList \{onError\} \/>/);
	});

	it("is titled by the scope Bridge answered, never by the person's role or privileges", () => {
		expect(list).toMatch(/scope === 'own' \? t\('team\.activity\.own'\) : t\('team\.activity\.workspace'\)/);
		expect([PLUGIN_EN['team.activity.own'], PLUGIN_EN['team.activity.workspace']]).toEqual(['Your Activity', 'Workspace Activity']);
		expect(list).toMatch(/getBridge\(\)\.activity\.list\(/);
		expect(list).not.toMatch(/audit:read|\.privileges|\.role\b/);
	});

	it('shows When, Who and What, a search box and "Show more" while Bridge has more', () => {
		for (const key of ['when', 'who', 'what']) expect(list).toContain(`<th>{t('team.activity.${key}')}</th>`);
		expect([PLUGIN_EN['team.activity.when'], PLUGIN_EN['team.activity.who'], PLUGIN_EN['team.activity.what']]).toEqual(['When', 'Who', 'What']);
		expect(list).toContain("placeholder={t('team.activity.searchPlaceholder')}");
		expect(PLUGIN_EN['team.activity.searchPlaceholder']).toBe('Search by name, email or event');
		expect(list).toMatch(/\{#if next !== null\}/);
		expect(list).toMatch(/cursor: append \? \(next \?\? undefined\) : undefined/);
	});
});

describe('the audit log in plain words', () => {
	it("says what Bridge's own events mean", () => {
		expect(whatOf(by(ANNA, 'identity.signed_in', { user: ANNA, kind: 'browser' }), lookup)).toBe('Signed in');
		expect(whatOf(by(BOB, 'identity.signed_in', { user: BOB, kind: 'cli' }), lookup)).toBe('Signed in with the CLI');
		expect(whatOf(by(BOB, 'identity.signed_in', { user: BOB, kind: 'assistant' }), lookup)).toBe('Signed in with an AI assistant');
		expect(whatOf(by(BOB, 'identity.signed_out', { user: BOB, reason: 'signed_out', kind: 'browser' }), lookup)).toBe('Signed out');
		expect(whatOf(by(ANNA, 'identity.signed_out', { user: BOB, reason: 'connection_ended', kind: 'cli' }), lookup)).toBe("Ended Bob Lind's session with the CLI");
		expect(whatOf(by(null, 'identity.signed_out', { user: BOB, reason: 'expired', kind: 'cli' }), lookup)).toBe('Session ended with the CLI: it expired');
		expect(whatOf(by(null, 'identity.sign_in_failed', { user: BOB, reason: 'wrong_credentials' }), lookup)).toBe('Sign-in failed: wrong password');
		expect(whatOf(by(ANNA, 'accounts.member_updated', { user: BOB, role: 'ADMIN', changed: ['role'] }), lookup)).toBe("Changed Bob Lind's role to Admin");
		expect(whatOf(by(ANNA, 'accounts.invite_created', { invite: 'i1', role: 'VIEWER' }), lookup)).toBe('Invited someone as Viewer');
		expect(whatOf(by(BOB, 'accounts.member_joined', { user: BOB, role: 'VIEWER', via: 'invite' }), lookup)).toBe('Joined as Viewer');
		expect(whatOf(by(ANNA, 'accounts.member_joined', { user: BOB, role: 'MEMBER', via: 'added' }), lookup)).toBe('Added Bob Lind as Member');
		expect(whatOf(by(ANNA, 'accounts.member_removed', { user: BOB, member: 'm1' }), lookup)).toBe('Removed Bob Lind');
		expect(whatOf(by(ANNA, 'accounts.workspace_updated', { changed: ['name', 'logo'] }), lookup)).toBe('Changed the workspace name and logo');
		expect(whatOf(by(null, 'accounts.workspace_created', { name: 'Globex', owner: ANNA }), lookup)).toBe('Created the workspace Globex');
		expect(whatOf(by(ANNA, 'billing.subscription_changed', { plan: 'pro', planName: 'Pro' }), lookup)).toBe('Changed the plan to Pro');
		expect(whatOf(by(ANNA, 'identity.password_link_made', { user: BOB, delivery: 'copied' }), lookup)).toBe('Made a password reset link for Bob Lind');
	});

	it('TBP-1184: when Bridge or a key did it for a person, What names them; when they did it themselves, it does not', () => {
		expect(whatOf(by(null, 'accounts.member_joined', { user: BOB, role: 'ADMIN', via: 'company_login' }), lookup)).toBe('Bob Lind joined as Admin');
		expect(whatOf(by(null, 'accounts.member_joined', { user: ANNA, role: 'OWNER', via: 'created' }), lookup)).toBe('Anna Berg joined as Owner');
		expect(whatOf(by(BOB, 'accounts.member_joined', { user: BOB, role: 'ADMIN', via: 'company_login' }), lookup)).toBe('Joined as Admin');
		expect(whatOf(by(null, 'accounts.member_joined', { user: 'gone', role: 'ADMIN', via: 'company_login' }), lookup)).toBe('A former member joined as Admin');
		expect(whatOf(by(null, 'accounts.workspace_created', { name: 'Globex', owner: ANNA }), lookup)).toBe('Created the workspace Globex');
	});

	it("reads an app's own event, or any type it has no words for, as its name", () => {
		expect(whatOf(by(ANNA, 'app.report_exported', { report: 'q3' }), lookup)).toBe('app.report_exported');
		expect(whatOf(by(ANNA, 'registry.something_new'), lookup)).toBe('registry.something_new');
	});

	it('names who did it: the person, "Bridge" for its own work, "Key \'<name>\'" for a key', () => {
		expect(whoOf(by(ANNA, 'identity.signed_in'), lookup)).toBe('Anna Berg');
		expect(whoOf(by(null, 'accounts.workspace_created'), lookup)).toBe('Bridge');
		expect(whoOf({ type: 'identity.password_link_made', actor: { kind: 'app_key', id: 'k-1' } }, lookup)).toBe("Key 'prod-backend'");
		expect(whoOf({ type: 'identity.password_link_made', actor: { kind: 'app_key', id: 'k-gone' } }, lookup)).toBe('A key');
		expect(whoOf({ type: 'x', actor: null }, lookup)).toBe('Bridge');
	});

	it('names someone who has left by what the event kept, else "a former member"', () => {
		expect(personWord('u-carla', { user: 'u-carla', firstName: 'Carla', lastName: 'Diaz', email: 'carla@acme.io' })).toBe('Carla Diaz');
		expect(personWord('u-carla', { user: 'u-carla', email: 'carla@acme.io' })).toBe('carla@acme.io');
		// The event's fields are about `user`, not about the Actor.
		expect(personWord('u-dan', { user: 'u-carla', email: 'carla@acme.io' })).toBe('a former member');
		expect(whoOf(by('u-dan', 'identity.signed_in'), lookup)).toBe('A former member');
	});

	it('names a role by its name, else its key as a word', () => {
		expect(roleWord('VIEWER', lookup)).toBe('Viewer');
		expect(roleWord('BILLING_ADMIN', lookup)).toBe('Billing admin');
		expect(roleWord(undefined, lookup)).toBe('a role');
	});
});

describe('the search box', () => {
	const members = [
		{ user: { id: ANNA, email: 'anna@acme.io', firstName: 'Anna', lastName: 'Berg' } },
		{ user: { id: BOB, email: 'bob@acme.io', firstName: 'Bob', lastName: 'Lind' } },
	] as never[];

	it("sends a known person's id for their name, and anything else as typed", () => {
		expect(activitySearch('  ', members)).toBeUndefined();
		expect(activitySearch('anna', members)).toBe(ANNA);
		expect(activitySearch('Bob Lind', members)).toBe(BOB);
		expect(activitySearch('lind', members)).toBe(BOB);
		expect(activitySearch('carla@acme.io', members)).toBe('carla@acme.io');
		expect(activitySearch('accounts.', members)).toBe('accounts.');
		expect(activitySearch('zed', members)).toBe('zed');
	});

	it('shows when in a short form', () => {
		expect(activityWhen('2026-11-26T14:17:00.000Z', 'en-GB')).toMatch(/^26 Nov 2026, \d{2}:17$/);
		expect(activityWhen('not a time')).toBe('not a time');
	});
});

describe('the Activity tab\'s filters and export (TBP-1098)', () => {
	it('sends a person, whole days in the reader\'s time, and asks every page for the export', () => {
		expect(list).toMatch(/data-bridge-activity-person/);
		expect(list).toMatch(/data-bridge-activity-from/);
		expect(list).toMatch(/data-bridge-activity-to/);
		expect(list).toMatch(/data-bridge-activity-export/);
		expect(list).toMatch(/onlyPerson\(/);
		expect(dayStart('')).toBeUndefined();
		expect(dayEnd('nope')).toBeUndefined();
		const start = new Date(dayStart('2026-11-26')!);
		const end = new Date(dayEnd('2026-11-26')!);
		expect([start.getFullYear(), start.getMonth(), start.getDate(), start.getHours(), start.getMinutes()]).toEqual([2026, 10, 26, 0, 0]);
		expect([end.getDate(), end.getHours(), end.getMinutes(), end.getSeconds()]).toEqual([26, 23, 59, 59]);
	});

	it('writes a CSV that quotes what needs it and never starts a formula', () => {
		const csv = activityCsv(
			[
				{ id: 'e1', time: '2026-11-26T14:17:00.000Z', type: 'accounts.member_updated' },
				{ id: 'e2', time: '2026-11-26T15:17:00.000Z', type: 'identity.signed_in' },
			],
			(row) => (row.id === 'e1' ? 'Berg, Anna' : '=cmd()'),
			(row) => (row.id === 'e1' ? 'Changed "Bob" to Admin' : 'Signed in'),
		);
		const lines = csv.trimEnd().split('\r\n');
		expect(lines[0]).toBe('Time,When,Who,What,Type,Event');
		expect(lines[1]).toContain('"Berg, Anna","Changed ""Bob"" to Admin",accounts.member_updated,e1');
		expect(lines[2]).toContain(",'=cmd(),Signed in,identity.signed_in,e2");
	});
});
