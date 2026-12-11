-- Galería de flores del equipo y flores elegidas para cada mesa.
--
--   flowers                  catálogo común a todas las bodas: nombre, nota y foto. Lo lleva el superadmin
--                            (sección «Flores» del panel); cualquier usuario con sesión puede verlo.
--                            La foto se sube ya recortada, sin fondo (cutout), para ponerla tal cual sobre
--                            la mesa; aspect = ancho / alto de la imagen recortada.
--   wedding_tables.flowers   flores colocadas en esa mesa (hasta 12; la misma puede repetirse):
--                            [{ "id": <flor>, "x": 0.25, "y": 0, "w": 30, "r": 0 }, …] con x, y medidos
--                            desde el centro de la mesa, en fracción de su ancho y su fondo (-0.5 … 0.5),
--                            w = ancho del arreglo en unidades del plano (1 = 2 cm) y r = giro en grados.
--
-- Las fotos se suben al bucket «wedding-assets» (flores/<marca>.<ext>), que ya es público y solo
-- deja escribir al superadmin (ver *_imagenes_formulario.sql).

create table public.flowers (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 60),
  notes       text not null default '' check (char_length(notes) <= 120),
  image_url   text not null check (image_url ~ '^https?://' and char_length(image_url) <= 600),
  aspect      real not null default 1 check (aspect between 0.1 and 10),
  cutout      boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create trigger flowers_touch before update on public.flowers
  for each row execute function public.touch_updated_at();

alter table public.flowers enable row level security;

create policy "flores: las ve cualquiera con sesion" on public.flowers
  for select to authenticated using (true);
create policy "flores: superadmin crea" on public.flowers
  for insert to authenticated with check (public.is_superadmin());
create policy "flores: superadmin cambia" on public.flowers
  for update to authenticated using (public.is_superadmin()) with check (public.is_superadmin());
create policy "flores: superadmin borra" on public.flowers
  for delete to authenticated using (public.is_superadmin());

revoke all on public.flowers from anon;
grant select, insert, update, delete on public.flowers to authenticated;

alter table public.wedding_tables
  add column flowers jsonb not null default '[]'::jsonb
  check (case when jsonb_typeof(flowers) = 'array' then jsonb_array_length(flowers) <= 12 else false end);

-- Al borrar una flor de la galería, sale de las mesas que la llevaban.
create function public.flowers_unlink() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.wedding_tables
    set flowers = coalesce((
      select jsonb_agg(e.value order by e.ordinality)
      from jsonb_array_elements(flowers) with ordinality e
      where e.value ->> 'id' is distinct from old.id::text
    ), '[]'::jsonb)
    where flowers @> jsonb_build_array(jsonb_build_object('id', old.id));
  return old;
end;
$$;

create trigger flowers_unlink after delete on public.flowers
  for each row execute function public.flowers_unlink();

revoke execute on function public.flowers_unlink() from public, anon, authenticated;

-- El enlace compartido devuelve también las flores de cada mesa y, de la galería, solo las que se usan.
create or replace function public.get_shared_wedding(p_token text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  link public.wedding_share_links;
  w public.weddings;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return null;
  end if;

  select * into link from public.wedding_share_links where token = p_token;
  if not found then
    return null;
  end if;
  select * into w from public.weddings where id = link.wedding_id;

  -- Las visitas del equipo (p. ej. «Ver» desde el panel) no cuentan.
  if not public.is_superadmin() then
    update public.wedding_share_links
      set last_viewed_at = now(), view_count = view_count + 1
      where wedding_id = link.wedding_id;
  end if;

  return jsonb_build_object(
    'wedding', jsonb_build_object(
      'partner1_name', w.partner1_name,
      'partner2_name', w.partner2_name,
      'wedding_date', w.wedding_date,
      'ceremony_time', w.ceremony_time,
      'ceremony_type', w.ceremony_type,
      'venue', w.venue,
      'reception_venue', w.reception_venue,
      'city', w.city,
      'guests_estimated', w.guests_estimated,
      'budget_total', case when link.show_budget then w.budget_total end,
      'status', w.status,
      'plan_w', w.plan_w,
      'plan_h', w.plan_h,
      'updated_at', w.updated_at
    ),
    'show_budget', link.show_budget,
    'show_seating', link.show_seating,
    'budget', case when link.show_budget then coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', b.id, 'category', b.category, 'concept', b.concept, 'vendor', b.vendor,
          'contracted', b.contracted, 'estimated', b.estimated, 'actual', b.actual,
          'paid', b.paid, 'due_date', b.due_date, 'bank_account', b.bank_account
        ) order by b.category, b.created_at)
      from public.budget_items b where b.wedding_id = w.id
    ), '[]'::jsonb) end,
    'tables', case when link.show_seating then coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', t.id, 'kind', t.kind, 'name', t.name, 'seats', t.seats, 'x', t.x, 'y', t.y, 'w', t.w, 'h', t.h, 'head_side', t.head_side, 'long_side', t.long_side, 'seat_layout', t.seat_layout, 'rot', t.rot, 'flowers', t.flowers
        ) order by t.created_at)
      from public.wedding_tables t where t.wedding_id = w.id
    ), '[]'::jsonb) end,
    'flowers', case when link.show_seating then coalesce((
      select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'notes', f.notes, 'image_url', f.image_url, 'aspect', f.aspect) order by f.name)
      from public.flowers f
      where exists (
        select 1 from public.wedding_tables t where t.wedding_id = w.id and t.flowers @> jsonb_build_array(jsonb_build_object('id', f.id))
      )
    ), '[]'::jsonb) end,
    'guests', case when link.show_seating then coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', g.id, 'name', g.name, 'side', g.side, 'rsvp', g.rsvp, 'menu', g.menu,
          'group_name', g.group_name, 'table_id', g.table_id, 'seat', g.seat
        ) order by g.created_at)
      from public.wedding_guests g where g.wedding_id = w.id
    ), '[]'::jsonb) end
  );
end;
$$;
