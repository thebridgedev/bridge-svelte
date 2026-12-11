// Server session mode (PUBLIC_DEMO_SESSION=true): who is signed in, as the server read it from the verified token (never
// a token), for the page rendered on the server. bridgeBootstrap takes it from here.
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals }) => ({ session: locals.bridge?.session ?? null });
