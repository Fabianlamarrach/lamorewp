-- Catálogo del equipo: la galería de flores pasa a ser un catálogo con categorías, y la primera
-- nueva son las sillas. Más adelante entran otras (manteles, centros, iluminación…) sin tabla nueva.
--
--   catalog_items            (antes «flowers») común a todas las bodas: nombre, nota y foto, más
--                            category ('flor' | 'silla') y props, lo propio de cada categoría:
--                              silla → { "model": "chiavari" | "crossback" | "ghost" | "medallon" | "plegable",
--                                        "color": "#rrggbb" }
--                            model y color dicen cómo se dibuja en el plano y en 3D (la foto, de frente,
--                            se ve en la ficha, la lista impresa y el enlace compartido).
--                            Lo lleva el superadmin (vista «Catálogo»); cualquiera con sesión lo ve.
--   weddings.chair_id        silla de la boda: la de todas sus mesas (null = la de siempre).
--   wedding_tables.chair_id  otra silla solo para esa mesa (null = la de la boda).
--   wedding_tables.flowers   sin cambios: [{ "id": <flor del catálogo>, x, y, w, r }, …].
--
-- Las sillas las elige el superadmin; a la pareja se le conservan (como las medidas del salón).
-- Las fotos de sillas van al bucket «wedding-assets», carpeta sillas/.

alter table public.flowers rename to catalog_items;
alter trigger flowers_touch on public.catalog_items rename to catalog_items_touch;
alter policy "flores: las ve cualquiera con sesion" on public.catalog_items rename to "catalogo: lo ve cualquiera con sesion";
alter policy "flores: superadmin crea" on public.catalog_items rename to "catalogo: superadmin crea";
alter policy "flores: superadmin cambia" on public.catalog_items rename to "catalogo: superadmin cambia";
alter policy "flores: superadmin borra" on public.catalog_items rename to "catalogo: superadmin borra";

alter table public.catalog_items
  add column category text not null default 'flor' check (category in ('flor', 'silla')),
  add column props jsonb not null default '{}'::jsonb check (jsonb_typeof(props) = 'object' and octet_length(props::text) <= 2000);

create index catalog_items_category_idx on public.catalog_items (category, name);

-- Al borrar una flor, sale de las mesas que la llevaban (las sillas se sueltan solas: on delete set null).
drop trigger flowers_unlink on public.catalog_items;
create trigger catalog_items_unlink_flower after delete on public.catalog_items
  for each row when (old.category = 'flor') execute function public.flowers_unlink();

alter table public.weddings
  add column chair_id uuid references public.catalog_items (id) on delete set null;
alter table public.wedding_tables
  add column chair_id uuid references public.catalog_items (id) on delete set null;
create index weddings_chair_id_idx on public.weddings (chair_id) where chair_id is not null;
create index wedding_tables_chair_id_idx on public.wedding_tables (chair_id) where chair_id is not null;

-- La pareja no cambia la silla de la boda (se le conserva la que haya).
create or replace function public.weddings_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null then
    if public.is_superadmin() then
      if tg_op = 'INSERT' then
        new.created_by := (select auth.uid());
      else
        new.created_by := old.created_by;
      end if;
    elsif tg_op = 'INSERT' then
      new.status := 'consulta';
      new.planner_id := null;
      new.created_by := null;
      new.plan_w := 1000;
      new.plan_h := 625;
      new.chair_id := null;
    else
      new.status := old.status;
      new.owner_id := old.owner_id;
      new.planner_id := old.planner_id;
      new.created_by := old.created_by;
      new.plan_w := old.plan_w;
      new.plan_h := old.plan_h;
      new.chair_id := old.chair_id;
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- Ni la silla de cada mesa (las mesas que añade la pareja llevan la de la boda).
create or replace function public.wedding_tables_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null and not public.is_superadmin() then
    if tg_op = 'INSERT' then
      new.w := null;
      new.h := null;
      new.chair_id := null;
    else
      new.w := old.w;
      new.h := old.h;
      new.chair_id := old.chair_id;
    end if;
  end if;
  return new;
end;
$$;

-- El enlace compartido devuelve también la silla de la boda y la de cada mesa y, del catálogo,
-- solo las flores y sillas que se usan.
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
      'chair_id', case when link.show_seating then w.chair_id end,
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
          'id', t.id, 'kind', t.kind, 'name', t.name, 'seats', t.seats, 'x', t.x, 'y', t.y, 'w', t.w, 'h', t.h, 'head_side', t.head_side, 'long_side', t.long_side, 'seat_layout', t.seat_layout, 'rot', t.rot, 'flowers', t.flowers, 'chair_id', t.chair_id
        ) order by t.created_at)
      from public.wedding_tables t where t.wedding_id = w.id
    ), '[]'::jsonb) end,
    'flowers', case when link.show_seating then coalesce((
      select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'notes', f.notes, 'image_url', f.image_url, 'aspect', f.aspect) order by f.name)
      from public.catalog_items f
      where f.category = 'flor' and exists (
        select 1 from public.wedding_tables t where t.wedding_id = w.id and t.flowers @> jsonb_build_array(jsonb_build_object('id', f.id))
      )
    ), '[]'::jsonb) end,
    'chairs', case when link.show_seating then coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'notes', c.notes, 'image_url', c.image_url, 'aspect', c.aspect, 'props', c.props) order by c.name)
      from public.catalog_items c
      where c.category = 'silla' and (c.id = w.chair_id or exists (
        select 1 from public.wedding_tables t where t.wedding_id = w.id and t.chair_id = c.id
      ))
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
