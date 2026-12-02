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

/** The start of a day picked in a date field (`2026-11-26`), in the reader's own time, as Bridge takes it (ISO 8601). */
export function dayStart(day: string): string | undefined {
	const date = new Date(`${day}T00:00:00`);
	return day === '' || Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

/** The end of a day picked in a date field, in the reader's own time: the whole day is kept. */
export function dayEnd(day: string): string | undefined {
	const date = new Date(`${day}T23:59:59.999`);
	return day === '' || Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

/** One value of a CSV file: quoted when it holds a comma, a quote or a line break; a leading =, +, - or @ cannot start a formula. */
function cell(value: string): string {
	const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
	return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** The rows shown, as a CSV file: when (ISO 8601, then as shown), who, what, and the event's type and id. */
export function activityCsv<T extends { readonly id: string; readonly time: string; readonly type: string }>(rows: readonly T[], who: (row: T) => string, what: (row: T) => string): string {
	const lines = [['Time', 'When', 'Who', 'What', 'Type', 'Event'].join(',')];
	for (const row of rows) {
		lines.push([row.time, activityWhen(row.time), who(row), what(row), row.type, row.id].map(cell).join(','));
	}
	return `${lines.join('\r\n')}\r\n`;
}
