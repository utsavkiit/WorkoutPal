-- Warm-ups and cool-downs for workouts: more moves, plan validation, and what was ticked.
begin;

insert into public.mobility_moves (id, name, area, kind, each_side, cue) values
  ('march-in-place', 'March in place', 'Whole body', 'reps', true, 'Drive your knees to hip height and swing your arms. Speed up until you feel warm.'),
  ('bodyweight-squats', 'Bodyweight squats', 'Hips', 'reps', false, 'Sit down between your hips, heels flat, then stand tall. Go a little deeper each rep.'),
  ('overhead-triceps-stretch', 'Overhead triceps stretch', 'Shoulders', 'hold', true, 'Hand down your upper back. Use the other hand to ease your elbow back.'),
  ('cross-body-shoulder-stretch', 'Cross-body shoulder stretch', 'Shoulders', 'hold', true, 'Bring one arm across your chest and hug it in with the other. Keep that shoulder down.');

-- What a finished workout's warm-up and cool-down held. completedAt is null for a move that was skipped.
alter table public.workout_sessions add column moves jsonb
  check (moves is null or coalesce(jsonb_typeof(moves->'warmUp') = 'array' and jsonb_typeof(moves->'coolDown') = 'array', false));

-- A plan day may carry its own warmUp and coolDown. Mirrors `usable` in src/training/warmUp.ts, so a list the app would ignore is refused when it is written.
create function public.validate_training_plan_moves() returns trigger language plpgsql set search_path = '' as $$
declare d jsonb; m jsonb; section text; known public.mobility_moves; ids text[];
begin
  for d in select value from jsonb_array_elements(new.payload->'days') loop
    foreach section in array array['warmUp', 'coolDown'] loop
      continue when not d ? section;
      if jsonb_typeof(d->section) <> 'array' or jsonb_array_length(d->section) not between 1 and 8 then raise exception 'Day %: % must hold 1 to 8 moves, or be left out', d->>'id', section; end if;
      ids := '{}';
      for m in select value from jsonb_array_elements(d->section) loop
        select * into known from public.mobility_moves where id = m->>'moveId';
        if not found then raise exception 'Unknown moveId %. Use an id from mobility_moves.', m->>'moveId'; end if;
        if known.id = any(ids) then raise exception 'Day %: % lists % twice', d->>'id', section, known.id; end if;
        ids := array_append(ids, known.id);
        if not public.mobility_whole_number(m->'sets', 1, 10) then raise exception '% needs sets from 1 to 10', known.id; end if;
        if known.kind = 'hold' and (not public.mobility_whole_number(m->'seconds', 5, 600) or m->>'reps' is not null) then raise exception '% is a hold: give seconds from 5 to 600 and no reps', known.id; end if;
        if known.kind = 'reps' and (not public.mobility_whole_number(m->'reps', 1, 100) or m->>'seconds' is not null) then raise exception '% is a drill: give reps from 1 to 100 and no seconds', known.id; end if;
      end loop;
    end loop;
  end loop;
  return new;
end $$;
-- Triggers run in name order, so validate_training_plan has already checked that days is an array.
create trigger validate_training_plan_moves before insert on public.training_plans for each row execute function public.validate_training_plan_moves();

commit;
