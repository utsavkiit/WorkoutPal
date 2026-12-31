// The sign-in half of the connector: who is calling, and where an AI app sends them to sign in.

export interface Deps {
  /** Public address of the Supabase project, with no trailing slash. */
  projectUrl: string;
  /** Resolves the caller's user id from their bearer token, or null when it is not a signed-in user. */
  userId: (authorization: string) => Promise<string | null>;
  /** Answers one MCP request as that user. */
  mcp: (request: Request, user: { id: string; authorization: string }) => Promise<Response>;
  log: (fields: Record<string, string | number>) => void;
}

export const MAX_BODY = 200_000;
const PATH = '/functions/v1/food-connector';
const METADATA = 'oauth-protected-resource';
const respond = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

/** Never logs the token, the user, or anything about their food. */
export async function handle(request: Request, deps: Deps): Promise<Response> {
  const resource = `${deps.projectUrl}${PATH}`;
  if (request.method === 'GET' && new URL(request.url).pathname.endsWith(`/${METADATA}`)) {
    return respond({ resource, resource_name: 'WorkoutPal food log', authorization_servers: [`${deps.projectUrl}/auth/v1`], bearer_methods_supported: ['header'] });
  }
  const signIn = () => respond({ error: 'Sign in to WorkoutPal.' }, 401, { 'www-authenticate': `Bearer resource_metadata="${resource}/${METADATA}"` });
  try {
    const authorization = request.headers.get('authorization');
    if (!authorization || !/^Bearer \S+$/i.test(authorization)) return signIn();
    const id = await deps.userId(authorization);
    if (!id) return signIn();
    if (request.method !== 'POST') return respond({ error: 'POST required.' }, 405, { allow: 'POST' });
    const body = await request.text();
    if (body.length > MAX_BODY) return respond({ error: 'Request too large.' }, 413);
    return await deps.mcp(new Request(request.url, { method: 'POST', headers: request.headers, body }), { id, authorization });
  } catch (error) {
    deps.log({ event: 'food_connector_failed', kind: error instanceof Error ? error.name : 'unknown' });
    return respond({ error: 'The food log is unavailable. Try again.' }, 503);
  }
}
