alter table public.company_members
  add column if not exists invited_email text;

comment on column public.company_members.invited_email is
  'Email address used when inviting this member; retained for team administration.';
