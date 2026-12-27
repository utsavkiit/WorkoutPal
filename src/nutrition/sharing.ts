// Rules for food shared between two connected people. Pure, so it can be unit tested directly.

/** Who a food is being logged for. A split puts part of the amount in each person's log. */
export type LogTarget = { kind: 'me' } | { kind: 'friend' | 'split'; friendId: string };

export interface Friend { id: string; name: string; /** How this person sees the user. */ myName: string }

export const MAX_FRIEND_NAME = 40;
/** How far back a friend's meals are kept on this phone. */
export const FRIEND_LOG_DAYS = 30;

export const cleanFriendName = (raw: string) => raw.trim().replace(/\s+/g, ' ').slice(0, MAX_FRIEND_NAME);
/** Codes are shown in groups of four and accepted with or without the dashes. */
export const formatInviteCode = (code: string) => code.match(/.{1,4}/g)?.join('-') ?? code;
export const isInviteCode = (raw: string) => /^[0-9A-F]{12}$/.test(raw.replace(/[^0-9A-Za-z]/g, '').toUpperCase());

/** The user's share as a whole percent from 1 to 99, or null when it is not a valid split. */
export function parseShare(raw: string): number | null {
  const text = raw.trim();
  const value = Number(text);
  return /^\d+$/.test(text) && value >= 1 && value <= 99 ? value : null;
}

/** Divides an amount so the two parts always add up to the whole, or null when a part would round to nothing. */
export function splitQuantity(quantity: number, sharePercent: number): { mine: number; theirs: number } | null {
  const units = Math.round(quantity * 10000);
  const mine = Math.round((units * sharePercent) / 100);
  const theirs = units - mine;
  return mine > 0 && theirs > 0 ? { mine: mine / 10000, theirs: theirs / 10000 } : null;
}
