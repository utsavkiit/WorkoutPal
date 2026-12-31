// The page Supabase Auth sends people to when Claude asks to use their food log.
// The session lives only in this page's memory: nothing is stored, and it ends once they answer.
import { SUPABASE_KEY, SUPABASE_URL } from './config.js';
import { authorizationId, destinationHost } from './flow.js';

const $ = id => document.getElementById(id);
const id = authorizationId(location.search);
let token = null;

class AuthError extends Error { constructor(status, code) { super(code); this.status = status; this.code = code; } }

async function auth(path, method = 'GET', body) {
  const response = await fetch(`${SUPABASE_URL}/auth/v1/${path}`, {
    method, headers: { apikey: SUPABASE_KEY, 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(15000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new AuthError(response.status, data.error_code ?? data.code ?? '');
  return data;
}

function show(section, focus) {
  for (const name of ['signin', 'approve', 'stopped']) $(name).hidden = name !== section;
  if (focus) $(focus).focus();
}
function stop(title, text) { $('stopped-title').textContent = title; $('stopped-text').textContent = text; show('stopped', 'stopped-title'); }
const expired = () => stop('This link has expired', 'Go back to Claude and connect WorkoutPal again.');

/** Ends this page's own session. Claude's access is separate and stays. */
async function endSession() { if (!token) return; try { await auth('logout?scope=local', 'POST'); } catch { /* it expires by itself */ } token = null; }

async function leave(redirect) {
  if (!destinationHost(redirect)) return refuse();
  await endSession();
  $('status').textContent = 'Returning to Claude…';
  location.assign(redirect);
}
async function refuse() { await endSession(); stop('This request was not from Claude', 'Nothing was connected. Only connect WorkoutPal from Claude’s own Connectors page.'); }

/** Runs one step with its buttons off, and turns failures into something the person can act on. */
async function run(message, step) {
  const buttons = [...document.querySelectorAll('button')];
  buttons.forEach(button => { button.disabled = true; });
  $('error').textContent = ''; $('status').textContent = message;
  try { await step(); }
  catch (error) {
    $('status').textContent = '';
    if (!(error instanceof AuthError)) $('error').textContent = 'WorkoutPal could not be reached. Check your connection and try again.';
    else if (error.code === 'invalid_credentials') $('error').textContent = 'That email and password do not match. Try again.';
    else if (error.status === 429) $('error').textContent = 'Too many tries. Wait a few minutes, then try again.';
    else if (token && error.status >= 400 && error.status < 500) { await endSession(); expired(); }
    else $('error').textContent = 'Something went wrong. Try again.';
  } finally { buttons.forEach(button => { button.disabled = false; }); }
}

async function review() {
  const details = await auth(`oauth/authorizations/${id}`);
  // Already approved before: Auth answers with where to go instead of details.
  if (details.redirect_url && !details.client) return leave(details.redirect_url);
  const host = destinationHost(details.redirect_uri);
  if (!host) return refuse();
  $('approve-title').textContent = `Allow ${details.client.name || 'Claude'} to use your food log?`;
  $('account').textContent = details.user.email;
  $('destination').textContent = host;
  $('status').textContent = '';
  show('approve', 'approve-title');
}

const answer = action => run(action === 'approve' ? 'Connecting…' : 'Cancelling…', async () => leave((await auth(`oauth/authorizations/${id}/consent`, 'POST', { action })).redirect_url));

$('signin-form').addEventListener('submit', event => {
  event.preventDefault();
  void run('Signing in…', async () => {
    if (!token) token = (await auth('token?grant_type=password', 'POST', { email: $('email').value.trim(), password: $('password').value })).access_token;
    $('password').value = '';
    await review();
  });
});
$('allow').addEventListener('click', () => void answer('approve'));
$('deny').addEventListener('click', () => void answer('deny'));

if (id) show('signin'); else stop('Start from Claude', 'Open Connectors in Claude and connect WorkoutPal from there.');
