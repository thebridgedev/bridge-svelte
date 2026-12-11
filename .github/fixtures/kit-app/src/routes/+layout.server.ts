// Who is signed in, as the server read it from the verified token (never a token), for the page rendered on the server.
export const load = ({ locals }) => ({ session: locals.bridge.session });
