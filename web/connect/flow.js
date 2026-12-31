// Rules for the page that need no browser, so npm test can run them.

/** Anyone can register an app with Supabase Auth, so approval is limited to sending people back to Claude. */
const DESTINATIONS = ['claude.ai', 'claude.com'];

/** The host a finished sign-in returns to, or null when it is not Claude. */
export function destinationHost(redirect) {
  try {
    const url = new URL(redirect);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port && DESTINATIONS.includes(url.hostname) ? url.hostname : null;
  } catch { return null; }
}

export const authorizationId = search => {
  const id = new URLSearchParams(search).get('authorization_id');
  return id && /^[A-Za-z0-9_-]{8,128}$/.test(id) ? id : null;
};
