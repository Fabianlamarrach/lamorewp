-- Sillas colocadas a mano alrededor de cada mesa (ventana «Editar mesa y sillas»).
--   seat_layout: null = repartidas por igual (lo de siempre, según plazas, lados largos y cabeceras).
--   Si no, una entrada por silla, en orden: {"s": lado, "f": posición 0..1 a lo largo de ese lado}
--     redonda:      s = "o", f = fracción de la vuelta empezando arriba, en el sentido de las agujas del reloj
--     rectangular:  s = "t" | "b" | "l" | "r" (arriba, abajo, izquierda, derecha), f = de izquierda a derecha / de arriba abajo

alter table public.wedding_tables
  add column seat_layout jsonb
    check (seat_layout is null or (jsonb_typeof(seat_layout) = 'array' and jsonb_array_length(seat_layout) <= 30));

-- Recolocar de una vez a los invitados de una mesa (p. ej. intercambiar a dos de silla).
-- p_seats: {"<id del invitado>": <silla> | null}
--   número: se sienta en esa silla de la mesa (también si antes no tenía mesa)
--   null:   se levanta (solo si estaba en esta mesa)
-- Primero se levantan los de esta mesa y luego se sientan, para no chocar con «una persona por silla».
-- security invoker: se aplican las mismas reglas de acceso (RLS) y comprobaciones que al editar invitados.
create function public.set_table_seats(p_table uuid, p_seats jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  if jsonb_typeof(p_seats) <> 'object' then
    raise exception 'Formato no válido.';
  end if;
  update public.wedding_guests g set seat = null
    where g.table_id = p_table and p_seats ? g.id::text;
  update public.wedding_guests g
    set table_id = case when p_seats ->> g.id::text is null then null else p_table end,
        seat = (p_seats ->> g.id::text)::integer
    where p_seats ? g.id::text
      and (g.table_id = p_table or p_seats ->> g.id::text is not null);
end;
$$;
revoke execute on function public.set_table_seats(uuid, jsonb) from public, anon;
grant execute on function public.set_table_seats(uuid, jsonb) to authenticated;

-- El enlace compartido devuelve también la posición de las sillas.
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
