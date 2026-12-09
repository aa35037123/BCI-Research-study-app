-- Keep versioning and scoped S3 permissions; only the server writes immutable final keys.
alter table public.study_experiment_upload_sessions alter column object_key set default ('staging/' || gen_random_uuid()::text || '.zip');
create or replace function public.study_finish_archive(p_owner text,p_session uuid,p_version text,p_etag text,p_entries integer) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare p public.study_participants; session public.study_experiment_upload_sessions; archive public.study_experiment_archives;
begin
  select * into strict p from public.study_participants where owner_id=p_owner for update;
  if p.consented_at is null or p.withdrawn_at is not null then raise exception 'Consent required' using errcode='42501'; end if;
  select * into strict session from public.study_experiment_upload_sessions where id=p_session and owner_id=p_owner for update;
  if session.state <> 'completing' then raise exception 'Upload is not ready' using errcode='23514'; end if;
  insert into public.study_experiment_archives(owner_id,upload_session_id,day,original_name,size,entry_count,etag,object_key,object_version)
    values(p_owner,session.id,session.day,session.original_name,session.size,p_entries,p_etag,replace(session.object_key,'staging/','experiments/'),p_version) returning * into archive;
  update public.study_experiment_upload_sessions set state='completed' where id=p_session;
  return to_jsonb(archive)-'owner_id'-'object_key'-'object_version'-'upload_session_id';
end $$;

