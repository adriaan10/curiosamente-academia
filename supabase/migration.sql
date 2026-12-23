-- ============================================================
-- Academia Curiosamente — esquema inicial
-- Aplicar en el proyecto Supabase de la academia (SQL Editor
-- o via MCP apply_migration).
-- ============================================================

-- ---------- Profesores (vinculados a usuarios de Supabase Auth) ----------
create table public.profesores (
  id uuid primary key references auth.users (id) on delete cascade,
  nombre text not null,
  email text not null,
  telefono text,
  es_admin boolean not null default false,
  created_at timestamptz not null default now()
);

-- Al crear un usuario en Auth se crea automáticamente su fila de profesor.
-- Metadatos opcionales al crear el usuario: { "nombre": "...", "es_admin": true }
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profesores (id, nombre, email, es_admin)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'nombre', split_part(new.email, '@', 1)),
    new.email,
    coalesce((new.raw_user_meta_data ->> 'es_admin')::boolean, false)
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Helper para las políticas: ¿el usuario conectado es administrador?
create or replace function public.is_admin()
returns boolean
language sql stable
security definer set search_path = public
as $$
  select coalesce(
    (select es_admin from public.profesores where id = auth.uid()),
    false
  );
$$;

-- ---------- Asignaturas / niveles ----------
create table public.asignaturas (
  id serial primary key,
  nombre text not null unique
);

insert into public.asignaturas (nombre) values
  ('Inglés — clases particulares'),
  ('Inglés — B1'),
  ('Inglés — B2'),
  ('Inglés — C1'),
  ('Matemáticas — clases particulares'),
  ('Física y Química — clases particulares');

-- ---------- Alumnos ----------
create table public.alumnos (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  telefono text,
  email text,
  tutor_nombre text,
  tutor_telefono text,
  profesor_id uuid not null references public.profesores (id),
  asignatura_id integer not null references public.asignaturas (id),
  modalidad text not null default 'presencial' check (modalidad in ('presencial', 'online')),
  horas_semana numeric,
  tarifa numeric not null,
  tipo_tarifa text not null default 'mes' check (tipo_tarifa in ('mes', 'clase')),
  estado text not null default 'activo' check (estado in ('activo', 'baja')),
  fecha_alta date not null default current_date,
  facturacion_nombre text,
  facturacion_direccion text,
  notas text,
  created_at timestamptz not null default now()
);

-- ---------- Recibos ----------
create table public.recibos (
  id uuid primary key default gen_random_uuid(),
  referencia bigint generated always as identity,  -- número interno correlativo
  alumno_id uuid not null references public.alumnos (id) on delete cascade,
  profesor_id uuid not null references public.profesores (id),
  fecha_emision date not null default current_date,
  concepto text not null,          -- meses facturados, ej. "Abril+mayo+junio"
  importe numeric not null,        -- campo "Total" en cifra (sin IVA, confirmado)
  importe_letras text not null,    -- campo "La cantidad de"
  estado text not null default 'emitido' check (estado in ('emitido', 'enviado', 'pagado', 'pendiente')),
  fecha_envio_whatsapp timestamptz,
  pdf_path text,
  created_at timestamptz not null default now()
);

create index recibos_alumno_idx on public.recibos (alumno_id);
create index recibos_profesor_idx on public.recibos (profesor_id);
create index alumnos_profesor_idx on public.alumnos (profesor_id);

-- ---------- Seguridad (RLS): cada profesor solo ve lo suyo; el admin, todo ----------
alter table public.profesores enable row level security;
alter table public.asignaturas enable row level security;
alter table public.alumnos enable row level security;
alter table public.recibos enable row level security;

-- Profesores: todos los usuarios autenticados pueden ver la lista de nombres
-- (necesario para los selectores); solo el propio profesor o el admin editan.
create policy "profesores_select" on public.profesores
  for select to authenticated using (true);
create policy "profesores_update" on public.profesores
  for update to authenticated
  using (id = auth.uid() or public.is_admin());

-- Asignaturas: lectura para todos; solo el admin las modifica.
create policy "asignaturas_select" on public.asignaturas
  for select to authenticated using (true);
create policy "asignaturas_admin" on public.asignaturas
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Alumnos: cada profesor gestiona los suyos; el admin, todos.
create policy "alumnos_select" on public.alumnos
  for select to authenticated
  using (profesor_id = auth.uid() or public.is_admin());
create policy "alumnos_insert" on public.alumnos
  for insert to authenticated
  with check (profesor_id = auth.uid() or public.is_admin());
create policy "alumnos_update" on public.alumnos
  for update to authenticated
  using (profesor_id = auth.uid() or public.is_admin());
create policy "alumnos_delete" on public.alumnos
  for delete to authenticated
  using (profesor_id = auth.uid() or public.is_admin());

-- Recibos: mismas reglas que alumnos.
create policy "recibos_select" on public.recibos
  for select to authenticated
  using (profesor_id = auth.uid() or public.is_admin());
create policy "recibos_insert" on public.recibos
  for insert to authenticated
  with check (profesor_id = auth.uid() or public.is_admin());
create policy "recibos_update" on public.recibos
  for update to authenticated
  using (profesor_id = auth.uid() or public.is_admin());
create policy "recibos_delete" on public.recibos
  for delete to authenticated
  using (profesor_id = auth.uid() or public.is_admin());

-- ---------- Clases (grupos) y horarios ----------
insert into public.asignaturas (nombre) values ('Inglés — Intensivo (verano)');

create table public.clases (
  id uuid primary key default gen_random_uuid(),
  profesor_id uuid not null references public.profesores (id),
  asignatura_id integer not null references public.asignaturas (id),
  nombre text not null,
  color text,          -- color elegido para la clase (hex), ej. "#3D7DC8"
  notas text,
  created_at timestamptz not null default now()
);

create table public.clase_horarios (
  id uuid primary key default gen_random_uuid(),
  clase_id uuid not null references public.clases (id) on delete cascade,
  dia_semana integer not null check (dia_semana between 1 and 7), -- 1=lunes … 7=domingo
  hora time not null,
  duracion_min integer not null default 60
);

create table public.clase_alumnos (
  clase_id uuid not null references public.clases (id) on delete cascade,
  alumno_id uuid not null references public.alumnos (id) on delete cascade,
  primary key (clase_id, alumno_id)
);

create index clases_profesor_idx on public.clases (profesor_id);
create index clase_horarios_clase_idx on public.clase_horarios (clase_id);
create index clase_alumnos_clase_idx on public.clase_alumnos (clase_id);

alter table public.clases enable row level security;
alter table public.clase_horarios enable row level security;
alter table public.clase_alumnos enable row level security;

create policy "clases_select" on public.clases
  for select to authenticated
  using (profesor_id = auth.uid() or public.is_admin());
create policy "clases_insert" on public.clases
  for insert to authenticated
  with check (profesor_id = auth.uid() or public.is_admin());
create policy "clases_update" on public.clases
  for update to authenticated
  using (profesor_id = auth.uid() or public.is_admin());
create policy "clases_delete" on public.clases
  for delete to authenticated
  using (profesor_id = auth.uid() or public.is_admin());

create policy "clase_horarios_all" on public.clase_horarios
  for all to authenticated
  using (exists (select 1 from public.clases c where c.id = clase_id and (c.profesor_id = auth.uid() or public.is_admin())))
  with check (exists (select 1 from public.clases c where c.id = clase_id and (c.profesor_id = auth.uid() or public.is_admin())));

create policy "clase_alumnos_all" on public.clase_alumnos
  for all to authenticated
  using (exists (select 1 from public.clases c where c.id = clase_id and (c.profesor_id = auth.uid() or public.is_admin())))
  with check (exists (select 1 from public.clases c where c.id = clase_id and (c.profesor_id = auth.uid() or public.is_admin())));

-- ---------- Excepciones del horario: anulaciones y sesiones alternativas ----------
create table public.clase_excepciones (
  id uuid primary key default gen_random_uuid(),
  clase_id uuid not null references public.clases (id) on delete cascade,
  fecha date not null,
  tipo text not null check (tipo in ('anulada', 'extra')),
  hora time,             -- solo para tipo 'extra'
  duracion_min integer,  -- solo para tipo 'extra'
  nombre text,           -- etiqueta de la sesión alternativa
  motivo text,           -- opcional (fiesta, asuntos propios…)
  created_at timestamptz not null default now()
);

create index clase_excepciones_clase_idx on public.clase_excepciones (clase_id);
create index clase_excepciones_fecha_idx on public.clase_excepciones (fecha);

alter table public.clase_excepciones enable row level security;

create policy "clase_excepciones_all" on public.clase_excepciones
  for all to authenticated
  using (exists (select 1 from public.clases c where c.id = clase_id and (c.profesor_id = auth.uid() or public.is_admin())))
  with check (exists (select 1 from public.clases c where c.id = clase_id and (c.profesor_id = auth.uid() or public.is_admin())));

-- ---------- Materias por profesor ----------
-- Cada profesor solo ve sus asignaturas en la app; los admin ven todas.
create table public.profesor_asignaturas (
  profesor_id uuid not null references public.profesores (id) on delete cascade,
  asignatura_id integer not null references public.asignaturas (id) on delete cascade,
  primary key (profesor_id, asignatura_id)
);

alter table public.profesor_asignaturas enable row level security;

create policy "profesor_asignaturas_select" on public.profesor_asignaturas
  for select to authenticated using (true);
create policy "profesor_asignaturas_admin" on public.profesor_asignaturas
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Asignar materias (ejemplo; ajustar emails):
-- insert into public.profesor_asignaturas (profesor_id, asignatura_id)
-- select p.id, a.id from public.profesores p cross join public.asignaturas a
-- where p.email = 'profesor@ejemplo.com' and a.nombre like 'Inglés%';

-- ---------- Notas tipo pósit y fecha de pago ----------
alter table public.recibos add column fecha_pago timestamptz;

create table public.notas (
  id uuid primary key default gen_random_uuid(),
  profesor_id uuid not null references public.profesores (id) on delete cascade,
  texto text not null default '',
  color text,
  created_at timestamptz not null default now()
);

alter table public.notas enable row level security;

create policy "notas_propias" on public.notas
  for all to authenticated
  using (profesor_id = auth.uid())
  with check (profesor_id = auth.uid());

-- ---------- Conflictos de horario entre clases ----------
-- Evita que el mismo alumno (mismo nombre, aunque esté dado de alta con
-- distintos profesores) tenga dos clases que se solapen en día y hora.
create or replace function public.nombre_normalizado(t text)
returns text language sql immutable
as $$ select lower(regexp_replace(trim(t), '\s+', ' ', 'g')) $$;

create or replace function public.check_conflicto_alumno()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare c record;
begin
  select a1.nombre as alumno, c2.nombre as clase2, p2.nombre as profe2,
         h1.dia_semana, h2.hora
  into c
  from public.alumnos a1
  join public.clase_horarios h1 on h1.clase_id = new.clase_id
  join public.alumnos a2
    on a2.id <> a1.id
   and public.nombre_normalizado(a2.nombre) = public.nombre_normalizado(a1.nombre)
  join public.clase_alumnos ca2 on ca2.alumno_id = a2.id and ca2.clase_id <> new.clase_id
  join public.clase_horarios h2 on h2.clase_id = ca2.clase_id and h2.dia_semana = h1.dia_semana
  join public.clases c2 on c2.id = ca2.clase_id
  join public.profesores p2 on p2.id = c2.profesor_id
  where a1.id = new.alumno_id
    and h1.hora < h2.hora + make_interval(mins => coalesce(h2.duracion_min, 60))
    and h2.hora < h1.hora + make_interval(mins => coalesce(h1.duracion_min, 60))
  limit 1;

  if found then
    raise exception 'Conflicto de horario: % ya tiene clase "%" con % el % a las %',
      c.alumno, c.clase2, c.profe2,
      (array['lunes','martes','miércoles','jueves','viernes','sábado','domingo'])[c.dia_semana],
      to_char(c.hora, 'HH24:MI');
  end if;
  return new;
end;
$$;

create trigger conflicto_alumno_clase
  before insert on public.clase_alumnos
  for each row execute function public.check_conflicto_alumno();

create or replace function public.check_conflicto_horario()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare c record;
begin
  select a1.nombre as alumno, c2.nombre as clase2, p2.nombre as profe2, h2.hora
  into c
  from public.clase_alumnos ca1
  join public.alumnos a1 on a1.id = ca1.alumno_id
  join public.alumnos a2
    on a2.id <> a1.id
   and public.nombre_normalizado(a2.nombre) = public.nombre_normalizado(a1.nombre)
  join public.clase_alumnos ca2 on ca2.alumno_id = a2.id and ca2.clase_id <> new.clase_id
  join public.clase_horarios h2 on h2.clase_id = ca2.clase_id and h2.dia_semana = new.dia_semana
  join public.clases c2 on c2.id = ca2.clase_id
  join public.profesores p2 on p2.id = c2.profesor_id
  where ca1.clase_id = new.clase_id
    and new.hora < h2.hora + make_interval(mins => coalesce(h2.duracion_min, 60))
    and h2.hora < new.hora + make_interval(mins => coalesce(new.duracion_min, 60))
  limit 1;

  if found then
    raise exception 'Conflicto de horario: el alumno % ya tiene clase "%" con % ese día a las %',
      c.alumno, c.clase2, c.profe2, to_char(c.hora, 'HH24:MI');
  end if;
  return new;
end;
$$;

create trigger conflicto_horario_clase
  before insert on public.clase_horarios
  for each row execute function public.check_conflicto_horario();

revoke execute on function public.check_conflicto_alumno() from public, anon, authenticated;
revoke execute on function public.check_conflicto_horario() from public, anon, authenticated;
revoke execute on function public.nombre_normalizado(text) from anon;

-- ============================================================
-- FICHA ÚNICA DE ALUMNO + MATRÍCULAS (rediseño)
-- Una sola ficha por alumno para toda la academia; las asignaturas a las que
-- está apuntado (con su tarifa) viven en `matriculas`. Ver migraciones
-- aplicadas en Supabase: ficha_unica_y_matriculas, duplicados_ignorando_acentos.
-- Resumen de lo aplicado:
--   * tabla matriculas (alumno_id, asignatura_id, tarifa, tipo_tarifa,
--     horas_semana, unique(alumno_id, asignatura_id))
--   * alumnos pierde asignatura_id/profesor_id/tarifa/tipo_tarifa/horas_semana/modalidad
--   * RLS: fichas y matrículas legibles/editables por todos los profesores
--     (base de datos conjunta); borrar fichas solo admin
--   * índice único alumnos_nombre_unico sobre nombre_normalizado(nombre),
--     con unaccent: "María Pérez" = "maria perez" → duplicado rechazado
--   * triggers de conflicto de horario comparan por alumno_id (identidad real)
--   * función dar_baja_alumno(uuid): estado 'baja' + fuera de todas las clases
-- ============================================================

-- ---------- Aforo de clases y horario de trabajo por profesor ----------
alter table public.clases
  add column capacidad integer not null default 6 check (capacidad between 1 and 8);

create table public.profesor_horario (
  id uuid primary key default gen_random_uuid(),
  profesor_id uuid not null references public.profesores (id) on delete cascade,
  dia_semana integer not null check (dia_semana between 1 and 7),
  hora_inicio time not null,
  hora_fin time not null,
  check (hora_fin > hora_inicio)
);

create index profesor_horario_profesor_idx on public.profesor_horario (profesor_id);

alter table public.profesor_horario enable row level security;

create policy "profesor_horario_select" on public.profesor_horario
  for select to authenticated using (true);
create policy "profesor_horario_write" on public.profesor_horario
  for all to authenticated
  using (profesor_id = auth.uid() or public.is_admin())
  with check (profesor_id = auth.uid() or public.is_admin());

-- ---------- Endurecimiento del acceso anónimo (sin sesión) ----------
-- Por defecto Supabase concede a "anon" acceso base a todas las tablas
-- (luego se filtra con RLS). Como esta app no tiene ningún uso sin sesión,
-- se le retira el acceso de raíz: así nadie sin usuario/contraseña puede
-- ni leer, ni escribir, ni "tantear" nombres de tablas/columnas probando.
revoke all on all tables in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;
revoke all on all functions in schema public from anon;
alter default privileges in schema public revoke all on functions from anon;
notify pgrst, 'reload schema';

-- check_recibo_duplicado es un disparador interno: nunca se llama a mano.
revoke execute on function public.check_recibo_duplicado() from public, anon, authenticated;

-- search_path fijo en las funciones auxiliares del anti-duplicados de alumnos.
alter function public.nombre_normalizado(text) set search_path = public, extensions;
alter function public.quitar_acentos(text) set search_path = public, extensions;

-- ---------- Endurecimiento: las funciones internas no son invocables por la API ----------
revoke execute on function public.handle_new_user() from public, anon, authenticated;
grant execute on function public.handle_new_user() to supabase_auth_admin;
revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- ============================================================
-- SEGUNDA REUNIÓN CON LA ACADEMIA: contabilidad, descuentos automáticos,
-- modificaciones de horas, precio solo-admin y matrícula en el recibo
-- ============================================================

-- ---------- Apellidos (para hermanos), descuento especial, precio opcional ----------
alter table public.alumnos add column apellidos text;
alter table public.alumnos add column descuento_extra numeric not null default 0;
alter table public.matriculas alter column tarifa drop not null;
alter table public.recibos add column incluye_matricula boolean not null default false;
alter table public.recibos add column importe_matricula numeric not null default 0;

-- ---------- Historial de cambios de horas semanales ("modificaciones") ----------
create table public.cambios_horario (
  id uuid primary key default gen_random_uuid(),
  matricula_id uuid references public.matriculas (id) on delete cascade,
  alumno_id uuid not null references public.alumnos (id) on delete cascade,
  profesor_id uuid not null references public.profesores (id),
  horas_antes numeric,
  horas_despues numeric not null,
  nota text,
  fecha timestamptz not null default now(),
  visto boolean not null default false
);

create index cambios_horario_alumno_idx on public.cambios_horario (alumno_id);
create index cambios_horario_visto_idx on public.cambios_horario (visto) where not visto;

alter table public.cambios_horario enable row level security;

create policy "cambios_horario_select" on public.cambios_horario
  for select to authenticated using (true);
create policy "cambios_horario_insert" on public.cambios_horario
  for insert to authenticated with check (profesor_id = auth.uid() or public.is_admin());
create policy "cambios_horario_update" on public.cambios_horario
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- ---------- Ingresos y gastos de la academia (solo administrador) ----------
create table public.finanzas_movimientos (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('ingreso', 'gasto')),
  categoria text not null,
  importe numeric not null check (importe > 0),
  fecha date not null default current_date,
  descripcion text,
  origen text not null default 'manual' check (origen in ('manual', 'automatico')),
  recibo_id uuid references public.recibos (id) on delete cascade,
  creado_por uuid references public.profesores (id),
  created_at timestamptz not null default now()
);

create index finanzas_fecha_idx on public.finanzas_movimientos (fecha);
create index finanzas_recibo_idx on public.finanzas_movimientos (recibo_id);

alter table public.finanzas_movimientos enable row level security;
create policy "finanzas_solo_admin" on public.finanzas_movimientos
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- ---------- Motor de descuentos: base de asignaturas de tipo mes, -5€ por
-- cada asignatura si hay 2+, -5€ si tiene hermano activo (mismos apellidos),
-- -descuento_extra individual. Fuente única para la app y la generación automática.
create or replace function public.calcular_descuentos_alumno(p_alumno_id uuid)
returns table (
  base numeric, n_asignaturas integer, descuento_multi numeric,
  descuento_hermano numeric, descuento_extra numeric, total numeric
)
language plpgsql stable security definer set search_path = public
as $$
declare
  v_base numeric; v_n integer; v_apellidos text;
  v_tiene_hermano boolean := false; v_descuento_extra numeric;
begin
  select count(*), sum(m.tarifa) into v_n, v_base
  from public.matriculas m where m.alumno_id = p_alumno_id and m.tipo_tarifa = 'mes';

  select a.apellidos, a.descuento_extra into v_apellidos, v_descuento_extra
  from public.alumnos a where a.id = p_alumno_id;

  if v_apellidos is not null and trim(v_apellidos) <> '' then
    select exists (
      select 1 from public.alumnos a2
      where a2.id <> p_alumno_id and a2.estado = 'activo' and a2.apellidos is not null
        and public.nombre_normalizado(a2.apellidos) = public.nombre_normalizado(v_apellidos)
    ) into v_tiene_hermano;
  end if;

  return query select
    v_base, coalesce(v_n, 0),
    case when coalesce(v_n, 0) >= 2 then 5::numeric * v_n else 0::numeric end,
    case when v_tiene_hermano then 5::numeric else 0::numeric end,
    coalesce(v_descuento_extra, 0),
    case when v_base is null then null
      else greatest(0, v_base
        - (case when coalesce(v_n, 0) >= 2 then 5::numeric * v_n else 0::numeric end)
        - (case when v_tiene_hermano then 5::numeric else 0::numeric end)
        - coalesce(v_descuento_extra, 0))
    end;
end;
$$;

revoke execute on function public.calcular_descuentos_alumno(uuid) from public, anon;
grant execute on function public.calcular_descuentos_alumno(uuid) to authenticated;

-- ---------- Recibos automáticos el día 3 (antes 25), con descuentos ----------
create or replace function public.generar_recibos_mensuales()
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  v_periodo text := to_char(now(), 'YYYY-MM');
  v_mes text := (array['Enero','Febrero','Marzo','Abril','Mayo','Junio',
    'Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'])[extract(month from now())::int];
  v_admin uuid; v_creados integer := 0; fila record; v_desc record;
begin
  select id into v_admin from public.profesores where es_admin and estado = 'activo' order by created_at limit 1;
  if v_admin is null then raise exception 'No hay administrador activo'; end if;

  for fila in
    select a.id as alumno_id from public.alumnos a
    where a.estado = 'activo'
      and exists (select 1 from public.matriculas m where m.alumno_id = a.id and m.tipo_tarifa = 'mes' and m.tarifa is not null)
  loop
    select * into v_desc from public.calcular_descuentos_alumno(fila.alumno_id);
    if v_desc.total is null or v_desc.total <= 0 then continue; end if;
    begin
      insert into public.recibos (alumno_id, profesor_id, fecha_emision, concepto, importe, importe_letras, estado, periodos)
      values (fila.alumno_id, v_admin, current_date, v_mes, v_desc.total, '', 'pendiente', array[v_periodo]);
      v_creados := v_creados + 1;
    exception when others then null; end;
  end loop;
  return v_creados;
end;
$$;

select cron.unschedule('recibos-mensuales');
select cron.schedule('recibos-mensuales', '0 6 3 * *', 'select public.generar_recibos_mensuales()');

-- ---------- Solo el administrador marca pagado; Ingresos se sincroniza solo ----------
create or replace function public.restringir_pago_a_admin()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if (new.estado is distinct from old.estado or new.fecha_pago is distinct from old.fecha_pago)
     and not public.is_admin() then
    raise exception 'Solo el administrador puede marcar un recibo como pagado';
  end if;
  return new;
end;
$$;

create trigger recibos_pago_solo_admin
  before update on public.recibos
  for each row execute function public.restringir_pago_a_admin();

create or replace function public.sincronizar_finanzas_recibo()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.estado = 'pagado' and old.estado is distinct from 'pagado' then
    if (new.importe - new.importe_matricula) > 0 then
      insert into public.finanzas_movimientos (tipo, categoria, importe, fecha, descripcion, origen, recibo_id)
      values ('ingreso', 'Mensualidad', new.importe - new.importe_matricula,
        coalesce(new.fecha_pago::date, current_date), 'Recibo R-' || lpad(new.referencia::text, 5, '0'), 'automatico', new.id);
    end if;
    if new.incluye_matricula and new.importe_matricula > 0 then
      insert into public.finanzas_movimientos (tipo, categoria, importe, fecha, descripcion, origen, recibo_id)
      values ('ingreso', 'Matrícula', new.importe_matricula,
        coalesce(new.fecha_pago::date, current_date), 'Recibo R-' || lpad(new.referencia::text, 5, '0'), 'automatico', new.id);
    end if;
  elsif old.estado = 'pagado' and new.estado is distinct from 'pagado' then
    delete from public.finanzas_movimientos where recibo_id = new.id and origen = 'automatico';
  end if;
  return new;
end;
$$;

create trigger recibos_sync_finanzas
  after update on public.recibos
  for each row execute function public.sincronizar_finanzas_recibo();

-- La función de WhatsApp (supabase/functions/enviar-whatsapp) pasó a exigir
-- es_admin=true además de sesión activa: solo la administradora envía.

-- ============================================================
-- Receso de verano (julio/agosto) y reestructuración de fin de curso
-- ============================================================

-- No se generan recibos automáticos en julio ni agosto: la facturación normal
-- termina en junio; julio es intensivo con pocos alumnos (recibo manual) y
-- agosto es descanso. Guarda de seguridad dentro de la función además de
-- reprogramar el cron, por si algún día se llama a mano fuera de esos meses.
create or replace function public.generar_recibos_mensuales()
returns integer
language plpgsql
security definer set search_path = public
as $$
declare
  v_periodo text := to_char(now(), 'YYYY-MM');
  v_mes text := (array['Enero','Febrero','Marzo','Abril','Mayo','Junio',
    'Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'])[extract(month from now())::int];
  v_admin uuid;
  v_creados integer := 0;
  fila record;
  v_desc record;
begin
  if extract(month from now())::int in (7, 8) then
    return 0;
  end if;

  select id into v_admin from public.profesores
  where es_admin and estado = 'activo' order by created_at limit 1;
  if v_admin is null then
    raise exception 'No hay administrador activo';
  end if;

  for fila in
    select a.id as alumno_id
    from public.alumnos a
    where a.estado = 'activo'
      and exists (select 1 from public.matriculas m where m.alumno_id = a.id and m.tipo_tarifa = 'mes' and m.tarifa is not null)
  loop
    select * into v_desc from public.calcular_descuentos_alumno(fila.alumno_id);
    if v_desc.total is null or v_desc.total <= 0 then continue; end if;

    begin
      insert into public.recibos (alumno_id, profesor_id, fecha_emision, concepto,
        importe, importe_letras, estado, periodos)
      values (fila.alumno_id, v_admin, current_date, v_mes,
        v_desc.total, '', 'pendiente', array[v_periodo]);
      v_creados := v_creados + 1;
    exception when others then
      -- ya tenía recibo de este mes (u otro problema puntual): se salta
      null;
    end;
  end loop;
  return v_creados;
end;
$$;

-- unschedule + schedule (no alter_job): así no depende de que exista ya un
-- jobid con ese nombre, que dejaría el resto de la migración a medias si el
-- job no existiera todavía en un proyecto nuevo.
select cron.unschedule('recibos-mensuales');
select cron.schedule('recibos-mensuales', '0 6 3 1-6,9-12 *', 'select public.generar_recibos_mensuales()');

-- Reestructuración de fin de curso: solo la administradora puede ejecutarlo.
-- Da de baja a todos los alumnos activos de la academia (los profesores
-- pasan a ver 0 alumnos) y borra todas las clases (con sus horarios,
-- inscripciones y excepciones, en cascada) para que cada profesor monte su
-- horario nuevo desde cero en septiembre.
create or replace function public.reestructurar_academia()
returns json
language plpgsql
security definer set search_path = public
as $$
declare
  v_alumnos integer;
  v_clases integer;
begin
  if not public.is_admin() then
    raise exception 'Solo la administradora puede reestructurar la academia';
  end if;

  select count(*) into v_alumnos from public.alumnos where estado = 'activo';
  select count(*) into v_clases from public.clases;

  update public.alumnos set estado = 'baja' where estado = 'activo';
  delete from public.clases;

  return json_build_object('alumnos_dados_de_baja', v_alumnos, 'clases_borradas', v_clases);
end;
$$;

grant execute on function public.reestructurar_academia() to authenticated;
revoke execute on function public.reestructurar_academia() from public, anon;

-- ============================================================
-- Aviso al admin cuando un profesor reactiva un alumno
-- ============================================================
create table public.reactivaciones_alumno (
  id uuid primary key default gen_random_uuid(),
  alumno_id uuid not null references public.alumnos (id) on delete cascade,
  profesor_id uuid not null references public.profesores (id),
  fecha timestamptz not null default now(),
  visto boolean not null default false
);

create index reactivaciones_alumno_alumno_idx on public.reactivaciones_alumno (alumno_id);
create index reactivaciones_alumno_visto_idx on public.reactivaciones_alumno (visto) where not visto;

alter table public.reactivaciones_alumno enable row level security;

create policy "reactivaciones_alumno_select" on public.reactivaciones_alumno
  for select to authenticated using (true);
create policy "reactivaciones_alumno_insert" on public.reactivaciones_alumno
  for insert to authenticated with check (profesor_id = auth.uid() or public.is_admin());
create policy "reactivaciones_alumno_update" on public.reactivaciones_alumno
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- ============================================================
-- Estado de entrega de WhatsApp (entregado / leído / fallido)
-- ============================================================
alter table public.recibos
  add column whatsapp_message_id text,
  add column estado_whatsapp text check (estado_whatsapp in ('enviado', 'entregado', 'leido', 'fallido'));

create unique index recibos_whatsapp_message_id_idx on public.recibos (whatsapp_message_id) where whatsapp_message_id is not null;

