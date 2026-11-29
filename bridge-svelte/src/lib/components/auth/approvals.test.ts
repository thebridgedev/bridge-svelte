import { describe, expect, it } from 'vitest';
import { setAppCopy, translator } from '../../core/i18n.js';
import { PLUGIN_LOCALES } from '../../core/messages.js';
import { approvalRows, withAnswer, type ListedApproval } from './approvals.js';
import * as bridge from '../../index.js';

/** The person's approval requests in the app: agents ask before a sensitive action; one tap approves or denies. */

const files = import.meta.glob('./*.svelte', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const source = (name: string) => files[`./${name}.svelte`] as string;

const NOW = Date.parse('2026-11-29T12:00:00.000Z');
const listed: ListedApproval[] = [
	{ id: 'a-old', agent: { kind: 'assistant', name: 'Claude' }, action: 'invoices.send', message: 'Send 12 invoices', workspace: { id: 'w1', name: 'Acme' }, status: 'approved', requestedAt: '2026-11-28T10:00:00.000Z', expiresAt: '2026-11-28T10:05:00.000Z', answeredAt: '2026-11-28T10:01:00.000Z' },
	{ id: 'a-wait2', agent: { kind: 'cli', name: 'CLI' }, action: 'users.delete', message: 'Delete 3 users', workspace: { id: 'w1', name: 'Acme' }, status: 'pending', requestedAt: '2026-11-29T11:59:00.000Z', expiresAt: '2026-11-29T12:04:00.000Z', answeredAt: null },
	{ id: 'a-wait1', agent: { kind: 'assistant', name: 'Claude' }, action: 'invoices.send', message: 'Send 230 open invoices', workspace: { id: 'w1', name: 'Acme' }, status: 'pending', requestedAt: '2026-11-29T11:58:00.000Z', expiresAt: '2026-11-29T12:03:00.000Z', answeredAt: null },
	{ id: 'a-late', agent: { kind: 'app', name: 'Acme' }, action: 'export.run', message: 'Export everything', workspace: { id: 'w2', name: null }, status: 'pending', requestedAt: '2026-11-29T11:00:00.000Z', expiresAt: '2026-11-29T11:05:00.000Z', answeredAt: null }
];

describe('the approval requests', () => {
	it('list the waiting ones first, oldest first, then the past ones newest first; a waiting one past its time reads expired', () => {
		const rows = approvalRows(listed, NOW);
		expect(rows.map((each) => [each.id, each.status])).toEqual([
			['a-wait1', 'pending'],
			['a-wait2', 'pending'],
			['a-late', 'expired'],
			['a-old', 'approved']
		]);
		expect(rows[0]).toMatchObject({ agent: 'Claude', agentKind: 'assistant', message: 'Send 230 open invoices', action: 'invoices.send', workspace: 'Acme' });
		expect(rows[2]?.workspace).toBeNull();
	});

	it('take the answer into its row', () => {
		const rows = approvalRows(listed, NOW);
		const answered = withAnswer(rows, { ...(listed[2] as ListedApproval), status: 'denied', answeredAt: '2026-11-29T12:00:00.000Z' });
		expect(answered.find((each) => each.id === 'a-wait1')?.status).toBe('denied');
		expect(answered).toHaveLength(4);
	});

	it('answer through auth-core, one tap each, and name the agent, the action and the workspace', () => {
		const component = source('Approvals');
		expect(component).toMatch(/getBridge\(\)\.approvals\.list\(\)/);
		expect(component).toMatch(/getBridge\(\)\.approvals\.answer\(row\.id, approve\)/);
		expect(component).toMatch(/data-bridge-approval-approve/);
		expect(component).toMatch(/data-bridge-approval-deny/);
		expect(component).toMatch(/approvals\.asks/);
		expect(component).toMatch(/approvals\.workspace/);
		expect(bridge.Approvals).toBeDefined();
	});

	it('speak every language the plugin speaks', () => {
		for (const [locale, messages] of Object.entries(PLUGIN_LOCALES)) {
			for (const key of ['approvals.heading', 'approvals.asks', 'approvals.approve', 'approvals.deny', 'approvals.status.pending', 'approvals.status.expired'] as const) {
				expect(messages[key], `${locale} ${key}`).toBeTruthy();
			}
			expect(messages['approvals.asks'], locale).toContain('{agent}');
			expect(messages['approvals.workspace'], locale).toContain('{name}');
		}
		setAppCopy('sv', {});
		expect(translator()('approvals.approve')).toBe('Godkänn');
		setAppCopy(undefined, {});
	});
});
