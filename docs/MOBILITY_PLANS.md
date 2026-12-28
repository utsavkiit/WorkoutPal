# Writing mobility plans with ChatGPT

Paste this into the ChatGPT chat that writes the weekly plans.

```text
WorkoutPal now has weekly mobility plans, separate from strength plans.

REVIEW: at the end of each week, read my finished sessions:
select week_start, name, started_at, active_seconds, moves, note from mobility_sessions
where owner_id = '<my owner_id>' and deleted_at is null order by started_at;
In moves, "sets" is what was planned, "completedSets" is what I finished, and "completed" lists each finished hold or set, by side where it applies. Compare with the sessions in that week's mobility_plans row to see what I missed.

PLAN: insert one row into mobility_plans (id, owner_id, payload). Use the same owner_id as my rows in training_plans. id is a new UUID, and payload.id must equal it.

payload:
{
  "version": 1,
  "id": "<same uuid>",
  "name": "Hips and ankles week",
  "rationale": "One or two sentences I will see in the app.",
  "timezone": "America/New_York",
  "effectiveWeek": "2027-01-04",
  "createdAt": "2027-01-03T18:00:00.000Z",
  "sessions": [
    { "id": "session-1", "name": "Hips and ankles", "moves": [
      { "moveId": "calf-stretch", "sets": 2, "seconds": 45 },
      { "moveId": "cat-cow", "sets": 2, "reps": 10 }
    ] }
  ]
}

Rules:
- First run: select id, name, area, kind, each_side, cue from mobility_moves. Only use those ids.
- kind "hold" needs "seconds" (5 to 600) and no reps. kind "reps" needs "reps" (1 to 100) and no seconds.
- When each_side is true, seconds or reps are for one side.
- sets is 1 to 10. All numbers are whole numbers.
- 1 to 14 sessions in the order I should do them, each with its own id and 1 to 15 moves. They are not tied to weekdays.
- effectiveWeek is the Monday the plan starts. createdAt is the current time in UTC.
- Saved plans cannot be edited. To change one, insert a new plan with a new id and a later createdAt.
- If the insert fails, the error says what to fix.
- Never write to mobility_sessions.
```