-- Función whatsapp-webhook (supabase/functions/whatsapp-webhook/index.ts):
-- recibe los avisos de estado de Meta (verify_jwt=false, autenticación propia
-- por firma HMAC con WHATSAPP_APP_SECRET) y actualiza estado_whatsapp según
-- el whatsapp_message_id guardado al enviar. Requiere los secretos
-- WHATSAPP_APP_SECRET y WHATSAPP_VERIFY_TOKEN en Supabase.

-- ============================================================
-- Sincronización en tiempo real
-- ============================================================
-- Sin esto, un cambio hecho en un ordenador no se ve en otro hasta cerrar y
-- volver a abrir la app. Se activa la réplica de Supabase Realtime en las
-- tablas compartidas; el cliente se suscribe a todas ellas y, al llegar
-- cualquier cambio, recarga y repinta solo (ver iniciarTiempoReal() en
-- src/app.js). No hace falta activarlo tabla por tabla nunca más: cualquier
-- tabla nueva que se quiera sincronizar solo hay que añadirla aquí y a la
-- lista TABLAS_TIEMPO_REAL del código.
alter publication supabase_realtime add table
  public.alumnos,
  public.matriculas,
  public.clases,
  public.clase_horarios,
  public.clase_alumnos,
  public.clase_excepciones,
  public.recibos,
  public.notas,
  public.profesor_horario,
  public.cambios_horario,
  public.reactivaciones_alumno,
  public.finanzas_movimientos,
  public.profesores;

-- ============================================================
-- Aviso instantáneo de actualización disponible (v1.4.0)
-- ============================================================

-- Fila única con la última versión publicada. Solo se toca a mano (Claude,
-- vía MCP) al publicar una versión nueva — la app nunca escribe aquí, solo
-- lee. Al cambiar, todas las sesiones abiertas se enteran al momento por
-- tiempo real y relanzan la comprobación de electron-updater ya mismo, en
-- vez de esperar a que alguien cierre y vuelva a abrir la app (ver
-- iniciarTiempoReal() en src/app.js y comprobarActualizaciones() en main.js).
create table public.app_version (
  id boolean primary key default true,
  version text not null,
  actualizado_en timestamptz not null default now(),
  constraint app_version_una_sola_fila check (id)
);

insert into public.app_version (id, version) values (true, '1.3.9');

alter table public.app_version enable row level security;

create policy "Cualquier sesión autenticada puede leer la versión"
  on public.app_version for select
  to authenticated
  using (true);

alter publication supabase_realtime add table public.app_version;

-- ============================================================
-- Admins que no dan clase (v1.4.0)
-- ============================================================

-- Adrián (admin de la app) y Judith (admin de la academia) llevan la
-- gestión pero no tienen asignaturas propias: no deberían salir en los
-- desplegables "por profesor" (Alumnos, Clases, Horario, Recibos, Ver por
-- alumno) ni como profesor asignable de una clase. Sí siguen apareciendo
-- con normalidad en la pestaña Profesores (gestión de personal), que no usa
-- profesoresActivos() sino la lista completa.
alter table public.profesores add column da_clases boolean not null default true;

update public.profesores set da_clases = false
where email in ('adrianfernandezartiaga@gmail.com', 'judith@curiosamente.es');

-- ============================================================
-- Justificante de pago: quién puede marcar pagado y qué falta por enviar (v1.5.0)
-- ============================================================

-- La RLS de recibos ya permitía a cualquier profesor ver/actualizar los
-- recibos de sus propios alumnos (por matriculas + profesor_asignaturas),
-- no solo los que él mismo generó — así que un profesor ya podía marcar
-- pagado a nivel de base de datos; solo faltaba el botón en la interfaz
-- (ver filasRecibos() en src/app.js). Marcar pagado ya NO dispara el envío
-- del justificante al momento: eso pasa a ser una acción del admin, en la
-- pestaña "Pagados por enviar". Esta columna, paralela a la ya existente
-- fecha_envio_whatsapp (para el recibo original), dice si el justificante
-- de PAGO de ese recibo ya se mandó.
alter table public.recibos add column fecha_envio_whatsapp_pago timestamptz;

-- ============================================================
-- Tiempo real: faltaban asignaturas y profesor_asignaturas (v1.5.2)
-- ============================================================

-- Cambiar las asignaturas de un profesor, o crear una asignatura nueva sobre
-- la marcha (desde Profesores), no se enteraba en tiempo real en otras
-- sesiones abiertas: faltaban estas dos tablas en la réplica.
alter publication supabase_realtime add table public.asignaturas, public.profesor_asignaturas;

-- ============================================================
-- Sin recibos automáticos en septiembre (v1.6.0)
-- ============================================================

-- El curso empieza el 7 de septiembre: para cuando llegue el día 3 todavía
-- no está el profesorado ni las matrículas listas para facturar. Septiembre
-- se une a julio/agosto como mes sin generación automática — ese mes los
-- recibos se generan a mano, desde la pestaña Recibos, cuando el admin lo
-- tenga listo.
create or replace function public.generar_recibos_mensuales()
returns integer
language plpgsql
security definer set search_path = public
as $$
declare
  v_periodo text := to_char(now(), 'YYYY-MM');
  v_mes text := (array['Enero','Febrero','Marzo','Abril','Mayo','Junio',
    'Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'])[extract(month from now())::int];
  v_admin uuid;
  v_creados integer := 0;
  fila record;
  v_desc record;
begin
  if extract(month from now())::int in (7, 8, 9) then
    return 0;
  end if;

  select id into v_admin from public.profesores
  where es_admin and estado = 'activo' order by created_at limit 1;
  if v_admin is null then
    raise exception 'No hay administrador activo';
  end if;

  for fila in
    select a.id as alumno_id
    from public.alumnos a
    where a.estado = 'activo'
      and exists (select 1 from public.matriculas m where m.alumno_id = a.id and m.tipo_tarifa = 'mes' and m.tarifa is not null)
  loop
    select * into v_desc from public.calcular_descuentos_alumno(fila.alumno_id);
    if v_desc.total is null or v_desc.total <= 0 then continue; end if;

    begin
      insert into public.recibos (alumno_id, profesor_id, fecha_emision, concepto,
        importe, importe_letras, estado, periodos)
      values (fila.alumno_id, v_admin, current_date, v_mes,
        v_desc.total, '', 'pendiente', array[v_periodo]);
      v_creados := v_creados + 1;
    exception when others then
      null;
    end;
  end loop;
  return v_creados;
end;
$$;

select cron.unschedule('recibos-mensuales');
select cron.schedule('recibos-mensuales', '0 6 3 1-6,10-12 *', 'select public.generar_recibos_mensuales()');

-- ============================================================
-- Columnas propias en Ingresos y gastos (v1.6.0)
-- ============================================================

-- Categorías extra que el admin añade a mano, además de las fijas del
-- código (ver CATEGORIAS_INGRESO/CATEGORIAS_GASTO y categoriasConExtras()
-- en src/app.js). Solo admin, mismo trato que el resto de Finanzas.
create table public.finanzas_categorias (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('ingreso', 'gasto')),
  categoria text not null,
  created_at timestamptz not null default now(),
  unique (tipo, categoria)
);

alter table public.finanzas_categorias enable row level security;

create policy "finanzas_categorias_admin" on public.finanzas_categorias
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

alter publication supabase_realtime add table public.finanzas_categorias;

-- ============================================================
-- Sistema de bajas por asignatura (v1.6.0)
-- ============================================================

-- Baja de UNA asignatura (a diferencia de dar_baja_alumno, que es de todo):
-- borra esa matrícula y sus clases de esa asignatura, sin tocar el resto.
-- No conserva la matrícula (a diferencia de la baja completa) porque aquí sí
-- tiene sentido que "ya no está apuntado a eso" de verdad, no una pausa.
-- Al borrar la matrícula, calcular_descuentos_alumno() deja de contarla
-- automáticamente para el descuento por varias asignaturas — no hace falta
-- tocar esa función.
create or replace function public.dar_baja_asignatura(p_alumno uuid, p_asignatura integer)
returns void
language plpgsql
security definer set search_path = public
as $$
begin
  delete from public.clase_alumnos ca
    using public.clases c
    where ca.clase_id = c.id and ca.alumno_id = p_alumno and c.asignatura_id = p_asignatura;
  delete from public.matriculas where alumno_id = p_alumno and asignatura_id = p_asignatura;
end;
$$;

grant execute on function public.dar_baja_asignatura(uuid, integer) to authenticated;

-- Aviso al admin cuando un profesor (no la admin) da de baja a un alumno de
-- una sola asignatura: puede que ya no le corresponda el descuento por
-- varias asignaturas y convenga repasar el precio de la ficha.
create table public.bajas_asignatura (
  id uuid primary key default gen_random_uuid(),
  alumno_id uuid not null references public.alumnos(id) on delete cascade,
  asignatura_id integer not null references public.asignaturas(id),
  profesor_id uuid not null references public.profesores(id),
  fecha timestamptz not null default now(),
  visto boolean not null default false
);

alter table public.bajas_asignatura enable row level security;

create policy "bajas_asignatura_select" on public.bajas_asignatura
  for select to authenticated using (true);
create policy "bajas_asignatura_insert" on public.bajas_asignatura
  for insert to authenticated with check (profesor_id = auth.uid() or public.is_admin());
create policy "bajas_asignatura_update" on public.bajas_asignatura
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- Recibos de hermanos juntos + reparto por padres separados (03/09/2026).
--
-- Bug arreglado de paso: este trigger llevaba tiempo bloqueando en la base
-- de datos que un profesor no-admin marcara un recibo como pagado, aunque
-- la interfaz ya le enseñaba el botón "✓ Pagado" a todo el mundo desde hace
-- sesiones — como el código no comprobaba el error del UPDATE, el profesor
-- veía "Marcado como pagado" sin que se hubiera guardado nada. La RLS de
-- recibos ya permite a un profesor tocar los recibos de sus propios
-- alumnos, así que este trigger ya era una restricción de más.
drop trigger if exists recibos_pago_solo_admin on public.recibos;
drop function if exists public.restringir_pago_a_admin();

-- Padres separados: reparto del pago entre dos progenitores con teléfonos
-- distintos. madre_porcentaje siempre entre 0 y 100 (excluidos): el del
-- padre se deriva como 100 - madre_porcentaje, nunca se guarda aparte.
alter table public.alumnos
  add column padres_separados boolean not null default false,
  add column madre_nombre text,
  add column madre_telefono text,
  add column padre_nombre text,
  add column padre_telefono text,
  add column madre_porcentaje numeric not null default 50
    check (madre_porcentaje > 0 and madre_porcentaje < 100);

-- Discrimina, cuando el alumno tiene padres separados, a cuál de los dos
-- corresponde cada recibo (null en el caso normal, sin padres separados).
alter table public.recibos
  add column progenitor text check (progenitor in ('madre','padre'));

-- El disparador antiduplicados (check_recibo_duplicado, ya existía en la
-- base de datos en producción desde antes de este log — nunca se había
-- registrado aquí) prohibía cualquier segundo recibo del mismo alumno que
-- se solapara en período. Se reescribe para permitir hasta 2 SOLO cuando el
-- alumno tiene padres_separados = true (uno por progenitor); para el resto
-- de alumnos el límite sigue siendo 1, exactamente como hasta ahora.
create or replace function public.check_recibo_duplicado()
returns trigger
language plpgsql
security definer set search_path = public
as $$
declare
  v_permitidos integer;
  v_existentes integer;
begin
  if new.periodos is not null then
    select case when padres_separados then 2 else 1 end into v_permitidos
    from public.alumnos where id = new.alumno_id;

    select count(*) into v_existentes
    from public.recibos r
    where r.alumno_id = new.alumno_id
      and r.id <> new.id
      and r.periodos && new.periodos;

    if v_existentes >= coalesce(v_permitidos, 1) then
      raise exception 'Este alumno ya tiene % recibo(s) de ese mes', v_existentes;
    end if;
  end if;
  return new;
end;
$$;

-- generar_recibos_mensuales(): misma rama de padres separados que el
-- generador manual/en lote del cliente (crearRecibos() en app.js) — si el
-- alumno tiene padres_separados, se insertan 2 filas repartidas en vez de 1.
-- El resto de la función (receso jul/ago/sep, cálculo de descuentos) no cambia.
create or replace function public.generar_recibos_mensuales()
returns integer
language plpgsql
security definer set search_path = public
as $$
declare
  v_periodo text := to_char(now(), 'YYYY-MM');
  v_mes text := (array['Enero','Febrero','Marzo','Abril','Mayo','Junio',
    'Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'])[extract(month from now())::int];
  v_admin uuid;
  v_creados integer := 0;
  fila record;
  v_desc record;
  v_madre_importe numeric;
  v_padre_importe numeric;
begin
  if extract(month from now())::int in (7, 8, 9) then
    return 0;
  end if;

  select id into v_admin from public.profesores
  where es_admin and estado = 'activo' order by created_at limit 1;
  if v_admin is null then
    raise exception 'No hay administrador activo';
  end if;

  for fila in
    select a.id as alumno_id, a.padres_separados, a.madre_porcentaje
    from public.alumnos a
    where a.estado = 'activo'
      and exists (select 1 from public.matriculas m where m.alumno_id = a.id and m.tipo_tarifa = 'mes' and m.tarifa is not null)
  loop
    select * into v_desc from public.calcular_descuentos_alumno(fila.alumno_id);
    if v_desc.total is null or v_desc.total <= 0 then continue; end if;

    begin
      if fila.padres_separados then
        v_madre_importe := round(v_desc.total * fila.madre_porcentaje / 100, 2);
        v_padre_importe := round(v_desc.total - v_madre_importe, 2);
        insert into public.recibos (alumno_id, profesor_id, fecha_emision, concepto,
          importe, importe_letras, estado, periodos, progenitor)
        values (fila.alumno_id, v_admin, current_date, v_mes || ' (Madre · ' || fila.madre_porcentaje || '%)',
          v_madre_importe, '', 'pendiente', array[v_periodo], 'madre');
        insert into public.recibos (alumno_id, profesor_id, fecha_emision, concepto,
          importe, importe_letras, estado, periodos, progenitor)
        values (fila.alumno_id, v_admin, current_date, v_mes || ' (Padre · ' || (100 - fila.madre_porcentaje) || '%)',
          v_padre_importe, '', 'pendiente', array[v_periodo], 'padre');
        v_creados := v_creados + 2;
      else
        insert into public.recibos (alumno_id, profesor_id, fecha_emision, concepto,
          importe, importe_letras, estado, periodos)
        values (fila.alumno_id, v_admin, current_date, v_mes,
          v_desc.total, '', 'pendiente', array[v_periodo]);
        v_creados := v_creados + 1;
      end if;
    exception when others then
      null;
    end;
  end loop;
  return v_creados;
end;
$$;

-- Hermanos: NO se enlazan en la base de datos (nada de una columna
-- hermano_id). Se detectan al vuelo con recibosHermanosDe() en app.js,
-- mismo criterio (apellidos normalizados) que ya usa tieneHermano() para el
-- descuento — funciona igual con 2 hermanos que con 3 (o más), sin
-- depender de que se hayan generado a la vez ni de quién los generó.

alter publication supabase_realtime add table public.bajas_asignatura;

-- Generación día 1, matrícula desde editar recibo, descuentos a 5€ fijos,
-- admin que también da clase (04/09/2026).

-- 1. Recibos automáticos al día 1 (antes día 3): más margen para revisar
-- antes de mandarlos, ya que generar y enviar son pasos separados.
select cron.unschedule('recibos-mensuales');
select cron.schedule('recibos-mensuales', '0 6 1 1-6,10-12 *', 'select public.generar_recibos_mensuales()');
-- El corte de "alta fuera de fecha" (recibosPendientesFueraDeFecha() en
-- app.js) pasa de "alta.getDate() <= 3" a "<= 1" para ir a la par.

-- 2. Matrícula desde "Editar recibo": sin cambios de esquema — solo usa las
-- columnas incluye_matricula/importe_matricula que ya existían desde la
-- generación. El trigger sincronizar_finanzas_recibo() (sin tocar) ya
-- sincroniza solo cuando el estado pasa a 'pagado', leyendo lo que haya en
-- ese momento en la fila — como "Editar recibo" solo existe para recibos
-- todavía pendientes, la matrícula añadida aquí sincroniza sola con
-- Ingresos > Matrícula en cuanto se marque pagado.

-- 3. Descuentos a 5€ fijos: el de varias asignaturas pasa de "5€ × nº de
-- asignaturas" a 5€ fijo; el de hermano sigue en 5€ pero ahora solo se lo
-- lleva UNO del grupo (el de id más bajo, incluyéndose a sí mismo) en vez
-- de cada hermano por separado — ahora que se mandan en un recibo conjunto
-- (ver recibosHermanosDe() en app.js), restarlo a cada uno lo contaría 2 o
-- 3 veces en el total. Importante: exige que haya un hermano ACTIVO de
-- verdad antes de designar a nadie — la primera versión de este cambio
-- tenía un bug donde cualquier alumno con apellido (aunque fuera hijo
-- único) se llevaba el descuento por ser "el único de su grupo de 1".
-- (uuid no tiene función min() agregada en Postgres: se usa
-- "order by id limit 1" en su lugar.)
create or replace function public.calcular_descuentos_alumno(p_alumno_id uuid)
returns table (
  base numeric, n_asignaturas integer, descuento_multi numeric,
  descuento_hermano numeric, descuento_extra numeric, total numeric
)
language plpgsql stable security definer set search_path = public
as $$
declare
  v_base numeric; v_n integer; v_apellidos text;
  v_tiene_hermano boolean := false;
  v_min_id uuid; v_es_designado boolean := false;
  v_descuento_extra numeric;
begin
  select count(*), sum(m.tarifa) into v_n, v_base
  from public.matriculas m where m.alumno_id = p_alumno_id and m.tipo_tarifa = 'mes';

  select a.apellidos, a.descuento_extra into v_apellidos, v_descuento_extra
  from public.alumnos a where a.id = p_alumno_id;

  if v_apellidos is not null and trim(v_apellidos) <> '' then
    select exists (
      select 1 from public.alumnos a2
      where a2.id <> p_alumno_id and a2.estado = 'activo' and a2.apellidos is not null
        and public.nombre_normalizado(a2.apellidos) = public.nombre_normalizado(v_apellidos)
    ) into v_tiene_hermano;

    if v_tiene_hermano then
      select a2.id into v_min_id
      from public.alumnos a2
      where a2.estado = 'activo' and a2.apellidos is not null
        and public.nombre_normalizado(a2.apellidos) = public.nombre_normalizado(v_apellidos)
      order by a2.id
      limit 1;
      v_es_designado := (v_min_id = p_alumno_id);
    end if;
  end if;

  return query select
    v_base, coalesce(v_n, 0),
    case when coalesce(v_n, 0) >= 2 then 5::numeric else 0::numeric end,
    case when v_es_designado then 5::numeric else 0::numeric end,
    coalesce(v_descuento_extra, 0),
    case when v_base is null then null
      else greatest(0, v_base
        - (case when coalesce(v_n, 0) >= 2 then 5::numeric else 0::numeric end)
        - (case when v_es_designado then 5::numeric else 0::numeric end)
        - coalesce(v_descuento_extra, 0))
    end;
end;
$$;
-- Mirrors en el cliente actualizados a la vez: modalRecibo() y
-- modalReciboBulk() (descMulti sin multiplicar por nº de asignaturas), y
-- nueva esHermanoDesignado(alumno) en app.js junto a tieneHermano(), mismo
-- criterio (exige tieneHermano() real primero, luego id más bajo del grupo).

-- 4. Admin que también da clase: no hace falta ningún cambio de esquema ni
-- de RLS (ya permitía que un admin tuviera profesor_asignaturas reales) —
-- el bloqueo era puramente de interfaz en renderProfesores() (app.js): el
-- botón "Editar" estaba oculto para cualquier fila es_admin=true, así que
-- era imposible asignarle asignaturas reales desde la app; y la columna de
-- asignaturas decía siempre "Todas (administrador)" aunque tuviera filas
-- reales en profesor_asignaturas. Arreglado mostrando las asignaturas
-- reales cuando existen (igual que a un profesor normal) y habilitando el
-- botón Editar también para admins (salvo la propia fila, como ya era para
-- todo el mundo). De paso, la tarjeta "clases hoy" de Inicio ya no depende
-- del filtro compartido S.filtros.profesor (que podía colar las clases de
-- OTRO profesor si se había tocado ese filtro en otra pestaña) — calcula
-- siempre las clases de quien ha entrado, directamente por profesor_id.

-- Cuentas de Efectivo y Banco en Ingresos y gastos (04/09/2026).

-- Cuenta donde cae/sale el dinero. NULO en filas antiguas (antes de esta
-- función) a propósito: no se fuerza un valor adivinado sobre historial
-- que de verdad no sabemos si fue efectivo o banco.
alter table public.finanzas_movimientos
  add column cuenta text check (cuenta in ('efectivo', 'banco'));

-- Con qué se cobró este recibo — se copia a la Mensualidad/Matrícula que
-- genere el trigger de sincronización.
alter table public.recibos
  add column cuenta text check (cuenta in ('efectivo', 'banco'));

-- Saldo de partida de cada cuenta — tabla propia de 2 filas como mucho, en
-- vez de una fila "falsa" en finanzas_movimientos (probado y descartado en
-- el diseño: cualquier categoría nueva que aparezca en esa tabla se cuela
-- sola como columna más en categoriasConExtras() y se suma en TODOS los
-- totales existentes, incluida la vista "Todo" y el Excel anual — y el
-- botón de borrar movimiento de siempre la borraría sin ningún aviso
-- especial. Con tabla propia, nada de eso puede pasar).
create table public.cuentas_saldo_inicial (
  cuenta text primary key check (cuenta in ('efectivo', 'banco')),
  importe numeric not null default 0,
  fecha date not null default current_date,
  actualizado_por uuid references public.profesores(id),
  actualizado_en timestamptz not null default now()
);
alter table public.cuentas_saldo_inicial enable row level security;
create policy "cuentas_saldo_inicial_admin" on public.cuentas_saldo_inicial
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
alter publication supabase_realtime add table public.cuentas_saldo_inicial;

-- El trigger de sincronización pasa la cuenta del recibo a los movimientos
-- automáticos que genera (Mensualidad/Matrícula) — igual que siempre,
-- solo añadiendo `cuenta` a los dos insert.
create or replace function public.sincronizar_finanzas_recibo()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if new.estado = 'pagado' and old.estado is distinct from 'pagado' then
    if (new.importe - new.importe_matricula) > 0 then
      insert into public.finanzas_movimientos (tipo, categoria, importe, fecha, descripcion, origen, recibo_id, cuenta)
      values ('ingreso', 'Mensualidad', new.importe - new.importe_matricula,
        coalesce(new.fecha_pago::date, current_date), 'Recibo R-' || lpad(new.referencia::text, 5, '0'), 'automatico', new.id, new.cuenta);
    end if;
    if new.incluye_matricula and new.importe_matricula > 0 then
      insert into public.finanzas_movimientos (tipo, categoria, importe, fecha, descripcion, origen, recibo_id, cuenta)
      values ('ingreso', 'Matrícula', new.importe_matricula,
        coalesce(new.fecha_pago::date, current_date), 'Recibo R-' || lpad(new.referencia::text, 5, '0'), 'automatico', new.id, new.cuenta);
    end if;
  elsif old.estado = 'pagado' and new.estado is distinct from 'pagado' then
    delete from public.finanzas_movimientos where recibo_id = new.id and origen = 'automatico';
  end if;
  return new;
end;
$$;

-- Resumen del lado app.js (no hay más migraciones que registrar):
-- - TABLAS_TIEMPO_REAL gana 'cuentas_saldo_inicial'.
-- - renderFinanzas(): tercer filtro "Todo | Efectivo | Banco"
--   (S.cuentaFinanzas, por defecto 'todo' — pixel a pixel igual que antes
--   si no se toca). Con una cuenta concreta elegida: tarjeta "Saldo
--   actual" (saldoCuenta(), acumulado desde siempre, no por mes/curso) +
--   botón "Fijar/Editar saldo inicial" (modalFijarSaldoInicial(), upsert
--   por clave primaria en cuentas_saldo_inicial) + aviso de movimientos
--   sin clasificar (cuenta null).
-- - "✓ Pagado" pasa a "✓ Cobrado" y al pulsarlo pregunta Efectivo/Banco
--   (modalElegirCuentaCobro(), reutilizado también para el botón "✎" que
--   corrige la cuenta de un recibo ya cobrado sin tocar estado/fecha_pago
--   — pensado para el caso de hermanos con padres separados, donde el
--   lote de "cobrar juntos" puede forzar una cuenta que no aplica a los
--   dos progenitores por igual). "↩ Pendiente" limpia `cuenta` a null.
-- - Formulario manual de movimientos (modalCategoriaMovimientos) gana un
--   radio Efectivo/Banco, por defecto Efectivo.
-- - El sello "PAGADO" del PDF del recibo NO cambia (lo ve la familia,
--   tiene sentido en su propio idioma) — el renombrado a "Cobrado" es
--   solo interfaz interna de gestión; el valor `estado='pagado'` en base
--   de datos tampoco cambia.

-- "Pago incompleto" — nota visual, no un sistema real de pagos parciales
-- (04/09/2026). A veces pagan menos de lo que toca (60€ de recibo, dan
-- 50€) y no se puede dar por cobrado hasta que llegue el resto. En vez de
-- montar un sistema completo de pagos parciales (tabla de pagos, repartir
-- Mensualidad/Matrícula a prorrata, tocar el disparador de sincronización,
-- rehacer el cobro conjunto de hermanos...), de momento es solo una nota:
-- no cambia `estado` ni toca Ingresos y gastos para nada — eso solo pasa
-- cuando se marca "✓ Cobrado" de verdad por el total, como siempre.
alter table public.recibos
  add column importe_parcial numeric check (importe_parcial is null or importe_parcial < importe);
-- app.js: botón "Pago incompleto" junto a "✓ Cobrado" en cada recibo
-- pendiente → modalPagoIncompleto() pide el importe ya pagado (rechaza
-- >= importe del recibo) y lo guarda ahí. Chip naranja en la columna de
-- Estado: "50€ de 60€ cobrados". Al marcar "✓ Cobrado" de verdad, se
-- limpia `importe_parcial` a null (ya no hace falta, el recibo pasa a
-- cobrado por el total).

-- Bloqueo sin conexión + cierre de sesión por inactividad (04/09/2026).
-- Cambio 100% del lado cliente (src/app.js), sin tocar esquema ni RLS —
-- se registra aquí solo como referencia del historial de la app:
-- - "Sin conexión": se reutiliza el canal de tiempo real que ya estaba
--   abierto (iniciarTiempoReal()) en vez de sondear Supabase — su estado
--   ('SUBSCRIBED' / 'CHANNEL_ERROR' / 'TIMED_OUT') es la señal de verdad
--   de si hay conexión con el servidor, combinado con el evento del
--   sistema 'offline' para detectar al instante la falta de red local.
--   mostrarPantallaSinConexion() bloquea toda la app (mismo patrón que la
--   pantalla de actualización obligatoria) hasta que se reconecta sola.
-- - Cierre de sesión a los 20 minutos sin actividad (mousemove/keydown/
--   click/scroll): nueva cerrarSesion(mensaje), que reutiliza el propio
--   botón "Salir" y también los cierres automáticos por baja de profesor
--   que ya existían.

-- Un admin puede hacer/quitar administrador a otros profesores (05/09/2026).
-- cambiar_admin_profesor(p_profesor, p_es_admin): security definer, solo
-- ejecutable si quien llama ya es admin (public.is_admin()); nunca se puede
-- usar sobre uno mismo (mismo criterio que cambiar_estado_profesor() con la
-- baja), para no quedarte sin permisos a medio cambio.
--
-- proteger_es_admin(): disparador BEFORE UPDATE en profesores que cierra un
-- hueco que ya existía antes de esto — la política profesores_update deja a
-- cualquier profesor tocar SU PROPIA fila (para poder cambiarse contraseña,
-- teléfono, etc.), pero no distinguía columnas: sin este disparador, un
-- profesor normal podría llamar directo a la API REST y ponerse
-- es_admin=true él mismo. Ahora tocar es_admin solo cuela si quien hace el
-- update ya es admin (la función de arriba, al ser security definer, sigue
-- pudiendo hacerlo con el permiso del que la llamó).
--
-- app.js: modalEditarProfesor() añade un botón "Hacer administrador" /
-- "Quitar administrador" (no aparece en la fila de uno mismo, igual que
-- "Editar" ya no aparecía). Como cambiar el admin de alguien puede dejar
-- desactualizados datos ya cargados en su sesión (finanzas, gestión de
-- profesores...), en vez de intentar parchear el estado en caliente,
-- recargarTrasCambioRemoto() detecta que su propio es_admin cambió y le
-- fuerza una pantalla de "reinicia la app" (mostrarPantallaReinicioAdmin())
-- con un botón que hace window.api.restartApp() → IPC 'app:restart' en
-- main.js → app.relaunch() + app.exit(0), arranque limpio con los permisos
-- nuevos ya aplicados desde el login.

