-- Role is established by enrollment membership, never by a username prefix.
alter table public.study_participants drop constraint study_participants_participant_id_check;
alter table public.study_participants add constraint study_participants_participant_id_check
  check (participant_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$');
create unique index study_participant_username_case_insensitive
  on public.study_participants (lower(participant_id));
