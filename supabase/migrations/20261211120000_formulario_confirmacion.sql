-- Formulario de confirmación de asistencia (RSVP) de cada boda.
--
--   weddings ──1:1── wedding_forms           el formulario: textos, diseño y preguntas (solo lo edita el superadmin)
--   weddings ──1:N── wedding_rsvp_responses  respuestas de los invitados
--   wedding_guests.rsvp_token                enlace personal de cada invitado
--
-- Dos enlaces, los dos sin iniciar sesión:
--   * general   confirmar.html#<token del formulario, 64 hex>  para grupos de WhatsApp: el invitado escribe su
--                nombre y, si coincide con uno (y solo uno) de la lista, su respuesta se le asigna.
--   * personal  confirmar.html#<rsvp_token del invitado, 32 hex>  ya sabe quién responde.
-- Al responder, el invitado de la lista queda «confirmado» o «rechazado» (el toggle «Confirmado» de Invitados),
-- y las preguntas especiales «menu» y «allergies» rellenan su menú y sus notas («Alergias: …»).
-- get_rsvp_form y submit_rsvp son la única puerta para quien no tiene sesión.

-- ---------- Formulario ----------
create table public.wedding_forms (
  wedding_id  uuid primary key references public.weddings (id) on delete cascade,
  -- 2 x uuid v4 = 244 bits aleatorios: imposible de adivinar.
  token       text not null unique
              default replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
  is_open     boolean not null default true,
  deadline    date,
  -- Textos y diseño: title, intro, attend_label, yes_label, no_label, thanks_yes, thanks_no, show_details,
  -- invite_message y design { theme, accent, font, ornament, cover_url }.
  settings    jsonb not null default '{}'::jsonb
              check (jsonb_typeof(settings) = 'object' and pg_column_size(settings) <= 16000),
  -- [{ id, type, label, help, required, only_attending, options[] }]
  -- type: short | long | choice | multi | yesno | number | menu | allergies
  questions   jsonb not null default '[]'::jsonb
              check (jsonb_typeof(questions) = 'array' and jsonb_array_length(questions) <= 40
                     and pg_column_size(questions) <= 60000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create trigger wedding_forms_touch before update on public.wedding_forms
  for each row execute function public.touch_updated_at();

-- ---------- Enlace personal de cada invitado ----------
-- 1 x uuid v4 = 122 bits aleatorios. 32 caracteres (el del formulario tiene 64): así se distinguen.
alter table public.wedding_guests
  add column rsvp_token text not null unique default replace(gen_random_uuid()::text, '-', '');

-- ---------- Respuestas ----------
create table public.wedding_rsvp_responses (
  id          uuid primary key default gen_random_uuid(),
  wedding_id  uuid not null references public.weddings (id) on delete cascade,
  -- Invitado de la lista al que corresponde; vacío = no está en la lista (enlace general con otro nombre).
  -- Si se borra el invitado, la respuesta se queda con su nombre.
  guest_id    uuid unique references public.wedding_guests (id) on delete set null,
  name        text not null check (char_length(name) between 1 and 120),
  attending   boolean not null,
  answers     jsonb not null default '{}'::jsonb check (jsonb_typeof(answers) = 'object'),
  via         text not null default 'general' check (via in ('general', 'personal')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index wedding_rsvp_responses_wedding_idx on public.wedding_rsvp_responses (wedding_id);

create trigger wedding_rsvp_responses_touch before update on public.wedding_rsvp_responses
  for each row execute function public.touch_updated_at();

-- ---------- RLS ----------
alter table public.wedding_forms enable row level security;
alter table public.wedding_rsvp_responses enable row level security;

-- La pareja puede ver su formulario y sus respuestas; el diseño y las preguntas los decide el equipo.
create policy "formulario: ver si es mi boda o superadmin" on public.wedding_forms
  for select to authenticated using (public.can_access_wedding(wedding_id));
create policy "formulario: editar solo superadmin" on public.wedding_forms
  for all to authenticated using (public.is_superadmin()) with check (public.is_superadmin());

create policy "respuestas: ver si es mi boda o superadmin" on public.wedding_rsvp_responses
  for select to authenticated using (public.can_access_wedding(wedding_id));
create policy "respuestas: gestionar solo superadmin" on public.wedding_rsvp_responses
  for all to authenticated using (public.is_superadmin()) with check (public.is_superadmin());

revoke all on public.wedding_forms, public.wedding_rsvp_responses from anon, authenticated;
grant select, insert, delete on public.wedding_forms to authenticated;
-- El token no se edita a mano: para cambiarlo, regenerate_rsvp_token().
grant update (is_open, deadline, settings, questions) on public.wedding_forms to authenticated;
-- Las respuestas llegan por submit_rsvp(); el equipo solo puede vincularlas a un invitado o borrarlas.
grant select, delete on public.wedding_rsvp_responses to authenticated;
grant update (guest_id) on public.wedding_rsvp_responses to authenticated;

-- ---------- Funciones auxiliares ----------
-- Nombre comparable: minúsculas, sin tildes ni signos («José  Pérez» = «jose perez»).
create function public.rsvp_norm(t text) returns text
language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(
    translate(lower(coalesce(t, '')), 'áàäâãéèëêíìïîóòöôõúùüûñç', 'aaaaaeeeeiiiiooooouuuunc'),
    '[^a-z0-9]+', ' ', 'g'));
$$;

-- Notas del invitado con sus alergias al final: sustituye un «Alergias: …» anterior y respeta el resto
-- (p. ej. «Mesa / zona: …», que Invitados lee al principio de las notas).
create function public.rsvp_merge_allergies(p_notes text, p_allergies text) returns text
language sql immutable set search_path = '' as $$
  select case when coalesce(btrim(p_allergies), '') = '' then p_notes else left(concat_ws(' · ',
    nullif(array_to_string(array(
      select s from unnest(string_to_array(coalesce(p_notes, ''), ' · ')) with ordinality as x(s, i)
      where btrim(s) <> '' and s not ilike 'alergias:%'
      order by i
    ), ' · '), ''),
    'Alergias: ' || btrim(p_allergies)), 300) end;
$$;

-- Abierto, y sin pasar la fecha límite (hora de Colombia).
create function public.rsvp_is_open(f public.wedding_forms) returns boolean
language sql stable set search_path = '' as $$
  select f.is_open and (f.deadline is null or f.deadline >= (now() at time zone 'America/Bogota')::date);
$$;

-- ---------- Lectura pública por token ----------
create function public.get_rsvp_form(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  f public.wedding_forms;
  g public.wedding_guests;
  w public.weddings;
  r public.wedding_rsvp_responses;
  details boolean;
begin
  if p_token ~ '^[0-9a-f]{32}$' then
    select * into g from public.wedding_guests where rsvp_token = p_token;
    if not found then return null; end if;
    select * into f from public.wedding_forms where wedding_id = g.wedding_id;
    select * into r from public.wedding_rsvp_responses where guest_id = g.id;
  elsif p_token ~ '^[0-9a-f]{64}$' then
    select * into f from public.wedding_forms where token = p_token;
  else
    return null;
  end if;
  if f.wedding_id is null then return null; end if;

  select * into w from public.weddings where id = f.wedding_id;
  details := coalesce((f.settings ->> 'show_details')::boolean, true);

  return jsonb_build_object(
    'mode', case when g.id is null then 'general' else 'personal' end,
    'open', public.rsvp_is_open(f),
    'deadline', f.deadline,
    'settings', f.settings,
    'questions', f.questions,
    'wedding', jsonb_build_object(
      'partner1_name', w.partner1_name,
      'partner2_name', w.partner2_name,
      'wedding_date', case when details then w.wedding_date end,
      'ceremony_time', case when details then w.ceremony_time end,
      'venue', case when details then w.venue end,
      'reception_venue', case when details then w.reception_venue end,
      'city', case when details then w.city end
    ),
    'guest', case when g.id is null then null else jsonb_build_object('name', g.name) end,
    'response', case when r.id is null then null else jsonb_build_object(
      'attending', r.attending, 'answers', r.answers, 'updated_at', r.updated_at
    ) end
  );
end;
$$;

-- ---------- Envío de una respuesta ----------
-- Valida cada respuesta contra las preguntas del formulario (tipo, opciones, obligatorias) y guarda solo esas.
create function public.submit_rsvp(p_token text, p_name text, p_attending boolean, p_answers jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  f public.wedding_forms;
  g public.wedding_guests;
  q jsonb;
  v jsonb;
  qid text;
  qtype text;
  s text;
  n integer;
  clean jsonb := '{}'::jsonb;
  menu_val text;
  allergy_val text;
  who text;
  via text;
  resp_id uuid;
  menus constant text[] := array['normal', 'vegetariano', 'vegano', 'sin_gluten', 'infantil', 'alergias'];
begin
  if p_token ~ '^[0-9a-f]{32}$' then
    select * into g from public.wedding_guests where rsvp_token = p_token;
    if found then
      select * into f from public.wedding_forms where wedding_id = g.wedding_id;
    end if;
    via := 'personal';
  elsif p_token ~ '^[0-9a-f]{64}$' then
    select * into f from public.wedding_forms where token = p_token;
    via := 'general';
  end if;
  if f.wedding_id is null then
    raise exception 'Este enlace no está disponible.';
  end if;
  if not public.rsvp_is_open(f) then
    raise exception 'El formulario ya está cerrado. Escribe directamente a los novios.';
  end if;
  if p_attending is null then
    raise exception 'Cuéntanos si vas a asistir.';
  end if;
  p_answers := coalesce(p_answers, '{}'::jsonb);
  if jsonb_typeof(p_answers) <> 'object' or pg_column_size(p_answers) > 30000 then
    raise exception 'Las respuestas no son válidas.';
  end if;

  -- Quién responde.
  if via = 'personal' then
    who := g.name;
  else
    who := left(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 120);
    if char_length(who) < 2 then
      raise exception 'Escribe tu nombre y apellido.';
    end if;
    -- Si el nombre coincide con un único invitado de la lista, la respuesta es suya.
    select count(*) into n from public.wedding_guests
      where wedding_id = f.wedding_id and public.rsvp_norm(name) = public.rsvp_norm(who);
    if n = 1 then
      select * into g from public.wedding_guests
        where wedding_id = f.wedding_id and public.rsvp_norm(name) = public.rsvp_norm(who);
    end if;
  end if;

  -- Respuestas, pregunta a pregunta.
  for q in select value from jsonb_array_elements(f.questions) loop
    qid := q ->> 'id';
    qtype := q ->> 'type';
    if qid is null then continue; end if;
    if coalesce((q ->> 'only_attending')::boolean, false) and not p_attending then continue; end if;
    v := p_answers -> qid;

    if v is null or jsonb_typeof(v) = 'null'
       or (jsonb_typeof(v) = 'string' and btrim(v #>> '{}') = '')
       or (jsonb_typeof(v) = 'array' and jsonb_array_length(v) = 0) then
      if coalesce((q ->> 'required')::boolean, false) then
        raise exception 'Falta responder: «%».', q ->> 'label';
      end if;
      continue;
    end if;

    if qtype in ('short', 'long', 'allergies') then
      if jsonb_typeof(v) <> 'string' then raise exception 'Respuesta no válida en «%».', q ->> 'label'; end if;
      s := btrim(v #>> '{}');
      if qtype = 'long' then s := left(s, 2000);
      else s := left(regexp_replace(s, '\s+', ' ', 'g'), 250);
      end if;
      clean := clean || jsonb_build_object(qid, s);
      if qtype = 'allergies' and allergy_val is null then allergy_val := s; end if;

    elsif qtype in ('choice', 'menu', 'yesno') then
      if jsonb_typeof(v) <> 'string' then raise exception 'Respuesta no válida en «%».', q ->> 'label'; end if;
      s := v #>> '{}';
      if qtype = 'yesno' then
        if s not in ('si', 'no') then raise exception 'Respuesta no válida en «%».', q ->> 'label'; end if;
      elsif not coalesce(q -> 'options', '[]'::jsonb) ? s or (qtype = 'menu' and not s = any (menus)) then
        raise exception 'Elige una de las opciones de «%».', q ->> 'label';
      end if;
      clean := clean || jsonb_build_object(qid, s);
      if qtype = 'menu' and menu_val is null then menu_val := s; end if;

    elsif qtype = 'multi' then
      if jsonb_typeof(v) <> 'array' or exists (
        select 1 from jsonb_array_elements(v) e
        where jsonb_typeof(e) <> 'string' or not coalesce(q -> 'options', '[]'::jsonb) ? (e #>> '{}')
      ) then
        raise exception 'Elige entre las opciones de «%».', q ->> 'label';
      end if;
      clean := clean || jsonb_build_object(qid, (select jsonb_agg(distinct e) from jsonb_array_elements(v) e));

    elsif qtype = 'number' then
      if v #>> '{}' !~ '^\s*\d{1,3}\s*$' then
        raise exception 'Escribe un número en «%».', q ->> 'label';
      end if;
      clean := clean || jsonb_build_object(qid, (btrim(v #>> '{}'))::integer);
    end if;
  end loop;

  if g.id is not null then
    insert into public.wedding_rsvp_responses (wedding_id, guest_id, name, attending, answers, via)
    values (f.wedding_id, g.id, g.name, p_attending, clean, via)
    on conflict (guest_id) do update
      set name = excluded.name, attending = excluded.attending, answers = excluded.answers, via = excluded.via;

    -- El invitado de la lista: confirmado o no viene (si no viene, el plan de mesas le quita la silla).
    update public.wedding_guests set
      rsvp = case when p_attending then 'confirmado' else 'rechazado' end,
      menu = case
        when not p_attending then menu
        when menu_val is not null then menu_val
        when allergy_val is not null and menu = 'normal' then 'alergias'
        else menu end,
      notes = case when p_attending then public.rsvp_merge_allergies(notes, allergy_val) else notes end
    where id = g.id;
  else
    -- Fuera de la lista: una respuesta por nombre (si vuelve a responder, se actualiza).
    update public.wedding_rsvp_responses
      set name = who, attending = p_attending, answers = clean
      where wedding_id = f.wedding_id and guest_id is null and public.rsvp_norm(name) = public.rsvp_norm(who)
      returning id into resp_id;
    if resp_id is null then
      if (select count(*) from public.wedding_rsvp_responses where wedding_id = f.wedding_id) >= 3000 then
        raise exception 'Este formulario ya no admite más respuestas.';
      end if;
      insert into public.wedding_rsvp_responses (wedding_id, guest_id, name, attending, answers, via)
      values (f.wedding_id, null, who, p_attending, clean, via);
    end if;
  end if;

  return jsonb_build_object('name', who, 'attending', p_attending, 'in_list', g.id is not null);
end;
$$;

-- Cambia el enlace general (el anterior deja de funcionar; los personales siguen igual).
create function public.regenerate_rsvp_token(p_wedding uuid) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  t text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
begin
  if not public.is_superadmin() then
    raise exception 'No tienes permisos para esta acción.';
  end if;
  update public.wedding_forms set token = t where wedding_id = p_wedding;
  if not found then
    raise exception 'Esta boda no tiene formulario.';
  end if;
  return t;
end;
$$;

revoke execute on function
  public.rsvp_norm(text), public.rsvp_merge_allergies(text, text), public.rsvp_is_open(public.wedding_forms),
  public.get_rsvp_form(text), public.submit_rsvp(text, text, boolean, jsonb), public.regenerate_rsvp_token(uuid)
from public, anon, authenticated;
grant execute on function public.get_rsvp_form(text), public.submit_rsvp(text, text, boolean, jsonb) to anon, authenticated;
grant execute on function public.regenerate_rsvp_token(uuid) to authenticated;
