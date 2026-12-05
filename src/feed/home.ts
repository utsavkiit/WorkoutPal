// First-use Home presentation (WP-039).
//
// A brand-new user has no plan, no completed workouts, and no insights. Stacking
// an empty weekly strip, an insights empty state, and a recent-workouts empty
// state around the primary action violates the ticket's "one concise onboarding
// state" requirement. This helper centralizes that decision so Home can show a
// single onboarding panel plus the obvious Start action instead.
//
// `hasPlan === null` means plan lookup has not resolved yet, so Home must not
// flash the onboarding state over a returning user's real content.

export interface HomeFirstUseInput {
  feedCount: number;
  recentCount: number;
  /** True/false once the canonical plan lookup resolves; null while loading. */
  hasPlan: boolean | null;
}

export function isFirstUseHome({ feedCount, recentCount, hasPlan }: HomeFirstUseInput): boolean {
  return hasPlan === false && feedCount === 0 && recentCount === 0;
}