-- Categorías de Ingresos/Gastos por cuenta y borrables del todo (05/09/2026).
-- finanzas_categorias gana una columna `cuenta` (efectivo/banco/NULL="las
-- dos"): cada categoría vive solo en Efectivo, solo en Banco, o en las dos.
-- Las categorías "de fábrica" (Luz, Alquiler, Matrícula...) que antes vivían
-- a fuego en app.js (CATEGORIAS_INGRESO/CATEGORIAS_GASTO) se siembran aquí
-- como filas normales (cuenta=NULL) para que el admin las pueda borrar o
-- mover de cuenta igual que las que crea él — ya no hay ninguna protegida.
alter table public.finanzas_categorias
  add column cuenta text check (cuenta in ('efectivo', 'banco'));
insert into public.finanzas_categorias (tipo, categoria) values
  ('ingreso', 'Matrícula'), ('ingreso', 'Mensualidad'), ('ingreso', 'Tasas'),
  ('ingreso', 'Cursos'), ('ingreso', 'Talleres'), ('ingreso', 'Impuestos'),
  ('gasto', 'Luz'), ('gasto', 'Internet'), ('gasto', 'Fotocopiadora'),
  ('gasto', 'Alquiler'), ('gasto', 'Autónomo'), ('gasto', 'Nóminas banco'),
  ('gasto', 'Seguridad Social'), ('gasto', 'Nóminas efectivo'), ('gasto', 'Seguro'),
  ('gasto', 'Otros'), ('gasto', 'Limpieza'), ('gasto', 'Agua'), ('gasto', 'Impuestos'),
  ('gasto', 'Requerimientos legales'), ('gasto', 'Asesoría'), ('gasto', 'IA'),
  ('gasto', 'Material'), ('gasto', 'Nómina nuestra'), ('gasto', 'Gasto efectivo'),
  ('gasto', 'Gasto banco')
on conflict (tipo, categoria) do nothing;
-- app.js: categoriasConExtras(tipo, cuentaFiltro) filtra por cuenta cuando
-- se está en Efectivo o Banco (las de "las dos" y las sueltas sin fila en la
-- tabla siempre se ven, para no esconder dinero); en Todo salen todas.
-- modalAnadirCategoriaFinanzas() pregunta dónde se usa la columna nueva.
-- modalCategoriaMovimientos() ya no oculta el botón de borrar para ninguna
-- categoría (antes solo las personalizadas lo tenían).

-- Avisos de Inicio: no duplicar acciones entre dos admins (05/09/2026).
-- Con Adrián y Judith como admins activos, si uno resuelve un aviso
-- (completa una ficha sin precio, marca visto un cambio de horario/
-- reactivación/baja de asignatura, genera un recibo fuera de fecha) mientras
-- el otro tiene esa misma lista abierta en un modal, hace falta que se
-- entere en vivo de quién lo hizo, en vez de dejarle repetir la acción.
alter table public.cambios_horario
  add column visto_por uuid references public.profesores(id),
  add column visto_en timestamptz;
alter table public.reactivaciones_alumno
  add column visto_por uuid references public.profesores(id),
  add column visto_en timestamptz;
alter table public.bajas_asignatura
  add column visto_por uuid references public.profesores(id),
  add column visto_en timestamptz;
alter table public.matriculas
  add column actualizado_por uuid references public.profesores(id),
  add column actualizado_en timestamptz;
-- Estas tres tablas ya tenían profesor_id (quien ORIGINÓ el evento, un
-- profesor normal) — con la FK nueva a profesores, el embed de
-- cargarCambiosHorario()/cargarReactivaciones()/cargarBajasAsignatura()
-- (app.js) tuvo que pasar de "profesores(nombre)" a
-- "profesores!profesor_id(nombre)" para no quedar ambiguo ante PostgREST.
--
-- app.js: avisoAbierto (variable de módulo) + refrescarAvisoAbierto()
-- guardan qué aviso-modal está abierto ahora mismo; recargarTrasCambioRemoto()
-- lo llama en vez de saltarse el repintado cuando hay uno de estos abierto
-- (cualquier OTRO modal se sigue comportando exactamente igual que antes —
-- abrirModal() limpia avisoAbierto en cuanto se abre cualquier modal nuevo,
-- así que un modalAlumno/modalRecibo abierto desde un aviso nunca puede ser
-- sustituido por un refresco de otro admin).
--
-- Extra, no pedido pero barato: el botón "Generar recibo" (altas fuera de
-- fecha) hace una comprobación de última hora antes de insertar, para
-- cerrar la ventana de duplicado real si los dos admins lo pulsan casi a
-- la vez para el mismo alumno.

-- CORRECCIÓN al bloque de arriba (05/09/2026, mismo día): probado con Adrián
-- y Judith de verdad, "no hace falta ninguna tabla" resultó ser un fallo —
-- si Judith no tenía el modal ABIERTO en el instante exacto en que Adrián
-- resolvía algo, al entrar después no veía nada (fichasIncompletas/etc. son
-- derivadas en vivo, así que un aviso resuelto simplemente deja de existir
-- para todo el mundo, no solo para quien lo resolvió). Hace falta que quien
-- NO lo resolvió lo vea "Hecho por X" y lo descarte él mismo, entre cuando
-- entre — así que sí hace falta persistirlo.
create table public.avisos_descartados (
  tipo text not null check (tipo in ('ficha','cambio','reactivacion','baja_asignatura','alta_fuera_fecha')),
  referencia text not null,
  profesor_id uuid not null references public.profesores(id),
  descartado_en timestamptz not null default now(),
  primary key (tipo, referencia, profesor_id)
);
alter table public.avisos_descartados enable row level security;
create policy "avisos_descartados_propios" on public.avisos_descartados
  for all to authenticated
  using (public.is_admin() and profesor_id = auth.uid())
  with check (public.is_admin() and profesor_id = auth.uid());
alter publication supabase_realtime add table public.avisos_descartados;
-- app.js: fichasParaAdmin()/altasFueraDeFechaParaAdmin()/cambiosParaAdmin()/
-- reactivacionesParaAdmin()/bajasAsignaturaParaAdmin() sustituyen a los
-- filtros en línea de renderInicio() — cada uno mezcla lo genuinamente
-- pendiente con lo ya resuelto por OTRO admin que este admin todavía no ha
-- descartado (descartado(tipo, referencia) mira avisosDescartados; el propio
-- resolutor nunca ve su fila, se filtra directamente). El botón cambia de
-- "Completar/✓ Visto" a "Marcar visto" (marcarDescartado(), inserta en
-- avisos_descartados) en cuanto la fila ya está resuelta por otro.
-- matriculas.actualizado_por/actualizado_en solo se rellenan cuando el
-- precio pasa de vacío a puesto (guardarFicha() compara contra el valor que
-- tenía la matrícula al abrir la ficha) — no en cualquier edición, para no
-- generar aviso de "ficha completada" por tocar otra cosa de una matrícula
-- que ya tenía precio de toda la vida.

-- Alta "empieza el próximo mes" + teléfonos con espacios (05/09/2026).
-- Un alumno dado de alta a mitad de mes puede empezar YA (recibo de este
-- mes si le toca, como siempre) o EL PRÓXIMO MES: no se le genera nada este
-- mes a propósito, y el día 1 del que viene el cron ya lo recoge solo,
-- porque para entonces ya es un alumno activo con precio como cualquier
-- otro. Lo puede marcar cualquier profesor al dar de alta (igual que la
-- fecha de alta, no está restringido a admin); el admin solo tiene que
-- completar el precio cuando le llegue el aviso de "ficha sin precio" de
-- siempre, sin que le salte también el de "genera el recibo a mano".
alter table public.alumnos
  add column empieza_proximo_mes boolean not null default false;
-- app.js: candidataAltaFueraDeFecha() (usada tanto por
-- recibosPendientesFueraDeFecha() como por altasFueraDeFechaParaAdmin())
-- devuelve false directamente si el alumno tiene esta columna a true.
--
-- Aparte, sin tocar esquema: los campos de teléfono de la ficha (alumno,
-- madre, padre) ahora se ven como "612 345 678" en vez de "612345678"
-- (formatearTelefono() en app.js, solo visual — se sigue guardando sin
-- espacios con quitarEspacios() al leer el campo para guardar).

-- Clases: más colores, aforo tope al crear, buscador de alumnos; Ajustes
-- recortado para profesores (05/09/2026). Todo 100% cliente, sin esquema:
-- - COLORES_CLASE pasa de 10 a 25 tonos (con muchas clases se repetían).
-- - modalClase(): al CREAR (clase == null) no deja marcar más alumnos de
--   los que diga el aforo elegido en ese momento (sube el aforo y deja
--   marcar más); al EDITAR una clase ya existente no hay tope, para poder
--   meter más si hace falta.
-- - Buscador por nombre sobre la lista de alumnos al apuntar a una clase
--   (input #c-buscar-alumno), sin quitar el scroll de toda la vida.
-- - renderAjustes(): "Copia de seguridad" y "Envío por WhatsApp" pasan a
--   verse solo si es_admin — un profesor normal solo ve su carpeta de
--   recibos y su horario de trabajo (que ya podía editar).

-- "Recordar sesión en este ordenador" (05/09/2026). Nada de Supabase — 100%
-- local, en main.js. Checkbox nueva en el login: si se marca, el email y la
-- contraseña se guardan en credenciales.json (userData, aparte de
-- config.json) con la contraseña cifrada vía safeStorage de Electron —
-- ligada a la cuenta de Windows/macOS de quien la guardó, así que copiar
-- ese archivo a otro ordenador o abrirlo con otro usuario del sistema no
-- sirve de nada. Se guarda solo DESPUÉS de un login correcto (nunca se
-- recuerda una contraseña equivocada); si se desmarca y se entra, se borra
-- lo que hubiera guardado. renderLogin() rellena el email/contraseña solos
-- en cuanto los lee (sin bloquear el pintado de la pantalla) si los
-- encuentra guardados — pensado sobre todo para entrar más rápido después
-- del cierre de sesión por inactividad (20 min), que no se toca.

-- Autoactualización en Mac de verdad, no solo firmada (05/09/2026). Ya
-- estaba firmada y notarizada desde antes, pero seguía sin autoactualizarse:
-- package.json solo generaba .dmg en mac.target, y electron-updater (vía
-- Squirrel.Mac) necesita un .zip para poder APLICAR la actualización — el
-- .dmg sirve para instalar a mano, pero Squirrel.Mac no sabe instalar desde
-- ahí. Sin el .zip, latest-mac.yml quedaba apuntando a un archivo que nunca
-- se descargaba y el chequeo nunca encontraba nada que aplicar, por firmada
-- que estuviera la app. Arreglado añadiendo target "zip" junto al "dmg" en
-- package.json (build.mac.target) y subiendo también el .zip a la versión
-- publicada en .github/workflows/compilar-mac.yml (antes solo subía el
-- .dmg/.blockmap/latest-mac.yml). El usuario sigue descargando el .dmg de
-- siempre para instalar a mano; el .zip es invisible, solo lo usa el propio
-- autoupdater.

-- Color personalizado de clase (05/09/2026). Cliente 100%, sin esquema —
-- clases.color ya aceptaba cualquier texto. Junto a la paleta de 25 colores
-- rápidos, un círculo "🎨" con un <input type="color"> nativo (el selector
-- completo del sistema) para elegir cualquier color, ya que la paleta se
-- quedaba corta para distinguir muchas clases parecidas entre sí. Elegir un
-- swatch de la paleta sincroniza el valor del personalizado (por si luego
-- se quiere afinar desde ahí); elegir uno personalizado quita la marca de
-- cualquier swatch de la paleta.

-- El aviso de "versión nueva" desaparecía solo (05/09/2026). Diagnosticado
-- por una sesión de Claude en el Mac del usuario, viendo el problema en
-- vivo — mostrarPantallaActualizacion() pinta directo sobre $app(), no
-- dentro de #modal-raiz, así que recargarTrasCambioRemoto() no la
-- reconocía como "algo abierto que no hay que tapar": el primer cambio en
-- tiempo real que llegara con el aviso en pantalla (muy probable en una
-- academia con varios profesores generando actividad) lo sustituía por la
-- vista normal sin que nadie tocara nada — la actualización seguía
-- descargada de fondo, pero el aviso se esfumaba antes de que se pudiera
-- pulsar "Actualizar". cerrarModal() ya hacía este mismo chequeo
-- correctamente al cerrar un modal; ahora recargarTrasCambioRemoto() lo
-- hace también, mirando S.actualizacionPendiente antes que nada.

-- Icono correcto en Mac (06/09/2026). main.js fijaba el icono de la ventana
-- con assets/icon.ico siempre, sea cual sea el sistema — .ico es formato de
-- Windows, así que en Mac (y Linux) no cargaba bien. package.json ya usaba
-- assets/icon.png para el icono del propio paquete .app en mac.icon (eso ya
-- estaba bien), pero main.js seguía dándole .ico al BrowserWindow en
-- tiempo de ejecución. Ahora elige el archivo según process.platform:
-- icon.ico en Windows, icon.png en el resto.

-- Reinicio silencioso para la 2ª+ actualización en Mac en la misma sesión
-- (06/09/2026). Diagnosticado en el Mac: Squirrel.Mac (el componente nativo
-- de Apple que usa electron-updater ahí) solo aplica de forma fiable la
-- PRIMERA descarga de actualización del proceso — con varias versiones
-- publicadas seguidas y la app abierta todo el rato (como hoy), la segunda
-- descarga en la misma sesión no se aplicaría bien con el botón normal.
-- main.js: primerAvisoEnEstaSesion (por proceso, se resetea solo en cada
-- arranque) decide, en el evento update-downloaded, si esta descarga es la
-- primera de la sesión; si no lo es Y es Mac, manda al renderer un segundo
-- dato (necesitaReinicioLimpio) además de la versión. app.js:
-- avisoActualizacionPendiente()/mostrarOReiniciar() usan ese dato: si hace
-- falta, reinicia la app sola con el mismo window.api.restartApp() ya usado
-- para el cambio de admin (app.relaunch()+app.exit(), sin IPC nuevo) en vez
-- de mostrar el botón — el proceso nuevo cuenta otra vez como "primera vez"
-- y ahí el botón de siempre funciona bien. En Windows nunca se activa
-- (condición process.platform === 'darwin' en main.js), así que no cambia
-- nada de lo que ya funcionaba ahí.

-- Registro real del actualizador (06/09/2026). main.js no imprimía nada por
-- su cuenta en una comprobación normal — ni acierto, ni fallo, ni siquiera
-- si llegaba el aviso instantáneo por tiempo real — así que ejecutando la
-- app desde Terminal (`/Applications/Curiosamente.app/Contents/MacOS/Curiosamente`)
-- no se veía nada aunque el mecanismo fallara de verdad, haciendo imposible
-- diagnosticar por qué no saltaba la actualización en un Mac concreto.
-- Añadido: autoUpdater.logger = console (electron-updater vuelca todo su
-- proceso interno de comprobar/descargar), más tres líneas explícitas —
-- al recibir el aviso instantáneo de la tabla app_version, al empezar a
-- comprobar (con la versión actual), y en el error ya silenciado a
-- propósito (ahora se ve en consola, pero se sigue sin mostrar al usuario).
-- Nada de esto cambia el comportamiento, solo lo hace observable.

-- Comprobar actualizaciones también al iniciar sesión (06/09/2026). Con el
-- registro de arriba se confirmó en vivo (en un Mac real) que el mecanismo
-- entero funciona perfecto — el hueco real que quedaba: el aviso instantáneo
-- por tiempo real solo llega si la sesión está iniciada (el canal de tiempo
-- real, iniciarTiempoReal(), solo se abre dentro de cargarTodo(), tras el
-- login) — así que si alguien se queda sin sesión por inactividad (20 min)
-- y justo entonces se publica una versión, al volver a entrar (sin cerrar
-- la app entera) no se enteraría hasta el próximo cambio en tiempo real o
-- hasta el siguiente cierre y apertura completos. app.js: la función
-- entrar() (en renderLogin) llama a window.api.comprobarActualizacionesAhora()
-- justo tras un login correcto — mismo canal ya existente
-- (actualizacion:comprobar-ahora → comprobarActualizaciones() en main.js),
-- sin código nuevo en el proceso principal.

-- ============================================================
-- Quitar descuento automático por 2+ asignaturas (07/09/2026)
-- ============================================================

-- Motivo: algunos profesores de Bachillerato dan dos asignaturas (ej.
-- Matemáticas y Física y Química) como un único paquete combinado, con un
-- precio que fija el propio profesor para la academia — no son dos cosas
-- independientes, así que el descuento automático de 5€ restaba de más sin
-- sentido en ese caso. Como la matrícula no sabe qué profesor da cada
-- asignatura (eso vive en `clases`, no en `matriculas`, y no siempre están
-- sincronizadas), no es fiable distinguir ese caso del de dos profesores
-- distintos de verdad solo con los datos que hay. Se quita el automatismo
-- del todo: calcular_descuentos_alumno() devuelve descuento_multi = 0
-- siempre (se deja la columna por compatibilidad con quien la lea). La
-- administradora aplica el ajuste a mano con "Descuento especial"
-- (alumnos.descuento_extra, en negativo para anular un descuento que ya no
-- aplica) caso por caso cuando corresponda.
-- app.js: se quita el cálculo espejo (descMulti) de modalRecibo() y
-- modalReciboBulk(), y la línea de "por varias asignaturas" del resumen de
-- descuentos en la ficha del alumno — ya no hay nada que mostrar ahí.

-- ============================================================
-- Borrar asignaturas desde "Nuevo/Editar profesor" (07/09/2026)
-- ============================================================

-- Ya se podían crear asignaturas nuevas desde ese mismo bloque
-- (bloqueAsignaturas() en app.js); ahora también se pueden borrar, con un
-- botón "✕" junto a cada una. Sin cambio de esquema — la RLS ya lo permitía
-- (asignaturas_admin cubre also DELETE); solo faltaba el botón. Sigue
-- bloqueado por las FK normales (NO ACTION) si esa asignatura todavía tiene
-- matrículas o clases: el error 23503 se traduce en la interfaz a un
-- mensaje claro en vez de dejar pasar el error crudo de Postgres.

-- ============================================================
-- Borrar alumnos y profesores de baja sin perder el histórico (07/09/2026)
-- ============================================================

-- Antes, recibos.alumno_id tenía ON DELETE CASCADE: borrar la ficha de un
-- alumno borraba también TODOS sus recibos (y, en cadena, los movimientos
-- automáticos de Ingresos y gastos que generaron al cobrarse). Y
-- recibos.profesor_id era NO ACTION: borrar un profesor con algún recibo a
-- su nombre simplemente fallaba. Ninguna de las dos servía para "borrar la
-- ficha de alguien que ya no está, pero conservar la contabilidad".
--
-- Cambiado a ON DELETE SET NULL en ambas columnas de `recibos` (antes NOT
-- NULL, ahora nullable), con un snapshot del nombre guardado en el propio
-- recibo (columnas nuevas `alumno_nombre` / `profesor_nombre`, rellenadas
-- para el histórico ya existente y, de aquí en adelante, en cada recibo
-- nuevo — tanto crearRecibo() en el cliente como generar_recibos_mensuales()
-- en SQL) para que la lista de recibos siga mostrando de quién era el
-- recibo aunque la ficha ya no exista (cargarRecibos() en app.js rellena
-- `r.alumnos`/`r.profesores` con ese nombre + " (eliminado)" si el embed de
-- Supabase llega a null — un solo sitio, no hubo que tocar cada pantalla).
--
-- Mismo cambio (NO ACTION → SET NULL) en el resto de referencias a
-- profesores que no son "económicas" pero sí bloqueaban el borrado:
-- finanzas_movimientos.creado_por, matriculas.actualizado_por,
-- cuentas_saldo_inicial.actualizado_por, cambios_horario/reactivaciones_
-- alumno/bajas_asignatura (profesor_id y visto_por, antes NOT NULL en
-- profesor_id, ahora nullable). avisos_descartados.profesor_id es parte de
-- su clave primaria (no se puede dejar a null): ahí sí se deja CASCADE,
-- porque es solo un "ya lo vi", sin nada económico ni histórico real.
--
-- clases.profesor_id se deja tal cual (NO ACTION): si el profesor a borrar
-- todavía tiene clases activas, el borrado falla a propósito — mejor que el
-- admin las reasigne o borre primero a que desaparezcan solas sin avisar.
-- borrar_profesor() traduce ese error (23503) a un mensaje claro en la app.
--
-- Dos funciones nuevas, security definer, mismo patrón que el resto de
-- operaciones sensibles de este archivo: borrar_alumno(uuid) y
-- borrar_profesor(uuid), solo admin, solo si la ficha ya está en
-- estado='baja' (nunca se puede borrar a alguien activo), y
-- borrar_profesor() además rechaza que el admin se borre a sí mismo. Como
-- defensa extra, la política alumnos_delete (RLS) pasa de "is_admin()" a
-- "is_admin() and estado='baja'" — así ni siquiera un DELETE directo a la
-- tabla (saltándose la función) podría borrar a un alumno activo.
--
-- app.js: botón "Borrar" (rojo) junto a "Reactivar" en la pestaña Bajas de
-- Profesores, y junto a "Editar" en la fila de un alumno de baja en
-- Alumnos — ambos con confirm() explicando qué se conserva antes de llamar
-- a la función.

-- ============================================================
-- Limpieza total antes de entregar la app a los profesores (07/09/2026)
-- ============================================================

-- Los alumnos, matrículas y recibos que había eran todos de pruebas de esta
-- sesión (nombres tipo "adrian fernandez artiaga", "carlos fernandez
-- artiaga"... con el teléfono del admin, todos dados de alta el 05/09/2026).
-- Antes de entregar la app a los profesores para que empiecen a usarla de
-- verdad: `delete from recibos;` (cascada a finanzas_movimientos, todo
-- origen='automatico') seguido de `delete from alumnos;` (cascada a
-- matriculas, clase_alumnos, cambios_horario, reactivaciones_alumno,
-- bajas_asignatura). Los profesores, asignaturas y clases (horario real que
-- ya tienen montado) NO se tocan. Copia de seguridad de lo borrado guardada
-- aparte, fuera de este repositorio, por si hiciera falta consultarla.

-- ============================================================
-- Color al crear una asignatura (07/09/2026)
-- ============================================================

-- alter table public.asignaturas add column color text; — nullable: las
-- asignaturas antiguas (sin color guardado) siguen usando el reparto
-- automático de siempre por nombre (colorArea() en app.js), las nuevas usan
-- el que se elija al crearla. app.js: un <input type="color"> junto al
-- campo de nombre en "Nueva/Editar profesor" (bloqueAsignaturas()), con un
-- color de partida al azar de la misma paleta de Clases (COLORES_CLASE)
-- para no dejarlo en negro. colorArea() ahora recibe la asignatura entera
-- (antes solo el nombre) para poder leer ese color.

-- ============================================================
-- Modo desarrollador (07/09/2026)
-- ============================================================

-- profesores.es_desarrollador boolean, default false — un admin más, pero
-- marcado como quien solo observa que todo vaya bien, sin contar como uno
-- de los admins que tienen que resolver los avisos de Inicio. Mismos
-- permisos que admin (es_admin sigue en true); es solo una etiqueta visual
-- (chip "Desarrollador" gris/blanco/negro en la cabecera y en la lista de
-- Profesores, en vez de "· admin") y un cambio de comportamiento en los
-- avisos: is_desarrollador() (mismo patrón que is_admin()) + una política
-- nueva en avisos_descartados (avisos_descartados_desarrollador_select)
-- para que el desarrollador pueda leer también las filas de descarte de
-- OTROS admins, no solo las suyas (is_admin() and profesor_id=auth.uid()
-- sigue mandando para todos los demás, incluido para sus propias filas).
--
-- app.js: adminsReales() (es_admin, no es_desarrollador, activo) +
-- resueltoParaTodosLosAdmins(tipo, referencia, actorId) — un aviso resuelto
-- por un admin de verdad (actorId) se le sigue mostrando al desarrollador
-- como "Hecho por X" (para poder vigilar que va bien) pero SIN botón de
-- "Marcar visto": desaparece solo cuando el resto de admins de verdad (sin
-- contar al desarrollador) también lo hayan visto/descartado, sin que el
-- desarrollador tenga que actuar él. fichasParaAdmin/altasFueraDeFechaPara
-- Admin/cambiosParaAdmin/reactivacionesParaAdmin/bajasAsignaturaParaAdmin
-- usan esta lógica en vez de la de "lo descarté yo" cuando
-- S.profesor.es_desarrollador es true.
--
-- Aplicado directamente en Supabase (sin RPC: profesores_update ya permite
-- id=auth.uid() o is_admin(), así que Adrián puede marcarse a sí mismo).

-- ============================================================
-- Pestaña Profesores también para profesores normales (07/09/2026)
-- ============================================================

-- Hasta ahora esa pestaña era solo-admin. Petición: que cualquier profesor
-- pueda entrar a ver quién da qué (para organizarse entre ellos) y editar
-- SUS PROPIAS asignaturas — nada de crear profesores, tocar admin/
-- contraseña/baja de nadie (ni la suya propia), ni ver la pestaña "Baja".
--
-- Única política nueva: profesor_asignaturas_propias, permite a cualquier
-- autenticado gestionar las filas de profesor_asignaturas donde
-- profesor_id = auth.uid() (se suma a profesor_asignaturas_admin, que
-- sigue intacta para que el admin gestione las de cualquiera). Sin cambio
-- de esquema.
--
-- app.js: la pestaña "Profesores" del nav ya no está detrás de
-- esAdmin; renderProfesores() enseña la lista completa a todos pero, si no
-- eres admin, sin el segmento "Baja", sin "+ Nuevo profesor", y con
-- "Editar mis asignaturas" solo en tu propia fila (en vez de "Editar" en
-- todas). modalEditarProfesor(prof, soloAsignaturas) — con soloAsignaturas
-- en true oculta Permisos, cambiar contraseña y Dar de baja, y
-- bloqueAsignaturas()/checkboxesAsignaturas() reciben puedeGestionar=false
-- para no ofrecer tampoco crear ni borrar asignaturas de la academia (eso
-- sigue siendo solo-admin) — solo marcar/desmarcar entre las que ya
-- existen.

-- ============================================================
-- Elegir profesor al dar de alta una asignatura (08/09/2026)
-- ============================================================

-- Ahora que no hay descuento por número de asignaturas (se quitó el
-- 07/09/2026), ya no pasa nada porque cada profesor organice sus propias
-- asignaturas como quiera. En la ficha del alumno (modalAlumno), cada fila
-- de matrícula gana un selector de "Profesor" antes del de "Asignatura": al
-- elegir uno, la lista de asignaturas se acota a las suyas
-- (asignaturasDeProfesor()), igual que ya hacía el selector de clases en
-- modalClase(). Para TODOS los profesores, no solo admin — quien da de
-- alta a un alumno puede no ser quien le dará todas sus asignaturas (puede
-- llevar materias de varios profesores a la vez), así que el filtro no
-- tiene sentido limitarlo a admin; RLS en `matriculas` ya era abierta
-- (matriculas_insert/update/delete: with_check/qual = true, sin
-- restricción por profesor), así que esto no abre ningún permiso nuevo —
-- solo hace visible en la interfaz algo que el servidor ya permitía. Es
-- solo un filtro de la interfaz — no se guarda en `matriculas` (que no
-- tiene profesor_id) ni cambia profesor_asignaturas; "Todas las
-- asignaturas" quita el filtro. Si la asignatura ya puesta la da
-- un único profesor, se preselecciona solo (profesorParaAsignatura()); si
-- la dan varios o ninguno, se deja en "Todas".

-- ============================================================
-- Bug: borrar una columna de Efectivo borraba también la de Banco (08/09/2026)
-- ============================================================

-- finanzas_categorias tiene una única fila por categoría, con un campo
-- `cuenta` (null = las dos, o 'efectivo'/'banco' si es solo de una) que
-- decide en qué pestaña aparece. "🗑 Eliminar esta categoría"
-- (modalCategoriaMovimientos) borraba SIEMPRE todos sus movimientos —de
-- Efectivo Y de Banco— y la fila entera de finanzas_categorias, sin mirar
-- desde qué pestaña se había abierto: si la categoría era compartida (o
-- tenía movimientos sueltos en la otra cuenta), borrarla desde Efectivo se
-- llevaba por delante el dinero de Banco también. Bug real de pérdida de
-- datos, reportado en vivo por el admin.
--
-- Arreglado sin cambio de esquema: modalCategoriaMovimientos() recibe ahora
-- un 4º argumento (filtroCuenta, la pestaña desde la que se abrió, ya
-- calculada en renderFinanzas()). Al eliminar una columna con una cuenta
-- concreta activa (no "Todo"): el delete de finanzas_movimientos se filtra
-- también por `cuenta`; y si a la categoría le queda algo en la OTRA cuenta
-- (una fila propia para ella o para "las dos", o movimientos sueltos suyos
-- — mismo criterio de "no esconder dinero" que categoriasConExtras()), en
-- vez de borrar finanzas_categorias se hace un update fijando `cuenta` a
-- esa otra cuenta, para que la columna se quede viéndose solo ahí con su
-- dinero intacto. Desde "Todo" (sin cuenta concreta) el comportamiento
-- sigue siendo el de siempre: borra todo, las dos cuentas.
--
-- De paso, aprovechando el mismo bug para limpiar datos reales: Luz,
-- Internet, Autónomo, Alquiler, Seguridad Social y Seguro estaban las 6
-- como categoría compartida (cuenta=null, sin movimientos todavía) cuando
-- en realidad son gastos que siempre se pagan por banco — se les puso
-- `cuenta='banco'` a mano (update directo, no había nada que perder), así
-- ya no aparecen en absoluto en la pestaña Efectivo.

-- ============================================================
-- Bug: un admin no podía editar sus propias asignaturas (08/09/2026)
-- ============================================================

-- Reportado en vivo por un profesor (Dani) al que se acababa de hacer
-- administrador: dejó de poder tocar sus propias asignaturas. Causa: la
-- columna de acciones de renderProfesores() solo daba el botón "Editar mis
-- asignaturas" a quien NO fuera admin (!esAdmin && p.id === S.profesor.id),
-- y el botón "Editar" completo explícitamente EXCLUYE la fila propia
-- (esAdmin && p.id !== S.profesor.id) porque incluye "Hacer/Quitar admin" y
-- "Dar de baja", que no tiene sentido aplicarse a uno mismo (además
-- cambiar_admin_profesor() lo rechaza en el servidor: "No puedes
-- cambiarte el admin a ti mismo"). Resultado: para CUALQUIER admin —
-- incluido Adrián — la propia fila se quedaba sin ningún botón, sin
-- manera de tocar las asignaturas propias desde esta pantalla.
--
-- Arreglado invirtiendo la prioridad: la fila propia (p.id ===
-- S.profesor.id) SIEMPRE da "Editar mis asignaturas" —sea admin o no—, y
-- el "Editar" completo (Permisos/contraseña/baja) solo aparece en las
-- filas de otros profesores, y solo si quien mira es admin. Mismo patrón
-- ya usado en todo este bloque: modalEditarProfesor(prof, true) nunca
-- toca profesores (solo profesor_asignaturas), así que es igual de seguro
-- para un admin editándose a sí mismo que para un profesor normal.

-- ============================================================
-- Pestaña "Asignaturas" dentro de Profesores (08/09/2026)
-- ============================================================

-- Hasta ahora una asignatura solo se podía crear DESDE DENTRO de dar de
-- alta o editar a un profesor concreto (bloqueAsignaturas(), que sigue
-- existiendo tal cual para marcar/desmarcar cuáles imparte cada uno — no
-- se toca). Ahora, además, hay un tercer segmento "Asignaturas" en
-- Profesores (solo admin, junto a "Activos"/"Baja") con una lista plana de
-- todas las asignaturas de la academia — con su color, cuántos profesores
-- la dan ahora mismo, y un botón para borrarla (mismo bloqueo por FK de
-- siempre: falla con un mensaje claro si algún alumno matriculado o alguna
-- clase la sigue usando) — y un formulario para crear una nueva suelta,
-- con nombre y color (mismo <input type="color"> y paleta de arranque al
-- azar que ya se usaba en el formulario de dentro del profesor). Así una
-- asignatura ya existe de antemano, lista para marcarla, tanto al dar de
-- alta un profesor nuevo como al entrar a "Editar mis asignaturas".
--
-- Sin cambio de esquema ni de RLS (asignaturas_admin ya cubría todo esto).
-- app.js: renderAsignaturasSueltas() + listaAsignaturasSueltasHtml() +
-- filaAsignaturaSuelta() + activarBorrarAsignaturaSuelta(), todas nuevas;
-- renderProfesores() deriva a renderAsignaturasSueltas() cuando
-- S.vistaProfes === 'asignaturas'.

-- ============================================================
-- Columnas de Ingresos y gastos: checkboxes Efectivo/Banco (08/09/2026)
-- ============================================================

-- El selector de "¿dónde se usa?" al crear una columna (modalAnadirCategoria
-- Finanzas) era un radio de 3 opciones excluyentes (Las dos / Solo Efectivo
-- / Solo Banco) — no dejaba ver de un vistazo ni cambiar por separado en
-- cuál de las dos cuentas está una columna YA creada. Cambiado a dos
-- checkboxes independientes (Efectivo, Banco) en los dos sitios: al crear
-- (modalAnadirCategoriaFinanzas) y, nuevo, también al ver una columna ya
-- existente (modalCategoriaMovimientos, en vez del botón único "🗑
-- Eliminar esta categoría" de antes).
--
-- cambiarScopeCuenta(cuentaCambiada, marcado) es la lógica común de ambos
-- checkboxes en modalCategoriaMovimientos:
--  - Marcar una cuenta que faltaba: no borra nada — añade esa cuenta al
--    alcance de la columna (cuenta=null si quedan las dos marcadas, o el
--    valor de esa cuenta si la otra sigue sin marcar). Si la columna era
--    "suelta" (sin fila propia en finanzas_categorias), se crea una. Ningún
--    movimiento nuevo: simplemente esa cuenta empieza a verla, con 0€
--    hasta que se le meta alguno.
--  - Desmarcar una cuenta con la otra todavía marcada: avisa con el
--    importe exacto de ESA cuenta antes de borrar sus movimientos, y deja
--    la columna fijada a la que queda (se conserva su dinero intacto) —
--    mismo criterio que el arreglo del bug de pérdida de datos del
--    07/09/2026, ahora expresado con un checkbox en vez de un botón único.
--  - Desmarcar la única cuenta que quedaba marcada: es un borrado completo
--    de la columna (todos sus movimientos, de cualquier cuenta, y la fila
--    de finanzas_categorias) — mismo aviso más fuerte de antes.
-- Si se cancela el confirm() de cualquiera de los dos borrados, el
-- checkbox vuelve a marcarse solo (no se queda a medias).
--
-- Aparte, el <input type="color"> de crear asignatura (Nuevo/Editar
-- profesor, pestaña Asignaturas de Profesores) pasa de un círculo liso
-- (".color-mini", quitada del CSS por no usarse ya) al mismo swatch con
-- degradado arcoíris y 🎨 que ya se usaba en Clases (".color-personalizado")
-- — se veía "raro", sin pinta de ser un selector de color; ahora es
-- evidente de un vistazo.

-- ============================================================
-- Limpieza real de columnas de Gastos en Efectivo (08/09/2026)
-- ============================================================

-- Reorganización pedida en vivo por el admin, aprovechando los checkboxes
-- nuevos de arriba. Antes de tocar nada se comprobó que ninguna de las
-- categorías afectadas tuviera movimientos ya registrados (0 en las 9).
-- Primer intento con Limpieza y Material puestas solo en Banco: corregido
-- en el momento (el admin las quería en Efectivo también) — quedan en las
-- dos cuentas junto con el resto de esa lista.
--
-- Se quitan de Efectivo (pasan a cuenta='banco', antes null=compartida —
-- se conservan intactas en Banco, nada que perder ahí, son facturas que se
-- pagan siempre por banco): Fotocopiadora, Impuestos, Nómina nuestra,
-- Nóminas banco, Otros — y el resto de categorías de gasto que ya eran
-- solo-banco de antes (Alquiler, Autónomo, Internet, Luz, Seguridad
-- Social, Seguro).
-- Se quedan tal cual en las dos cuentas (cuenta=null, sin tocar): Agua,
-- Asesoría, IA, Limpieza, Material, Nóminas efectivo, Requerimientos
-- legales.
-- Se borran del todo, de las dos cuentas (eran redundantes con el total
-- automático que ya calcula la app): Gasto efectivo, Gasto banco.

-- ============================================================
-- Filtro de profesor en alta de alumno: por defecto, uno mismo (08/09/2026)
-- ============================================================

-- Reportado con Dani: al ser admin, una fila de matrícula nueva empezaba
-- con el filtro de "Profesor" en blanco ("Todas las asignaturas") en vez
-- de en él mismo — nuevaMatricula() calculaba su primera asignatura con
-- misAsignaturas()[0], que para un admin es la primera de TODA la
-- academia (orden alfabético/id, no necesariamente suya), y luego
-- profesorParaAsignatura() de esa asignatura ajena no tenía por qué
-- coincidir con quien estuviera dando de alta al alumno. Un admin que
-- también da clases (como Dani) normalmente mete alumnos de LAS SUYAS.
--
-- nuevaMatricula() ahora parte de asignaturasDeProfesor(S.profesor.id) y
-- fija _profSel al propio profesor desde el principio — sigue pudiendo
-- cambiarse a "Todas" o a otro profesor a mano si hace falta (ej. un alta
-- con asignaturas de varios profesores a la vez). Para un admin sin
-- asignaturas propias (ej. Adrián) no cambia nada en la práctica:
-- asignaturasDeProfesor() ya le enseña todas igual, por el "sin
-- asignaturas ve todas" de siempre.

-- ============================================================
-- Borrar clases de Francis (08/09/2026)
-- ============================================================

-- Se olvidó en la limpieza del 07/09/2026 (se borraron alumnos/recibos
-- pero no las clases de quien todavía no había montado las suyas de
-- verdad). Borrada su única clase ("b2") directamente en Supabase — cascada
-- normal a clase_horarios/clase_alumnos/clase_excepciones, ya vacíos de
-- todas formas tras la limpieza de alumnos.

-- ============================================================
-- "Añadir a [columna]": el radio Efectivo/Banco solo si hace falta (08/09/2026)
-- ============================================================

-- El admin señaló, con una captura, el radio Efectivo/Banco de "Añadir a
-- [categoría]" (el que decide de qué cuenta sale UN movimiento nuevo en
-- concreto) pidiendo quitarlo por parecer la opción "antigua", ya
-- redundante con los checkboxes nuevos de arriba. No es así del todo —
-- sigue haciendo falta cuando la columna está en LAS DOS cuentas a la vez
-- (no hay forma de adivinar de cuál sale el dinero), pero cuando la
-- columna solo está en una (por ejemplo "Luz", solo Banco tras la
-- reorganización de más arriba), preguntar "¿efectivo o banco?" no tenía
-- sentido — solo hay una respuesta posible. Eso sí era vestigio inútil.
--
-- modalCategoriaMovimientos(): el radio ahora solo se muestra si
-- scopeEfectivo && scopeBanco (las dos marcadas); si la columna está solo
-- en una, en su lugar sale un aviso fijo ("Se apunta en Banco — esta
-- columna solo está ahí") y el movimiento se guarda directamente en esa
-- cuenta sin preguntar. fc-guardar usa la cuenta forzada en ese caso,
-- el radio (leído del DOM) solo cuando de verdad hay elección. De paso,
-- cuando sí hay radio, el que sale premarcado ahora es el de la pestaña
-- desde la que se abrió (filtroCuenta) en vez de Efectivo fijo siempre.

-- ============================================================
-- Bug: borrar un profesor dejaba el email bloqueado para siempre (08/09/2026)
-- ============================================================

-- Reportado con Carol: se creó de prueba, se dio de baja, se borró — y
-- luego no se podía volver a crear un profesor con su email
-- (carol@curiosamente.es), "ya existe un usuario con ese email". Causa:
-- borrar_profesor() solo hacía `delete from public.profesores`, pero la
-- cuenta de acceso real (auth.users/auth.identities, donde vive el email)
-- se quedaba huérfana para siempre — crear_profesor() comprueba
-- `exists (select 1 from auth.users where email = ...)` antes de dejar
-- crear a alguien, así que ese email quedaba bloqueado de por vida.
--
-- Arreglado: borrar_profesor() ahora hace `delete from auth.users where
-- id = p_profesor` en vez de tocar directamente `public.profesores` —
-- profesores.id referencia auth.users(id) con ON DELETE CASCADE, así que
-- se limpia todo junto (profesores, y auth.identities por su propio
-- cascade) sin tener que borrar cada tabla a mano. Sin cambio de firma ni
-- de permisos (sigue solo-admin, sigue sin poder borrarse a uno mismo).
--
-- Se limpió también la cuenta huérfana real de Carol que ya existía
-- (auth.users, id 01b8e53c-...) para poder volver a darla de alta. A los
-- alumnos esto no les puede pasar: no tienen cuenta de acceso ni
-- restricción de email único (comprobado, alumnos.email no tiene
-- constraint UNIQUE), así que borrar_alumno() no necesita el mismo arreglo.
-- Probado en vivo: crear un profesor de prueba → dar de baja → borrar →
-- volver a crear con el mismo email, sin error.

-- ============================================================
-- Botón "Editar" en la pestaña Asignaturas (08/09/2026)
-- ============================================================

-- Pedido por el admin: hasta ahora, si el nombre o el color de una
-- asignatura quedaban mal puestos, la única forma de arreglarlo era
-- borrarla y crearla de nuevo — y ni eso, si algún profesor ya la tenía
-- marcada (el borrado está bloqueado por FK en ese caso). modalEditarAsig
-- natura(asig) — modal sencillo, nombre + el mismo swatch de color de
-- siempre — hace un update directo sobre `asignaturas` (nombre, color).
-- Sin cambio de esquema ni de RLS (asignaturas_admin ya lo permitía). Los
-- chips en cualquier otro sitio de la app (matrículas, lista de
-- profesores…) recogen el cambio solos en el próximo repintado, sin nada
-- más que tocar. Probado en vivo con una asignatura de prueba: cambia
-- nombre y color, y se refleja correctamente en la lista.

-- ============================================================
-- El PDF del recibo va a nombre del alumno, no del padre/tutor (08/09/2026)
-- ============================================================

-- Pedido por el admin: el "Recibí de:" del PDF (y del justificante de
-- pago, que usa el mismo generador con pagado=true) tiene que ir SIEMPRE a
-- nombre del alumno, aunque sea menor de edad y tenga tutor puesto — el
-- padre/tutor solo es a quien se avisa por WhatsApp, no a quien se le hace
-- el recibo. Antes se mezclaban las dos cosas: destinatarioDeRecibo()
-- (pensada para el mensaje) se usaba también para rellenar el PDF en la
-- mayoría de sitios, así que el recibo de un menor salía a nombre de su
-- madre/padre/tutor.
--
-- Separado en dos funciones con responsabilidades distintas — el mensaje
-- de WhatsApp NO cambia (destinatarioDeRecibo, tal cual estaba):
--  - nombreAlumnoParaPdf(alumno) / nombreParaReciboPdf(recibo): el propio
--    alumno.nombre siempre — con una única excepción intencionada, se
--    respeta "Facturar a" (facturacion_nombre) si el admin lo puso a mano
--    en la ficha (ej. una empresa pagando), porque es una elección suya
--    explícita para ese caso, distinta del arrastre automático al tutor
--    que aquí se ha quitado.
--  - nombresEnLista(nombres): para el recibo conjunto de hermanos, une los
--    nombres de TODOS los hijos incluidos ("Ana, Carlos y Pedro") en vez
--    de poner al padre/tutor de la familia. El desglose por hermano (con
--    el importe de cada uno) ya estaba perfecto y no se ha tocado, es
--    solo el "Recibí de:" el que cambia.
--
-- Sitios corregidos (los 5 que llaman a generarReciboPdf): crearRecibo()
-- (alta manual, incluida la del formulario "Recibí de" editable, que
-- ahora arranca en el alumno en vez de en el tutor), crearRecibos() (ya no
-- sustituye por el nombre de la madre/el padre en el recibo de padres
-- separados), modalReciboBulk() (recibos en lote), regenerarPdf() (al
-- reabrir un PDF perdido), descargarPdfsMes() (descarga en carpeta del
-- mes), enviarPorWhatsAppApi() y enviarPorWhatsAppApiConjunto() (individual
-- y hermanos, por la API oficial — en las dos, el PDF usa el nombre nuevo
-- pero el "nombre" que lleva la plantilla del mensaje sigue usando
-- destinatarioDeRecibo() sin tocar).
--
-- Probado en vivo con datos sintéticos (sin tocar ningún alumno real): menor
-- con tutor (PDF→alumno, mensaje→tutor), "Facturar a" puesto a mano (PDF y
-- mensaje→esa empresa, sin cambios ahí), mayor de edad sin tutor (los dos→
-- el propio alumno), padres separados con recibo del padre (PDF→alumno,
-- mensaje→padre), y 3 hermanos combinados (PDF→"Ana, Carlos y Pedro",
-- mensaje→tutor de la familia) — los 5 casos salieron correctos.

-- ============================================================
-- Registro silencioso de versión por profesor (08/09/2026)
-- ============================================================

-- Pedido explícitamente como algo discreto, para llevar el control de
-- quién tiene la app instalada y si ya le llegó una versión recién
-- publicada, sin que se note nada en la interfaz para nadie (ni siquiera
-- para el resto de admins). Tabla nueva `profesor_app_estado`
-- (profesor_id, version, plataforma, ultima_conexion) — cada instalación
-- escribe SOLO su propia fila (RLS: profesor_id = auth.uid(), en insert y
-- en update), y solo puede LEER la tabla entera quien tenga
-- es_desarrollador=true (RLS: is_desarrollador(), no is_admin() — así
-- Judith/Dani, admins normales, tampoco la ven).
--
-- main.js: nuevo IPC 'app:version' → { version: app.getVersion(),
-- plataforma: process.platform } (preload.js: window.api.getAppVersion()).
-- app.js: registrarEstadoApp(), llamada sin esperar (fire-and-forget,
-- nunca avisa ni interrumpe si falla) desde cargarTodo() justo tras
-- confirmar que la sesión es válida — así se actualiza en cada inicio de
-- sesión y en cada refresco de datos, sin ningún botón ni pantalla nueva.
-- Probado en vivo: tras loguear, aparece la fila con versión y plataforma
-- correctas, sin ningún aviso ni rastro visible en la app.
--
-- REVERTIDO el mismo día: el propio Adrián señaló el hueco real — solo
-- reportaba tras iniciar sesión, así que si alguien tenía la app abierta
-- sin loguear (o sin volver a entrar) no se sabía nada de verdad "en
-- tiempo real". La única forma de cerrar ese hueco es una Edge Function
-- sin verificación de sesión (como enviar-whatsapp) que acepte el aviso
-- aunque no haya login — pero eso abre la puerta, en teoría, a que
-- cualquiera con la app instalada pueda mandar un aviso falso (sin login
-- real no hay manera de comprobar quién lo manda de verdad). Puesto a
-- elegir, se prefirió no tener la función a medias/sin uso: se quitó todo
-- (tabla `profesor_app_estado` con sus políticas — drop table cascade se
-- llevó las policies solas —, el IPC 'app:version' de main.js/preload.js,
-- y registrarEstadoApp() de app.js). Si en el futuro se quiere retomar,
-- la Edge Function sin verificar sesión es el camino a seguir.

-- ============================================================
-- Colegio del alumno + orden alfabético por apellido (08/09/2026)
-- ============================================================

-- alumnos.colegio text, nullable — campo nuevo en la ficha, puramente
-- informativo (a qué colegio va), sin ninguna lógica enganchada (no entra
-- en recibos, filtros ni nada más). app.js: input junto a "Apellidos" en
-- modalAlumno(), guardado tal cual en guardarFicha().
--
-- Aparte, cargarAlumnos() pasa de `.order('nombre')` (que en la práctica
-- ordenaba por NOMBRE de pila, porque `nombre` guarda "Nombre Apellidos"
-- junto) a `.order('apellidos').order('nombre')` — pedido explícitamente
-- para tener a los hermanos (mismo apellido) juntos y a la vista en el
-- listado. Los dos sitios que reordenaban en memoria por nombre de pila
-- (el detalle de una clase, y "Recibos por alumno") se alinean igual con
-- el mismo criterio, vía compararAlumnosPorApellido() — para que el orden
-- sea consistente en toda la app, no solo en la pestaña Alumnos.
--
-- Probado en vivo con datos de prueba (dos "Alonso" + un "Zamora", creados
-- y borrados después): el listado real de alumnos ya sale ordenado por
-- apellido, con los dos Alonso juntos y en orden entre ellos; el campo
-- Colegio se guarda y se recupera bien al reabrir la ficha.

-- ============================================================
-- Bug: dos ediciones de asignaturas a la vez se pisaban (09/09/2026)
-- ============================================================

-- Reportado en vivo: Dani (recién hecho admin) intentó ponerse asignaturas
-- de matemáticas y, al guardar, no se quedaron — seguía con 0. Causa:
-- modalEditarProfesor()/bloqueAsignaturas() carga las casillas marcadas
-- UNA VEZ al abrir el modal, y "Guardar" siempre borra TODAS las filas de
-- profesor_asignaturas de ese profesor y vuelve a escribir lo que hay en
-- pantalla en ese momento — así que si dos ediciones se solapan en el
-- tiempo (dos admins, o el mismo profesor en dos ventanas), la que guarda
-- en segundo lugar pisa sin avisar lo que la primera acababa de guardar de
-- verdad, con la foto vieja de cuando abrió su propio modal. Sin ningún
-- error visible — las dos veces "funciona" (ninguna llamada falla), solo
-- que el resultado final es el de quien guardó el último.
--
-- Arreglado con control de concurrencia optimista: antes de borrar/
-- reescribir, p-guardar vuelve a pedir a Supabase qué hay AHORA MISMO para
-- ese profesor y lo compara con `marcadas` (la foto que se capturó al
-- abrir el modal). Si no coincide exactamente, no se guarda nada — se
-- avisa con un mensaje claro a cerrar y volver a abrir el modal para
-- editar sobre los datos actuales. Antes ninguno de los dos guardados
-- fallaba nunca; ahora el que tiene la foto vieja se bloquea explícitamente
-- en vez de pisar al otro en silencio.
--
-- Probado en vivo simulando el caso exacto: modal de un profesor abierto
-- con una asignatura marcada, otro admin le cambia la asignatura por SQL
-- mientras sigue abierto, y al pulsar Guardar (sin haber tocado nada) sale
-- el aviso y NO se pisa el cambio del otro admin — se comprobó en la base
-- de datos que el dato ajeno sobrevive intacto. Un guardado normal
-- (reabriendo el modal fresco) se probó aparte y sigue funcionando igual
-- que siempre. Datos de prueba limpiados después.
--
-- Aparte, se le devolvieron a Dani las 8 asignaturas de matemáticas que
-- ahora mismo también tiene Carol (compartidas entre los dos — la app ya
-- permite que una asignatura la den varios profesores a la vez), para que
-- a ambos les vuelvan a aparecer sus 13 alumnos comunes.
--
-- Se quitaron después todas las de Carol a petición del admin (eran de
-- Dani) — Carol se quedó sin ninguna asignatura ni alumno.

-- ============================================================
-- Bug: al reabrir una ficha, el filtro de "Profesor" salía mal (09/09/2026)
-- ============================================================

-- Reportado en vivo: al dar de alta a un alumno con Carol + una asignatura
-- de matemáticas, y luego volver a la ficha a editarla, no salía Carol —
-- salía "Todas las asignaturas" (o, en otros casos, hasta otro profesor
-- distinto). Causa: el filtro de "Profesor" al lado de cada matrícula
-- (añadido el 08/09/2026) nunca se guardaba en la base de datos a
-- propósito — `matriculas` no tenía profesor_id — así que cada vez que se
-- reabría la ficha, la app tenía que ADIVINAR quién se había elegido
-- mirando quién da esa asignatura AHORA MISMO (profesorParaAsignatura()).
-- Mientras cada asignatura la diera un único profesor, acertaba siempre —
-- pero desde que Dani y Carol comparten esas 8 asignaturas de
-- matemáticas, la adivinanza ya no puede distinguir entre los dos y sale
-- ambigua ("Todas"), o incluso puede acertar con un profesor equivocado si
-- la asignatura cambió de manos entre medias.
--
-- Arreglado guardando de verdad la elección en vez de adivinarla:
-- matriculas.profesor_id uuid, nullable, referencia a profesores(id) — sin
-- ambigüedad de embeds en PostgREST porque ninguna consulta actual hace
-- `matriculas(*, profesores(...))` (solo se comprobó explícitamente antes
-- de añadir la columna, ver el mismo problema ya documentado con
-- cambios_horario/reactivaciones_alumno/bajas_asignatura el 07/09/2026).
-- app.js: guardarFicha() guarda profesor_id: m._profSel al guardar cada
-- matrícula; pintarMatriculas() usa m.profesor_id (si lo hay) en vez de
-- profesorParaAsignatura() al reabrir — la adivinanza por si acaso solo
-- se usa ya para matrículas antiguas, de antes de este cambio, que tienen
-- profesor_id todavía a null.
--
-- Probado en vivo con un alumno de prueba: Carol + "Mate + FQ 1BAT"
-- (asignatura que también tiene Dani) → se guarda profesor_id de Carol en
-- la base de datos, y al reabrir la ficha sale "Carol" preseleccionada en
-- vez de "Todas las asignaturas". Alumno de prueba borrado después.

-- ============================================================
-- Revisión completa de "compartir asignaturas": recibos (09/09/2026)
-- ============================================================

-- Pedido por el admin tras el lío de Dani/Carol: revisar a fondo qué más
-- podía fallar ahora que una asignatura puede tener más de un profesor a
-- la vez. Se encontraron y arreglaron dos cosas más, las dos en la
-- generación de recibos (lo más delicado, porque mueve dinero real):
--
-- 1) "Recibos del mes (en lote)" (modalReciboBulk) no comprobaba si un
--    alumno ya tenía recibo de ese mes antes de crear uno nuevo — a
--    diferencia de "altas fuera de fecha", que sí lo hacía desde antes.
--    Con dos profesores compartiendo asignatura y por tanto compartiendo
--    alumnos (ej. Dani y Carol con sus 13 comunes), si los dos generaban
--    "en lote" el mismo mes, se duplicaba el recibo del alumno — cobro
--    doble real. Mismo problema, más pequeño, en el "Generar recibo PDF"
--    manual de la ficha (modalRecibo), aunque ahí hace falta que dos
--    personas decidan generarlo a mano casi a la vez.
--
--    Arreglados los dos con el mismo criterio que ya usaba "altas fuera de
--    fecha": antes de crear, se comprueba si ya hay un recibo con alguno
--    de los meses marcados para ese alumno — si lo hay, no se crea nada
--    (en el lote se cuenta como "repetido" y se sigue con el resto; en el
--    manual se avisa y no se genera). Probado en vivo con un alumno de
--    prueba: con un recibo ya existente del mes actual, "Generar recibo"
--    se bloquea con el aviso y no duplica nada en la base de datos; para
--    un mes distinto (sin recibo previo) genera con normalidad. Datos de
--    prueba borrados después.
--
-- 2) Generar recibos (individual y en lote) pasa a ser SOLO para
--    administradores — pedido explícitamente. Antes cualquier profesor
--    podía generar los suyos. Cierra además, de raíz, el hueco de que un
--    profesor con 0 asignaturas asignadas (que por diseño "ve todas", para
--    no dejarlo con la pantalla vacía al entrar por primera vez — le pasó
--    a Carol un rato) pudiera generar recibos en lote de TODA la academia
--    por error, no solo de sus alumnos: ahora ni siquiera puede llegar a
--    esa pantalla.
--
--    app.js: los botones "Recibo" (fila de alumno) y "Recibos del mes"
--    (cabecera de Alumnos) solo se pintan si esAdmin; modalRecibo() y
--    modalReciboBulk() llevan además su propia comprobación
--    (`if (!S.profesor?.es_admin) return avisar(...)`) como segunda
--    barrera, por si se llegara a ellas desde otro sitio en el futuro. Los
--    demás puntos de generación ya eran solo-admin de antes (el aviso de
--    "altas fuera de fecha" en Inicio, y "Generar recibo" dentro de
--    Recibos > Ver por alumno, ambos gateados por esAdmin desde que se
--    crearon). VER (historial en la ficha, pestaña Recibos con Pendientes/
--    Cobrados/Exportar CSV) sigue igual para todos, sin cambios — solo se
--    quitó la capacidad de generar. Probado en vivo suplantando a un
--    profesor no-admin real: los botones desaparecen, y llamar a las dos
--    funciones directamente también se bloquea con el aviso; restaurando
--    la identidad de admin, los botones vuelven a aparecer con normalidad.

-- ============================================================
-- Cobro rápido + profesor real del alumno en el recibo (14/09/2026)
-- ============================================================
-- Feedback de la jefa, dos cambios pedidos juntos.

-- 1) "Profesor" del recibo estaba mal desde que generar recibos pasó a ser
--    solo-admin (arriba): recibos.profesor_id significa "quién lo EMITE", no
--    "de qué profesor es el alumno" — y como ahora solo emiten Adrián/Dani/
--    Judith, el recibo de un alumno de Carol podía aparecer con "Dani" o
--    "Judith" según quién lo hubiera generado ese día. Confirmado con los 3
--    recibos reales que había en producción: los 3 tenían el profesor mal
--    antes de este cambio.
--
--    No se toca profesor_id/profesor_nombre (los usa ya
--    resueltoParaTodosLosAdmins() en app.js para "altas fuera de fecha" —
--    cambiar su significado lo habría roto). En su lugar, columnas nuevas:
alter table public.recibos
  add column profesor_titular_ids uuid[],
  add column profesor_titular_nombre text,
  add column cobro_rapido boolean not null default false;
--
--    profesores_titulares_alumno(alumno_id): función SQL que calcula el/los
--    profesor(es) real(es) de un alumno a partir de matriculas.profesor_id
--    (ya fijo, no adivinado — ver el cambio de "compartir asignaturas" más
--    arriba), con el mismo fallback que la ficha para matrículas antiguas
--    sin ese dato ("si la asignatura la da un único profesor, es ese").
--    Puede devolver 2 nombres si la asignatura está compartida (ej. "Carol y
--    Dani"). Usada por el backfill de abajo y por generar_recibos_mensuales().
--    app.js tiene su propia copia en JS (profesoresTitularesDeAlumno()),
--    usada por crearRecibo() — misma lógica, sin llamada de red.
--
--    Backfill: los 3 recibos reales existentes se recalcularon con el
--    profesor ACTUAL de cada alumno (no hay forma de saber quién lo daba en
--    el momento exacto del recibo si ha cambiado desde entonces — decisión
--    explícita de la jefa: "corrige los históricos... pero ten cuidado").
--
--    app.js: columna "Profesor" de la lista de Recibos y el CSV pasan a
--    mostrar profesor_titular_nombre (con el profesor_nombre del emisor
--    como último recurso si algún recibo no tiene titular calculado). El
--    filtro "Profesor" de Recibos pasa de comparar profesor_id a comprobar
--    profesor_titular_ids.includes(...) — antes ese filtro no servía de
--    nada para un profesor real, porque nunca coincidía con el emisor.
--
--    Probado en vivo con 2 alumnos de prueba matriculados con Carol como
--    profesora y generados por Adrián (admin): "Profesor" salió "Carol" en
--    la lista, en el filtro y en el CSV. Backfill de los 3 recibos reales
--    verificado uno a uno contra sus matrículas actuales. Datos de prueba
--    borrados después (alumnos, matrículas, recibos y su movimiento de
--    Ingresos automático).

-- 2) "Cobro rápido": para cuando pagan en persona al apuntarse y la jefa
--    hace el recibo y el cobro a la vez, sin mandar nada por WhatsApp.
--    Botón nuevo (⚡, morado, aparte del "✓ Cobrado" normal para no
--    liarlos) SOLO en la pestaña "Pendientes de envío" — en cuanto se
--    envía el recibo ya no sale, como se pidió. Solo lo ven los
--    administradores (Adrián/Dani/Judith): esa pestaña entera ya era
--    solo-admin desde el cambio 2 de arriba, y el botón lleva además su
--    propio esAdmin por si acaso.
--
--    Al pulsarlo: Efectivo o Tarjeta (Tarjeta se contabiliza como Banco en
--    Ingresos y gastos, tal cual se pidió) → recibo directo a Cobrado
--    (estado='pagado', cobro_rapido=true), sin pasar por "enviado" ni dejar
--    ningún justificante pendiente. Mismo trigger de siempre
--    (sincronizar_finanzas_recibo(), sin tocar) genera el ingreso
--    automático en la cuenta elegida. Si hay un hermano con recibo del
--    mismo mes sin cobrar, se cobra a la vez (mismo criterio ya usado por
--    el botón normal "✓ Cobrado" — confirmado explícitamente).
--
--    En la pestaña Cobrados, estadoRecibo() le pone el chip "COBRO RÁPIDO"
--    en vez de "Cobrado y enviado/por enviar", y queda fuera de la cuenta y
--    la lista de "Justificantes por enviar" (pagadosPorEnviar excluye
--    cobro_rapido) — no tiene sentido pedir enviar algo que ya se resolvió
--    en persona.
--
--    cobro_rapido se resetea a false tanto al cobrar normal ("✓ Cobrado")
--    como al deshacer un cobro ("↩ Pendiente"): si no, un cobro rápido
--    deshecho por error y vuelto a cobrar de forma normal se habría quedado
--    con la etiqueta "COBRO RÁPIDO" para siempre. Probado en vivo el caso
--    completo: cobro rápido con 2 hermanos → "↩ Pendiente" (los deshace a
--    los dos) → cobro normal con "✓ Cobrado" → chip correcto ("Cobrado y
--    por enviar"), sin rastro de COBRO RÁPIDO.
--
--    generar_recibos_mensuales() (el cron del día 1) también rellena
--    profesor_titular_ids/nombre desde ahora — antes ni lo intentaba, el
--    admin elegido para profesor_id ahí es literalmente "el primero que
--    haya" (arbitrario).

-- ============================================================
-- Chips del estado del recibo se pisaban en ventana estrecha (15/09/2026)
-- ============================================================
-- Solo app.js/styles.css, sin cambios en Supabase. Reportado con captura:
-- en la columna "Estado" de Recibos, cuando había más de un chip (ej.
-- "Pendiente de envío" + "65€ de 110€ cobrados" de un pago incompleto), al
-- estrechar la ventana se pisaban entre sí en vez de bajar en una línea
-- nueva limpia — venían sueltos dentro de la celda, sin ningún contenedor
-- que controlara el ajuste de línea.
--
-- filasRecibos(): los chips del estado se envuelven ahora en
-- <div class="estado-chips">. CSS nuevo: .estado-chips { display: flex;
-- flex-wrap: wrap; align-items: center; gap: 4px; } — con esto, cuando no
-- caben en una línea, el siguiente chip baja limpio con 4px de margen, no
-- se solapa nunca. Probado en vivo emulando una ventana de 700px con un
-- recibo de prueba con el mismo caso (pendiente + pago incompleto):
-- medidas de posición confirmaron 0 solape (segundo chip empieza 4px
-- después de que termina el primero). Dato de prueba borrado después.

-- ============================================================
-- Tanda de feedback: matrícula en ficha, cobro rápido, recibos (22/09/2026)
-- ============================================================

-- 1) Precio "de 5 en 5": las flechas ↑↓ de los campos de precio (tarifa por
--    asignatura en la ficha, precio nuevo del modal "Modificación horas
--    alumnos", y "Cambiar precio" en bloque por asignatura) iban de 0,01 en
--    0,01 — molesto para precios que siempre son enteros. Los tres pasan a
--    step="5" (se puede seguir escribiendo cualquier importe a mano, esto
--    solo cambia el paso de las flechitas). "Descuento especial" no se
--    toca, no es un precio.

-- 2) Matrícula en la ficha del alumno (antes solo existía al vuelo, al
--    generar un recibo):
alter table public.alumnos add column matricula_importe numeric;
--    Campo nuevo "Matrícula (€)" en la ficha, junto a "Descuento especial"
--    (solo admin, mismo patrón — guardarFicha() lo guarda/borra igual que
--    descuento_extra). Se cobra 1 sola vez: al abrir "Recibo" de un alumno,
--    si la ficha tiene un importe puesto Y todavía no hay NINGÚN recibo
--    suyo con incluye_matricula=true, la casilla "Añadir matrícula" sale ya
--    marcada con ese importe puesto (antes había que acordarse de marcarla
--    y escribir el número cada vez). Si ya se cobró alguna vez, no se
--    vuelve a proponer sola (aviso "(ya se le cobró antes)"), pero se puede
--    seguir marcando a mano si hiciera falta de verdad — no hay bloqueo
--    duro, decisión deliberada: no se pidió impedirlo, solo dejar de
--    sugerirlo dos veces.
--
--    Insignia "M" (círculo turquesa #17a2a2, junto al nombre en la lista de
--    Alumnos) cuando la ficha tiene matricula_importe puesto — para ver de
--    un vistazo quién la tiene rellena, sin tener que abrir cada ficha.
--
--    Probado en vivo con un alumno de prueba: ficha con matrícula a 60€ →
--    insignia "M" visible en la lista → 1er recibo sale con la casilla
--    marcada y 60€ prefijados (140€ = 80€ mensualidad + 60€ matrícula) →
--    2º recibo del mismo alumno ya NO la marca sola ("ya se le cobró
--    antes"). Dato de prueba borrado después.

-- 3) Cobro rápido: el botón "💳 Tarjeta" pasa a "🏦 Banco" (mismo texto que
--    ya usa el cobro normal) — el comportamiento no cambia, ya iba a la
--    cuenta Banco desde el principio; solo confundía el nombre.

-- 4) CORREGIDO el mismo día: el cambio de arriba (chip de cuenta oculto en
--    "Justificantes por enviar") no era lo que se pidió — se revirtió del
--    todo (quitado el parámetro `ocultarCuenta` de filasRecibos(), el chip
--    vuelve a salir igual que siempre en esa pestaña). Lo que sí se pidió:
--    hay dos formas de cobrar (cobro rápido, que se salta enviar y esperar;
--    y el cobro normal en verde, que sigue los pasos: enviar → pendiente de
--    cobro → cobrado) y en "Pendientes de envío" (antes de mandar nada)
--    salían las DOS a la vez — el botón normal "✓ Cobrado" ahí permitía
--    saltarse el envío igual que cobro rápido, pero sin quedar identificado
--    como tal. Se quita el botón normal "✓ Cobrado" de esa pestaña del
--    todo: en "Pendientes de envío" solo se puede cobrar con "⚡ Cobro
--    rápido"; el botón normal sigue existiendo igual que siempre, pero solo
--    en "Pendientes de cobrar" (una vez ya enviado). Probado en vivo: fila
--    en "Pendientes de envío" con un único botón de cobro ("⚡ Cobro
--    rápido"), sin "✓ Cobrado".

-- 5) Editar recibo (modalEditarRecibo) exigía "concepto" incluso cuando lo
--    único que hay es la matrícula (donde "Matrícula" ya lo dice todo). Se
--    relaja: si el concepto se deja vacío Y la casilla de matrícula está
--    marcada, se rellena solo con "+ Matrícula" (mismo formato que ya usa
--    modalRecibo() para un recibo de solo matrícula) en vez de bloquear con
--    "Concepto e importe son obligatorios". Si no hay matrícula marcada,
--    sigue exigiéndose como antes (horas extra, ajustes...).
--    De paso, se corrigió un bug real encontrado al revisar esto: al
--    reabrir para editar un recibo que YA era solo matrícula (concepto "+
--    Matrícula", sin espacio delante), la regex que le quita el sufijo
--    antes de reconstruirlo solo buscaba " + Matrícula" CON espacio
--    delante — no la reconocía, y al guardar de nuevo quedaba duplicado
--    ("+ Matrícula + Matrícula"). Ahora se prueban las dos formas.
--    Probado en vivo: concepto vacío + matrícula marcada → guarda como
--    "Matrícula" (antes bloqueaba) → reabrir y tocar "Extra" → concepto
--    "+ Matrícula" sin duplicar.

-- 6) "Recibos del mes (en lote)": la protección contra duplicados por mes
--    ya existía (de la revisión de "compartir asignaturas"), pero solo
--    avisaba con un número ("3 ya tenían recibo de ese mes"). Ahora, si se
--    salta a alguien, se abre un resumen aparte con el nombre de cada
--    alumno saltado (modalResultadoBulk()), para poder verificar de un
--    vistazo que no falta ni sobra nadie en vez de fiarse solo del número
--    — sin cambiar la protección en sí, que sigue intacta. Probado en vivo
--    filtrando la lista a un solo alumno de prueba con recibo ya generado
--    ese mes: "Generados 0... 1 alumno ya tenía recibo" con su nombre en
--    la lista.

-- 7) Repintado en tiempo real fuera de un modal (recargarTrasCambioRemoto)
--    pasa a ir envuelto en conFocoPreservado() — si llega un cambio remoto
--    mientras se está escribiendo en un buscador/filtro de una lista (sin
--    ningún modal abierto), ya no se pierde el foco ni la posición del
--    cursor.

