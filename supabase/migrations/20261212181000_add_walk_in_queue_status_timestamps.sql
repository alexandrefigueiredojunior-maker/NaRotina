create or replace function public.set_walk_in_queue_status_timestamps()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  if new.status is distinct from old.status then
    if new.status = 'called' and new.called_at is null then
      new.called_at := now();
    elsif new.status = 'in_progress' and new.started_at is null then
      new.started_at := now();
    elsif new.status = 'completed' and new.completed_at is null then
      new.completed_at := now();
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_set_walk_in_queue_status_timestamps on public.walk_in_queue;
create trigger trg_set_walk_in_queue_status_timestamps
before update on public.walk_in_queue
for each row execute function public.set_walk_in_queue_status_timestamps();

revoke all on function public.set_walk_in_queue_status_timestamps() from public, anon, authenticated;
