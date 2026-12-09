-- Additive: preserve all original two-question answers and private study records.
alter table public.study_surveys
  add column imagery_clarity integer check (imagery_clarity between 1 and 5),
  add column instruction_clarity integer check (instruction_clarity between 1 and 5),
  add column mental_effort integer check (mental_effort between 1 and 5),
  add column fatigue integer check (fatigue between 1 and 5),
  add column confidence integer check (confidence between 1 and 5),
  add column ease_of_use integer check (ease_of_use between 1 and 5),
  add column version integer not null default 1 check (version in (1, 2)),
  add column expanded_at timestamptz,
  add constraint complete_expanded_survey check (version = 1 or (
    imagery_clarity is not null and instruction_clarity is not null and mental_effort is not null
    and fatigue is not null and confidence is not null and ease_of_use is not null and expanded_at is not null));

alter table public.study_participants
  add column share_results boolean not null default false,
  add column community_alias text not null default ('Member-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))) unique;
-- Existing owner-only policies and read grants also protect these columns.
-- No raw participant table, survey answer or upload-file grants are broadened.

create function public.study_forum() returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  period_start timestamptz := ((now() at time zone 'UTC')::date - 29)::timestamp at time zone 'UTC';
  period_end timestamptz := ((now() at time zone 'UTC')::date + 1)::timestamp at time zone 'UTC';
  contributors integer; completed integer; cards jsonb;
begin
  with shared as (
    select p.community_alias, s.version, s.owner_id is not null as has_survey, u.summary
    from public.study_participants p
    left join public.study_surveys s using (owner_id)
    cross join lateral (
      select summary from public.study_uploads where owner_id = p.owner_id
        and created_at >= period_start and created_at < period_end
      order by created_at desc, id desc limit 1
    ) u
    where p.share_results and p.synthetic_only and p.consented_at is not null and p.withdrawn_at is null
      and p.joined_at >= period_start and p.joined_at < period_end
  )
  select count(*), count(*) filter (where version = 2),
    coalesce(jsonb_agg(jsonb_build_object(
      'alias', community_alias,
      'survey', jsonb_build_object('answered_count', case when version = 2 then 8 when has_survey then 2 else 0 end,
        'question_count', 8, 'completion_rate', case when version = 2 then 100 when has_survey then 25 else 0 end,
        'completed', coalesce(version = 2, false)),
      'results', (select jsonb_agg(jsonb_build_object(
        'session', row->>'session', 'window_balanced_accuracy', row->'window_balanced_accuracy',
        'window_coverage', row->'window_coverage', 'n_trials', row->'n_trials')) from jsonb_array_elements(summary) row)
    ) order by community_alias), '[]'::jsonb)
    into contributors, completed, cards from shared;
  if contributors < 5 then
    return jsonb_build_object('minimum_group_size', 5, 'suppressed', true,
      'message', 'The board opens when at least five participants share results. Small groups stay private.',
      'participant_count', null, 'survey_completed_count', null, 'survey_completion_rate', null, 'cards', '[]'::jsonb);
  end if;
  return jsonb_build_object('minimum_group_size', 5, 'suppressed', false,
    'participant_count', contributors, 'survey_completed_count', completed,
    'survey_completion_rate', round(100.0 * completed / contributors, 1), 'cards', cards);
end $$;

-- A separate dashboard keeps old deployed code compatible while this additive migration applies.
-- The new dashboard does not compute or return experiment-result averages.
create function public.study_dashboard_v2(p_owner text) returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'participant_id', p.participant_id, 'joined_at', p.joined_at,
    'status', case when p.withdrawn_at is not null then 'withdrawn' when p.consented_at is null then 'invited'
      when p.briefing_completed_at is not null and s.version = 2 and u.uploaded_at is not null then 'completed'
      when p.briefing_completed_at is not null or s.owner_id is not null or u.uploaded_at is not null then 'active' else 'consented' end,
    'tasks', jsonb_build_array(
      jsonb_build_object('id', 1, 'code', 'briefing', 'title', 'Read study briefing', 'completed_at', p.briefing_completed_at),
      jsonb_build_object('id', 2, 'code', 'survey', 'title', 'Complete study survey', 'completed_at', case when s.version = 2 then s.expanded_at else null end),
      jsonb_build_object('id', 3, 'code', 'upload', 'title', 'Upload experiment results', 'completed_at', u.uploaded_at)),
    'survey', case when s.owner_id is not null then (to_jsonb(s) - 'owner_id') || jsonb_build_object(
      'answered_count', case when s.version = 2 then 8 else 2 end, 'question_count', 8, 'complete', s.version = 2) else null end,
    'uploads', coalesce((select jsonb_agg(to_jsonb(v) - 'raw_csv' - 'owner_id' order by v.created_at desc, v.id desc) from public.study_uploads v where v.owner_id = p.owner_id), '[]'::jsonb),
    'upload_limit_bytes', 2097152, 'sharing', jsonb_build_object('enabled', p.share_results, 'alias', p.community_alias),
    'forum', public.study_forum())
  from public.study_participants p left join public.study_surveys s using(owner_id)
  left join lateral (select min(created_at) as uploaded_at from public.study_uploads where owner_id = p.owner_id) u on true
  where p.owner_id = p_owner
