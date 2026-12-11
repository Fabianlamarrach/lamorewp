-- Gestión (honorarios del equipo) de una boda para el enlace compartido: la suma de la gestión de
-- sus partidas (% sobre el coste real o, si no lo hay, el estimado). Solo responde si el enlace
-- comparte el presupuesto. El mínimo que ve la pareja se aplica en la página.
create function public.get_shared_fee(p_token text) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(round(coalesce(b.actual, b.estimated, 0) * b.fee_pct) / 100), 0)
  from public.wedding_share_links l
  join public.budget_items b on b.wedding_id = l.wedding_id
  where p_token ~ '^[0-9a-f]{64}$' and l.token = p_token and l.show_budget;
$$;

revoke execute on function public.get_shared_fee(text) from public;
grant execute on function public.get_shared_fee(text) to anon, authenticated;
