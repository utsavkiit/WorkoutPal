begin;
-- A stale offline device must not restore a session deleted by another device.
create function public.reject_deleted_workout() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if exists(select 1 from public.workout_deletions where id=new.id and owner_id=new.owner_id) then
   raise exception 'Workout has been deleted';
 end if;
 return new;
end $$;
create trigger reject_deleted_workout before insert or update on public.workout_sessions
for each row execute function public.reject_deleted_workout();
revoke all on function public.reject_deleted_workout() from public,anon,authenticated;
commit;
