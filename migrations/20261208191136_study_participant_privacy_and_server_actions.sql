-- Synthetic companion study only. No existing Django or BCI data is imported.
create table public.study_participants (
  owner_id text primary key references auth."user"(id) on delete cascade,
  participant_id text not null unique check (participant_id ~ '^DEMO-[A-Z0-9-]{1,40}$'),
  synthetic_only boolean not null default true check (synthetic_only),
  joined_at timestamptz not null default now(),
  consented_at timestamptz,
  withdrawn_at timestamptz,
  briefing_completed_at timestamptz
);
create table public.study_researchers (
  owner_id text primary key references auth."user"(id) on delete cascade
);
create table public.study_surveys (
  owner_id text primary key references public.study_participants(owner_id) on delete cascade,
  focus integer not null check (focus between 1 and 5),
  comfort integer not null check (comfort between 1 and 5),
  submitted_at timestamptz not null default now()
);
create table public.study_uploads (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null references public.study_participants(owner_id) on delete cascade,
  session_id text not null check (session_id ~ '^[a-zA-Z0-9_-]{1,64}$'),
  created_at timestamptz not null default now(),
  original_name text not null check (length(original_name) between 5 and 160 and lower(original_name) like '%.csv'),
  file_type text not null default 'text/csv' check (file_type = 'text/csv'),
  size integer not null check (size between 1 and 2097152),
  raw_csv text not null check (octet_length(raw_csv) between 1 and 2097152),
  summary jsonb not null check (jsonb_typeof(summary) = 'array' and jsonb_array_length(summary) between 1 and 3),
  unique (owner_id, session_id)
);
create index study_uploads_owner_created on public.study_uploads(owner_id, created_at desc);
alter table public.study_participants enable row level security;
alter table public.study_researchers enable row level security;
alter table public.study_surveys enable row level security;
alter table public.study_uploads enable row level security;
create policy participants_read_self on public.study_participants for select to authenticated using (owner_id = (select auth.uid()));
create policy researchers_read_self on public.study_researchers for select to authenticated using (owner_id = (select auth.uid()));
create policy surveys_read_self on public.study_surveys for select to authenticated using (owner_id = (select auth.uid()));
create policy uploads_read_self on public.study_uploads for select to authenticated using (owner_id = (select auth.uid()));
grant select on public.study_participants, public.study_researchers, public.study_surveys, public.study_uploads to authenticated;
-- Every mutation is validated by the app server. Browser roles receive no write grants.
grant all on public.study_participants, public.study_researchers, public.study_surveys, public.study_uploads to service_role;

-- Invoker functions: only the signed AWS server role can call these. No definer bypass.
create function public.study_community() returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  period_start timestamptz := ((now() at time zone 'UTC')::date - 29)::timestamp at time zone 'UTC';
  period_end timestamptz := ((now() at time zone 'UTC')::date + 1)::timestamp at time zone 'UTC';
  period jsonb;
  n integer; done integer; surveys integer; on1_n integer; on1_mean numeric;
begin
  period := jsonb_build_object('start', (period_start at time zone 'UTC')::date, 'end', (period_end at time zone 'UTC')::date - 1, 'timezone', 'UTC');
  with cohort as (
    select p.*, s.submitted_at, u.created_at as uploaded_at
    from public.study_participants p
    left join public.study_surveys s using (owner_id)
    left join lateral (select min(created_at) as created_at from public.study_uploads where owner_id = p.owner_id) u on true
    where p.joined_at >= period_start and p.joined_at < period_end and p.consented_at is not null and p.withdrawn_at is null
  ) select count(*), coalesce(sum(
      coalesce((briefing_completed_at >= period_start and briefing_completed_at < period_end)::integer, 0) +
      coalesce((submitted_at >= period_start and submitted_at < period_end)::integer, 0) +
      coalesce((uploaded_at >= period_start and uploaded_at < period_end)::integer, 0)), 0),
    count(*) filter (where submitted_at >= period_start and submitted_at < period_end)
    into n, done, surveys from cohort;
  select count(*), avg((x.row->>'window_balanced_accuracy')::numeric) * 100 into on1_n, on1_mean
  from public.study_participants p
  cross join lateral (
    select row from public.study_uploads u cross join lateral jsonb_array_elements(u.summary) row
    where u.owner_id = p.owner_id and u.created_at >= period_start and u.created_at < period_end and row->>'session' = 'ON1'
    order by u.created_at desc, u.id desc limit 1
  ) x
  where p.joined_at >= period_start and p.joined_at < period_end and p.consented_at is not null and p.withdrawn_at is null;
  return jsonb_build_object('minimum_group_size', 5, 'period', period,
    'cohort', 'Fictional participants enrolled in this period who consented and have not withdrawn',
    'metrics', (select jsonb_agg(jsonb_build_object('key', key, 'label', label, 'period', period,
      'suppressed', contributors < 5, 'value', case when contributors >= 5 then round(value, 1) else null end,
      'participant_count', case when contributors >= 5 then contributors else null end,
      'message', case when contributors < 5 then 'Not enough responses to show a community summary.' else null end) order by position)
      from (values
        (1, 'tasks', 'Task completion', case when n > 0 then 100.0 * done / (3 * n) else 0 end, n),
        (2, 'surveys', 'Survey completion', case when n > 0 then 100.0 * surveys / n else 0 end, n),
        (3, 'on1_accuracy', 'Average ON1 balanced accuracy', coalesce(on1_mean, 0), on1_n)
      ) m(position, key, label, value, contributors)));
