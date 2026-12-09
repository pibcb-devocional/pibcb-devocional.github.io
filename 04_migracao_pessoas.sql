-- ═══════════════════════════════════════════════════════════════════════════
--  Migração: progresso por PESSOA (permite vincular vários aparelhos)
--  Só é necessária em bancos criados com a versão anterior (progresso por
--  aparelho). Rode este arquivo e, em seguida, o 01_schema.sql atualizado.
--
--  PRESERVA os dados: aparelhos aprovados com o mesmo contato (ou, sem
--  contato, o mesmo nome) viram UMA pessoa, e o progresso/notas de todos os
--  aparelhos dela são unificados.
-- ═══════════════════════════════════════════════════════════════════════════

-- 1) Pessoas e vínculo
create table if not exists public.members (
  id           uuid primary key default gen_random_uuid(),
  display_name text not null check (char_length(display_name) between 2 and 80),
  contact      text check (contact is null or char_length(contact) <= 120),
  created_at   timestamptz not null default now()
);
alter table public.devices add column if not exists
  member_id uuid references public.members (id) on delete cascade;

do $$
declare r record; v uuid;
begin
  for r in
    select lower(trim(coalesce(nullif(trim(contact), ''), display_name))) as k,
           (array_agg(display_name order by requested_at))[1] as dn,
           (array_agg(contact order by requested_at))[1] as ct,
           min(requested_at) as first_at
      from public.devices
     where status = 'approved' and member_id is null
     group by 1
  loop
    insert into public.members (display_name, contact, created_at)
      values (r.dn, r.ct, r.first_at) returning id into v;
    update public.devices set member_id = v
     where status = 'approved' and member_id is null
       and lower(trim(coalesce(nullif(trim(contact), ''), display_name))) = r.k;
  end loop;
end $$;

-- 2) Função usada como padrão nas novas tabelas
create or replace function public.my_member_id()
returns uuid language sql stable security definer set search_path = public as $$
  select member_id from public.devices
   where id = auth.uid() and status = 'approved' and member_id is not null;
$$;

-- 3) Converte progresso/notas (só se o banco ainda estiver no formato antigo)
do $$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'progress' and column_name = 'device_id') then
    raise notice 'Banco já está no formato por pessoa — nada a converter.';
    return;
  end if;

  create temp table tmp_progress as
    select d.member_id, p.day, p.item_key, bool_or(p.checked) as checked, max(p.updated_at) as updated_at
      from public.progress p join public.devices d on d.id = p.device_id
     where d.member_id is not null group by 1, 2, 3;
  create temp table tmp_daylog as
    select distinct on (d.member_id, l.day) d.member_id, l.day, l.devotional_id, l.total, l.updated_at
      from public.day_log l join public.devices d on d.id = l.device_id
     where d.member_id is not null
     order by d.member_id, l.day, l.done desc, l.updated_at desc;
  create temp table tmp_notes as
    select d.member_id, n.day, string_agg(distinct nullif(trim(n.content), ''), E'\n\n') as content,
           max(n.updated_at) as updated_at
      from public.notes n join public.devices d on d.id = n.device_id
     where d.member_id is not null group by 1, 2;

  drop view  if exists public.device_overview;
  drop view  if exists public.member_overview;
  drop table public.progress;
  drop table public.day_log;
  drop table public.notes;

  create table public.progress (
    member_id  uuid not null default public.my_member_id() references public.members (id) on delete cascade,
    day        date not null,
    item_key   text not null check (char_length(item_key) <= 60),
    checked    boolean not null default true,
    updated_at timestamptz not null default now(),
    primary key (member_id, day, item_key)
  );
  create table public.day_log (
    member_id     uuid not null default public.my_member_id() references public.members (id) on delete cascade,
    day           date not null,
    devotional_id bigint references public.devotionals (id) on delete set null,
    done          int not null default 0 check (done >= 0),
    total         int not null default 0 check (total >= 0),
    updated_at    timestamptz not null default now(),
    primary key (member_id, day)
  );
  create table public.notes (
    member_id  uuid not null default public.my_member_id() references public.members (id) on delete cascade,
    day        date not null,
    content    text not null default '' check (char_length(content) <= 10000),
    updated_at timestamptz not null default now(),
    primary key (member_id, day)
  );

  insert into public.progress (member_id, day, item_key, checked, updated_at)
    select member_id, day, item_key, checked, updated_at from tmp_progress;
  insert into public.day_log (member_id, day, devotional_id, done, total, updated_at)
    select t.member_id, t.day, t.devotional_id,
           least(t.total, (select count(*) from tmp_progress p where p.member_id = t.member_id and p.day = t.day and p.checked)),
           t.total, t.updated_at
      from tmp_daylog t;
  insert into public.notes (member_id, day, content, updated_at)
    select member_id, day, left(content, 10000), updated_at from tmp_notes where content is not null;

  drop table tmp_progress; drop table tmp_daylog; drop table tmp_notes;
end $$;

-- Agora rode o 01_schema.sql completo (políticas, permissões e funções).
