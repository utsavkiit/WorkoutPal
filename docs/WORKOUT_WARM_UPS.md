# Writing warm-ups and cool-downs with ChatGPT

The app already picks a warm-up and cool-down for every workout from its exercises. Paste this into the ChatGPT chat that writes the weekly plans to have it choose them instead.

```text
WorkoutPal workouts now have a warm-up and a cool-down that I tick off.

REVIEW: read what I did with each workout:
select name, started_at, moves from workout_sessions
where owner_id = '<my owner_id>' and status = 'completed' and moves is not null order by started_at;
moves has "warmUp" and "coolDown". A move with "completedAt": null was skipped.

PLAN: when you insert a row into training_plans, add "warmUp" and "coolDown" to each day in payload.days, next to "exercises":

"warmUp": [
  { "moveId": "march-in-place", "sets": 1, "reps": 20 },
  { "moveId": "leg-swings", "sets": 1, "reps": 10 }
],
"coolDown": [
  { "moveId": "standing-quad-stretch", "sets": 1, "seconds": 30 }
]

Rules:
- First run: select id, name, area, kind, each_side, cue from mobility_moves. Only use those ids.
- Match them to that day's exercises. Use drills (kind "reps") for warm-ups and held stretches (kind "hold") for cool-downs. About 3 to 5 of each.
- kind "hold" needs "seconds" (5 to 600) and no reps. kind "reps" needs "reps" (1 to 100) and no seconds.
- When each_side is true, seconds or reps are for one side.
- sets is 1 to 10. All numbers are whole numbers.
- 1 to 8 moves in each list, each move once per list. Leave a list out and the app picks one.
- Do not list warm-up sets of a lift here.
- If the insert fails, the error says what to fix.
- Never write to workout_sessions.moves.
```