-- 8) "A veces en Windows la app deja de responder al teclado en mitad de
--    una ficha (sin cambiar de pantalla), nunca en Mac" (main.js, no
--    Supabase). Descartada la hipótesis de que fuera el aviso de
--    actualización tapando la ficha (confirmado con la jefa: la pantalla
--    sigue siendo la misma, solo deja de escribir). Hipótesis nueva,
--    bastante más probable: `autoHideMenuBar: true` no quita el menú de la
--    ventana, solo lo esconde — sigue ahí "detrás" y Alt lo puede seguir
--    abriendo. En teclado español, AltGr (el Alt derecho) se usa todo el
--    rato para escribir @ y otros símbolos — justo lo típico al escribir un
--    email o un importe en una ficha. Si Windows interpreta ese AltGr como
--    un Alt suelto en el momento menos pensado, el foco del teclado se lo
--    puede quedar el menú oculto en vez de la ficha, sin que se note nada
--    raro en pantalla. Encaja con las tres pistas: solo Windows (en Mac el
--    menú es de toda la aplicación, no de la ventana, y no tiene este
--    comportamiento), "a veces" (solo cuando toca escribir algo con AltGr),
--    y "la misma pantalla pero no responde" (nada se repinta, solo deja de
--    llegar el teclado).
--
--    Arreglo: `win.setMenu(null)` justo después de crear la ventana, en vez
--    de autoHideMenuBar — quita el menú del todo, no solo lo esconde, así
--    no hay nada que Alt/AltGr puedan llegar a abrir. Sin riesgo en Mac
--    (setMenu no hace nada ahí, según la documentación de Electron — el
--    menú de Mac es aparte, de toda la app, y esta app nunca lo toca, así
--    que los atajos de siempre — copiar/pegar, etc. — no cambian). Probado
--    en vivo que la app arranca con normalidad tras el cambio.
--
--    Pendiente de confirmar del todo: es la hipótesis más sólida encontrada
--    a partir de las pistas (Windows/Spanish keyboard/no cambia de
--    pantalla), pero no hay forma de reproducirlo a voluntad para
--    verificarlo al 100% antes de publicar — si volviera a pasar después de
--    esta actualización, es la primera pista a descartar/confirmar.

