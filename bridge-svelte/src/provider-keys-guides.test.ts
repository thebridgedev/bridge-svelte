// The guides this repo serves to AI agents (mcp/ and learning/) never have the assistant handle a social provider's keys: the developer
// pastes them into the dashboard or runs `bridge auth providers set` in their own terminal (the rule of CLI 1.0's
// prompts/decisions/login.md: "saved in the Bridge dashboard, never through you"). A code block in a learning doc is the developer's own
// command; every other line that names the command or the MCP tool says who runs it.
//
// Lives in src/ (not src/lib) so svelte-package never copies it into dist.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

function markdownFiles(dir: string): string[] {
	return readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) return markdownFiles(path);
		return name.endsWith('.md') ? [path] : [];
	});
}

const guides = [...markdownFiles(join(REPO, 'mcp')), ...markdownFiles(join(REPO, 'learning'))];

/** The lines of a guide outside its code blocks. */
function prose(text: string): string[] {
	let fenced = false;
	return text.split('\n').filter((line) => {
		if (line.trimStart().startsWith('```')) {
			fenced = !fenced;
			return false;
		}
		return !fenced;
	});
}

describe('provider keys never go through the assistant', () => {
	it('the SvelteKit auth guide sends the developer to the dashboard, or has them run the command themselves', () => {
		const guide = readFileSync(join(REPO, 'mcp', 'sdk-auth-prompt.md'), 'utf8');
		expect(guide).toContain("**The provider's keys never go through you**");
		expect(guide).toContain('The developer pastes them into the dashboard (Authentication › Login');
		expect(guide).toContain('in their own terminal');
	});

	it('no guide line has the assistant run `bridge auth providers set` or `setup_social_provider` with the keys', () => {
		const bad: string[] = [];
		for (const file of guides) {
			for (const line of prose(readFileSync(file, 'utf8'))) {
				if (!/providers set|setup_social_provider/.test(line)) continue;
				if (/\bnever\b|own terminal|yourself|themselves/.test(line)) continue;
				bad.push(`${relative(REPO, file)}: ${line.trim().slice(0, 160)}`);
			}
		}
		expect(bad).toEqual([]);
	});
});
