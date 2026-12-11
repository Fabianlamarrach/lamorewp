-- Tipo de invitado (adulto, niño, familiar, amigo…), tal como venga en la lista subida desde el admin.
-- Texto libre: cada pareja usa sus propias categorías. No se comparte en el enlace mágico.

alter table public.wedding_guests
  add column guest_type text not null default '' check (char_length(guest_type) <= 40);