-- 9) Confirmado el punto 1 (precio de 5 en 5): ya solo afecta a precios
--    (tarifa por asignatura, matrícula, "Modificación horas alumnos" y
--    "Cambiar precio" en bloque) — las horas semanales (ficha y
--    "Modificación horas alumnos") siguen en step="0.5", sin tocar.

-- 10) Ficha del alumno más grande: tenía mucho contenido (datos, asignaturas,
--     historial de recibos, notas) para el ancho de modal genérico
--     (min(680px, 92vw)) — se veía con scroll casi siempre. Clase nueva
--     `.modal.ancho` (min(920px, 95vw), max-height 94vh), añadida solo al
--     modal de la ficha del alumno (modalAlumno) con
--     `document.querySelector('.modal').classList.add('ancho')` justo
--     después de abrirModal() — el resto de modales de la app (elegir
--     cuenta, confirmar cobro, etc.) no se tocan, siguen con su tamaño
--     pequeño de siempre.

-- 11) La matrícula puesta desde un recibo (al generarlo marcando "Añadir
--     matrícula", o al editar un recibo ya existente) ahora también rellena
--     el campo de la ficha del alumno si estaba vacío — así la insignia "M"
--     se ve aunque la matrícula se haya cobrado desde el recibo y no se
--     haya escrito antes a mano en la ficha. crearRecibo() y el guardado de
--     modalEditarRecibo() hacen el mismo `update alumnos set
--     matricula_importe = ...` cuando `importeMatricula > 0` y la ficha
--     todavía no tenía nada puesto (si ya tenía un importe, no se toca — se
--     respeta lo que ya hubiera). Los sitios que llaman a esto ahora
--     también recargan cargarAlumnos() (antes solo cargarRecibos()), y el
--     "Cerrar" del aviso de "Recibo generado ✓" pasa de refrescar solo si
--     estabas en Recibos a refrescar SIEMPRE la vista en la que estés
--     (renderVistaActual(), no solo renderRecibos()) — si no, la insignia
--     "M" no se veía hasta cambiar de pestaña y volver, aunque el dato ya
--     estuviera bien guardado. Probado en vivo dos veces (generar recibo
--     nuevo marcando matrícula a mano, y editando un recibo para añadirla):
--     las dos veces, la ficha se rellena sola y la insignia "M" aparece en
--     la lista al momento, sin recargar nada.

-- ============================================================
-- Bloqueo de teclado y ratón en Windows: causa real encontrada (22/09/2026)
-- ============================================================
-- Solo app.js, sin cambios en Supabase. La jefa reportó el bloqueo otra vez
-- después de publicar el punto 8 de arriba (el del menú oculto) — esa
-- hipótesis no era la causa, o no la única. Repro exacto que dio esta vez:
-- borrar un recibo, volver a generarlo, ir a "Pago incompleto" → ni ahí ni
-- en ningún otro sitio dejaba escribir NI hacer clic con el ratón.
--
-- Causa encontrada (y reproducida aparte, sin relación con lo que reportó
-- la jefa): el `confirm()` nativo del navegador, usado en 16 sitios de toda
-- la app para "¿Estás segura?" antes de borrar/dar de baja/etc. — entre
-- ellos, justo "Eliminar recibo" (el primer paso de su repro). Al probar
-- en esta sesión el botón "↩ Pendiente" (que también usa confirm()), la
-- ventana se quedó sin responder al instante, incluso a la conexión de
-- depuración — hubo que matar el proceso entero para recuperarla. Electron
-- en Windows tiene problemas conocidos con los cuadros nativos
-- (confirm/alert) dejando la ventana sin foco de verdad después de
-- cerrarse, a veces sin ningún aviso visual de que ha pasado algo raro.
--
-- confirmarAccion(mensaje) (nueva, en app.js): confirmación propia de la
-- app, con la misma pinta que el resto (nada de cuadro nativo de Windows).
-- Se pinta como una capa flotante APARTE, por encima de todo — no toca
-- modal-raiz ni el modal que hubiera abierto detrás (si lo hay), así que
-- cancelar nunca pierde lo que se estuviera editando ahí. Se sustituyeron
-- los 16 confirm() de toda la app (borrar alumno/profesor/asignatura/
-- clase/nota/movimiento, dar de baja alumno/asignatura/profesor,
-- reactivar profesor, hacer/quitar admin, despagar un recibo, borrar
-- recibo, cambiar precio en bloque, quitar una cuenta de una categoría de
-- Ingresos y gastos, y la reestructuración de fin de curso) por
-- `if (!(await confirmarAccion(mensaje))) return;` — mismo patrón en los
-- 16 sitios.
--
-- Probado en vivo: "Eliminar recibo" desde la lista (sin modal detrás) →
-- cuadro propio, confirmar borra bien. "Sistema de bajas" desde dentro de
-- la ficha del alumno (con la ficha ya abierta y texto sin guardar en
-- Notas) → cancelar deja la ficha exactamente igual que estaba (texto sin
-- guardar intacto, botón "Guardar" seguía funcionando) → repetido
-- confirmando esta vez, el alumno queda de baja de verdad y la ficha se
-- cierra sola, como siempre. Dato de prueba borrado después.
--
-- De paso, "Pago incompleto" gana también las flechas de 5 en 5 (era el
-- único campo de precio que se había quedado en step="0.01").

-- ============================================================
-- Aviso ampliado: recibos del mes sin generar, no solo altas tardías (22/09/2026)
-- ============================================================
-- Solo app.js, sin cambios en Supabase. Pedido: que los admins sepan cada
-- mes cuántos alumnos tienen ya su recibo generado, para no dejarse a nadie
-- sin facturar.
--
-- En vez de montar un aviso nuevo aparte (que se solaparía con el que ya
-- había y liaría con dos tarjetas para el mismo alumno), se amplía el que
-- ya existía ("Altas fuera de fecha" — alumnos dados de alta después del
-- día 1, que se quedaban fuera del envío automático) para que cubra a
-- CUALQUIER alumno activo con tarifa mensual que no tenga recibo de este
-- mes, sea cual sea el motivo — alta tardía, un fallo puntual del
-- automático, o septiembre entero (donde la generación es manual). Se
-- reutiliza tal cual toda la infraestructura ya construida: seguimiento de
-- quién lo ha resuelto por admin (avisos_descartados, tipo
-- 'alta_fuera_fecha' sin cambiar — sigue siendo el mismo concepto, solo que
-- más amplio), refresco en vivo del modal abierto, y el comportamiento de
-- "modo desarrollador" (ve todo hasta que los admins de verdad lo
-- descarten). Nada de esto se ha tocado.
--
-- candidataAltaFueraDeFecha(a): antes exigía alta_fecha > día 1 del mes en
-- curso; ahora solo mira que esté activo, con una asignatura de tarifa
-- mensual puesta, y sin "empieza el próximo mes" — igual que
-- generar_recibos_mensuales() en el servidor a la hora de decidir a quién
-- generarle uno. El corte de meses sin aviso pasa de julio+agosto+
-- septiembre a solo julio+agosto: septiembre ya factura con normalidad
-- (aunque a mano), así que sí debe avisar.
--
-- Texto actualizado en la tarjeta de Inicio ("recibos de este mes sin
-- generar", antes "para generar a mano") y en el modal, y se quita el
-- "· alta [fecha]" de cada fila (ya no es necesariamente el motivo).
--
-- Probado en vivo contra los datos reales: 14 alumnos sin recibo de
-- septiembre + 7 con recibo generado por otro admin sin marcar aún = 21 en
-- la tarjeta, coincide exactamente con lo esperado (confirmado por SQL
-- aparte). Modal, filas pendientes y filas "Hecho por X" comprobadas una a
-- una — nada de datos de prueba, todo lectura sobre producción.

-- ============================================================
-- Pago incompleto: aviso por WhatsApp + solo el pendiente en pantalla (23/09/2026)
-- ============================================================
-- Solo app.js y src/lib/pdf.js, sin cambios en Supabase. Pedido: al anotar
-- un pago parcial, poder avisar por WhatsApp de cuánto se ha recibido y
-- cuánto queda del mes; y que la app muestre solo lo pendiente, no "X de Y".
--
-- De momento se manda con la MISMA plantilla y el MISMO mensaje que ya
-- existía para "pago confirmado" (WHATSAPP_TEMPLATE_PAGO) — la jefa está
-- creando a mano en Meta una plantilla nueva específica para esto (con el
-- importe pendiente como variable del propio texto, cosa que las plantillas
-- actuales no hacen — ahí el importe solo sale en el PDF adjunto), y hasta
-- que Meta la apruebe se sigue usando la de siempre. Lo único que cambia ya
-- mismo es el PDF adjunto.
--
-- src/lib/pdf.js — generarReciboPdf(): nuevo parámetro `pagoParcial`
-- ({ pagadoCifra, pendienteCifra }), incompatible con `pagado`. En vez del
-- sello verde "PAGADO" (que da a entender que el recibo está saldado del
-- todo) dibuja un sello naranja "PAGO PARCIAL" con el desglose de lo
-- cobrado ahora y lo que queda — mismo mecanismo de sello girado que ya
-- existía, reutilizado tal cual.
--
-- app.js — enviarPagoParcialWhatsApp(recibo, pagadoAhora, pendiente):
-- nueva, junto a enviarPorWhatsAppApi() (que no se toca). Genera el PDF con
-- el sello nuevo y llama al mismo edge function enviar-whatsapp con
-- tipo:'pago' (la plantilla de siempre) — en cuanto la plantilla nueva esté
-- aprobada, esta función pasará a mandar tipo:'parcial' con el pendiente
-- como tercer parámetro (hará falta entonces un cambio pequeño en el propio
-- edge function para leer WHATSAPP_TEMPLATE_PARCIAL y añadir ese tercer
-- parámetro al body de la plantilla). No toca fecha_envio_whatsapp_pago (es
-- del justificante de pago COMPLETO, y este recibo sigue pendiente de
-- verdad) ni agrupa hermanos (cada uno puede deber un resto distinto).
--
-- modalPagoIncompleto(): gana un botón "Guardar y avisar por WhatsApp"
-- (solo admin, deshabilitado si el alumno no tiene teléfono válido) al lado
-- del "Guardar" de siempre, que sigue funcionando igual sin enviar nada.
-- También muestra en vivo "Quedan X€ por pagar" mientras se escribe el
-- importe. El chip de la lista de Recibos pasa de "40€ de 90€ cobrados" a
-- "Quedan 50€" (con el detalle completo en el title, al pasar el ratón).
--
-- Propuesta de texto para la plantilla nueva (pendiente de que la jefa la
-- cree y la mande a aprobar en Meta):
--   Hola {{1}}, hemos recibido tu pago de {{2}}. Te quedan {{3}}€
--   pendientes de este mes — en el PDF adjunto tienes el detalle
--   actualizado. Para cualquier duda, llámanos al [número de atención].
--   ¡Gracias! — Academia Curiosamente
--   {{1}}=nombre del tutor, {{2}}=concepto/mes, {{3}}=importe pendiente.
--
-- Probado en vivo: PDF con el sello "PAGO PARCIAL" generado y revisado
-- visualmente (se ve bien, no se confunde con "PAGADO"); botón de WhatsApp
-- deshabilitado sin teléfono; "Guardar" normal y el chip "Quedan X€"
-- comprobados con un recibo de prueba. El envío real por WhatsApp NO se ha
-- probado de extremo a extremo — las credenciales de Meta están activas en
-- producción (comprobado en Ajustes: "🟢 Activo"), así que forzar un envío
-- de prueba habría gastado un mensaje real; la función reutiliza línea por
-- línea las mismas piezas que ya usa el envío en lote, que sí está en uso.
-- Dato de prueba borrado después.

-- ============================================================
-- Pago incompleto: arreglado el importe cuando va en varios plazos (23/09/2026)
-- ============================================================
-- Solo app.js. Caso real planteado antes de dar por bueno lo de arriba: un
-- recibo de 110€ (mes + matrícula) que se paga en 3 veces — 50€, otros 50€
-- y los 10€ que lo completan. Con el diseño de ayer esto tenía un fallo: el
-- campo de "Pago incompleto" guarda el TOTAL acumulado pagado (para que la
-- lista siga mostrando bien "Quedan X€" en todo momento), pero
-- enviarPagoParcialWhatsApp() estaba usando ese mismo número tal cual como
-- "lo que se acaba de pagar" — en el 2º plazo (50+50=100 acumulado), el
-- WhatsApp habría dicho "hemos recibido tu pago de 100€" en vez de los 50€
-- reales de esa entrega.
--
-- modalPagoIncompleto(): guarda `anteriorParcial` (el acumulado que ya
-- había ANTES de abrir el modal esta vez) y calcula `pagadoAhora =
-- nuevoTotal - anteriorParcial` antes de llamar a
-- enviarPagoParcialWhatsApp() — así cada aviso por WhatsApp lleva el
-- importe real de esa entrega, no el acumulado. El aviso en pantalla
-- ("Quedan X€ por pagar") ahora también enseña, mientras se escribe, en qué
-- se descompone ("De este pago: 50€ ahora (ya había 50€ de antes)..."),
-- para verlo antes de enviar. Si se guarda un número que no es mayor que el
-- acumulado anterior (p.ej. una corrección hacia abajo), el botón de
-- WhatsApp se niega a enviar nada ("no hay nada nuevo que avisar") — el de
-- "Guardar" a secas sigue permitiéndolo, para poder corregir sin avisar.
--
-- El tercer plazo (10€, que completa los 110€) sigue el camino que ya
-- existía sin tocar: "Pago incompleto" bloquea cualquier importe ≥ al
-- total del recibo con el aviso de usar "✓ Cobrado" — que es el que manda
-- el justificante COMPLETO (plantilla de siempre), no el parcial. No hacía
-- falta ningún cambio ahí, ya enrutaba bien.
--
-- Probado en vivo el caso de los 3 plazos completo con un recibo de prueba
-- de 110€: 1er pago 50€ → "Quedan 60€"; 2º pago (escribiendo 100
-- acumulado) → "De este pago: 50€ ahora (ya había 50€ de antes). Quedan
-- 10€" — el cálculo del importe de ESE plazo salió correcto (50€, no
-- 100€); 3er intento con 110 → bloqueado, con el aviso de usar "✓
-- Cobrado" como corresponde. Dato de prueba borrado después.

-- ============================================================
-- Plantilla nueva de WhatsApp preparada: "Pagado_parcial" (23/09/2026)
-- ============================================================
-- Solo supabase/functions/enviar-whatsapp/index.ts. La jefa ha creado a
-- mano en Meta Business una plantilla nueva, específica para el aviso de
-- pago parcial (nombre real: "Pagado_parcial"), con el importe pendiente
-- YA dentro del propio texto del mensaje (a diferencia de "recibo"/"pago",
-- que nunca llevan el importe como variable — solo sale en el PDF
-- adjunto). Mandada a revisar a Meta, pendiente de aprobación a fecha de
-- este cambio.
--
-- enviar-whatsapp/index.ts: nuevo tipo 'parcial' (antes solo 'recibo' |
-- 'pago'), con su propia variable de entorno WHATSAPP_TEMPLATE_PARCIAL
-- (por defecto 'Pagado_parcial' si no se configura aparte, igual que las
-- otras dos). Lleva un tercer parámetro de texto en el body de la
-- plantilla ({{3}} = importe pendiente) — 'recibo' y 'pago' se quedan
-- exactamente igual, con sus dos de siempre (nombre, concepto).
--
-- Desplegado ya en Supabase (función activa), pero la app SIGUE mandando
-- tipo:'pago' desde enviarPagoParcialWhatsApp() — no tipo:'parcial' —
-- hasta que la jefa confirme que Meta ha aprobado la plantilla. Cuando lo
-- confirme, el único cambio que falta es ese: cambiar 'pago' por 'parcial'
-- (y mandar también `pendiente`) en esa única llamada de app.js. Mensaje
-- final acordado con la jefa, calcado al formato y el tono de la plantilla
-- de envío de recibo que ya tenía aprobada (con su mismo bloque fijo de
-- "este número es exclusivo para envíos..." y su teléfono de atención a
-- las familias):
--   ¡Hola {{1}}! Hemos recibido tu pago de {{2}} en Curiosamente 💛 Te
--   quedan {{3}}€ pendientes de este mes — aquí tienes el justificante
--   actualizado. Gracias por tu confianza.
--
--   Este número es exclusivo para envíos de recibos y justificantes. No
--   se reciben ni se responden mensajes por esta vía. Para cualquier
--   consulta o gestión, por favor comuníquese con nosotros a nuestro
--   teléfono de atención a las familias. Pulsa aquí +34 659 828 031.

-- ============================================================
-- Ingresos y gastos: los pagos parciales se suman progresivamente (23/09/2026)
-- ============================================================
-- Pedido explícito: "los pagos parciales también se eligen en banco o en
-- efectivo y se va sumando a la vez que van pagando" — hasta ahora
-- "Pago incompleto" era puramente informativo (no tocaba Ingresos y
-- gastos en absoluto; todo se contabilizaba de golpe al marcar "✓
-- Cobrado" con el resto). Esto lo convierte en dinero de verdad, así que
-- pasa a ser solo de administradores (antes lo podía anotar cualquier
-- profesor, precisamente porque no tocaba nada real).
--
-- Tabla nueva `recibo_pagos` (recibo_id, importe, cuenta, fecha,
-- creado_por): cada abono real (parcial o el que completa el recibo)
-- queda como su propia fila. RLS abierta a cualquier autenticado, mismo
-- criterio que recibos/matriculas — el "solo admin" es de la app, no hay
-- ningún trigger de restricción en recibos tampoco desde el 03/09/2026.
--
-- Trigger recibo_pagos_sync_finanzas (after insert): por cada pago,
-- genera su propio ingreso en finanzas_movimientos (categoría
-- "Mensualidad", origen 'automatico_parcial' — valor nuevo en el check de
-- `origen`, junto a 'manual'/'automatico' de siempre) CON LA FECHA Y LA
-- CUENTA DE ESE PAGO CONCRETO, no la de hoy ni la del recibo — y
-- recalcula recibos.importe_parcial como la suma de todos los pagos que
-- haya hasta ahora (a salvo de carreras entre dos admins: siempre se
-- recalcula desde cero, nunca se suma "a mano" en el cliente).
--
-- app.js: registrarPagosRestantes(recibos, cuenta) — nueva, usada por
-- "✓ Cobrado" y "⚡ Cobro rápido" — registra en recibo_pagos SOLO el
-- restante (importe - importe_parcial) de los recibos del grupo que YA
-- tuvieran algún pago parcial anotado antes. Los recibos que se cobran de
-- un tirón, sin haber pasado nunca por "Pago incompleto" (el caso de
-- siempre, la inmensa mayoría), NO se tocan aquí a propósito: se deja
-- que el trigger de toda la vida (sincronizar_finanzas_recibo) siga
-- haciendo su trabajo tal cual, con su separación Mensualidad/Matrícula —
-- meterlos también por recibo_pagos la habría perdido, porque ahí solo se
-- categoriza "Mensualidad" sin repartir matrícula.
--
-- modalPagoIncompleto() gana un selector Efectivo/Banco (Efectivo por
-- defecto) — tanto "Guardar" como "Guardar y avisar por WhatsApp" pasan a
-- registrar el pago en recibo_pagos en vez de tocar importe_parcial a
-- mano. La cuenta importa POR PLAZO: en el ejemplo de 50+50+10, cada uno
-- puede ir a una cuenta distinta.
--
-- "↩ Pendiente" pasa a deshacer el cobro ENTERO, no solo el último plazo:
-- si el recibo tenía pagos parciales, se borran todos (recibo_pagos, en
-- cascada sus movimientos) antes de volver el estado a pendiente — no
-- solo el pago que lo completó. Decisión deliberada, no a medias: es lo
-- mismo que ya hacía este botón siempre ("vuelve a dejar PENDIENTE" el
-- recibo entero), y evita la ambigüedad de "¿deshago solo el último paso
-- o toda la historia de abonos?". El aviso de confirmación ahora lo dice
-- explícitamente. "✎ Corregir cuenta" no se ha tocado — sigue corrigiendo
-- solo los movimientos con origen='automatico' (el cobro de un tirón),
-- nunca los 'automatico_parcial' de abonos ya registrados con su propia
-- cuenta — limitación conocida y aceptada: no tiene sentido "corregir a
-- una sola cuenta" varios plazos que de verdad fueron a cuentas distintas.
--
-- DOS BUGS encontrados probando en vivo, corregidos antes de dar esto por
-- bueno (quedan las tres migraciones de más abajo con el detalle):
--  1. recibos ya tenía una restricción vieja (recibos_check: importe_parcial
--     IS NULL OR importe_parcial < importe) para que "parcial" nunca
--     llegue a ser el 100% — el trigger de recibo_pagos, al recalcular la
--     suma en el pago que completa el recibo (suma = importe exacto),
--     violaba esa restricción y el cobro entero fallaba. Arreglado: si la
--     suma ya cubre el total, se deja en null (mismo criterio que "✓
--     Cobrado" ya aplicaba siempre a mano al completar sin parciales).
--  2. sincronizar_finanzas_recibo() (el trigger de "✓ Cobrado" de toda la
--     vida) usaba `old.importe_parcial = 0` como señal de "no hubo pagos
--     parciales antes, acredita el importe entero" — pero tras arreglar
--     el bug 1, importe_parcial pasa a ser NULL tanto si nunca hubo
--     parciales COMO si los hubo y se acaban de completar, así que esa
--     señal dejó de servir: en un recibo con parciales previos, al
--     completarlo este trigger volvía a acreditar el importe ENTERO otra
--     vez, duplicando en Ingresos y gastos (visto en vivo: 50+50+10 en
--     recibo_pagos, pero 50+50+10+110 en finanzas_movimientos). Arreglado
--     comprobando directamente si existe algún recibo_pago para ese
--     recibo, en vez de fiarse de importe_parcial.
--
-- Probado en vivo, de cero tras los dos arreglos: recibo de 110€, pagado
-- en 50€ efectivo + 50€ banco + 10€ efectivo (completando) — 3 filas en
-- recibo_pagos, 3 movimientos en Ingresos y gastos con sus cuentas y
-- fechas correctas, suma exacta 110€, sin duplicar. Recibo aparte con
-- matrícula (90€ = 65€ mensualidad + 25€ matrícula) cobrado DE UN TIRÓN
-- sin pagos parciales: 0 filas en recibo_pagos, 2 movimientos por el
-- trigger de siempre (Mensualidad 65€ + Matrícula 25€, separados como
-- toda la vida) — confirma que el caso normal no cambia nada. "↩
-- Pendiente" probado en los dos casos: deja el recibo en pendiente,
-- importe_parcial en null, y 0 movimientos/0 recibo_pagos en ambos. Datos
-- de prueba borrados después, barrido completo sin residuos.

-- ============================================================
-- Pagos parciales: la matrícula se cubre primero (23/09/2026)
-- ============================================================
-- Solo Supabase (sincronizar_finanzas_recibo_pago()), sin tocar app.js —
-- el reparto entero pasa en el disparador, el cliente solo registra el
-- pago (importe + cuenta), sin saber nada de categorías.
--
-- Pedido explícito: en un recibo de 110€ (90 mensualidad + 20 matrícula),
-- si se paga en plazos, el PRIMER dinero que entra se va a cubrir la
-- Matrícula del todo, y solo cuando esa parte ya está cubierta el resto
-- empieza a contar para Mensualidad — mismo criterio fijo siempre, para
-- que la app nunca tenga que adivinar cómo repartir un pago que cae a
-- caballo entre las dos categorías.
--
-- sincronizar_finanzas_recibo_pago(): antes generaba un único movimiento
-- "Mensualidad" por el importe entero del pago. Ahora mira cuánto de la
-- Matrícula del recibo ya está cubierto (suma de movimientos categoria=
-- 'Matrícula' de pagos ANTERIORES de este mismo recibo) y reparte el pago
-- nuevo: primero lo que falte de Matrícula (hasta su tope), el resto a
-- Mensualidad — puede generar 1 o 2 movimientos por pago (los dos con la
-- misma cuenta y fecha, es el mismo dinero real solo repartido por
-- categoría). Si el recibo no lleva matrícula (incluye_matricula=false),
-- se comporta exactamente igual que antes: todo a Mensualidad.
--
-- Probado en vivo (insertando directo en recibo_pagos) con el ejemplo
-- exacto pedido — recibo de 110€ (90 mensualidad + 20 matrícula): 1er pago
-- 40€ → 20€ Matrícula + 20€ Mensualidad (dos movimientos); 2º pago 40€ →
-- Matrícula ya cubierta, los 40€ enteros a Mensualidad; 3er pago 30€
-- (completa el recibo) → también entero a Mensualidad. Total final:
-- Matrícula 20€ (1 fila) + Mensualidad 90€ (3 filas) = 110€ exactos, ni
-- de más ni de menos. Dato de prueba borrado después.

-- ============================================================
-- Recibos: reorganización de pestañas, panel Admin Revisor, matrícula
-- bloqueada a una sola vez, y flujo de pago incompleto abierto a
-- profesores (23/09/2026)
-- ============================================================
-- Todo solo en app.js/main.js/preload.js — sin cambios de esquema.
--
-- 1. Pestañas de Recibos reordenadas y con una nueva "Pagos parciales":
--    Pendientes de envío, Pendientes de pago, Pagos parciales,
--    Justificantes por enviar, Cobrados. En cuanto un recibo tiene algún
--    pago parcial anotado (esté enviado o no) sale de las dos primeras y
--    pasa a su propia pestaña, donde se ve cuánto lleva pagado y se
--    acumulan más plazos hasta completarse — entonces pasa a Justificantes
--    por enviar/Cobrados como cualquier otro.
--
-- 2. Panel "ADMIN REVISOR" (tarjeta junto al logo en Inicio, solo admin):
--    vista de solo lectura de toda la academia, con 3 sub-pestañas:
--    - Resumen: las mismas categorías de Recibos, agrupadas, con navegación
--      por mes y filtro por profesor — incluye "Sin recibo generado" (mismo
--      criterio que candidataAltaFueraDeFecha pero para cualquier mes).
--    - Pagos: tabla alumno×mes (columnas: mes actual + 2 siguientes, sin
--      quitar nunca una ya mostrada, hasta julio); ✓ verde=cobrado, ✓
--      naranja=pago parcial, ✕ roja=sin pagar, guion gris=mes que aún no ha
--      empezado (para no confundir "no ha llegado" con "no ha pagado").
--    - Recibos: misma rejilla sobre generación/envío (verde=enviado,
--      naranja=generado sin enviar, roja=no generado).
--    Alumnos ordenados por apellido (compararAlumnosPorApellido). Todo
--    derivado en vivo de alumnos/recibos — un alta nueva o una baja se
--    reflejan solas, probado con un alumno ZZ TEST de verdad.
--
-- 3. Matrícula: "Generar recibo" y "Editar recibo" ya avisaban de que la
--    matrícula "ya se le cobró antes", pero se podía marcar la casilla
--    igualmente. Ahora la casilla se DESACTIVA si ese alumno ya tiene
--    matrícula en otro recibo suyo — no se puede volver a añadir por
--    error. En "Editar recibo" el propio recibo que ya la lleva sigue
--    editable (quitarla, corregir importe), solo se bloquea añadirla en
--    uno donde no estaba.
--
-- 4. "Pago incompleto" deja de ser solo-admin: cualquier profesor puede
--    registrar un abono (cuenta + importe acumulado), igual que ya podía
--    marcar "✓ Cobrado" sin ser admin. Ya no manda nada por WhatsApp desde
--    ese modal. En su lugar, botón nuevo "📤 Enviar justificante pago
--    parcial" (solo admin, sale cuando el recibo ya tiene algo pagado) que
--    manda el aviso con lo ACUMULADO hasta ese momento — puede haber varios
--    profesores anotando plazos antes de que el admin mande ningún aviso.
--    La pestaña "Pagos parciales" ahora tiene casillas + "Enviar
--    seleccionados" para el admin (varios a la vez, igual que Pendientes
--    de envío/Justificantes por enviar). Aviso nuevo en Inicio ("pagos
--    parciales", solo admin) con la lista de quién y cuánto le falta, y
--    botón "Enviar todos los pagos parciales".
--
-- 5. Bug de PDF corregido: ninguna de las funciones de envío guardaba el
--    PDF que mandaban (ni el completo "PAGADO" ni el "PAGO PARCIAL") —
--    solo se mandaba por WhatsApp, pdf_path se quedaba apuntando al PDF
--    viejo (normalmente sin sello). El botón "PDF" en Cobrados podía
--    enseñar así una versión desactualizada. Arreglado en dos frentes:
--    (a) enviarPorWhatsAppApi/enviarJustificanteParcial ahora SÍ guardan
--    en disco el mismo PDF que mandan y actualizan pdf_path; (b)
--    regenerarPdf() (el que se usa si el archivo local no existe) ahora
--    mira el estado real del recibo y pone el sello que toque (PAGADO,
--    PAGO PARCIAL o ninguno) en vez de generar siempre la versión sin
--    sello. pdf_path se limpia a null en cada cambio de estado relevante
--    (cobrado, pago incompleto guardado, vuelta a pendiente) para forzar
--    la regeneración correcta la próxima vez que se pida o se mande.
--
-- Probado en vivo con un alumno ZZ TEST completo: recibo de 110€, pago
-- parcial de 40€ (registrado sin ser admin, en teoría — probado como
-- admin pero sin el guardia de código), justificante de pago parcial
-- enviado de verdad (WhatsApp SÍ está configurado en producción — usar
-- siempre teléfonos de prueba claramente falsos al probar esto, nunca uno
-- real), pdf_path pasó a apuntar al PDF con sello PAGO PARCIAL guardado en
-- disco; completado con "✓ Cobrado" (70€ restantes, Efectivo) → 2
-- movimientos en Ingresos y gastos (40+70=110€ exactos), pdf_path
-- limpiado a null; botón "PDF" regeneró uno nuevo con sello PAGADO
-- (nombre de archivo con sufijo _PAGADO confirmado). Aviso de Inicio y su
-- modal probados con los pagos parciales reales de la academia (sin
-- pulsar "Enviar todos" para no avisar a familias de verdad sin que lo
-- pidiera nadie). Alumno, matrícula, recibo y movimientos de prueba
-- borrados al terminar (el alumno necesitó pasar primero por
-- dar_baja_alumno: borrar_alumno exige que esté de baja).

-- ============================================================
-- Hermanastros + fuera el descuento automático de hermanos (24/09/2026)
-- ============================================================
-- Aplicado en vivo en Supabase (apply_migration). Parte de la actualización
-- pendiente de publicar (junto con los pagos parciales, Admin Revisor, etc.).
--
-- 1. Hermanastros: alumnos.grupo_hermanastros uuid (nullable, con índice
--    parcial). Alumnos sin apellidos en común no se pueden detectar solos,
--    así que el admin los junta a mano desde Alumnos → "👪 Función
--    hermanastros" (debajo de "Modificación horas alumnos"). Mismo uuid =
--    mismo grupo (sin tabla aparte): unir A+B y luego B+C deja un grupo de 3.
--    En la app mezclan con la lógica de hermanos: recibosHermanosDe() devuelve
--    hermanos por apellido + hermanastros, así que el envío conjunto (un PDF)
--    y el cobro conjunto funcionan igual; en pantalla siguen separados, uno al
--    lado del otro (juntarHermanastros) y con la etiqueta "Hermanastros".
--    La ventana tiene buscador, máximo 2 marcados, aviso de confirmación con
--    lo que va a pasar, y lista de grupos ya hechos con ✕ para deshacer.
--
-- 2. Descuento automático de hermanos ELIMINADO. calcular_descuentos_alumno()
--    ya no detecta hermanos ni resta nada: descuento_hermano sale siempre a 0
--    (se conserva la columna para no romper a los clientes que ya la leen) y
--    el total solo resta descuento_extra. Lo mismo en el cliente
--    (modalRecibo, modalReciboBulk, resumen de la ficha) y en la generación
--    automática del día 1 (usa esa función), así que el 1 de octubre ya no se
--    aplica a nadie. Si a una familia le toca rebaja, va a mano en el
--    "Descuento especial" de la ficha.
--    Ojo: la versión ya publicada de la app sigue restando 5€ en "Recibos del
--    mes en lote" (cálculo local) hasta que salga la actualización nueva.
--
-- 3. Recibos de septiembre que SÍ llevaban el descuento de hermanos (los
--    únicos, comprobado alumno a alumno): R-00127 (125€, serían 130€,
--    pendiente pero ya enviado en el conjunto con sus hermanas) y R-00120
--    (105€, serían 110€, ya cobrado). No se han tocado: ya se mandaron/cobraron
--    con ese importe.
--
-- Probado en vivo con 3 alumnos ZZ TEST de apellidos distintos: juntar 2,
-- separar (el grupo de 2 se disuelve), unir de nuevo y absorber a un tercero
-- (grupo de 3), orden y etiquetas en Alumnos/Recibos/Admin Revisor, y "Cobro
-- rápido" de uno cobra los tres a la vez cada uno con su importe en Ingresos.
-- El envío por WhatsApp no se probó (está activo en producción): usa el mismo
-- camino que los hermanos reales ya enviados. Todo borrado sin residuo.

-- Admin Revisor: teléfono por alumno (24/09/2026). Solo app.js/styles.css.
-- Columna "Teléfono" en la rejilla Pagos y en las tablas de Resumen: el
-- teléfono de siempre, o los dos (Madre/Padre, cada uno en su línea) si el
-- alumno tiene los padres separados. La rejilla Recibos no lo lleva.
-- Probado con un alumno ZZ TEST con padres separados (no hay ninguno real
-- ahora mismo); borrado sin residuo.

-- Admin Revisor → Pagos: los 11 meses del curso siempre (24/09/2026).
-- Solo app.js/styles.css. La rejilla Pagos enseña septiembre→julio completo
-- (mesesCursoRevisor); la de Recibos mantiene la ventana "mes actual + 2".
-- Para que cupiera: la tabla va dentro de un contenedor con scroll horizontal
-- (.rejilla-scroll), columnas de meses más compactas, y el nombre del alumno
-- puede saltar de línea y se queda fijo a la izquierda al desplazar.
-- Probado midiendo la geometría real (910 celdas, con filas de estrés: nombre
-- larguísimo, dos teléfonos y etiqueta Hermanastros) a 1600/1400/1200/1100/
-- 1000/900 px — el mínimo de la ventana es 900 — y por debajo (800/700/600):
-- 0 celdas solapadas, 0 recortadas, cabe entera hasta 900 y por debajo
-- aparece el scroll interno. Antes del arreglo, con un nombre largo la tabla
-- medía 1519px y se salía de la pantalla en ventanas de 1200px o menos.
-- Aparte, ya existente y sin relación con la rejilla: la cabecera superior
-- (pestañas + usuario/Salir) se corta en ventanas por debajo de ~1200px.

-- Cabecera y ventanas estrechas (24/09/2026). Solo styles.css.
-- La cabecera (marca + 10 pestañas + usuario/Salir) necesita ~1430px en una
-- sola fila, y la ventana por defecto mide 1200 (mínimo 900): se comprimía,
-- partía "Ingresos y gastos" en dos líneas y se cortaba por la derecha.
-- Ahora por debajo de 1450px las pestañas pasan a una segunda fila (bajo la
-- marca y el usuario), sin partir el texto, y por debajo de 1030px se
-- compactan. Además, por debajo de 1100px la fila de botones de cada recibo/
-- alumno (.acciones) salta de línea en vez de ensanchar la tabla.
-- Medido con emulación de ventana a 1800/1500/1450/1400/1300/1200/1100/1030/
-- 1000/900px: sin desborde de página ni bloques pisados en la cabecera, y en
-- 9 pantallas (Inicio, Alumnos, Recibos, Pagos parciales, Ingresos y gastos,
-- Profesores, Admin Revisor Resumen/Pagos/Recibos) a 1200 y 900px: 0
-- desbordes. Antes, a 900px, Recibos y Pagos parciales desbordaban.

-- Admin Revisor → Pagos: vuelve a la ventana "mes actual + 2" (24/09/2026).
-- Se revierte lo de enseñar los 11 meses: Pagos y Recibos usan las dos
-- mesesVisiblesRevisor() (mes actual + los dos siguientes, y cada mes que
-- pasa se añade el siguiente, hasta julio). Se mantiene lo demás de esa
-- tanda: columna Teléfono en Pagos, contenedor con scroll horizontal y
-- columna del alumno fija por si algún día se llenan los 11 meses.

-- ============================================================
-- Plantilla "pagado_parcial" aprobada por Meta: en uso (24/09/2026)
-- ============================================================
-- La jefa confirma que Meta ya activó la plantilla. Cambios:
-- - enviar-whatsapp (v12, desplegada): el nombre por defecto pasa a
--   'pagado_parcial' en minúsculas (Meta solo admite minúsculas; antes
--   'Pagado_parcial'). Se puede forzar otro con WHATSAPP_TEMPLATE_PARCIAL.
-- - app.js enviarJustificanteParcial(): manda tipo:'parcial' (antes 'pago',
--   la plantilla de pago completo) con `pendiente` = lo que queda por pagar
--   (sin el símbolo €, la plantilla ya lo lleva: "Te quedan {{3}}€").
--   Parámetros del body: {{1}} nombre, {{2}} concepto, {{3}} pendiente, más
--   el PDF como cabecera de documento.
-- - El PDF de un pago parcial ya no se llama "..._PAGADO.pdf" (es el nombre
--   que ven las familias al recibirlo): nombreArchivoRecibo() acepta
--   'parcial' y lo nombra "..._PAGO_PARCIAL.pdf". Igual en regenerarPdf y en
--   "Descargar todos los PDF". Test añadido en test/test-pdf.mjs.
-- Si Meta rechazara el envío por no coincidir el nº de variables o el nombre,
-- la app lo muestra como error del envío y no manda nada (no hay envío a
-- medias). Aún sin publicar la app: la versión instalada nunca manda 'parcial'.

-- Pago incompleto: Efectivo/Banco como recuadros grandes (24/09/2026).
-- Solo app.js/styles.css. Los dos círculos pequeños (radio) pasan a dos
-- recuadros grandes (66px de alto, letra de 19px) y el elegido se pone en
-- naranja; Efectivo sigue preseleccionado como antes. Botones Cancelar/Guardar
-- del modal más grandes (letra de 17px). Sin cambios de lógica: se guarda la
-- misma cuenta ('efectivo'/'banco') en recibo_pagos.

-- Pago incompleto rediseñado: importe de ESTE pago + historial (24/09/2026).
-- Solo app.js/styles.css. Pedido tras probarlo con el móvil: el campo ya no
-- pide (ni trae rellenado) el total acumulado — queda en BLANCO cada vez y
-- se escribe el importe de ese pago (p. ej. recibo de 100€: 30, luego otros
-- 30, luego "✓ Cobrado" con el resto). Arriba se ve el resumen (total /
-- pagado hasta ahora / quedan) y la lista de pagos ya registrados con fecha,
-- cuenta y quién los anotó (lee recibo_pagos, una fila por abono). Con el
-- pago nuevo, aviso en vivo "llevarán X de Y, quedarán Z"; si llegara al
-- total, avisa de usar "✓ Cobrado". El admin puede quitar un pago anotado
-- por error (✕): se borra la fila y, por el ON DELETE CASCADE del movimiento,
-- también sale de Ingresos y gastos; lo pendiente se recalcula solo.
-- "Enviar justificante pago parcial" pasa a ser un recuadro (borde granate)
-- que abre primero una ventana con lo que se va a mandar (destinatario y
-- teléfono, pagos registrados, pagado/pendiente, y qué lleva el WhatsApp y el
-- PDF) y solo envía al pulsar "Enviar ahora". El envío en bloque también
-- lista cada alumno con pagado/quedan antes de confirmar.
-- El justificante sigue diciendo lo ACUMULADO (p. ej. "60€ de 100€, faltan
-- 40€"), no solo el último abono, para que las cuentas cuadren siempre.
-- Probado con un recibo ZZ TEST: historial, 2º pago de 30€ en Banco (2 filas,
-- acumulado 60€, 2 movimientos), validación al pasarse del total, quitar un
-- pago (vuelve a 1 fila/30€/1 movimiento) y ventana de confirmación del envío
-- (cancelada, sin enviar). Datos de prueba borrados sin residuo.

-- PDF de pago parcial: "La cantidad de:" = lo pagado en ese momento (24/09/2026).
-- Solo pdf.js/app.js. Pedido: el PDF debe decir siempre lo que se pagó EN ESE
-- MOMENTO (el último abono), no lo acumulado. Ahora "La cantidad de:" lleva el
-- importe del último pago (p. ej. "25€"); el recuadro "Total:" (abajo a la
-- derecha) y el sello PAGO PARCIAL siguen igual: lo acumulado sobre el total
-- ("55/100€") y "Pagado 55€ · Pendiente 45€". La fecha del sello pasa a ser la
-- del último pago (antes la del día del envío). datosPagoParcialPdf() lee el
-- último recibo_pagos; se usa al enviar el justificante (si no se pueden leer
-- los pagos no se manda nada), al regenerar el PDF y en "Descargar todos los
-- PDF". La ventana de confirmación del envío describe exactamente esto.
-- Probado regenerando el PDF de un recibo ZZ TEST (2 pagos: 30€ y luego 25€):
-- "La cantidad de: 25€", Total 55/100€, sello Pendiente 45€. Borrado sin
-- residuo (BD y PDF local). Muestra de PDF añadida a test/test-pdf.mjs.

-- Pagos parciales: se ve si el justificante de cada pago ya se envió (24/09/2026).
-- Aplicado en Supabase (apply_migration "recibo_pagos_justificante_enviado"):
--   alter table recibo_pagos add column justificante_enviado_en timestamptz;
--   create policy recibo_pagos_update ... for update to authenticated
--     using (is_admin()) with check (is_admin());   -- antes la tabla no tenía
--     -- política de UPDATE (solo select/insert/delete); solo el admin (que es
--     -- quien envía) puede marcarlo.
-- (recibo_pagos ya estaba en la publicación de tiempo real.)
-- Motivo: con varios profesores anotando pagos parciales es fácil olvidarse de
-- mandar el justificante y que se acumulen dos pagos sin avisar. Cada pago
-- lleva ahora su marca (null = sin enviar). App:
-- - enviarJustificanteParcial() marca como enviados los pagos que recoge el PDF
--   (los que leyó al generarlo, así un pago anotado justo en medio no se da por
--   avisado sin estarlo); con un envío simulado no marca nada.
-- - "Pago incompleto": aviso rojo arriba ("Hay 2 pagos (50€) sin justificante
--   enviado") y en cada pago la etiqueta "✓ Justificante enviado dd/mm" o "⚠
--   Justificante sin enviar". La ventana de confirmación del envío lo lleva
--   también y avisa de que al enviar todos quedan marcados.
-- - Listas de Recibos/Pagos parciales: etiqueta por recibo ("⚠ 2 pagos sin
--   justificante" o "✓ Justificante enviado").
-- - Aviso de Inicio "pagos parciales" (y su "Enviar todos"): ahora solo los
--   recibos con algún pago SIN justificante — los ya avisados dejan de salir
--   y no se les repite el mensaje.
-- - cargarRecibos() carga también recibo_pagos (S.reciboPagos) y la tabla entra
--   en TABLAS_TIEMPO_REAL, así que todo se actualiza en vivo.
-- Probado con un recibo ZZ TEST (un pago avisado y otro sin avisar): etiquetas,
-- aviso rojo, ventana de confirmación, marcado desde el cliente con el permiso
-- de admin y refresco en vivo de la lista y del aviso de Inicio (2 → 1).
-- Borrado sin residuo.

-- Envío en bloque de pagos parciales: nunca repite lo ya avisado (24/09/2026).
-- Solo app.js. Regla pedida: al "enviar todos", solo se mandan los recibos con
-- algún pago sin justificante enviado. Ya lo cumplía el aviso de Inicio; ahora
-- también: (1) en Recibos → Pagos parciales, "Seleccionar los sin enviar"
-- (antes "Seleccionar todos") marca solo esos; (2) modalEnvioMasivo('parcial')
-- omite los recibos ya avisados aunque se hayan marcado a mano, y lo dice
-- ("1 recibo ya tenía todos sus pagos avisados y no se vuelve a mandar: X") —
-- para repetir uno a propósito queda el botón de cada recibo. De paso, el
-- texto "Se enviarán 1 justificantes" ahora respeta el singular.
-- Probado con 2 recibos ZZ TEST (uno avisado, otro no) sin enviar nada
-- (ventana cancelada). Borrados sin residuo.

-- Pagos parciales anotados con la versión anterior (24/09/2026).
-- Solo app.js. Bug encontrado al ver "✓ Justificante enviado" en recibos a los
-- que nadie había mandado nada: hay 5 recibos REALES (R-00108 45€, R-00109
-- 45€, R-00110 65€, R-00111 65€, R-00116 95€) con recibos.importe_parcial puesto por la
-- versión publicada de la app (que solo guardaba ese importe suelto: sin fila
-- en recibo_pagos, sin cuenta, sin fecha, sin pasar por Ingresos y gastos).
-- Como no tenían filas de pago, las etiquetas nuevas los daban por "todo
-- avisado" y el aviso de Inicio los dejaba fuera. Ahora parcialSinDetalle()
-- detecta lo pagado que no consta en recibo_pagos y cuenta como "1 pago sin
-- justificante" (etiqueta, aviso de Inicio, envío en bloque).
-- RIESGO detectado (importante antes de publicar): con esos recibos, añadir un
-- pago nuevo recalcularía importe_parcial solo con las filas nuevas (perdiendo
-- lo anotado), y "✓ Cobrado" registraría solo el resto, con lo que lo ya
-- cobrado NUNCA llegaría a Ingresos y gastos. Protección puesta: en esos
-- recibos "Pago incompleto" muestra un aviso ("Pagos anotados con la versión
-- anterior") y "✓ Cobrado"/"Cobro rápido" se niegan con un mensaje, sin tocar
-- nada. Pendiente: registrar esos importes como pagos reales (hace falta saber
-- la cuenta — efectivo o banco — de cada uno) para desbloquearlos. Probado con
-- un recibo ZZ TEST de importe_parcial suelto: bloqueado, BD sin cambios.
-- Borrado sin residuo.

-- Pagos parciales anotados con la versión anterior: registro automático (24/09/2026).
-- Solo app.js. SUSTITUYE la protección de la entrada anterior (los avisos que
-- bloqueaban "✓ Cobrado"/"Cobro rápido" ya no existen). Aclaración de Adrián: en
-- la versión publicada el "Pago incompleto" era solo informativo y NUNCA pasaba
-- por Ingresos y gastos; todo se contabilizaba al pulsar "✓ Cobrado", en la
-- cuenta elegida. Se mantiene exactamente esa semántica, sin necesidad de
-- preguntar la cuenta de los 5 recibos reales (R-00108/109/110/111/116):
--  * "✓ Cobrado" / "Cobro rápido" en un recibo con importe_parcial sin filas:
--    registrarPagosRestantes() inserta una fila con lo anotado antes (con la
--    cuenta elegida en el cobro) + otra con el resto, y el trigger de
--    finanzas los reparte matrícula primero. El modal avisa: "Incluye N€
--    anotados con la versión anterior, que se contabilizan ahora en Ingresos y
--    gastos junto con el resto, en la cuenta que elijas."
--  * "Pago incompleto" en ese mismo caso: aparece una caja obligatoria para la
--    cuenta (efectivo/banco) de lo anotado antes; se guarda [fila anterior, fila
--    nueva] en un único insert. Sin elegirla no deja guardar.
--  * Mientras no se toquen, siguen contando como "1 pago sin justificante"
--    (parcialSinDetalle/nPagosSinAvisar), para el aviso de Inicio y el envío en bloque.
-- Probado en vivo con dos recibos ZZ TEST (importe 100, matrícula 20,
-- importe_parcial 40, sin filas): Cobrado → Matrícula 20 + Mensualidad 20 + Mensualidad
-- 60 = 100 en banco; Pago incompleto (anterior efectivo + 30 banco) → Matrícula
-- 20 + Mensualidad 20 efectivo y Mensualidad 30 banco, importe_parcial 70, estado
-- pendiente. Borrado sin residuo (recibos, pagos, movimientos, alumnos).

-- Justificante de pago parcial con varios pagos sin avisar: suma (24/09/2026).
-- Solo app.js y un comentario en pdf.js. Antes, con dos o más pagos sin
-- justificante se mandaba UN envío pero "La cantidad de:" del PDF llevaba solo
-- el último pago (el otro solo aparecía dentro del acumulado). Ahora
-- resumenJustificanteParcial() calcula qué recoge el envío: la SUMA de los
-- pagos aún sin avisar (+ lo anotado con la versión anterior, si lo hay) va en
-- "La cantidad de:"; el sello y el "Total:" siguen con lo acumulado. Solo esos
-- pagos se marcan como enviados (antes se re-marcaban todos, lo que pisaba la
-- fecha de envío de los ya avisados). Si no queda nada sin avisar (regenerar el
-- PDF), se muestra lo del último envío (los pagos con la fecha de envío más
-- reciente). El modal de confirmación muestra la misma cifra. Probado con R-00161
-- (40€ + 50€ sin avisar): "la suma de los 2 pagos que aún no se habían avisado
-- (90€)"; no se envió nada.

-- "Leído" de WhatsApp al mandar un justificante de pago parcial (24/09/2026).
-- Solo app.js. El chip "Por leer"/"Leído" de Recibos sale de
-- recibos.estado_whatsapp, y el webhook (whatsapp-webhook) solo actualiza el
-- recibo cuya whatsapp_message_id coincide con el mensaje del aviso. Los envíos
-- de recibo/pago ya guardaban el id del mensaje nuevo y ponían 'enviado', pero
-- enviarJustificanteParcial() solo guardaba pdf_path: un "Leído" del mensaje
-- anterior se quedaba en el recibo aunque el justificante nuevo no lo hubiera
-- leído nadie. Ahora, con un envío real, se guarda el id del mensaje nuevo y
-- estado_whatsapp='enviado' (sin chip hasta que llegue el "entregado"/"leído"
-- del nuevo); si Meta no devolviera id, ambos campos quedan a null; con un
-- envío simulado no se toca nada. Un "leído" tardío del mensaje viejo ya no
-- casa con ningún recibo y el webhook lo ignora. Sin cambios de esquema.
-- Probado con un recibo ZZ TEST (leido + id viejo): envío real → id nuevo +
-- 'enviado'; respuesta sin id → null/null; simulado → sin cambios. Borrado sin residuo.

-- Revisión previa a publicar: avisos con "Hecho por X", Ingresos y edición (24/09/2026).
-- Aplicado en Supabase (apply_migration "avisos_quien_envio_justificantes"):
--   alter table recibo_pagos add column justificante_enviado_por uuid references profesores(id) on delete set null;
--   alter table recibos add column envio_pago_por uuid;   -- SIN foreign key a propósito: una segunda FK
--     -- recibos→profesores haría ambiguo el embed profesores(nombre) de cargarRecibos() (y de la app ya publicada).
--   avisos_descartados_tipo_check ampliado con 'pago_parcial' y 'pago_por_enviar'.
--   recibo_pagos: DELETE solo admin (antes cualquiera autenticado); INSERT solo con creado_por = auth.uid()
--     (el trigger que crea el ingreso es SECURITY DEFINER, no debía poder anotarse a nombre de otro).
-- app.js:
--  * Avisos de Inicio "pagos parciales" y "cobrados por enviar" con el mismo patrón que los otros cinco: un
--    modal con la información (alumno, recibo, lo pagado/quedan, cada pago sin justificante con cuenta, fecha y
--    quién lo anotó; en cobrados, importe, cuenta y fecha de cobro) y un botón para IR a la pestaña (Pagos
--    parciales / Justificantes por enviar) — ya no se envía nada desde el aviso. Al mandar el justificante
--    un admin, al otro le sale "✓ Justificante enviado por X" + "Marcar visto" (avisos_descartados; la
--    referencia lleva la fecha del envío, así un pago nuevo vuelve a avisar) y botón "Marcar todo lo hecho
--    como visto" (un envío en bloque deja decenas). Se refrescan en vivo con el modal abierto. En modo
--    desarrollador: igual que los demás (sin botón; desaparece cuando lo han visto los admins reales).
--    Se guarda quién envía: recibo_pagos.justificante_enviado_por (parcial) y recibos.envio_pago_por (pago,
--    también en conjunto de hermanos; se limpia al "↩ Pendiente"). Los envíos anteriores no tienen "por" y no avisan.
--  * Todos los avisos de Inicio, al cerrarse, repintan la portada (los contadores se quedaban con la foto vieja).
--  * Ingresos y gastos: los movimientos 'automatico_parcial' salen como "ligado a un recibo" (antes tenían ✕ y se
--    podía perder un ingreso dejando el pago), y al quitar una columna solo se borran los movimientos manuales.
--  * "✎ Corregir cuenta" en un recibo cobrado en varios pagos: ahora corrige cada pago y su movimiento
--    (antes solo tocaba los 'automatico' y decía "Cuenta corregida" sin cambiar Ingresos). Las listas enseñan
--    "Efectivo + Banco" cuando hay mezcla (textoCuentas).
--  * "✏️ Editar recibo" con pagos anotados: el importe nuevo debe ser mayor que lo pagado y la matrícula queda bloqueada
--    (lo pagado ya se repartió Matrícula/Mensualidad en Ingresos).
--  * Admin Revisor: "cobrados de" suma también lo pagado en parciales; la tabla de parciales muestra el chip de justificante.
--  * Vista de profesor: el chip de justificante de pagos parciales es solo del admin.
--  * styles.css: [hidden] siempre oculta; .cuenta-opciones.compacta.
-- Probado en vivo con 3 alumnos ZZ TEST (recibo con 2 pagos de un profesor sin avisar, un cobrado por enviar y un cobrado
-- en 2 pagos con cuentas distintas): aviso con la info y "Ir a Pagos parciales"; Judith envía por SQL → el modal abierto
-- pasa a "Justificante enviado por Judith"; sin modo desarrollador sale "Marcar visto" y "Marcar todo…" y guardan el
-- descarte; los envíos reales del código (con WhatsApp interceptado) guardan justificante_enviado_por/envio_pago_por;
-- un pago de un profesor por SQL aparece solo en el aviso; corregir cuentas cambia pago+movimiento; Ingresos sin ✕ en parciales;
-- editar recibo bloquea; vista de profesor sin controles de admin; recorrido sin errores JS. Borrado sin residuo
-- (incluidos el recibo R-00161 de prueba de Adrián y sus pagos/movimientos/PDFs; se mantiene su ficha y matrícula).

-- Horario de trabajo por día, clases dentro de horario y Huecos libres ordenados (25/09/2026).
-- Sin cambios de base de datos (profesor_horario sigue siendo una fila por franja). Solo app.js y styles.css.
-- Parte de la PR #1 (validar el horario de la clase contra el horario de trabajo), revisada y ampliada:
--  * Ajustes → Horario de trabajo: una línea por día (lunes a domingo) con las franjas juntas (mañana y
--    tarde: "10:00 a 13:00 y 16:00 a 21:00"), en vez de una fila por tramo; "+" para una 3ª franja,
--    "Copiar el lunes a martes–viernes". Valida franja a medias, fin anterior al inicio y solapes. Al guardar,
--    si falla el insert se restaura el horario anterior (antes se quedaba el profesor sin horario) y se
--    avisa de las clases del profesor que con el nuevo horario quedan fuera.
--  * Crear/editar clase: aviso en vivo bajo cada día/hora que caiga fuera del horario del profesor elegido
--    (con su horario de ese día) y no deja guardar. Se recalcula al cambiar día, hora, duración o profesor.
--    Lo que la clase ya tenía guardado no se vuelve a exigir (si no, no se podría ni apuntar un alumno a una
--    clase antigua que quedó fuera); solo lo nuevo o cambiado, o todo si se cambia de profesor.
--    Una clase que cruza un hueco entre franjas (ej. 12:30–13:30 con 10–13 y 16–21) cuenta como fuera.
--  * Clase con horario alternativo (sesión suelta / recuperación): SIN comprobación, a propósito (puede ir fuera del
--    horario de trabajo por otros motivos); solo las clases normales tienen que caer dentro.
--  * Huecos libres: por cada día y franja, en orden de hora: hueco libre antes, cada clase (azul con sus
--    plazas, gris si está completa) y hueco libre después, con la duración del hueco. Antes las clases con
--    plazas no bloqueaban su hora y salían aparte al final; ahora mientras da clase no consta como libre.
-- Probado en vivo (sesión de un profesor y modo admin simulado en memoria, sin guardar nada real): editor con el
-- horario real de Francis (5 días × 2 franjas), errores de validación, guardado válido sin cambios (contenido
-- idéntico, comprobado por huella), formulario de clase en todos los casos, y Huecos
-- libres con clases de prueba ZZ TEST (18:00–19:30 con plazas, 10:00 completa). Borrado sin residuo.

-- Faltas de alumnos, y alumnos "de verdad" por profesor (27/09/2026).
-- Aplicado en Supabase (apply_migration "faltas_alumnos"):
--   create table faltas_alumnos (alumno_id, clase_id, profesor_id, fecha, hora,
--     creado_por, created_at, unique(alumno_id, clase_id, fecha, hora));
--   RLS: una sola política ALL (mismo patrón que clase_alumnos_all/
--     clase_horarios_all) — solo quien da esa clase, o el admin.
--   alter publication supabase_realtime add table faltas_alumnos.
--
-- 1. FIX importante (pedido por los profesores): matriculasDeProfesor()
--    decidía "es mío" mirando si la ASIGNATURA la da ese profesor
--    (asignaturasDeProfesor/profesor_asignaturas) — con asignaturas
--    compartidas (Mate entre Carol y Dani, Inglés entre Francis/Mireia/
--    Judith/Leti, GABINETE entre tres) esto hacía que TODOS los que dan esa
--    asignatura vieran como suyos a TODOS los alumnos de ella, sin importar
--    de quién fueran de verdad. Comprobado con datos reales antes de tocar
--    nada: en "Inglés — clases particulares" los 4 profesores veían el mismo
--    27; con el arreglo ven 6/17/3/1 (sus matrículas de verdad). Ahora mira
--    matriculas.profesor_id (el mismo campo que ya usa
--    profesoresTitularesDeAlumno), con el mismo fallback para matrículas
--    antiguas sin ese campo (ninguna activa lo tenía nulo, comprobado). Esto
--    corrige de una vez: el recuento de "alumnos activos" de Inicio, el
--    listado de Alumnos (cada profesor ve los suyos de verdad), la ficha
--    (qué matrículas son editables o "(otro profesor)"), Admin Revisor
--    filtrado por profesor, y los candidatos de hermanastros/tarifas.
--    Probado en vivo con la sesión real de Francis: 6 alumnos propios en
--    Inglés (no 27); la ficha de un alumno ajeno (de Mireia/Alejandro) sale
--    con sus dos matrículas en solo lectura, ninguna editable.
--
-- 2. "Faltas alumnos": dentro de cada clase (Horario o Clases → abrir la
--    clase) hay ahora "Pasar lista" — se elige el día, la hora se propone
--    sola según el horario de ESE día de la semana (si ese día no tiene
--    ninguno programado, o tiene más de uno, se puede elegir entre los de la
--    clase) y se marca "Ha faltado" por alumno; "Deshacer" lo quita. Se
--    guarda con profesor_id (de la clase, para el recap) y creado_por. En
--    Inicio, tarjeta "Faltas alumnos" (junto a "alumnos activos", visible a
--    quien dé clases) con el número de este mes; al abrirla, recap por mes
--    (mismo estilo de navegación que Admin Revisor) con alumno, clase, día y
--    hora de cada falta, y opción de quitarla si se marcó por error.
--    Probado en vivo (sesión real de Francis, RLS incluida, no service
--    role): clase de prueba con 2 franjas el mismo día (Domingo 16:00 y
--    18:00) — el selector de hora aparece con las 2; marcar/deshacer en
--    cada hora no se mezcla con la otra; cambiar a un día sin horario
--    programado ofrece igualmente las horas de la clase; la tarjeta y el
--    recap se actualizan al momento; quitar desde el recap también
--    funciona. Sin errores de JavaScript en todo el recorrido. Borrado sin
--    residuo (alumnos, clase, horarios y faltas de prueba).

-- Botón de "Falta de asistencia" en naranja (27/09/2026).
-- Solo app.js/styles.css. El botón para marcar una falta (dentro de "Pasar
-- lista", en modalDetalleClase) decía "Ha faltado" en gris liso; ahora dice
-- "Falta de asistencia" y sale en naranja (misma pinta que el botón "Pago
-- incompleto": recuadro y texto naranja), para que destaque antes de
-- marcarla. Al pulsarlo, sigue igual que antes: chip rojo "❌ Faltó" +
-- "Deshacer". Probado en vivo con un alumno de ejemplo (ya borrado).

-- Acceso a la versión web solo para quien Adrián marque (27/09/2026).
-- Aplicado en Supabase (apply_migration "profesores_acceso_web"):
--   alter table profesores add column acceso_web boolean not null default false;
-- web/api-shim.js pone window.api.esWeb = true (no existe en el escritorio:
-- preload.js nunca lo define). cargarTodo() en app.js, justo después de la
-- expulsión por "dado de baja", comprueba: si window.api.esWeb es true y el
-- profesor no tiene acceso_web, se cierra la sesión y se le manda de vuelta
-- al login con un aviso para que use la app oficial (enlace a la última
-- versión en GitHub). En el escritorio esto nunca se dispara, porque
-- window.api.esWeb ahí siempre es undefined. Por defecto nadie tiene acceso
-- (hay que activarlo profesor a profesor, a mano, con un UPDATE en Supabase).
-- Probado con la lógica exacta en aislado (4 casos: escritorio con/sin la
-- columna, web con/sin ella) — los 4 salen como se esperaba.

-- Cierre de sesión no limpiaba nada salvo session/profesor (27/09/2026).
-- Solo app.js. Bug real (lo encontró Adrián probándolo): al cerrar sesión
-- ("Salir", inactividad, dado de baja, o sin acceso a la web) solo se
-- vaciaban S.session y S.profesor — todo lo demás (clases, alumnos, recibos,
-- en qué pestaña estabas, filtros…) se quedaba tal cual. Si alguien iniciaba
-- sesión con OTRA cuenta sin cerrar y reabrir la app entera (ej. Adrián cierra
-- con la suya y entra rápido con la de Francis), el siguiente heredaba los
-- datos y hasta la PESTAÑA del anterior — si ese admin estaba en Ingresos o
-- Admin Revisor, el profesor que entraba después se quedaba en una pantalla
-- que no le corresponde, con pinta de "bugueada". Ahora reiniciarEstadoSesion()
-- (nueva) deja todo como recién arrancado en los 4 sitios donde se cierra
-- sesión — todas las listas cargadas, la pestaña activa, los filtros — salvo
-- lo que no es de la sesión (conexión, logo, estado del actualizador).
-- Probado extrayendo la función tal cual del archivo (no una reescritura) y
-- comprobando 19 casos con una sesión de admin "sucia" simulada: todo vuelve
-- a su valor de arranque, y lo que no debe tocarse no se toca.

-- FALLO GRAVE EN VIVO: recibos sin cargar para nadie, arreglado (29/09/2026).
-- Solo app.js. Al añadir recibos.cobrado_por (ver bloque de abajo, "Cobros de
-- administración"), la tabla recibos pasó a tener DOS claves foráneas a
-- profesores (profesor_id y cobrado_por). La consulta de cargarRecibos()
-- pedía el embed "profesores(nombre)" sin decir cuál de las dos — PostgREST
-- lo dio por ambiguo (PGRST201) y la consulta entera fallaba con error, así
-- que S.recibos se quedaba vacío para TODO EL MUNDO (escritorio ya publicado
-- y web) desde el momento en que se aplicó esa columna, hasta este arreglo.
-- Se cambia a "profesores!recibos_profesor_id_fkey(nombre)" (mismo patrón ya
-- usado en cambios_horario/reactivaciones_alumno/bajas_asignatura cuando les
-- pasó lo mismo). Detectado y arreglado en la misma sesión en que se aplicó
-- la columna, antes de publicar nada — pero como la columna ya estaba en
-- Supabase en vivo, cualquiera que abriera Recibos mientras tanto se
-- encontraba la pestaña vacía. Probado en vivo (sesión real de Francis):
-- confirmado el error exacto con una consulta directa, y confirmado que
-- carga bien (18 recibos, 8 pagos) tras el cambio.

-- Cobros de administración: que Judith vea también lo que hace Dani (29/09/2026).
-- Aplicado en Supabase (apply_migration "cobrado_por_y_ficha_alumno"):
--   alter table recibos add column cobrado_por uuid references profesores(id);
--   avisos_descartados_tipo_check ampliado con 'cobro'.
-- Adrián: Judith es admin pero Dani (que la ayuda) también, y quiere verse
-- las acciones de Dani "como si fuera un profesor más". Fichas sin precio YA
-- funcionaba así (matriculas.actualizado_por no distingue admin/no-admin) —
-- lo que faltaba era el COBRO en sí (✓ Cobrado y ⚡ Cobro rápido no guardaban
-- quién lo hizo). Ahora sí, en recibos.cobrado_por (se limpia al volver a
-- "↩ Pendiente"). Nuevo aviso de Inicio "Cobros de otro admin", visible SOLO
-- para admins, con el mismo patrón "Hecho por X"/"Marcar visto" que los
-- demás — pero aquí no hay ninguna acción pendiente que hacer, es solo para
-- enterarse. Cubre cobro normal, cobro rápido y pago parcial (recibo_pagos.
-- creado_por, que ya existía) — SOLO cuando el que cobra es admin; los
-- cobros de un profesor normal siguen viéndose donde ya se veían ("Recibos
-- cobrados por enviar"/"Pagos parciales"), no se duplican aquí.
-- Probado en vivo (sesión real de Francis, con modo admin simulado en
-- memoria SOLO para ver la tarjeta — la escritura de "Marcar visto" la
-- bloqueó la RLS de verdad, como debía, al no ser Francis admin de verdad):
-- cobro normal/rápido/parcial de un admin de prueba aparecen con su tipo,
-- importe, cuenta y fecha; el cobro de un profesor NO admin queda fuera;
-- "Marcar visto" quita la fila. Datos de prueba borrados sin residuo.

-- Ficha del alumno: intolerancias, redes sociales, entregado, firmado (29/09/2026).
-- Aplicado en Supabase (mismo apply_migration de arriba):
--   alumnos.intolerancias text (null/vacío = "Ninguna");
--   alumnos.redes_sociales/entregado/firmado boolean not null default false.
-- En la ficha: "Ninguna"/"Escribir" para intolerancias, y 3 checkboxes.
-- Probado en vivo (Francis): guardado y recarga de la ficha, valores
-- correctos en los dos sentidos.

-- Información alumnado: nueva pantalla desde Inicio (29/09/2026).
-- Solo app.js/styles.css, sin cambios de esquema (usa las 4 columnas de
-- arriba). Tarjeta en Inicio (visible a CUALQUIER profesor, no solo admin;
-- cuenta cuántos de tus alumnos activos les falta entregar o firmar).
-- Dentro: misma lista que la pestaña Alumnos (alumnosFiltrados/S.filtros:
-- cada profesor los suyos, con "Toda la academia" para ver el resto), con
-- intolerancias/redes sociales/entregado/firmado en vez de asignaturas.
-- Los 3 booleanos son chips SI/NO que cambian al tocarlos (guardado directo,
-- sin botón de guardar aparte); intolerancias abre un modal pequeño. Como
-- son las mismas columnas de `alumnos` que usa la ficha, cambiar algo aquí o
-- en la ficha es lo mismo — no hay nada que sincronizar aparte.
-- Probado en vivo (Francis): la ficha guarda y esta pantalla lo refleja al
-- momento, y al revés (tocar aquí un chip cambia lo que luego se ve en la
-- ficha), comprobado con updates directos a la base de datos entre medias.

-- Tarjeta "Información alumnado" en Inicio: entregar y firmar por separado (29/09/2026).
-- Solo app.js/styles.css, sin cambios de esquema. Adrián pidió ver los dos
-- números a la vez en el mismo recuadro en vez de un único contador
-- combinado ("por entregar/firmar"): ahora son dos cifras independientes
-- (sinEntregar/sinFirmar) una junto a otra, cada una con su etiqueta; un
-- mismo alumno puede contar en las dos si le falta lo uno y lo otro. Nuevo
-- CSS .pc-num-doble/.pc-num-etq en app/styles.css.

-- Recibo de Miguel García Hernández corregido a mano (30/09/2026, sin publicar nada).
-- La profesora dio de alta a un alumno con "Empieza el próximo mes" (fecha_alta
-- octubre) y generó su recibo a mano desde "Generar recibo": el concepto salió
-- bien ("octubre + Matrícula") porque se escribió a mano, pero el selector de
-- MES (que por defecto marca el mes de HOY, sin mirar empieza_proximo_mes) se
-- quedó en septiembre, así que recibos.periodos guardó ['2026-09'] en vez de
-- ['2026-10']. Riesgo real: el trigger recibo_no_duplicado compara por
-- periodos, así que la facturación real de octubre NO lo habría detectado
-- como ya cobrado y podría haber duplicado el cobro de octubre. Corregido a
-- mano: `update recibos set periodos = array['2026-10'] where id =
-- '6b0f8ce8-22a1-49c3-aa02-f17ce9a6bfec'`. No se tocó ningún otro recibo — se
-- comprobó que era el único alumno con empieza_proximo_mes activo.

-- Entregado/firmado por documento + clases con varias asignaturas +
-- Movimientos profesores (30/09/2026, implementado y PROBADO EN VIVO con la
-- sesión real de Adrián — sin publicar nada, esperando "publica"):
--
-- 1) Ficha del alumno: los antiguos alumnos.entregado/firmado (un único
--    SI/NO cada uno) se sustituyen por 3 documentos independientes, cada uno
--    con su propio entregado/firmado: Circular academia, Redes sociales e
--    Intolerancias — 6 columnas booleanas nuevas (entregado_circular,
--    firmado_circular, entregado_redes, firmado_redes,
--    entregado_intolerancias, firmado_intolerancias). El único dato real que
--    había (Mireia Candela Hidalgo, entregado=true) se migró a
--    entregado_circular=true como mejor estimación — revisable a mano si no
--    era ese documento. "Información alumnado" y la tarjeta de Inicio
--    (sinEntregar/sinFirmar, ahora "falta alguno de los 3") actualizadas.
--
-- 2) Clases: ahora pueden llevar varias asignaturas (ej. un alumno suelto
--    que da Inglés B1 mientras el resto de el grupo da B2 — "+ Añadir
--    asignatura" en el editor de la clase). Nueva tabla clase_asignaturas
--    (clase_id, asignatura_id), clases.asignatura_id (única, not null) se
--    elimina tras migrar los datos existentes uno a uno a la tabla nueva.
--    RLS calcada de clase_horarios/clase_alumnos.
--
-- 3) "Movimientos profesores": pantalla nueva desde Inicio, SOLO visible con
--    profesores.ve_movimientos_profesores=true (hoy: Judith y Adrián — a
--    propósito NO Dani, aunque también sea admin: es precisamente para que
--    Judith vea lo que hace Dani). Una pestaña por profesor (los que dan
--    clases de verdad, mismo criterio que profesoresActivos — los admins
--    puros como Judith/Adrián no salen porque no hay nada que monitorizar
--    de ellos), navegación mes a mes, 6 bloques: cambios de su horario de
--    trabajo, clases añadidas, faltas de alumnos marcadas, alumnos dados de
--    alta, cobros (normal/rápido/parcial, ordenados por apellido del
--    alumno) y horas de alumno modificadas. Es un histórico de consulta —
--    a diferencia de los avisos de Inicio, no se "marca visto" ni desaparece.
--    Nuevo: alumnos.creado_por (quién dio de alta, solo se rellena desde
--    ahora en adelante — los alumnos antiguos quedan en null) y la tabla
--    profesor_horario_cambios (profesor_id, cambiado_por, fecha,
--    resumen_antes, resumen_despues en texto legible tipo "Lunes 16:00–21:00"),
--    con una fila nueva cada vez que se guarda el horario de trabajo y de
--    verdad cambia algo. RLS de profesor_horario_cambios: solo lectura para
--    is_admin() (Dani también es admin y podría leerla directo con SQL si
--    quisiera, pero la pantalla de la app no se la enseña — ve_movimientos_
--    profesores es solo un filtro de UI, no de seguridad a nivel de fila).

-- Motivo real de los WhatsApp "Fallido", guardado pero SIN enseñar en la app (30/09/2026).
-- Adrián preguntó por qué 4 recibos salieron "Fallido" — se vio que la
-- función whatsapp-webhook recibe de Meta el motivo exacto (código/título/
-- mensaje del error) pero lo tiraba sin guardarlo, así que no había forma de
-- saber el porqué. Nueva columna recibos.whatsapp_error (jsonb) donde ahora
-- se guarda ese detalle tal cual lo manda Meta cuando el estado es "failed".
-- A petición expresa de Adrián: NO se muestra en ningún sitio de la app (ni
-- chip, ni tooltip, nada) — es solo para poder consultarlo por SQL cuando
-- Adrián pregunte. Los 4 recibos ya fallidos antes de este cambio se quedan
-- sin ese detalle (Meta no lo vuelve a mandar a toro pasado, no se puede
-- recuperar con retroactividad).
-- Desplegada la función `whatsapp-webhook` (v6) con este cambio. Aviso: al
-- desplegar la v5 se me olvidó pasar verify_jwt=false explícito (el valor
-- por defecto de la herramienta es true) y quedó con verify_jwt=true un par
-- de segundos — en ese estado Meta no habría podido llamar al webhook (le
-- haría falta un JWT de Supabase que no tiene). Corregido en el acto con la
-- v6 (verify_jwt=false, confirmado con una petición GET de prueba: responde
-- 403 desde el código propio, no un 401 del gateway). Ventana real de
-- exposición: un par de segundos entre ambos despliegues: impacto esperado
-- nulo o mínimo (Meta reintenta los webhooks que fallan).

-- "Corregir importe cobrado" — para el descuadre de banco (30/09/2026,
-- implementado y PROBADO EN VIVO con un alumno/recibo de prueba, borrado
-- después). Escenario de Adrián: se cobró un recibo de 130€ pero en el banco
-- solo hay 120€. Hasta ahora no había forma de tocar el importe de un recibo
-- YA cobrado desde la app ("Editar recibo" ✏️ solo sale para pendientes) ni
-- de corregir el Ingreso que ya se había contabilizado (el trigger
-- sincronizar_finanzas_recibo() solo actúa al CAMBIAR de estado, no si el
-- importe cambia estando ya pagado).
--
-- Nuevo botón "💶 Corregir importe" en Recibos, SOLO para
-- profesores.puede_corregir_cobros=true (hoy: Judith y Adrián, igual que
-- ve_movimientos_profesores — a propósito NO Dani). Solo aparece en recibos
-- pagados SIN pagos parciales (recibo_pagos) — esos ya tienen su propio
-- flujo de corrección ("Pago incompleto"). modalCorregirCobro(r): deja
-- cambiar el importe TOTAL (la matrícula, si la lleva, no se toca aquí); al
-- guardar:
--   1. recibos.importe/importe_letras se actualizan y se regenera el PDF.
--   2. El movimiento "Mensualidad" en finanzas_movimientos (el que creó el
--      trigger al cobrarlo) se corrige al nuevo importe — la "Matrícula" no
--      se toca. Si por lo que sea no existiera esa fila, se crea.
--   3. Si el alumno tiene UNA sola matrícula mensual (con varias, no se
--      adivina a cuál corresponde y no se toca nada de la ficha), se ofrece
--      (casilla marcada por defecto, se puede desmarcar) actualizar
--      matriculas.tarifa al resultado de repartir la mensualidad corregida
--      entre los meses que cubra el recibo (recibos.periodos.length).
--   4. Queda constancia en la tabla nueva recibos_correcciones (recibo_id,
--      alumno_id, corregido_por, fecha, importe_antes/después,
--      tarifa_antes/después) — RLS de solo lectura para is_admin().
--
-- Integrado en "Movimientos profesores" como 7º bloque ("Recibos cobrados
-- corregidos"). Como esta acción la hacen Judith/Adrián, que NO dan clases
-- (da_clases=false, quedan fuera de profesoresActivos()), las pestañas de
-- Movimientos profesores ahora son profesoresActivos() + quien tenga
-- puede_corregir_cobros, para que cada uno vea también lo que ha corregido
-- él mismo — el resto de bloques les saldrá casi siempre a 0, es normal.

-- Movimientos profesores: quitar al desarrollador de las pestañas (30/09/2026).
-- Adrián pidió que en "Movimientos profesores" solo salgan Judith y los
-- profesores — él (es_desarrollador=true) no debe aparecer como una pestaña
-- más a vigilar, ni para Judith ni para sí mismo. Cambiado el filtro en
-- renderMovimientosProfesores(): profesoresActivos() + quien tenga
-- puede_corregir_cobros Y NO sea es_desarrollador. Sigue viendo la pantalla
-- entera igual (ve_movimientos_profesores no se toca) — solo deja de tener
-- su propia pestaña dentro.

-- ⚠ Recibos mensuales automáticos DESACTIVADOS DE MOMENTO (30/09/2026).
-- Adrián pidió quitar "los recibos automáticos cada 1 de mes" sin dar más
-- detalle (a revisar con él qué lo motivó). Es el cron job de pg_cron
-- "recibos-mensuales" (jobid 5, `0 6 1 1-6,10-12 *` — las 6:00 UTC del día 1
-- de cada mes salvo jul/ago/sep) que llama a generar_recibos_mensuales().
-- NO se ha borrado el job ni tocado la función, solo se desactivó:
--   select cron.alter_job(job_id := 5, active := false);
-- Así queda fácil de reactivar (select cron.alter_job(job_id := 5, active :=
-- true);) en cuanto se decida seguir. La próxima vez que habría saltado
-- solo era mañana, 1 de octubre — justo a tiempo. IMPORTANTE: mientras esté
-- así, NADIE recibirá su recibo de mensualidad en automático el día 1 —
-- habrá que generarlos a mano (como ya se hace en septiembre) o reactivar el
-- cron antes del día 1 del mes que corresponda.

-- Movimientos profesores: vista "Hoy" + rediseño visual (01/10/2026, sin
-- publicar, PROBADO EN VIVO con capturas reales). Solo app.js/styles.css,
-- sin cambios de esquema (son los mismos datos de siempre, solo cambia cómo
-- se filtran).
-- 1) Nuevo selector "Hoy" / "Este mes" (segmentos, "Hoy" por defecto): "Hoy"
--    filtra los mismos 7 bloques a la fecha de hoy exacta en vez de al mes
--    entero; "Este mes" es el comportamiento de siempre (navegación ‹ mes ›).
--    movimientosDeProfesor(profesorId, filtro) generalizado: antes tomaba
--    un `mes`, ahora toma `{dia}` o `{mes}` — no hace falta guardar nada
--    aparte, en cuanto pasa el día esos mismos movimientos ya están
--    disponibles sin más en "Este mes" (son la misma consulta, solo cambia
--    el filtro de fecha).
-- 2) Rediseño visual: Adrián dijo que estaba "muy blanco y negro, sosa".
--    Los 7 bloques eran listas planas una debajo de otra; ahora son
--    tarjetas de color en una rejilla (.mov-grid/.mov-tarjeta, mismo
--    lenguaje visual que las portada-card de Inicio), cada una con su icono
--    y color: 🕐 azul horario, 📚 morado clases, ⚠️ rojo faltas, ✨ verde
--    altas, 💰 naranja cobros, ⏱️ granate horas, 💶 rosa recibos corregidos.

-- Recibos: agrupar por el mes real del recibo, no por el día de emisión
-- (01/10/2026, sin publicar, PROBADO EN VIVO). Judith avisó de que "octubre
-- está mal contabilizado" con recibos de un mes apareciendo en el filtro del
-- otro. Causa confirmada con datos reales: la pestaña Recibos (y el resumen
-- de Admin Revisor) agrupaban cada recibo por `fecha_emision` (el día que se
-- generó el PDF) en vez de por su periodo de facturación real (`periodos`/
-- lo que dice el concepto) — casi siempre coinciden, pero no cuando se
-- genera con unos días de diferencia:
--   - R-00264 Lea Sánchez Terol, R-00268 Victor Aracil Beltran, R-00270
--     Rayan El Hamoudi Legadi (ya cobrado): los tres son "Septiembre +
--     Matrícula" pero se generaron el 1 de octubre (septiembre se genera a
--     mano, se está poniendo al día) — salían en el filtro de Octubre.
--   - R-00245 Miguel García Hernández: es "Octubre" (empieza el mes que
--     viene) pero se generó el 30 de septiembre — salía en el filtro de
--     Septiembre.
-- Los Ingresos (finanzas_movimientos) NO estaban mal — ahí cada ingreso se
-- fecha por cuándo se cobró de verdad (fecha_pago), que es lo correcto. El
-- lío era solo de visualización en la pestaña Recibos.
-- Arreglo: nuevas mesesDeRecibo(r)/reciboEsDelMes(r, mes) (usan periodos; si
-- un recibo muy antiguo no tiene periodos, caen a fecha_emision como antes).
-- Sustituido claveMes(r.fecha_emision) === mes por reciboEsDelMes(r, mes) en
-- los 4 sitios que agrupaban recibos por mes: mesesConRecibos(), el filtro
-- principal de la pestaña Recibos, la vista por alumno, y el resumen de
-- Admin Revisor. A propósito NO se tocó recibosDeAlumnosEnMismoPaso() (junta
-- hermanos/hermanastros del mismo LOTE de generación para enviar/cobrar
-- juntos — ahí sí interesa la fecha de emisión real, es otra cosa distinta).
-- Verificado con los 4 recibos reales: los 3 de septiembre desaparecen del
-- filtro de octubre y aparecen en el de septiembre (cada uno en su pestaña
-- según su estado — Rayan en "Pagados" por estar ya cobrado); Miguel
-- desaparece de septiembre y aparece en "Pendientes de envío" de octubre.
-- Mismo patrón comprobado en el resumen de Admin Revisor.

-- Ingresos y gastos: agrupar TAMBIÉN por el mes del recibo, no por el día de
-- cobro (01/10/2026, sin publicar, PROBADO EN VIVO). Tras el arreglo
-- anterior, Adrián vio que Ingresos de octubre mostraba 1.290€ cuando
-- debían ser 190€ — comprobado con datos reales: 1.100€ eran 23 recibos de
-- SEPTIEMBRE cobrados hoy (poniéndose al día, septiembre es manual), y solo
-- 190€ (125+65€) eran los dos recibos de verdad de octubre. Decisión
-- explícita de Adrián tras explicarle el tradeoff (esto deja de cuadrar
-- línea a línea con el banco por fecha exacta): "los recibos de septiembre
-- aunque se cobren en otro mes, tienen que irse a las cuentas de
-- septiembre, con los otros meses igual".
-- Nuevas mesesDeMovimiento(m)/movimientoEsDelMes(m, mes): si el movimiento
-- está ligado a un recibo (m.recibo_id — tanto cobro entero como pago
-- parcial), usan mesesDeRecibo() de ESE recibo; sin recibo detrás (gastos
-- sueltos, ajustes manuales…) se quedan con su propia fecha, que es lo
-- único que hay. Sustituido claveMesFecha(m.fecha) por esto en los 4 sitios
-- que agrupaban por mes en Finanzas: totalCategoriaMes(), totalTipoEnMeses(),
-- la lista de cursos con datos, mesesConDatos() de Finanzas, y el desglose
-- de una categoría/mes (modalCategoriaMovimientos). A propósito NO se tocó
-- `fecha` en finanzas_movimientos (ni saldoCuenta(), que no filtra por mes:
-- es un acumulado de siempre) — así que el saldo actual de Efectivo/Banco
-- sigue exactamente igual (comprobado: 1.592,54€ banco / 3.917€ efectivo,
-- mismos números que antes del cambio) y cada movimiento conserva su fecha
-- real de cobro para poder cuadrarlo con el banco mirando la fila en
-- concreto — lo único que cambia es a qué MES se cuenta para el resumen.
-- Verificado en vivo: Ingresos de octubre pasó de 1.290€ a 190€, y al
-- entrar en la categoría "Mensualidad" de octubre solo salen los dos
-- recibos de verdad (R-00266 Pablo 125€, R-00265 Valentina 65€).

-- Corregir importe cobrado: ya no duplica ingresos en recibos cobrados con
-- pagos parciales (05/10/2026, fallo mío en la 1.23.6, detectado a raíz de una
-- pregunta de Adrián sobre un alumno de Judith). R-00274 (Nil Hernández,
-- Octubre) acabó con 150€ en Ingresos (Banco) para un recibo de 65€: había
-- 2 pagos parciales (65 + 20, origen 'automatico_parcial') y Judith pulsó
-- "💶 Corregir importe" (85 → 65). Esa función busca el ingreso de
-- Mensualidad con origen 'automatico'; los recibos cobrados por pagos
-- parciales lo tienen 'automatico_parcial', así que no lo encontró y CREÓ uno
-- nuevo de 65€. El botón solo se ocultaba con importe_parcial > 0, pero al
-- completarse los pagos importe_parcial vuelve a null y el botón reaparecía.
-- Arreglo: el botón (y modalCorregirCobro) se bloquean si el recibo tiene
-- filas en recibo_pagos — esos se corrigen desde "Pago incompleto". Dato
-- corregido: borrado el ingreso duplicado (automatico, 65€, sin creado_por) de
-- R-00274. Repaso de TODOS los recibos pagados (ingresos vs importe): era el
-- único descuadrado. Pendiente de confirmar con Judith si los 20€ del segundo
-- pago parcial de R-00274 se cobraron de verdad (ahora Finanzas suma 85€ para
-- un recibo de 65€).

-- Corregir importe cobrado ahora SÍ funciona con pagos parciales (05/10/2026,
-- probado en vivo con un alumno de prueba, borrado después; sin publicar). A
-- petición de Adrián: "si bajan el precio después, que se reste el resto".
-- Antes (1.23.10) se bloqueaba en recibos cobrados por pagos parciales para
-- no duplicar ingresos; ahora, si el recibo tiene recibo_pagos, al bajar el
-- importe se recorta el sobrante empezando por los últimos pagos: un pago que
-- sobra entero se borra (sus Ingresos se borran en cascada, FK
-- recibo_pago_id ON DELETE CASCADE); si solo sobra parte, se borra y se rehace
-- con lo que quede (el trigger recrea su Ingreso respetando matrícula-primero).
-- No se puede SUBIR por encima de lo ya cobrado (habría que registrar otro
-- pago). Probado: 85€ con pagos 65+20 → 65€ deja pagos 65 e Ingresos 65; 110€
-- con matrícula 45 y pagos 65+45 → 100€ deja pagos 65+35 e Ingresos
-- Matrícula 45 + Mensualidad 20 + 35 = 100.
-- Dato: borrado el pago de 20€ sobrante de R-00274 (Nil Hernández) a petición
-- de Adrián; el recibo queda 65€ / pagos 65€ / Ingresos 65€.

-- Teléfonos incompletos: aviso al guardar y no válido al enviar (05/10/2026,
-- probado en vivo con la ficha real de África Ibañez Moscoso, sin guardar
-- nada). Judith no pudo enviar el recibo de octubre de África porque su
-- teléfono tenía 8 dígitos (63559445, falta uno) y la app no lo detectaba.
-- 1) util.telefonoWa() ahora devuelve '' si el número normalizado no tiene
--    entre 10 y 15 dígitos (el 34 se añade a móviles de 9) — los avisos que ya
--    existían de "sin teléfono válido" (envío individual, en bloque,
--    justificantes) saltan solos; tests nuevos en test/test-pdf.mjs.
-- 2) guardarFicha(): si teléfono/madre/padre no tiene 9 dígitos, sale una
--    confirmación "¿Guardar igualmente?" (no bloquea, por si se apunta a
--    medias). Alumnos activos con teléfono a 8 dígitos hoy: África Ibañez
--    Moscoso (63559445) y Sergio Lario Romero (66733485), por corregir a mano.

-- Cobro rápido también tiene justificante, con opción Papel/WhatsApp
-- (05/10/2026, probado en vivo con un recibo de prueba cobrado de verdad por
-- la interfaz — borrado después; sin publicar). A petición de Adrián:
-- 1) Un cobro rápido (que se salta el envío del RECIBO) ahora aparece en
--    "Justificantes por enviar" Y en "Cobrados", igual que un cobrado normal,
--    hasta que se le dé el justificante. Quitado `!r.cobro_rapido` /
--    `|| r.cobro_rapido` de: pestaña Recibos (pagadosPorEnviar), resumen de
--    Admin Revisor (pagadosPorEnviar/cobrados) y el aviso de Inicio "Recibos
--    cobrados por enviar" (pagadosPorEnviarParaAdmin). Aviso: los cobros
--    rápidos ANTERIORES (los de hoy y de días pasados) también pasan a salir
--    como "por enviar" hasta que se les dé justificante.
-- 2) Nuevo botón "📤 Justificante" en cada recibo cobrado sin justificante
--    (modalJustificantePago): "📄 Papel" abre el PDF PAGADO para imprimirlo y
--    lo marca como dado; "💬 Enviar por WhatsApp" abre el envío de siempre
--    (modalEnvioMasivo con 1, con confirmación). "Seleccionar todos" + "Enviar
--    seleccionados" no cambia: manda todo por WhatsApp (ahora incluye los
--    cobros rápidos, que ya están en esa lista).
-- 3) Nueva columna recibos.justificante_papel (boolean): el papel reutiliza
--    fecha_envio_whatsapp_pago/envio_pago_por para salir de "por enviar" (y
--    para el "Hecho por X" del otro admin), y este flag solo cambia el texto
--    ("Cobro rápido · justificante en papel" / "Dado en papel por X" en el
--    aviso). "↩ Pendiente" lo resetea. estadoRecibo(): COBRO RÁPIDO · por
--    enviar → Cobro rápido y enviado / en papel.

-- Recibos de hermanos: solo se juntan si facturan el MISMO MES (19/11/2026,
-- sin publicar en desktop). Antes se juntaban por mes de EMISIÓN: un recibo
-- de octubre generado en noviembre se unía al de noviembre del hermano y, al
-- cobrar uno, se daba por cobrado el otro. Ahora `mismosMesesDeRecibo()`
-- (src/lib/util.js, con tests) compara los periodos del recibo.

-- Panel de "Movimientos" en Inicio (19/11/2026, sin publicar). Aplicado en
-- Supabase como migraciones `actividad_profesores` y `realtime_clase_asignaturas`:
-- 1) Tabla `actividad` (profesor_id, tipo, alumno_id, detalle, importe, fecha):
--    lo que hace cada profesor y no queda guardado ya en otra tabla (baja de
--    alumno, baja de asignatura/reactivación hechas por un admin, recibo
--    eliminado o vuelto a pendiente, recibo enviado por WhatsApp, ficha o
--    documentos editados). RLS: cada uno inserta solo a su nombre y lee lo
--    suyo; quien tenga profesores.ve_movimientos_profesores (función
--    puede_ver_movimientos()) lee todo. No se edita ni se borra. En
--    supabase_realtime. El resto de movimientos (cobros, pagos parciales,
--    altas, faltas, horas, clases, recibos generados/corregidos, justificantes,
--    horario de trabajo, gastos manuales) se lee de las tablas de siempre.
-- 2) profesor_horario_cambios_select: ahora también la ve su autor / el
--    profesor afectado (antes solo admin), para "Mis movimientos".
-- 3) FALLO ARREGLADO: la app escuchaba cambios en tiempo real de
--    clase_asignaturas (desde la 1.23.6) pero esa tabla NO estaba en la
--    publicación supabase_realtime, y con una sola así el canal entero dejaba
--    de entregar cambios — ningún ordenador veía lo de los demás sin reiniciar.
--    Añadida: `alter publication supabase_realtime add table clase_asignaturas`.
--    REGLA: toda tabla de TABLAS_TIEMPO_REAL (src/app.js) tiene que estar en
--    la publicación.

