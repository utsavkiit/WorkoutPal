begin;
-- WP-038: let an owner correct or remove a workout's plan-day association.
-- The previous trigger made plan_assignment immutable once set, which blocked
-- the "associate an existing workout with a plan day" flow and its correction.
-- Ownership safety is unchanged: RLS still limits updates to the owner, and the
-- association must still reference a plan day owned by the same user.
drop trigger validate_workout_plan_assignment on public.workout_sessions;
create or replace function public.validate_workout_plan_assignment() returns trigger
language plpgsql set search_path='' as $$
declare p jsonb;
begin
 if new.plan_assignment is null then return new; end if;
 select payload into p from public.training_plans where id=(new.plan_assignment->>'planId')::uuid and owner_id=new.owner_id;
 if p is null or p->>'timezone'<>new.plan_assignment->>'timezone'
 or extract(isodow from (new.plan_assignment->>'weekStart')::date)<>1
 or not exists(select 1 from jsonb_array_elements(p->'days') d where d->>'id'=new.plan_assignment->>'dayId') then raise exception 'Workout requires an owned plan day'; end if;
 return new;
end $$;
create trigger validate_workout_plan_assignment before insert or update on public.workout_sessions
for each row execute function public.validate_workout_plan_assignment();
commit;