end $$;

create function public.study_dashboard(p_owner text) returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'participant_id', p.participant_id, 'joined_at', p.joined_at,
    'status', case when p.withdrawn_at is not null then 'withdrawn' when p.consented_at is null then 'invited'
      when p.briefing_completed_at is not null and s.owner_id is not null and u.uploaded_at is not null then 'completed'
      when p.briefing_completed_at is not null or s.owner_id is not null or u.uploaded_at is not null then 'active' else 'consented' end,
    'tasks', jsonb_build_array(
      jsonb_build_object('id', 1, 'code', 'briefing', 'title', 'Read study briefing', 'completed_at', p.briefing_completed_at),
      jsonb_build_object('id', 2, 'code', 'survey', 'title', 'Complete study survey', 'completed_at', s.submitted_at),
      jsonb_build_object('id', 3, 'code', 'upload', 'title', 'Upload experiment results', 'completed_at', u.uploaded_at)),
    'survey', case when s.owner_id is not null then jsonb_build_object('focus', s.focus, 'comfort', s.comfort, 'submitted_at', s.submitted_at) else null end,
    'uploads', coalesce((select jsonb_agg(to_jsonb(v) - 'raw_csv' - 'owner_id' order by v.created_at desc, v.id desc) from public.study_uploads v where v.owner_id = p.owner_id), '[]'::jsonb),
    'upload_limit_bytes', 2097152, 'community', public.study_community())
  from public.study_participants p left join public.study_surveys s using(owner_id)
  left join lateral (select min(created_at) as uploaded_at from public.study_uploads where owner_id = p.owner_id) u on true
  where p.owner_id = p_owner
$$;

create function public.study_action(p_owner text, p_action text, p_body jsonb) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare p public.study_participants; uploaded public.study_uploads;
begin
  -- Serializes consent, submission and withdrawal for this participant.
  select * into strict p from public.study_participants where owner_id = p_owner for update;
  if p_action = 'withdraw' then
    if p_body->'confirm' is distinct from 'true'::jsonb then raise exception 'Confirm withdrawal' using errcode = '22023'; end if;
    update public.study_participants set withdrawn_at = coalesce(withdrawn_at, now()) where owner_id = p_owner;
  elsif p_action = 'consent' then
    if p.withdrawn_at is not null then raise exception 'Withdrawn' using errcode = '42501'; end if;
    if p_body->'agree' is distinct from 'true'::jsonb then raise exception 'Confirm consent' using errcode = '22023'; end if;
    update public.study_participants set consented_at = coalesce(consented_at, now()) where owner_id = p_owner;
  else
    if p.consented_at is null or p.withdrawn_at is not null then raise exception 'Consent required' using errcode = '42501'; end if;
    if p_action = 'briefing' then
      update public.study_participants set briefing_completed_at = coalesce(briefing_completed_at, now()) where owner_id = p_owner;
    elsif p_action = 'survey' then
      if jsonb_typeof(p_body->'focus') is distinct from 'number' or jsonb_typeof(p_body->'comfort') is distinct from 'number'
        or p_body->>'focus' !~ '^[1-5]$' or p_body->>'comfort' !~ '^[1-5]$' then raise exception 'Invalid survey' using errcode = '22023'; end if;
      insert into public.study_surveys(owner_id, focus, comfort) values (p_owner, (p_body->>'focus')::integer, (p_body->>'comfort')::integer);
    elsif p_action = 'upload' then
      insert into public.study_uploads(owner_id, session_id, original_name, size, raw_csv, summary)
      values (p_owner, p_body->>'session_id', p_body->>'original_name', octet_length(p_body->>'raw_csv'), p_body->>'raw_csv', p_body->'summary') returning * into uploaded;
      return jsonb_build_object('upload', to_jsonb(uploaded) - 'raw_csv' - 'owner_id');
    else raise exception 'Unknown action' using errcode = '22023'; end if;
  end if;
  return jsonb_build_object('detail', 'Saved.');
end $$;
revoke execute on function public.study_community(), public.study_dashboard(text), public.study_action(text,text,jsonb) from public, anon, authenticated;
grant execute on function public.study_community(), public.study_dashboard(text), public.study_action(text,text,jsonb) to service_role;

