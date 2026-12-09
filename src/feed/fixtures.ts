// Representative local-only mock cards for development previews and component
// fixtures (WP-039). These are used by unit tests and, ONLY when
// EXPO_PUBLIC_E2E_FIXTURES=1, seeded into the local database for simulator
// development and Detox journeys. Mocks are never inserted in production.
import { FeedCardWireV1 } from "./contract";
import { FitnessFeedCard, feedCardFromWire } from "./model";

export const FEED_FIXTURE_WIRES: FeedCardWireV1[] = [
  {
    schema_version: 1,
    category: "strength_progress",
    headline: "Your back squat is getting heavier",
    summary: "You increased your logged squat weight from 25 to 45 lb while adding an extra working set.",
    metric: { label: "Increase in logged weight", value: 80, unit: "%", prefix: "+", trend: "up" },
    visualization: {
      type: "bar_chart",
      title: "Back squat progression",
      unit: "lb",
      series: [{ label: "Working weight", points: [{ label: "Nov 26", value: 25 }, { label: "Dec 1", value: 45 }] }],
    },
    evidence: {
      exercise: "Back Squat",
      previous_weight: 25,
      current_weight: 45,
      unit: "lb",
      previous_sets: 2,
      current_sets: 3,
      session_ids: ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"],
    },
    sources: ["workout_pal"],
    insight_key: "back_squat_weight_2026-11-26_2026-12-01",
    period_start: "2026-11-26",
    period_end: "2026-12-01",
  },
  {
    schema_version: 1,
    category: "training_balance",
    headline: "Your push muscles do most of the work",
    summary: "Presses and squats dominate your last month. Pulls and hinges are under-represented.",
    metric: null,
    visualization: {
      type: "stacked_bar",
      title: "Weekly volume by movement",
      unit: "sets",
      bars: [
        { label: "Week 1", segments: [{ label: "Push", value: 9 }, { label: "Pull", value: 3 }, { label: "Legs", value: 6 }] },
        { label: "Week 2", segments: [{ label: "Push", value: 10 }, { label: "Pull", value: 4 }, { label: "Legs", value: 5 }] },
      ],
    },
    evidence: { push_sets: 19, pull_sets: 7, leg_sets: 11 },
    sources: ["workout_pal"],
    insight_key: "training_balance_push_dominant_2026-11",
    period_start: "2026-11-01",
    period_end: "2026-11-30",
  },
  {
    schema_version: 1,
    category: "recovery",
    headline: "Your resting heart rate is trending down",
    summary: "Your average resting heart rate fell 4 bpm across the last two weeks.",
    metric: { label: "Resting heart rate", value: 58, unit: "bpm", trend: "down" },
    visualization: {
      type: "line_chart",
      title: "Resting heart rate",
      unit: "bpm",
      series: [{ label: "Resting HR", points: [{ label: "Nov 18", value: 62 }, { label: "Nov 25", value: 60 }, { label: "Dec 2", value: 58 }] }],
    },
    evidence: { first: 62, last: 58, unit: "bpm" },
    sources: ["apple_health"],
    insight_key: "resting_hr_trend_2026-11-18_2026-12-02",
    period_start: "2026-11-18",
    period_end: "2026-12-02",
  },
  {
    schema_version: 1,
    category: "milestones",
    headline: "You passed 10,000 lb of total volume",
    summary: "Your cumulative logged volume crossed 10,000 lb this week.",
    metric: { label: "Total volume", value: 10450, unit: "lb", prefix: "", trend: "up" },
    visualization: {
      type: "progress",
      title: "Monthly volume goal",
      value: 10450,
      target: 12000,
      unit: "lb",
    },
    evidence: { cumulative_volume: 10450, unit: "lb" },
    sources: ["workout_pal"],
    insight_key: "milestone_volume_10k_2026-12",
    period_start: "2026-11-30",
    period_end: "2026-12-05",
  },
  {
    schema_version: 1,
    category: "correlations",
    headline: "Your heavier days tend to follow better sleep",
    summary: "When you slept 7+ hours the night before, your logged working weights were higher on average.",
    metric: { label: "Avg weight after 7h+ sleep", value: 8, unit: "%", prefix: "+", trend: "up" },
    visualization: {
      type: "comparison",
      title: "Average working weight",
      unit: "lb",
      items: [{ label: "Under 7h sleep", value: 100 }, { label: "7h+ sleep", value: 108 }],
    },
    evidence: { low_sleep_avg: 100, high_sleep_avg: 108, unit: "lb", observed_correlation: true },
    sources: ["workout_pal", "apple_health"],
    insight_key: "sleep_weight_correlation_2026-11",
    period_start: "2026-11-01",
    period_end: "2026-11-30",
  },
  {
    schema_version: 1,
    category: "interesting_facts",
    headline: "You trained four straight Mondays",
    summary: "Monday is your most consistent training day this season.",
    metric: null,
    visualization: null,
    evidence: { mondays: 4 },
    sources: ["workout_pal"],
    insight_key: "monday_streak_2026-11",
    period_start: "2026-11-01",
    period_end: "2026-11-30",
  },
];

export function feedFixtureCards(publishedBase = "2026-12-04T12:00:00.000Z"): FitnessFeedCard[] {
  return FEED_FIXTURE_WIRES.map((wire, index) =>
    feedCardFromWire(wire, {
      id: `fe000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
      ownerId: null,
      createdAt: publishedBase,
      publishedAt: new Date(new Date(publishedBase).getTime() - index * 60_000).toISOString(),
      archivedAt: null,
    }),
  ).sort((a, b) => (b.publishedAt || "").localeCompare(a.publishedAt || ""));
}
