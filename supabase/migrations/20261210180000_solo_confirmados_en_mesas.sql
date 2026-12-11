-- En «Mesas» solo se sientan los invitados confirmados (el toggle «Confirmado» de la pestaña Invitados).
-- Si un invitado deja de estar confirmado, pierde su silla.

create or replace function public.wedding_guests_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.rsvp <> 'confirmado' then
    new.table_id := null;
  end if;
  if new.table_id is not null and not exists (
    select 1 from public.wedding_tables t where t.id = new.table_id and t.wedding_id = new.wedding_id
  ) then
    raise exception 'La mesa no pertenece a esta boda.';
  end if;
  if new.table_id is null then
    new.seat := null;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- Los que ya estaban sentados sin confirmar se levantan; su mesa queda apuntada en las notas.
update public.wedding_guests g
set notes = left(concat_ws(' · ', 'Mesa / zona: ' || coalesce(nullif(t.name, ''), 'Mesa'), nullif(g.notes, '')), 300),
    table_id = null
from public.wedding_tables t
where t.id = g.table_id and g.rsvp <> 'confirmado';
