-- Seguridad del enlace general de confirmación (el del grupo de WhatsApp).
--
--   * Quien tiene el enlace general podía escribir el nombre de otro invitado de la lista y cambiar su
--     respuesta (p. ej. «no voy», que además le quita la silla en el plan de mesas). Ahora, si ese invitado
--     ya respondió con su enlace personal, el enlace general no la toca: se le pide usar su enlace o
--     escribir a los novios. Cambiar una respuesta dada por el enlace general sigue funcionando igual.
--   * submit_rsvp ya no dice si el nombre está en la lista (in_list): la página no lo usaba y servía
--     para averiguar quién está invitado.

create or replace function public.submit_rsvp(p_token text, p_name text, p_attending boolean, p_answers jsonb)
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
      -- Lo que el invitado respondió con su enlace personal no se cambia desde el enlace general.
      if exists (
        select 1 from public.wedding_rsvp_responses r where r.guest_id = g.id and r.via = 'personal'
      ) then
        raise exception 'Ya tenemos tu respuesta. Si quieres cambiarla, usa el enlace personal que te enviaron o escribe directamente a los novios.';
      end if;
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

  return jsonb_build_object('name', who, 'attending', p_attending);
end;
$$;