$$;

create function public.study_action_v2(p_owner text, p_action text, p_body jsonb) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare p public.study_participants; existing public.study_surveys; key text;
begin
  select * into strict p from public.study_participants where owner_id = p_owner for update;
  if p_action = 'sharing' then
    if jsonb_typeof(p_body->'share') is distinct from 'boolean' then raise exception 'Choose a sharing preference' using errcode = '22023'; end if;
    if (p_body->>'share')::boolean and (p.consented_at is null or p.withdrawn_at is not null) then raise exception 'Consent required' using errcode = '42501'; end if;
    update public.study_participants set share_results = (p_body->>'share')::boolean where owner_id = p_owner;
    return jsonb_build_object('detail', 'Sharing preference saved.');
  elsif p_action = 'survey' then
    if p.consented_at is null or p.withdrawn_at is not null then raise exception 'Consent required' using errcode = '42501'; end if;
    foreach key in array array['focus','comfort','imagery_clarity','instruction_clarity','mental_effort','fatigue','confidence','ease_of_use'] loop
      if jsonb_typeof(p_body->key) is distinct from 'number' or p_body->>key !~ '^[1-5]$' then raise exception 'Answer all eight questions' using errcode = '22023'; end if;
    end loop;
    select * into existing from public.study_surveys where owner_id = p_owner;
    if existing.version = 2 then raise exception 'Survey already submitted' using errcode = '23505'; end if;
    if existing.owner_id is not null and (existing.focus <> (p_body->>'focus')::integer or existing.comfort <> (p_body->>'comfort')::integer) then
      raise exception 'Keep the original saved answers' using errcode = '22023';
    end if;
    insert into public.study_surveys(owner_id,focus,comfort,imagery_clarity,instruction_clarity,mental_effort,fatigue,confidence,ease_of_use,version,expanded_at)
    values(p_owner,(p_body->>'focus')::integer,(p_body->>'comfort')::integer,(p_body->>'imagery_clarity')::integer,
      (p_body->>'instruction_clarity')::integer,(p_body->>'mental_effort')::integer,(p_body->>'fatigue')::integer,
      (p_body->>'confidence')::integer,(p_body->>'ease_of_use')::integer,2,now())
    on conflict(owner_id) do update set imagery_clarity=excluded.imagery_clarity,instruction_clarity=excluded.instruction_clarity,
      mental_effort=excluded.mental_effort,fatigue=excluded.fatigue,confidence=excluded.confidence,ease_of_use=excluded.ease_of_use,
      version=2,expanded_at=excluded.expanded_at;
    return jsonb_build_object('detail', 'Survey saved.');
  end if;
  return public.study_action(p_owner, p_action, p_body);
end $$;
revoke execute on function public.study_forum(), public.study_dashboard_v2(text), public.study_action_v2(text,text,jsonb) from public, anon, authenticated;
grant execute on function public.study_forum(), public.study_dashboard_v2(text), public.study_action_v2(text,text,jsonb) to service_role;