-- Pestaña "Mensajes" (solo admin: Judith, Dani y el desarrollador) — 19/11/2026,
-- sin publicar. Mensajes sueltos por WhatsApp con plantillas de Meta
-- (migración `mensajes_whatsapp`):
-- 1) mensajes_plantillas (tipo PK, titulo, descripcion, categoria
--    marketing/utility, nombre_meta, idioma, cuerpo con {{n}}, variables,
--    ejemplos, lleva_pdf, activa, activada_por/en). Sembrada con 4 tipos:
--    felicitacion_navidad, error_justificante_pago, recibo_importe_de_mas,
--    recibo_importe_de_menos. TODAS nacen con activa = false: no se envía nada
--    hasta que cada plantilla esté creada y APROBADA en Meta y un admin la
--    marque activa desde la propia pestaña. RLS: solo admin (select/update).
-- 2) mensajes_whatsapp: historial por destinatario (estado enviado/error, error
--    de Meta, id de mensaje). RLS: solo admin (select/insert propio).
-- 3) Edge function NUEVA `enviar-mensaje` (verify_jwt = true, solo admin), aparte
--    de `enviar-whatsapp` para no tocar lo de los recibos. Lee la plantilla de
--    la tabla, se niega (409) si no está activa, comprueba nº de datos y PDF y
--    llama a la API de Meta. Fuente: supabase/functions/enviar-mensaje.
--    Probado: sin sesión 401; plantilla inactiva 409; tipo inexistente 404; y
--    el circuito entero (confirmación, progreso, error de Meta, historial) con
--    una plantilla activada un momento con un nombre inexistente en Meta
--    (#132001, no se entrega nada) — luego revertido. El ÉXITO real contra Meta
--    no se ha podido probar sin plantillas aprobadas.
-- 4) Los envíos se anotan también en `actividad` (tipo 'mensaje', categoría
--    "Mensajes" del panel de movimientos). No hay seguimiento de entregado/leído
--    (el webhook solo conoce los recibos): "enviado" = aceptado por Meta.

