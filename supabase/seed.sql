-- Datos de prueba SOLO para Supabase local (`supabase start` / `npm run local:reset`).
-- No se aplica en producción: scripts/supabase-migrate.mjs solo lee supabase/migrations/.
--
--   superadmin  admin@local.test   / admin1234
--   pareja      pareja@local.test  / pareja1234
--
-- El trigger on_auth_user_created crea el perfil (rol pareja) y la boda de cada usuario;
-- después se sube el rol del admin.

do $$
declare
  u record;
begin
  for u in
    select * from (values
      ('11111111-1111-1111-1111-111111111111'::uuid, 'admin@local.test',  'admin1234',
       '{"name":"Admin Local"}'::jsonb),
      ('22222222-2222-2222-2222-222222222222'::uuid, 'pareja@local.test', 'pareja1234',
       '{"name":"Clara","partner":"Diego","weddingDate":"2027-06-12"}'::jsonb)
    ) as t(id, email, pass, meta)
  loop
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current,
      phone_change, phone_change_token, reauthentication_token
    ) values (
      '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
      extensions.crypt(u.pass, extensions.gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}', u.meta, now(), now(),
      '', '', '', '', '', '', '', ''
    );
    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (
      gen_random_uuid(), u.id, u.id::text,
      jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
      'email', now(), now(), now()
    );
  end loop;
end
$$;

update public.profiles set role = 'superadmin' where id = '11111111-1111-1111-1111-111111111111';
-- El superadmin no es una pareja: fuera la boda vacía que le creó el registro.
delete from public.weddings where owner_id = '11111111-1111-1111-1111-111111111111';

update public.weddings
set venue = 'Finca El Olivar', city = 'Madrid', guests_estimated = 120, budget_total = 25000,
    ceremony_type = 'civil', ceremony_time = '18:00', status = 'confirmada'
where owner_id = '22222222-2222-2222-2222-222222222222';
