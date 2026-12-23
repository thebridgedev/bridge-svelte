// An API route a rule makes public: anyone may call it (TBP-1363).
import { json } from '@sveltejs/kit';

export const prerender = false;

export const GET = () => json({ ok: true });
