create function public.study_enroll_participant(p_owner text, p_username text, p_email text)
returns void language plpgsql security invoker set search_path = '' as $$
declare existing public.study_participants;
begin
  perform pg_advisory_xact_lock(hashtext('study_enroll_participant'));
  if exists(select 1 from public.study_researchers where owner_id=p_owner) then
    raise exception 'Researcher accounts cannot be enrolled as participants' using errcode='23514';
  end if;
  select * into existing from public.study_participants where owner_id=p_owner;
  if found and lower(existing.participant_id) <> lower(p_username) then
    raise exception 'Account already enrolled under another username' using errcode='23505';
  end if;
  insert into public.study_participants(owner_id,participant_id) values(p_owner,p_username)
    on conflict(owner_id) do nothing;
  if exists(select 1 from public.study_participant_login_emails where owner_id=p_owner and email<>p_email) then
    raise exception 'Account already linked to another email' using errcode='23505';
  end if;
  insert into public.study_participant_login_emails(owner_id,email) values(p_owner,p_email)
    on conflict(owner_id) do nothing;
end $$;
revoke all on function public.study_enroll_participant(text,text,text) from public,anon,authenticated;
grant execute on function public.study_enroll_participant(text,text,text) to service_role;
