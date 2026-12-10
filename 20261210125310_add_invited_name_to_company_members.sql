alter table public.company_members
  add column if not exists invited_name text;

comment on column public.company_members.invited_name is
  'Display name provided when this member is invited.';
