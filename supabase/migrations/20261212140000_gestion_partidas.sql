-- Gestión (honorarios del equipo) por partida del presupuesto: el porcentaje que se cobra sobre
-- el coste de esa partida (real o, si aún no lo hay, estimado). 0 = sobre esa partida no se cobra.
-- Lo habitual es el 10 %, pero cada partida puede llevar el suyo.

alter table public.budget_items
  add column fee_pct numeric(5, 2) not null default 0 check (fee_pct between 0 and 100);

-- Solo el superadmin decide sobre qué partidas se cobra gestión y cuánto: lo que mande la pareja
-- en ese campo se ignora.
create function public.budget_items_fee_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null and not public.is_superadmin() then
    if tg_op = 'INSERT' then
      new.fee_pct := 0;
    else
      new.fee_pct := old.fee_pct;
    end if;
  end if;
  return new;
end;
$$;

create trigger budget_items_fee_guard before insert or update on public.budget_items
  for each row execute function public.budget_items_fee_guard();
