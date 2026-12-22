insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('opening-hours-photos', 'opening-hours-photos', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Company managers can upload opening hours photos" on storage.objects;
create policy "Company managers can upload opening hours photos"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'opening-hours-photos'
  and exists (
    select 1 from public.company_members cm
    where cm.company_id::text = (storage.foldername(name))[1]
      and cm.user_id = auth.uid()
      and cm.is_active = true
      and (cm.role = 'owner' or cm.role = 'proprietario' or cm.permissions ->> 'manage_settings' = 'true')
  )
);

drop policy if exists "Company managers can update opening hours photos" on storage.objects;
create policy "Company managers can update opening hours photos"
on storage.objects for update to authenticated
using (
  bucket_id = 'opening-hours-photos'
  and exists (
    select 1 from public.company_members cm
    where cm.company_id::text = (storage.foldername(name))[1]
      and cm.user_id = auth.uid()
      and cm.is_active = true
      and (cm.role = 'owner' or cm.role = 'proprietario' or cm.permissions ->> 'manage_settings' = 'true')
  )
)
with check (
  bucket_id = 'opening-hours-photos'
  and exists (
    select 1 from public.company_members cm
    where cm.company_id::text = (storage.foldername(name))[1]
      and cm.user_id = auth.uid()
      and cm.is_active = true
      and (cm.role = 'owner' or cm.role = 'proprietario' or cm.permissions ->> 'manage_settings' = 'true')
  )
);
