-- Enlace mágico para compartir el progreso de una boda con la pareja (sin iniciar sesión).
--
--   * budget_items.contracted: si el proveedor de la partida ya está contratado.
--   * wedding_share_links: un enlace por boda con un token aleatorio. Solo el superadmin
--     lo crea, lo regenera (borrar + crear) o lo desactiva (borrar).
--   * get_shared_wedding(token): única puerta para quien no tiene sesión. Devuelve solo lo que
--     se comparte (datos de la celebración, presupuesto por proveedor y plan de mesas), nunca
--     correos, teléfonos, notas internas ni notas de invitados.

-- ---------- Proveedor contratado ----------
alter table public.budget_items add column contracted boolean not null default false;
-- Punto de partida: si ya hay algo pagado, el proveedor está contratado.
update public.budget_items set contracted = true where paid > 0;

-- ---------- Enlaces ----------
create table public.wedding_share_links (
  wedding_id      uuid primary key references public.weddings (id) on delete cascade,
  -- 2 x uuid v4 = 244 bits aleatorios: imposible de adivinar.
  token           text not null unique
                  default replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
  show_budget     boolean not null default true,
  show_seating    boolean not null default true,
  created_by      uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now(),
  last_viewed_at  timestamptz,
  view_count      integer not null default 0
);

alter table public.wedding_share_links enable row level security;
create policy "enlaces solo superadmin" on public.wedding_share_links
  for all to authenticated
  using (public.is_superadmin())
  with check (public.is_superadmin());

-- El token y el contador no se editan a mano: para cambiar el token se borra y se crea otro.
revoke all on public.wedding_share_links from anon, authenticated;
grant select, insert, delete on public.wedding_share_links to authenticated;
grant update (show_budget, show_seating) on public.wedding_share_links to authenticated;

-- ---------- Lectura pública por token ----------
create function public.get_shared_wedding(p_token text) returns jsonb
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
          'paid', b.paid, 'due_date', b.due_date
        ) order by b.category, b.created_at)
      from public.budget_items b where b.wedding_id = w.id
    ), '[]'::jsonb) end,
    'tables', case when link.show_seating then coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', t.id, 'kind', t.kind, 'name', t.name, 'seats', t.seats, 'x', t.x, 'y', t.y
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

revoke execute on function public.get_shared_wedding(text) from public;
grant execute on function public.get_shared_wedding(text) to anon, authenticated;
