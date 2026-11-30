-- Coffre-fort privé : photos et vidéos d'origine d'AFA Tours, visibles uniquement par le propriétaire
-- et les administrateurs (connexion avec code à 6 chiffres obligatoire). Jamais filigranées, jamais publiques.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('afa-vault', 'afa-vault', false, 52428800, array['image/*', 'video/*'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Vault admins read" on storage.objects;
drop policy if exists "Vault admins upload" on storage.objects;
drop policy if exists "Vault admins update" on storage.objects;
drop policy if exists "Vault owner delete" on storage.objects;

create policy "Vault admins read" on storage.objects for select to authenticated
  using (bucket_id = 'afa-vault' and private.can_manage_operations());
create policy "Vault admins upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'afa-vault' and private.can_manage_operations());
create policy "Vault admins update" on storage.objects for update to authenticated
  using (bucket_id = 'afa-vault' and private.can_manage_operations())
  with check (bucket_id = 'afa-vault' and private.can_manage_operations());
-- suppression réservée au propriétaire (protection contre les effacements par erreur)
create policy "Vault owner delete" on storage.objects for delete to authenticated
  using (bucket_id = 'afa-vault' and private.has_any_admin_role(array['owner']));
