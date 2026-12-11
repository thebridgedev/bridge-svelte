import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { VERSION } from './version.js';

describe('the version bridge-svelte tells Bridge (TBP-868)', () => {
	it('is the one its package.json says', () => {
		const pkg = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')) as { version: string };
		expect(VERSION).toBe(pkg.version);
	});
});
