// Short names for the space under the week bar. They are worked out from the
// full name, so coach-written, typed and older plans all get one without any
// change to stored data. The full name stays on the day's card.

const FOCUS: readonly [RegExp, string][] = [
  [/\b(full|total|whole)[\s-]?body\b/i, 'Full'],
  [/\bpush\b/i, 'Push'],
  [/\bpull\b/i, 'Pull'],
  [/\bupper\b/i, 'Upper'],
  [/\blower\b/i, 'Lower'],
  [/\blegs?\b/i, 'Legs'],
  [/\bchest\b/i, 'Chest'],
  [/\bback\b/i, 'Back'],
  [/\b(shoulders?|delts?)\b/i, 'Delts'],
  [/\b(arms?|biceps?|triceps?)\b/i, 'Arms'],
  [/\bglutes?\b/i, 'Glutes'],
  [/\b(core|abs)\b/i, 'Core'],
  [/\b(cardio|conditioning)\b/i, 'Cardio'],
];
const FILLER = /^(the|a|an|my|our|coach|day|week|workout|session|routine|training|and|of|for|\W*|\d+)$/i;

/** Characters that fit under one plate, by number of plan days. */
const ROOM: Record<number, number> = { 1: 18, 2: 18, 3: 11, 4: 7, 5: 5 };

function shorten(name: string, room: number): string | null {
  const full = name.trim();
  if (full.length <= room) return full;
  // The focus named first wins: "Push + Core" is a push day.
  const focus = FOCUS
    .map(([pattern, label]) => ({ label, at: full.search(pattern) }))
    .filter(({ at }) => at >= 0)
    .sort((a, b) => a.at - b.at)[0]?.label;
  if (focus) {
    // Keep the letter or number that tells "Upper Body A" from "Upper Body B".
    const variant = full.match(/\s([A-D]|\d)$/i)?.[1].toUpperCase();
    const labelled = variant ? `${focus} ${variant}` : focus;
    return labelled.length <= room ? labelled : focus.length <= room ? focus : null;
  }
  return full.split(/[\s,/&+:–—-]+/).find((word) => !FILLER.test(word) && word.length <= room) ?? null;
}

/** One label per plan day, in order. A day with no name that fits shows its number. */
export function dayLabels(names: string[]): string[] {
  const room = ROOM[names.length] ?? 0;
  return names.map((name, index) => (room && shorten(name, room)) || String(index + 1));
}
