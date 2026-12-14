create table public.study_participant_login_emails (
  owner_id text primary key references public.study_participants(owner_id) on delete cascade,
  email text not null unique check (email = lower(email) and char_length(email) <= 254
    and email ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
    and email not like '%.invalid')
);
alter table public.study_participant_login_emails enable row level security;
revoke all on public.study_participant_login_emails from public, anon, authenticated;
grant select, insert, update, delete on public.study_participant_login_emails to service_role;
