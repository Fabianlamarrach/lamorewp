-- Medidas del salón de cada boda (el suelo de madera del plan de mesas), en unidades del plano:
-- 1 unidad = 2 cm. Por defecto 1000 x 625 (20 x 12,5 m), el tamaño de siempre.
--   plan_w: ancho (de izquierda a derecha), plan_h: largo (de arriba abajo). Entre 5 y 60 m.
-- Solo el superadmin cambia las medidas, igual que el tamaño de las mesas.

alter table public.weddings
  add column plan_w integer not null default 1000 check (plan_w between 250 and 3000),
  add column plan_h integer not null default 625 check (plan_h between 250 and 3000);

-- Los elementos ya pueden estar en cualquier punto de un salón de hasta 60 x 60 m.
alter table public.wedding_tables
  drop constraint wedding_tables_x_check,
  drop constraint wedding_tables_y_check,
  drop constraint wedding_tables_w_check,
  drop constraint wedding_tables_h_check,
  add constraint wedding_tables_x_check check (x between 0 and 3000),
  add constraint wedding_tables_y_check check (y between 0 and 3000),
  add constraint wedding_tables_w_check check (w between 24 and 3000),
  add constraint wedding_tables_h_check check (h between 16 and 3000);

-- La pareja no puede cambiar las medidas del salón.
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
    else
      new.status := old.status;
      new.owner_id := old.owner_id;
      new.planner_id := old.planner_id;
      new.created_by := old.created_by;
      new.plan_w := old.plan_w;
      new.plan_h := old.plan_h;
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- El enlace compartido devuelve también las medidas del salón.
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
          'id', t.id, 'kind', t.kind, 'name', t.name, 'seats', t.seats, 'x', t.x, 'y', t.y, 'w', t.w, 'h', t.h, 'head_side', t.head_side, 'long_side', t.long_side, 'seat_layout', t.seat_layout
        ) order by t.created_at)
      from public.wedding_tables t where t.wedding_id = w.id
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
