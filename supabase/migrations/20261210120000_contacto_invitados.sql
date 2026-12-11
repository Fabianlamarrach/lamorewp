-- Teléfono, correo y edad de cada invitado (se rellenan al subir la lista en Excel / CSV desde el admin).
-- No se comparten en el enlace mágico: get_shared_wedding elige columnas una a una y no los incluye.

alter table public.wedding_guests
  add column phone text not null default '' check (char_length(phone) <= 40),
  add column email text not null default '' check (char_length(email) <= 254),
  add column age   integer check (age between 0 and 120);
