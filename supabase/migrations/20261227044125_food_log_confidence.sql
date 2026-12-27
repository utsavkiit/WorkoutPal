-- How far a logged meal's calories can be trusted. Null means logged before
-- confidence existed; the app never guesses a level for old entries.
alter table public.food_log_entries
  add column confidence text check (confidence in ('high', 'medium', 'low'));
