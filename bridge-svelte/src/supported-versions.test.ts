// Supported versions (TBP-825, TBP-823): what the READMEs say bridge-svelte supports is what its peer ranges allow, and no
// page of its docs names SvelteKit 2 without SvelteKit 3. CI proves the range on the oldest and newest SvelteKit before every
// publish (.github/workflows/supported-versions.yml).
//
// Lives in src/ (not src/lib) so svelte-package never copies it into dist.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const pkg = JSON.parse(readFileSync(join(REPO, 'bridge-svelte', 'package.json'), 'utf8')) as { peerDependencies: Record<string, string> };

/** The majors a peer range allows: `^2.0.0 || ^3.0.0` -> [2, 3]. Only caret ranges, as the package uses. */
export function majorsOf(range: string): number[] {
	const parts = range.split('||').map((part) => part.trim());
	return parts.map((part) => {
		const match = /^\^(\d+)\.\d+\.\d+$/.exec(part);
		if (match === null) throw new Error(`"${part}" is not a caret range; say in the README what it allows and teach this test`);
		return Number(match[1]);
	});
}

/** "2 and 3", "5", "2, 3 and 4". */
function spoken(majors: number[]): string {
	return majors.length === 1 ? String(majors[0]) : `${majors.slice(0, -1).join(', ')} and ${majors.at(-1)}`;
}

/** The "Supported versions" line the READMEs must carry, worked out from the peer ranges. */
export function supportedLine(peers: Record<string, string>): string {
	const kit = peers['@sveltejs/kit'];
	const svelte = peers['svelte'];
	if (kit === undefined || svelte === undefined) throw new Error('bridge-svelte peers on @sveltejs/kit and svelte');
	return `**Supported versions:** SvelteKit ${spoken(majorsOf(kit))}, with Svelte ${spoken(majorsOf(svelte))} (peer ranges \`@sveltejs/kit ${kit}\`, \`svelte ${svelte}\`).`;
}

function markdownFiles(dir: string): string[] {
	return readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) return markdownFiles(path);
		return name.endsWith('.md') ? [path] : [];
	});
}

const readmes = [join(REPO, 'README.md'), join(REPO, 'bridge-svelte', 'README.md')];
const docs = [...readmes, ...markdownFiles(join(REPO, 'learning')), ...markdownFiles(join(REPO, 'mcp'))];

describe('supported versions', () => {
	it('works the line out from the peer ranges', () => {
		expect(supportedLine({ '@sveltejs/kit': '^2.0.0 || ^3.0.0', svelte: '^5.0.0' })).toBe(
			'**Supported versions:** SvelteKit 2 and 3, with Svelte 5 (peer ranges `@sveltejs/kit ^2.0.0 || ^3.0.0`, `svelte ^5.0.0`).'
		);
		// A peer range narrowed to SvelteKit 2 gives another line, so a README that still says 2 and 3 fails below.
		expect(supportedLine({ '@sveltejs/kit': '^2.0.0', svelte: '^5.0.0' })).toContain('SvelteKit 2, with Svelte 5');
		expect(() => majorsOf('>=2')).toThrow(/not a caret range/);
	});

	it.each(readmes.map((path) => [relative(REPO, path), path]))('%s states the range the peer ranges allow', (_name, path) => {
		expect(readFileSync(path, 'utf8')).toContain(supportedLine(pkg.peerDependencies));
	});

	it('no page of the docs names SvelteKit 2 without SvelteKit 3', () => {
		const alone = docs.flatMap((path) =>
			readFileSync(path, 'utf8')
				.split('\n')
				.map((line, index) => ({ where: `${relative(REPO, path)}:${index + 1}`, line }))
				.filter(({ line }) => /SvelteKit 2\b/.test(line) && !/(SvelteKit|Kit) 3\b|\b2 (or|and) 3\b/.test(line))
		);
		expect(alone).toEqual([]);
	});
});
