import { describe, expect, it } from 'vitest';
import { rowActions } from './actions.js';
import { assignRefusal } from './refusal.js';

/**
 * A member row's actions follow Bridge's answer (TBP-1253): whoever may give someone their role may change, suspend and
 * remove them; nobody acts on themselves; only an Owner on an Owner. The team view never works it out.
 */

const files = import.meta.glob('./*.svelte', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const list = files['./MemberList.svelte'] as string;
const edit = files['./EditMemberDialog.svelte'] as string;
const yes = { allowed: true, reason: null, reasonWithKeys: null };
const no = (reason: string) => ({ allowed: false, reason, reasonWithKeys: reason });

describe("a member row's actions", () => {
	it('greys each action Bridge says no to, with its reason; Edit only when neither the role nor the access may change', () => {
		const onOwner = no('Only an Owner can change, suspend or remove an Owner');
		expect(rowActions({ role: onOwner, suspend: onOwner, remove: onOwner })).toEqual({
			edit: { allowed: false, reason: onOwner.reason },
			access: { allowed: false, reason: onOwner.reason },
			remove: { allowed: false, reason: onOwner.reason },
		});
		const self = rowActions({ role: no("You can't change your own role"), suspend: no("You can't suspend or resume yourself"), remove: no('To remove yourself, use Leave workspace') });
		expect(self.edit).toEqual({ allowed: false, reason: "You can't change your own role" });
		expect(self.remove.reason).toBe('To remove yourself, use Leave workspace');
		expect(rowActions({ role: no('x'), suspend: yes, remove: yes }).edit.allowed).toBe(true);
		expect(rowActions({ role: yes, suspend: yes, remove: yes })).toEqual({ edit: { allowed: true, reason: null }, access: { allowed: true, reason: null }, remove: { allowed: true, reason: null } });
	});

	it('shows every action while Bridge has not answered, or from an older Bridge with no answer', () => {
		for (const nothing of [null, undefined]) expect(Object.values(rowActions(nothing)).every((each) => each.allowed)).toBe(true);
	});

	it("asks Bridge when a row's menu opens, and greys the menu's items from that answer, never from roles or privileges", () => {
		expect(list).toMatch(/team\.members\.actions\(member\.id\)/);
		expect(list).toMatch(/disabled=\{!row\.edit\.allowed\}/);
		expect(list).toMatch(/disabled=\{!row\.access\.allowed\}/);
		expect(list).toMatch(/disabled=\{!row\.remove\.allowed\}/);
		expect(list).toMatch(/data-bridge-action-reason/);
		for (const screen of [list, edit]) expect(screen).not.toMatch(/\.privileges/);
		expect(edit).toMatch(/team\.members\.actions\(member\.id\)/);
		expect(edit).toMatch(/disabled=\{loading \|\| !access\.allowed\}/);
	});

	it('shows a refused action as Bridge words it', () => {
		const refusal = { problem: { status: 403, code: 'no-action-on-higher', heading: "You can't change this person", reason: "They have the Billing role, which you can't give. Admins can't grant: Manage billing" } };
		expect(assignRefusal(refusal)).toEqual({ heading: "You can't change this person", reason: "They have the Billing role, which you can't give. Admins can't grant: Manage billing" });
	});
});
