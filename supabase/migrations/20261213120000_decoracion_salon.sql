-- Más elementos para vestir el plano del salón: plantas, zona lounge (sofás), mesa de buffet,
-- mesas altas de cóctel y photocall. Se colocan, giran y cambian de tamaño como pista, barra, etc.

alter table public.wedding_tables drop constraint wedding_tables_kind_check;
alter table public.wedding_tables add constraint wedding_tables_kind_check
  check (kind in ('redonda', 'rectangular', 'pista', 'barra', 'escenario', 'entrada',
                  'planta', 'lounge', 'buffet', 'coctel', 'photocall'));
