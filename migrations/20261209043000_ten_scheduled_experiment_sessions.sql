-- Expand the schedule without renaming existing receipt/session keys or changing ownership.
alter table public.study_experiment_upload_sessions drop constraint study_experiment_upload_sessions_day_check;
alter table public.study_experiment_upload_sessions add constraint study_experiment_upload_sessions_day_check check(day in ('offline_day1','online_day1','offline_day2','online_day2','offline_day3','online_day3','offline_day4','online_day4','offline_day5','online_day5'));
alter table public.study_experiment_archives drop constraint study_experiment_archives_day_check;
alter table public.study_experiment_archives add constraint study_experiment_archives_day_check check(day in ('offline_day1','online_day1','offline_day2','online_day2','offline_day3','online_day3','offline_day4','online_day4','offline_day5','online_day5'));

-- Shared fictional schedule metadata, available only through the authenticated server dashboard.
create function public.study_experiment_schedule() returns jsonb language sql immutable security invoker set search_path = '' as $$
  select '[{"key":"offline_day1","label":"Offline session 1","kind":"offline","number":1,"date":"2026-10-19","starts":"10:00","ends":"12:00","timezone":"America/Chicago"},{"key":"online_day1","label":"Online session 1","kind":"online","number":1,"date":"2026-10-26","starts":"10:00","ends":"12:00","timezone":"America/Chicago"},{"key":"offline_day2","label":"Offline session 2","kind":"offline","number":2,"date":"2026-11-02","starts":"10:00","ends":"12:00","timezone":"America/Chicago"},{"key":"online_day2","label":"Online session 2","kind":"online","number":2,"date":"2026-11-09","starts":"10:00","ends":"12:00","timezone":"America/Chicago"},{"key":"offline_day3","label":"Offline session 3","kind":"offline","number":3,"date":"2026-11-16","starts":"10:00","ends":"12:00","timezone":"America/Chicago"},{"key":"online_day3","label":"Online session 3","kind":"online","number":3,"date":"2026-11-23","starts":"10:00","ends":"12:00","timezone":"America/Chicago"},{"key":"offline_day4","label":"Offline session 4","kind":"offline","number":4,"date":"2026-11-30","starts":"10:00","ends":"12:00","timezone":"America/Chicago"},{"key":"online_day4","label":"Online session 4","kind":"online","number":4,"date":"2026-12-07","starts":"10:00","ends":"12:00","timezone":"America/Chicago"},{"key":"offline_day5","label":"Offline session 5","kind":"offline","number":5,"date":"2026-12-14","starts":"10:00","ends":"12:00","timezone":"America/Chicago"},{"key":"online_day5","label":"Online session 5","kind":"online","number":5,"date":"2026-12-21","starts":"10:00","ends":"12:00","timezone":"America/Chicago"}]'::jsonb;
$$;
create function public.study_dashboard_v4(p_owner text) returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare base jsonb; schedule jsonb; received integer; expected integer; uploaded_at timestamptz; tasks jsonb; state text;
begin
  base:=public.study_dashboard_v3(p_owner);
  schedule:=public.study_experiment_schedule(); expected:=jsonb_array_length(schedule);
  select count(*),max(created_at) into received,uploaded_at from public.study_experiment_archives
    where owner_id=p_owner and day in (select item->>'key' from jsonb_array_elements(schedule) item);
  select jsonb_agg(case when task->>'code'='upload' then task || jsonb_build_object('completed_at',case when received=expected then uploaded_at else null end) else task end order by position)
    into tasks from jsonb_array_elements(base->'tasks') with ordinality t(task,position);
  state:=base->>'status';
  if state not in ('invited','withdrawn') then
    if not exists(select 1 from jsonb_array_elements(tasks) t where t->>'completed_at' is null) then state:='completed';
    elsif state='completed' or received>0 then state:='active'; end if;
  end if;
  return base || jsonb_build_object('tasks',tasks,'status',state,'experiment_schedule',schedule);
end $$;
revoke execute on function public.study_experiment_schedule(), public.study_dashboard_v4(text) from public,anon,authenticated;
grant execute on function public.study_experiment_schedule(), public.study_dashboard_v4(text) to service_role;
