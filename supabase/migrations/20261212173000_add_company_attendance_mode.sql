alter table public.companies
  add column if not exists attendance_mode text not null default 'appointment';

alter table public.companies
  drop constraint if exists companies_attendance_mode_check;

alter table public.companies
  add constraint companies_attendance_mode_check
  check (attendance_mode in ('appointment', 'queue'));