-- Alumno que solo va ALGUNOS días de una clase (19/11/2026, sin publicar; lo pidió
-- un profesor: la clase se da lunes y miércoles pero hay alumnos que solo van uno).
-- Migración `clase_alumnos_dias_semana`:
-- 1) clase_alumnos.dias_semana smallint[] (NULL = todos los días de la clase, lo
--    de siempre; nada de lo existente cambia). CHECK: al menos un día y solo 1-7.
-- 2) check_conflicto_alumno() y check_conflicto_horario() (choques de horario
--    de un alumno entre clases) ahora solo cuentan los días que el alumno va de
--    verdad a cada clase. Probado dentro de una transacción que se deshizo:
--    clase de lun+mié con el alumno solo el lunes NO choca con otra suya del
--    miércoles; con todos los días o solo el miércoles SÍ choca; día 9 rechazado.
-- 3) App (src/lib/clases.js, con tests): en el editor de la clase, cada alumno
--    marcado muestra "Va: Lun Mié…" (botones por día, mínimo uno); el pase de
--    lista de la ficha de la clase solo enseña a quien viene ese día ("No viene
--    este día: …"); las plazas libres/ocupadas del Horario cuentan por sesión; y
--    el aforo y "lleno" son por sesión (el día con más gente). Las versiones
--    antiguas de la app ignoran la columna (verían al alumno en todos los días).
-- (19/11/2026, corrección del mismo cambio) Los días de cada alumno NO se tocan en el
-- editor de la clase (vuelve a ser el de siempre, una lista con casillas), sino en
-- la FICHA de la clase (al pulsarla), junto a cada alumno: pastillas "✓ Lun ✓ Mié";
-- tocar un día lo marca "✕ Mié" (tachado, rojo = NO va ese día) y se guarda al
-- momento; volver a tocarlo lo deshace; mínimo un día. El que no viene el día
-- elegido sale atenuado con "No viene este día" y sin botón de falta. Guardar
-- el editor conserva los días ya marcados. Migración `clase_alumnos_dias_update`:
-- el trigger de choques también se dispara al CAMBIAR dias_semana (solo comprueba
-- los días que se AÑADEN, para no bloquear a quien ya tuviera un choque antiguo);
-- probado en transacción deshecha (añadir día que choca: rechazado; sin choque:
-- permitido; quitar días: siempre permitido).

-- TALLERES (29/11/2026, sin publicar; lo pidió la jefa). Migración `talleres`:
-- apartado APARTE de `recibos` (a propósito: esa tabla da por hecho que un recibo
-- de un mes es la mensualidad — trigger de duplicados, "sin recibo del mes",
-- ingreso como Mensualidad, hermanos). Tablas nuevas, solo admin (RLS) y en
-- supabase_realtime: talleres (tipos: Navidad, Lego…), taller_alumnos (niños que
-- SOLO van a talleres; no cuentan como alumnos) y taller_recibos (cada apuntado
-- es un recibo con todas sus semanas = el lunes de cada una; precio y descuento a
-- mano; numeración propia T-00001). finanzas_movimientos.taller_recibo_id + trigger
-- sincronizar_finanzas_taller: al cobrar, ingreso "Talleres" con la fecha de
-- COBRO en hora de España (31/12 a las 00:30 locales cuenta en enero); se quita
-- al volver a pendiente o borrar. Probado en transacción deshecha y en la app con
-- datos ZZ (borrados; numeración reiniciada: el primero será T-00001). No se ha
-- tocado nada de recibos, sus triggers ni la función enviar-whatsapp.
-- App: pestaña Talleres (admin), filtro "Talleres" en Alumnos y en la ficha,
-- sección en Admin Revisor y en Movimientos; PDF propio con la marca
-- (generarReciboTallerPdf); lib/talleres.js con tests. WhatsApp con las
-- plantillas aprobadas: enviar_recibo dice "el recibo del mes de {{2}}", así que
-- se manda "diciembre-enero (Taller Navidad, 1 semana)"; recibo_pagado dice "tu
-- pago correspondiente de {{2}}" y lleva el concepto. SIN PROBAR un envío real.
-- La función enviar-mensaje tiene además accion:'plantillas' (solo admin, solo
-- lectura) para ver el texto y estado de las plantillas en Meta.

-- TALLERES, 2ª vuelta (29/11/2026, sin publicar). Migración
-- `talleres_apuntar_sin_recibo_y_fechas`, a petición de Adrián/jefa:
-- 1) Apuntar ya NO crea el recibo. referencia deja de ser identity y es nula
--    hasta generar; recibo_generado_en/por; trigger numerar_recibo_taller pone el
--    número (secuencia propia) al generarlo y no deja inventarlo ni cambiarlo; no
--    se puede cobrar sin recibo.
-- 2) Fechas en un calendario dibujado: taller_recibos.tramos jsonb
--    [{desde,hasta}] (uno o varios; `semanas` se deriva de ellos) y
--    talleres.fecha_desde/fecha_hasta opcionales (se proponen al apuntar).
-- Probado en transacción deshecha y en la app (datos ZZ borrados; secuencia en 1).
-- App: talleres en TARJETAS, dentro una ficha por apuntado con pasos
-- Apuntado → Recibo → Cobrado y "Generar recibos que faltan"; textos "alumno o
-- alumna de talleres"; sin ejemplos en la casilla del nombre.

