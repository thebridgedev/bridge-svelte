import type { Member } from '@nebulr-group/bridge-auth-core';

/**
 * What the Activity tab's search box sends to Bridge, which searches its log by the start of an event type, a whole email
 * address, or a whole person id (never by name, so a search never scans the log). A name the page knows becomes that
 * person's id: "anna" finds Anna Berg's activity. Anything else is sent as typed. Empty: no search.
 */
export function activitySearch(typed: string, members: readonly Pick<Member, 'user'>[]): string | undefined {
	const text = typed.trim();
	if (text === '') return undefined;
	if (text.includes('@') || text.includes('.')) return text;
	const wanted = text.toLowerCase();
	const named = members.filter((member) => {
		const name = [member.user.firstName, member.user.lastName].filter(Boolean).join(' ').toLowerCase();
		return name !== '' && (name === wanted || name.split(/\s+/).some((part) => part.startsWith(wanted)) || name.startsWith(wanted));
	});
	return named.length === 1 ? (named[0] as Pick<Member, 'user'>).user.id : text;
}

/** When, in the reader's own time: "26 Nov 2026, 15:17". */
export function activityWhen(iso: string, locale?: string): string {
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) return iso;
	return date.toLocaleString(locale ?? 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
