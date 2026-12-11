-- Imágenes de las bodas (logo y portada del formulario de confirmación) en Supabase Storage.
--
--   bucket «wedding-assets», público para leer: el formulario lo abren invitados sin sesión.
--   Ruta: <wedding_id>/<tipo>-<marca de tiempo>.<ext>. Solo el superadmin sube, cambia o borra.
--   La URL pública se guarda en wedding_forms.settings.design (logo_url, cover_url).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('wedding-assets', 'wedding-assets', true, 5242880,
        array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Leer por la URL pública no necesita política (el bucket es público); estas son para la API.
create policy "imagenes de bodas: superadmin ve" on storage.objects
  for select to authenticated
  using (bucket_id = 'wedding-assets' and public.is_superadmin());
create policy "imagenes de bodas: superadmin sube" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'wedding-assets' and public.is_superadmin());
create policy "imagenes de bodas: superadmin cambia" on storage.objects
  for update to authenticated
  using (bucket_id = 'wedding-assets' and public.is_superadmin())
  with check (bucket_id = 'wedding-assets' and public.is_superadmin());
create policy "imagenes de bodas: superadmin borra" on storage.objects
  for delete to authenticated
  using (bucket_id = 'wedding-assets' and public.is_superadmin());
