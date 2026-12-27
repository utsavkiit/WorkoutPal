import { Session } from '@supabase/supabase-js';
import { removeLocalFriend } from '../data/database';
import { supabase } from '../data/supabase';
import { refreshFriends } from '../data/sync';
import { cleanFriendName, isInviteCode } from '../nutrition/sharing';

const MESSAGES: Record<string, string> = {
  invite_not_found: 'That code is wrong, already used or expired. Ask for a new one.',
  invite_is_own: 'That is your own code. Send it to your friend instead.',
};

function fail(error: { message: string }): never {
  console.warn('[friends] request failed:', error.message);
  throw new Error(MESSAGES[error.message] ?? 'Could not reach the server. Check your connection and try again.');
}

function requireName(raw: string): string {
  const name = cleanFriendName(raw);
  if (!name) throw new Error('Enter your name so your friend knows who you are.');
  return name;
}

/** Makes a single-use code that lasts 7 days. It replaces any earlier code. */
export async function createInvite(name: string): Promise<string> {
  const p_name = requireName(name);
  const { data, error } = await supabase!.rpc('create_friend_invite', { p_name });
  if (error) fail(error);
  const code = (data as { code: string }[] | null)?.[0]?.code;
  if (!code) throw new Error('Could not create a code. Try again.');
  return code;
}

export async function acceptInvite(session: Session, code: string, name: string): Promise<void> {
  const p_name = requireName(name);
  if (!isInviteCode(code)) throw new Error('Enter the 12-character code from your friend.');
  const { error } = await supabase!.rpc('accept_friend_invite', { p_code: code, p_name });
  if (error) fail(error);
  // The connection exists now, so a failed download is left to the next sync.
  await refreshFriends(session).catch(problem => console.warn('[friends] refresh failed:', problem));
}

/** Ends sharing on the server first, so access never outlives what the phone shows. */
export async function disconnectFriend(session: Session, friendId: string): Promise<void> {
  const [user_a, user_b] = [session.user.id, friendId].sort();
  const { error } = await supabase!.from('friendships').delete().eq('user_a', user_a).eq('user_b', user_b);
  if (error) fail(error);
  await removeLocalFriend(friendId, session.user.id);
}
