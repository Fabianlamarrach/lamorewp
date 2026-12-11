-- Timing (minuto a minuto) de cada boda: qué pasa a qué hora, dónde y quién se encarga.
-- Lo edita el equipo desde la pestaña «Timing» del detalle de la boda.
-- Acceso: la pareja de la boda y el superadmin (igual que presupuesto, tareas y mesas).

create table public.wedding_timeline (
  id           uuid primary key default gen_random_uuid(),
  wedding_id   uuid not null references public.weddings (id) on delete cascade,
  start_time   time not null,
  end_time     time,
  title        text not null check (char_length(title) between 1 and 200),
  place        text not null default '' check (char_length(place) <= 120),
  responsible  text not null default '' check (char_length(responsible) <= 120),
  notes        text not null default '' check (char_length(notes) <= 500),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index wedding_timeline_wedding_idx on public.wedding_timeline (wedding_id, start_time);

create trigger wedding_timeline_touch before update on public.wedding_timeline
  for each row execute function public.touch_updated_at();

alter table public.wedding_timeline enable row level security;
create policy "timing de mi boda o superadmin" on public.wedding_timeline
  for all to authenticated
  using (public.can_access_wedding(wedding_id))
  with check (public.can_access_wedding(wedding_id));

revoke all on public.wedding_timeline from anon;
grant select, insert, update, delete on public.wedding_timeline to authenticated;
