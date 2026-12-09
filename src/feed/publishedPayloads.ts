// Exact external-publisher payloads captured from the production
// fitness_feed_cards table on 2026-12-09 (all 7 cards published since
// 2026-12-05). These are regression fixtures only; never seeded at runtime.
//
// Three older cards use scalar evidence. Four newer cards use evidence arrays:
// session_ids (UUID lists) and lifting_dates (date lists). WP-043 accepts and
// preserves these bounded scalar arrays.
export interface PublishedFeedPayloadFixture {
  id: string;
  headline: string;
  payload: unknown;
}

export const PUBLISHED_FEED_PAYLOADS: PublishedFeedPayloadFixture[] = [
  {
    "id": "a67eaef2-8905-46e6-ad6e-4844ef253196",
    "headline": "Your cable rows gained weight and reps together",
    "payload": {
      "metric": {
        "unit": "%",
        "label": "Increase in logged weight × reps",
        "trend": "up",
        "value": 29.4,
        "prefix": "+"
      },
      "sources": [
        "workout_pal"
      ],
      "summary": "On Nov 20 you logged 3 sets of 8 at 100 lb; on Dec 4, 3 sets of 9 at 115 lb. That is 15% more logged weight plus 3 extra reps across the same number of sets—29.4% more logged weight × reps. This compares two sessions, not a measured change in maximum strength.",
      "category": "strength_progress",
      "evidence": {
        "formula": "(3105 / 2400 - 1) × 100 = 29.375%, rounded to 29.4%",
        "exercise": "Seated Cable Row",
        "timezone": "America/New_York",
        "exercise_id": "00000000-0000-4000-8000-000000000030",
        "limitations": "Completed logged sets only; machine setup, range of motion and effort were not verified.",
        "current_sets": "115 lb × 9, 115 lb × 9, 115 lb × 9",
        "previous_sets": "100 lb × 8, 100 lb × 8, 100 lb × 8",
        "session_count": 2,
        "current_volume": 3105,
        "previous_volume": 2400,
        "current_workout_id": "e0c78f20-4138-46a3-a166-47b02ab08095",
        "previous_workout_id": "36ec88dc-9ea2-4e20-af58-18fe861a0002"
      },
      "headline": "Your cable rows gained weight and reps together",
      "period_end": "2026-12-04",
      "insight_key": "cable_row_load_reps_2026-11-20_2026-12-04",
      "period_start": "2026-11-20",
      "visualization": {
        "type": "comparison",
        "unit": "lb·reps",
        "items": [
          {
            "label": "Nov 20",
            "value": 2400
          },
          {
            "label": "Dec 4",
            "value": 3105
          }
        ],
        "title": "Seated cable row: logged weight × reps"
      },
      "schema_version": 1
    }
  },
  {
    "id": "0c813edd-b067-473e-b96f-8f7b22ad0104",
    "headline": "The same 30 lateral-raise reps now carry more weight",
    "payload": {
      "metric": {
        "unit": "%",
        "label": "Increase in logged weight",
        "trend": "up",
        "value": 33.3,
        "prefix": "+"
      },
      "sources": [
        "workout_pal"
      ],
      "summary": "On Nov 18 you logged 3 sets of 10 at 15 lb. On Dec 4 you matched all 30 reps at 20 lb—a 33.3% increase in logged weight with no loss of reps or added sets. This comparison uses the weight recorded in WorkoutPal without assuming whether it represents one dumbbell or both.",
      "category": "strength_progress",
      "evidence": {
        "formula": "(20 / 15 - 1) × 100 = 33.333...%, rounded to 33.3%",
        "exercise": "Lateral Raise",
        "timezone": "America/New_York",
        "exercise_id": "00000000-0000-4000-8000-000000000036",
        "limitations": "Completed logged sets only; per-hand convention, technique and effort were not verified.",
        "reps_each_set": 10,
        "session_count": 2,
        "current_weight_lb": 20,
        "sets_each_session": 3,
        "current_workout_id": "e0c78f20-4138-46a3-a166-47b02ab08095",
        "previous_weight_lb": 15,
        "previous_workout_id": "9843cb23-9d84-49c0-b0e1-d33b6ab9ed00"
      },
      "headline": "The same 30 lateral-raise reps now carry more weight",
      "period_end": "2026-12-04",
      "insight_key": "lateral_raise_same_reps_2026-11-18_2026-12-04",
      "period_start": "2026-11-18",
      "visualization": {
        "type": "bar_chart",
        "unit": "lb",
        "title": "Lateral raise: 3 × 10 on both dates",
        "series": [
          {
            "label": "Logged weight",
            "points": [
              {
                "label": "Nov 18",
                "value": 15
              },
              {
                "label": "Dec 4",
                "value": 20
              }
            ]
          }
        ]
      },
      "schema_version": 1
    }
  },
  {
    "id": "b99f3651-a123-4c25-bbc1-c8f30bd880da",
    "headline": "Your training frequency tripled without longer set lists",
    "payload": {
      "metric": {
        "unit": "%",
        "label": "Workout frequency increase",
        "trend": "up",
        "value": 200,
        "prefix": "+"
      },
      "sources": [
        "workout_pal"
      ],
      "summary": "In the latest 30 complete days you logged 12 workouts and 177 completed sets, versus 4 workouts and 60 sets in the preceding 30 days. Sets per workout barely changed (14.75 vs 15). Your increase in logged training exposure came from showing up more often, rather than packing more sets into each session.",
      "category": "hidden_patterns",
      "evidence": {
        "formula": "(12/4-1)*100 = 200%; 60/4=15; 177/12=14.75",
        "prior_sets": 60,
        "limitations": "Completed sessions with end times and completed sets only; distinct IDs; no matching duplicate set signatures in these sessions. New York dates; unlogged activity, session duration and intensity are not measured.",
        "recent_sets": 177,
        "prior_window": "2026-10-06 to 2026-11-04",
        "recent_window": "2026-11-05 to 2026-12-04",
        "prior_sessions": 4,
        "recent_sessions": 12,
        "prior_session_ids": "4e4e64d0-096e-4072-8977-b9936cbccaf6,e5d902dd-1d78-42e5-9d43-fff1f56cf375,0a8d7760-5955-4ff3-8c76-7516fa4fc8fc,1b9c0c8b-6d17-415b-8d29-4bc30db821c5",
        "recent_session_ids": "86792b11-b40e-495e-bb52-8ce98f4cdc7e,d4ff5969-f297-41d7-985a-15b85e49d583,de7f0192-00da-4fa2-bf87-7e673a4fc14c,9843cb23-9d84-49c0-b0e1-d33b6ab9ed00,36ec88dc-9ea2-4e20-af58-18fe861a0002,8f78840d-322d-46d8-806a-f490aee4623f,492998f7-ddf3-402c-9b65-de8c4041d0dc,1cab69b2-4a48-44d9-822c-1b5e208b1f0b,b7bec097-7462-479b-9c56-289ed30cb1da,3d8d3ab4-4aec-4f9a-844f-e544ab568aa0,1885f72e-549a-44b9-8774-4fd8565195b5,e0c78f20-4138-46a3-a166-47b02ab08095"
      },
      "headline": "Your training frequency tripled without longer set lists",
      "period_end": "2026-12-04",
      "insight_key": "training_frequency_vs_sets_per_session:2026-10-06:2026-12-04",
      "period_start": "2026-10-06",
      "visualization": {
        "type": "comparison",
        "unit": "sessions",
        "items": [
          {
            "label": "Oct 6–Nov 4",
            "value": 4
          },
          {
            "label": "Nov 5–Dec 4",
            "value": 12
          }
        ],
        "title": "Workouts per 30 days"
      },
      "schema_version": 1
    }
  },
  {
    "id": "00124aee-cfaa-4006-b468-62224c9bb0c8",
    "headline": "Six extra split-squat reps at the same weight",
    "payload": {
      "metric": {
        "unit": "%",
        "label": "Increase in logged reps",
        "trend": "up",
        "value": 26.1,
        "prefix": "+"
      },
      "sources": [
        "workout_pal"
      ],
      "summary": "Across three logged Bulgarian split-squat sessions, your total reps rose from 23 on Nov 17 to 26 on Nov 29 and 29 on Dec 6, each with three sets at 20 lb. That's 26.1% more reps than Nov 17 without increasing the recorded load.",
      "category": "strength_progress",
      "evidence": {
        "formula": "(29/23-1)*100 = 26.1%",
        "limitations": "Completed sets only; distinct set numbers. Middle session has a different exercise catalog ID but identical logged name and unit; technique, equipment, effort and per-leg counting convention are not verified. Endpoints share the same exercise ID.",
        "session_ids": [
          "de7f0192-00da-4fa2-bf87-7e673a4fc14c",
          "b7bec097-7462-479b-9c56-289ed30cb1da",
          "4950c196-9729-42c8-99e8-9bb860ec2e7e"
        ]
      },
      "headline": "Six extra split-squat reps at the same weight",
      "period_end": "2026-12-06",
      "insight_key": "split_squat_reps_fixed_load:2026-11-17:2026-12-06",
      "period_start": "2026-11-17",
      "visualization": {
        "type": "comparison",
        "unit": "reps",
        "items": [
          {
            "label": "Nov 17",
            "value": 23
          },
          {
            "label": "Nov 29",
            "value": 26
          },
          {
            "label": "Dec 6",
            "value": 29
          }
        ],
        "title": "Bulgarian split squat: three sets at 20 lb"
      },
      "schema_version": 1
    }
  },
  {
    "id": "dc2a0c94-a050-464b-b27f-6fff24be120a",
    "headline": "Leg curls: same reps, 25% heavier",
    "payload": {
      "metric": {
        "unit": "%",
        "label": "Logged load increase",
        "trend": "up",
        "value": 25,
        "prefix": "+"
      },
      "sources": [
        "workout_pal"
      ],
      "summary": "29 reps across three sets on both days.",
      "category": "strength_progress",
      "evidence": {
        "formula": "(100/80-1)*100=25%; reps 29,27,29 respectively",
        "limitations": "Same catalog ID; machine setup and effort unverified.",
        "session_ids": [
          "9843cb23-9d84-49c0-b0e1-d33b6ab9ed00",
          "1885f72e-549a-44b9-8774-4fd8565195b5",
          "3c222a50-2caa-4915-81c0-d7765ece2fd4"
        ]
      },
      "headline": "Leg curls: same reps, 25% heavier",
      "period_end": "2026-12-09",
      "insight_key": "leg_curl_fixed_reps:2026-11-18:2026-12-09",
      "period_start": "2026-11-18",
      "visualization": {
        "type": "comparison",
        "unit": "lb",
        "items": [
          {
            "label": "Nov 18",
            "value": 80
          },
          {
            "label": "Dec 1",
            "value": 90
          },
          {
            "label": "Dec 9",
            "value": 100
          }
        ],
        "title": "Logged load increase"
      },
      "schema_version": 1
    }
  },
  {
    "id": "bb323188-69d9-4c44-a905-794ed9ec1e61",
    "headline": "Nine reps at 45 lb on your hotel bench press",
    "payload": {
      "metric": {
        "unit": "%",
        "label": "Best-set rep increase",
        "trend": "up",
        "value": 12.5,
        "prefix": "+"
      },
      "sources": [
        "workout_pal"
      ],
      "summary": "Your best 45-lb set rose from 8 to 9 reps.",
      "category": "strength_progress",
      "evidence": {
        "formula": "(9/8-1)*100=12.5%",
        "limitations": "Same catalog ID and logged load; hotel equipment, preceding sets and effort differ or are unverified.",
        "session_ids": [
          "8f78840d-322d-46d8-806a-f490aee4623f",
          "08e01373-aca7-4b32-838b-af80942ca060"
        ]
      },
      "headline": "Nine reps at 45 lb on your hotel bench press",
      "period_end": "2026-12-07",
      "insight_key": "bench_press_45lb_best_reps:2026-11-23:2026-12-07",
      "period_start": "2026-11-23",
      "visualization": {
        "type": "comparison",
        "unit": "reps",
        "items": [
          {
            "label": "Nov 23",
            "value": 8
          },
          {
            "label": "Dec 7",
            "value": 9
          }
        ],
        "title": "Best-set rep increase"
      },
      "schema_version": 1
    }
  },
  {
    "id": "898d5908-122c-4c2c-97c4-c377959b32ce",
    "headline": "Lifting days aren't costing you your daily steps",
    "payload": {
      "metric": {
        "unit": "%",
        "label": "Steps retained on lifting days",
        "trend": "flat",
        "value": 97.6
      },
      "sources": [
        "workout_pal",
        "apple_health"
      ],
      "summary": "8,017 steps on lifting days vs 8,214 on other days.",
      "category": "hidden_patterns",
      "evidence": {
        "formula": "8017.0769/8214.2*100=97.6%",
        "timezone": "America/New_York",
        "other_days": 10,
        "limitations": "23 complete calendar days; Apple Health daily aggregated steps, grouped by completed WorkoutPal sessions with completed sets. Steps include exercise; other days may include cardio. Observational association, not causation.",
        "lifting_days": 13,
        "lifting_dates": [
          "2026-11-16",
          "2026-11-17",
          "2026-11-18",
          "2026-11-20",
          "2026-11-23",
          "2026-11-25",
          "2026-11-26",
          "2026-11-29",
          "2026-11-30",
          "2026-12-01",
          "2026-12-04",
          "2026-12-06",
          "2026-12-07"
        ]
      },
      "headline": "Lifting days aren't costing you your daily steps",
      "period_end": "2026-12-08",
      "insight_key": "steps_lifting_vs_other:2026-11-16:2026-12-08",
      "period_start": "2026-11-16",
      "visualization": {
        "type": "comparison",
        "unit": "steps/day",
        "items": [
          {
            "label": "Lifting days",
            "value": 8017
          },
          {
            "label": "Other days",
            "value": 8214
          }
        ],
        "title": "Average daily steps"
      },
      "schema_version": 1
    }
  }
];
