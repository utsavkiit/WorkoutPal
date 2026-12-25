import { CompletedSet } from '../types';
// Real WorkoutPal history for Nov 23-29, 2026, read from Supabase (workout_sessions/workout_exercises/workout_sets).
// Each tuple: [exerciseId, name, muscleGroup of catalog row or null, completed sets]. Sets are attributed to the session's ended_at.
type Row = [string, string, string | null, number];
const sessions: { endedAt: string; rows: Row[] }[] = [
  { endedAt: '2026-11-23T16:40:47Z', rows: [
    ['00000000-0000-4000-8000-000000000003','Dumbbell Bench Press','Chest',3], ['00000000-0000-4000-8000-000000000028','Barbell Row','Back',3],
    ['00000000-0000-4000-8000-000000000034','Dumbbell Shoulder Press','Shoulders',3], ['00000000-0000-4000-8000-000000000027','Lat Pulldown','Back',3],
    ['00000000-0000-4000-8000-000000000047','Triceps Pushdown','Triceps',3], ['00000000-0000-4000-8000-000000000060','Cable Crunch','Core',3]] },
  { endedAt: '2026-11-25T16:52:40.652Z', rows: [
    ['e0306ea0-c601-4333-ab90-4f36eb586cb1','Incline Dumbbell Press',null,3], ['95923664-6167-4edd-ad9f-fecb8bc62b78','Face Pull',null,3],
    ['26ae226f-373a-4a2a-a413-f648630f9a9a','Seated Cable Row',null,3], ['eb589bfc-3d32-4df7-9b6f-b6238233fcaf','Barbell Curl',null,3],
    ['b38c2683-f3b9-4b0b-abc2-cae4758046e9','Hanging Knee Raise',null,3], ['b302c69e-d9d1-4be3-a9bb-c85a8cf2c810','Lateral Raise',null,3]] },
  { endedAt: '2026-11-26T17:30:00Z', rows: [
    ['95c7cf41-e253-4ae6-b59a-46dac0b24bd8','Back Squat',null,2], ['557964d4-93f4-454f-9e27-54f71ba56b09','Romanian Deadlift',null,3],
    ['6e9891fb-5553-4dc8-a66b-2a1a403c0c2c','Leg Press',null,3], ['d0cae265-0c2e-453a-84de-7217155ebdfe','Leg Curl',null,2], ['25089325-dd80-4f5e-a76e-cd501213b43d','Calf Raise',null,2]] },
  { endedAt: '2026-11-29T15:39:24.549Z', rows: [
    ['6107da5a-6da5-4424-9940-184c07ff8ab4','Deadlift',null,3], ['970070d5-7566-470c-a92d-977458405761','Bulgarian Split Squat',null,3],
    ['dd714acc-697b-4b2b-8a3a-77773a4a5722','Leg Curl',null,3], ['177aea8e-b681-43f0-b7cb-9a168a8d3db5','Leg Press',null,3], ['bb69409a-a92c-42d3-bf79-6a3528eeed36','Calf Extension','Calves',3]] },
];
export const NOV_23_29_SETS: CompletedSet[] = sessions.flatMap(s => s.rows.flatMap(([exerciseId, exerciseName, group, n]) =>
  Array.from({ length: n }, (_, i) => ({ setId: `${exerciseId}-${i}`, exerciseId, exerciseName, muscleGroup: group ?? '', performedAt: s.endedAt, rir: null }))));
