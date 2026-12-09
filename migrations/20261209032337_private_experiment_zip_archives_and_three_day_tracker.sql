-- Private S3 object references only. Preserve the earlier CSV records and functions.
create table public.study_experiment_upload_sessions (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null references public.study_participants(owner_id) on delete cascade,
  day text not null check(day in ('offline_day1','online_day1','online_day2')),
  original_name text not null check(length(original_name) between 5 and 160 and lower(original_name) like '%.zip'),
  size bigint not null check(size between 22 and 1073741824),
  object_key text not null unique default ('experiments/' || gen_random_uuid()::text || '.zip'),
  upload_id text,
  state text not null default 'pending' check(state in ('pending','completing','completed','cancelled','failed')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '2 hours'
);
create index experiment_sessions_owner on public.study_experiment_upload_sessions(owner_id,created_at);
create table public.study_experiment_archives (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null references public.study_participants(owner_id) on delete cascade,
  upload_session_id uuid not null unique references public.study_experiment_upload_sessions(id) on delete cascade,
  day text not null check(day in ('offline_day1','online_day1','online_day2')),
  original_name text not null,
  file_type text not null default 'application/zip' check(file_type = 'application/zip'),
  size bigint not null check(size between 22 and 1073741824),
  entry_count integer not null check(entry_count between 1 and 5000),
  etag text not null,
  object_key text not null unique,
  object_version text,
  created_at timestamptz not null default now(),
  unique(owner_id,day)
);
alter table public.study_experiment_upload_sessions enable row level security;
alter table public.study_experiment_archives enable row level security;
create policy experiment_sessions_read_own on public.study_experiment_upload_sessions for select to authenticated using(owner_id = (select auth.uid()));
create policy experiment_archives_read_own on public.study_experiment_archives for select to authenticated using(owner_id = (select auth.uid()));
grant select(id,owner_id,day,original_name,size,state,created_at,expires_at) on public.study_experiment_upload_sessions to authenticated;
grant select(id,owner_id,day,original_name,file_type,size,entry_count,etag,created_at) on public.study_experiment_archives to authenticated;
grant all on public.study_experiment_upload_sessions,public.study_experiment_archives to service_role;

create function public.study_begin_archive(p_owner text,p_body jsonb) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare p public.study_participants; session public.study_experiment_upload_sessions;
begin
  select * into strict p from public.study_participants where owner_id=p_owner for update;
  if p.consented_at is null or p.withdrawn_at is not null then raise exception 'Consent required' using errcode='42501'; end if;
  if exists(select 1 from public.study_experiment_archives where owner_id=p_owner and day=p_body->>'day') then raise exception 'Day already uploaded' using errcode='23505'; end if;
  if (select count(*) from public.study_experiment_upload_sessions where owner_id=p_owner and state in ('pending','completing') and expires_at>now()) >= 3 then raise exception 'Finish or cancel pending uploads' using errcode='23514'; end if;
  insert into public.study_experiment_upload_sessions(owner_id,day,original_name,size)
    values(p_owner,p_body->>'day',p_body->>'original_name',(p_body->>'size')::bigint) returning * into session;
  return to_jsonb(session);
end $$;

create function public.study_claim_archive(p_owner text,p_session uuid) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare session public.study_experiment_upload_sessions;
begin
  select * into strict session from public.study_experiment_upload_sessions where id=p_session and owner_id=p_owner for update;
  if session.state <> 'pending' or session.expires_at < now() then raise exception 'Upload expired or already finishing' using errcode='23505'; end if;
  update public.study_experiment_upload_sessions set state='completing' where id=p_session;
  return to_jsonb(session);
end $$;

create function public.study_finish_archive(p_owner text,p_session uuid,p_version text,p_etag text,p_entries integer) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare p public.study_participants; session public.study_experiment_upload_sessions; archive public.study_experiment_archives;
begin
  select * into strict p from public.study_participants where owner_id=p_owner for update;
  if p.consented_at is null or p.withdrawn_at is not null then raise exception 'Consent required' using errcode='42501'; end if;
  select * into strict session from public.study_experiment_upload_sessions where id=p_session and owner_id=p_owner for update;
  if session.state <> 'completing' then raise exception 'Upload is not ready' using errcode='23514'; end if;
  insert into public.study_experiment_archives(owner_id,upload_session_id,day,original_name,size,entry_count,etag,object_key,object_version)
    values(p_owner,session.id,session.day,session.original_name,session.size,p_entries,p_etag,session.object_key,p_version) returning * into archive;
  update public.study_experiment_upload_sessions set state='completed' where id=p_session;
  return to_jsonb(archive)-'owner_id'-'object_key'-'object_version'-'upload_session_id';
end $$;

create function public.study_dashboard_v3(p_owner text) returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare base jsonb; archives jsonb; received integer; uploaded_at timestamptz; tasks jsonb; state text;
begin
  base:=public.study_dashboard_v2(p_owner);
  select count(*),max(created_at),coalesce(jsonb_agg(to_jsonb(a)-'owner_id'-'object_key'-'object_version'-'upload_session_id' order by day),'[]'::jsonb)
    into received,uploaded_at,archives from public.study_experiment_archives a where owner_id=p_owner;
  select jsonb_agg(case when task->>'code'='upload' then task || jsonb_build_object('title','Upload experiment data','completed_at',case when received=3 then uploaded_at else null end) else task end order by position)
    into tasks from jsonb_array_elements(base->'tasks') with ordinality t(task,position);
  state:=base->>'status';
  if state not in ('invited','withdrawn') then
    if not exists(select 1 from jsonb_array_elements(tasks) t where t->>'completed_at' is null) then state:='completed';
    elsif state='completed' or received>0 then state:='active'; end if;
  end if;
  return base || jsonb_build_object('tasks',tasks,'status',state,'experiment_archives',archives,'experiment_upload_limit_bytes',1073741824);
end $$;
revoke execute on function public.study_begin_archive(text,jsonb),public.study_claim_archive(text,uuid),public.study_finish_archive(text,uuid,text,text,integer),public.study_dashboard_v3(text) from public,anon,authenticated;
grant execute on function public.study_begin_archive(text,jsonb),public.study_claim_archive(text,uuid),public.study_finish_archive(text,uuid,text,text,integer),public.study_dashboard_v3(text) to service_role;

