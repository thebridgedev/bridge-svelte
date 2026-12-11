// A page decided and rendered on the server in session mode: the state comes from the hook, never a token.
export const load = ({ locals }) => ({ status: locals.bridge.session?.status ?? 'off' });