-- TALLERES, 3ª vuelta (29/11/2026, sin publicar):
-- 1) Migración `talleres_sin_alumno_repetido`: trigger impedir_taller_repetido
--    (el mismo alumno no puede estar dos veces en el MISMO taller los mismos
--    días; en otro taller sí) con bloqueo por alumno+taller; índice único de
--    nombre en taller_alumnos. Probado en transacción deshecha.
--    En la app, además: sus días cogidos salen rayados en el calendario y no se
--    pueden elegir ni pasar por encima; no deja recrear como "solo talleres" a
--    alguien que ya está (en esas listas o en la academia).
-- 2) "Generar todos los recibos (n)" visible en cada taller con 1 o más sin recibo.
-- 3) Vista "Control" (por taller y general): recibo · enviado · pagado ·
--    justificante de cada uno, contadores que filtran, y en cada tarjeta
--    "Han pagado x de n" y lo que falta.

-- TALLERES, 4ª vuelta (29/11/2026, sin publicar): cobro rápido, pago
-- incompleto y cobrado, igual que en los recibos de la academia. Migración
-- `talleres_cobro_rapido_y_pagos_parciales`:
--  - taller_recibos.cobro_rapido e importe_parcial (siempre menor que importe).
--  - Tabla taller_pagos (solo admin, en supabase_realtime) y
--    finanzas_movimientos.taller_pago_id (en cascada).
--  - Cada pago crea su ingreso "Talleres" ('automatico_parcial') con la fecha
--    del pago. Al dar por cobrado algo que iba a plazos, la PROPIA base de datos
--    anota el último pago por lo que faltaba (la app solo hace un update).
--  - Volver a pendiente borra los pagos y sus ingresos en el mismo paso.
--  - Bloqueado en la base de datos: pago sin recibo generado, sobre algo ya
--    cobrado o que llegue al total; cambiar el importe o la fecha de un pago;
--    quitar un pago de algo cobrado; quitar del taller a quien tenga pagos.
--  - sincronizar_finanzas_taller reescrita (con pagos no crea el ingreso único).
-- Probado en transacción deshecha (17 casos) y en la app con datos ZZ, borrados
-- después. El justificante parcial usa la plantilla pagado_parcial, cuyo texto
-- dice "pendientes de este mes". SIN PROBAR un envío real.
-- PUBLICADO en la 1.23.14 (todo lo de TALLERES de arriba). Antes, Adrián probó
-- el envío real por WhatsApp del recibo y del justificante de un taller; el del
-- pago parcial sigue sin probar. Datos de prueba borrados (numeración en 1).

-- 1.23.15 (09/12/2026; lo pidió el jefe): al cobrar a un hermano ya no se cobran
-- todos a la fuerza. "✓ Cobrado", "⚡ Cobro rápido" y "↩ Pendiente" enseñan la
-- lista de hermanos del mismo mes con casillas (todos marcados de entrada) y el
-- total; solo se toca lo marcado. Sin cambios en la base de datos.
-- 1.23.16: en "Cobrado" de un recibo con pagos parciales, la ventana enseña solo
-- lo que falta (antes ponía el total, aunque solo se anotaba el resto).

-- ============================================================================
-- MENSAJES: vídeo, plantillas nuevas y estados de entrega (23/12/2026)
-- ============================================================================
--  - `mensajes_cabecera_video`: mensajes_plantillas + lleva_video, video_ruta,
--    video_media_id, video_media_en; bucket privado `mensajes` (16 MB, mp4) con
--    lectura y subida solo para admin. enviar-mensaje sube el vídeo a Meta y
--    reutiliza el id 25 días.
--  - Datos: activadas felicitacion_navidad, recibo_enviado_por_error,
--    recibo_cantidad_incorrecta y justificante_enviado_por_error (mismos nombres
--    que en Meta).
--  - `mensajes_titulo_y_pie_de_vista_previa`: titulo_mensaje y pie, solo para
--    que la vista previa se vea como la plantilla aprobada.
--  - `mensajes_estados_de_entrega`: tabla mensajes_estados (wamid, estado, error;
--    select solo admin) y función registrar_estado_mensaje (solo service_role,
--    el estado no retrocede). whatsapp-webhook la usa cuando el aviso no es de
--    un recibo. mensajes_whatsapp y mensajes_estados, en supabase_realtime.
--    Lo enviado antes de esto se queda en "enviado": sus avisos se descartaron.
