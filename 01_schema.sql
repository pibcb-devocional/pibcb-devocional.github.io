-- ═══════════════════════════════════════════════════════════════════════════
--  Devocional PIBCB — Banco de dados (Supabase / PostgreSQL)
--  Rode este arquivo inteiro no Supabase: Dashboard → SQL Editor → New query
-- ═══════════════════════════════════════════════════════════════════════════
--
--  Modelo de acesso
--  ────────────────
--  • PESSOA (members): dona do progresso, das notas e da sequência.
--  • APARELHO (devices): cada celular entra com login anônimo do Supabase
--    (auth.uid() = id do aparelho) e envia uma solicitação ('pending').
--  • O gerenciador aprova o aparelho criando uma pessoa nova OU vinculando-o
--    a uma pessoa já existente (troca de celular, reinstalação, 2º aparelho).
--    Assim o histórico continua de onde parou.
--  • Tudo é garantido por Row Level Security no banco.
-- ═══════════════════════════════════════════════════════════════════════════

-- ─── Gerenciadores ─────────────────────────────────────────────────────────
create table if not exists public.admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- ─── Pessoas ───────────────────────────────────────────────────────────────
create table if not exists public.members (
  id           uuid primary key default gen_random_uuid(),
  display_name text not null check (char_length(display_name) between 2 and 80),
  contact      text check (contact is null or char_length(contact) <= 120),
  created_at   timestamptz not null default now()
);

-- ─── Aparelhos (solicitações de acesso) ────────────────────────────────────
create table if not exists public.devices (
  id            uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  display_name  text not null check (char_length(display_name) between 2 and 80),
  contact       text check (contact is null or char_length(contact) <= 120),
  device_label  text check (device_label is null or char_length(device_label) <= 120),
  status        text not null default 'pending'
                  check (status in ('pending', 'approved', 'blocked')),
  requested_at  timestamptz not null default now(),
  decided_at    timestamptz,
  last_seen_at  timestamptz
);
alter table public.devices add column if not exists
  member_id uuid references public.members (id) on delete cascade;
create index if not exists idx_devices_status on public.devices (status);
create index if not exists idx_devices_member on public.devices (member_id);

-- ─── Funções auxiliares ────────────────────────────────────────────────────
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

-- Pessoa do aparelho logado (só se aprovado e vinculado)
create or replace function public.my_member_id()
returns uuid language sql stable security definer set search_path = public as $$
  select member_id from public.devices
   where id = auth.uid() and status = 'approved' and member_id is not null;
$$;

create or replace function public.is_approved()
returns boolean language sql stable security definer set search_path = public as $$
  select public.my_member_id() is not null;
$$;

create or replace function public.touch_device()
returns void language sql security definer set search_path = public as $$
  update public.devices set last_seen_at = now() where id = auth.uid();
$$;

create or replace function public.devices_on_decision()
returns trigger language plpgsql as $$
begin
  if new.status is distinct from old.status then
    new.decided_at := now();
  end if;
  return new;
end $$;

drop trigger if exists trg_devices_decision on public.devices;
create trigger trg_devices_decision before update on public.devices
  for each row execute function public.devices_on_decision();

-- Aprova um aparelho: p_member nulo = cria pessoa nova; senão vincula à existente.
-- Também serve para mover um aparelho já aprovado para outra pessoa.
create or replace function public.approve_device(p_device uuid, p_member uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_member uuid;
  d public.devices%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Apenas o gerenciador pode aprovar aparelhos';
  end if;
  select * into d from public.devices where id = p_device;
  if not found then raise exception 'Aparelho não encontrado'; end if;

  if p_member is null then
    insert into public.members (display_name, contact)
      values (d.display_name, d.contact) returning id into v_member;
  else
    select id into v_member from public.members where id = p_member;
    if v_member is null then raise exception 'Pessoa não encontrada'; end if;
  end if;

  update public.devices set member_id = v_member, status = 'approved' where id = p_device;
  return v_member;
end $$;

-- ─── Conteúdo: devocionais ─────────────────────────────────────────────────
create table if not exists public.devotionals (
  id            bigint generated always as identity primary key,
  title         text not null,
  subtitle      text,
  verse_ref     text,
  verse_text    text,
  image_url     text,
  theme_color   text not null default '#8B5E3C',
  sections      jsonb not null default '[]'::jsonb check (jsonb_typeof(sections) = 'array'),
  checklist     jsonb not null default '[]'::jsonb check (jsonb_typeof(checklist) = 'array'),
  prayer        text,
  publish_date  date unique,
  position      int not null default 0,
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table if not exists public.routine_items (
  id         bigint generated always as identity primary key,
  period     text not null check (period in ('morning', 'day', 'night')),
  text       text not null check (char_length(text) between 2 and 200),
  position   int not null default 0,
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

-- ─── Progresso (por PESSOA) ────────────────────────────────────────────────
create table if not exists public.progress (
  member_id  uuid not null default public.my_member_id() references public.members (id) on delete cascade,
  day        date not null,
  item_key   text not null check (char_length(item_key) <= 60),
  checked    boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (member_id, day, item_key)
);

create table if not exists public.day_log (
  member_id     uuid not null default public.my_member_id() references public.members (id) on delete cascade,
  day           date not null,
  devotional_id bigint references public.devotionals (id) on delete set null,
  done          int not null default 0 check (done >= 0),
  total         int not null default 0 check (total >= 0),
  updated_at    timestamptz not null default now(),
  primary key (member_id, day)
);
create index if not exists idx_day_log_day on public.day_log (day);

create table if not exists public.notes (
  member_id  uuid not null default public.my_member_id() references public.members (id) on delete cascade,
  day        date not null,
  content    text not null default '' check (char_length(content) <= 10000),
  updated_at timestamptz not null default now(),
  primary key (member_id, day)
);

-- ═══════════════════════════════════════════════════════════════════════════
--  Row Level Security
-- ═══════════════════════════════════════════════════════════════════════════
alter table public.admins        enable row level security;
alter table public.members       enable row level security;
alter table public.devices       enable row level security;
alter table public.devotionals   enable row level security;
alter table public.routine_items enable row level security;
alter table public.progress      enable row level security;
alter table public.day_log       enable row level security;
alter table public.notes         enable row level security;

drop policy if exists admins_self on public.admins;
create policy admins_self on public.admins for select to authenticated
  using (user_id = auth.uid());

-- members: a pessoa vê o próprio cadastro; admin gerencia tudo
drop policy if exists members_self on public.members;
create policy members_self on public.members for select to authenticated
  using (id = public.my_member_id() or public.is_admin());
drop policy if exists members_admin on public.members;
create policy members_admin on public.members for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- devices
drop policy if exists devices_select on public.devices;
create policy devices_select on public.devices for select to authenticated
  using (id = auth.uid() or public.is_admin());
drop policy if exists devices_request on public.devices;
create policy devices_request on public.devices for insert to authenticated
  with check (id = auth.uid() and status = 'pending' and decided_at is null and member_id is null);
drop policy if exists devices_admin_update on public.devices;
create policy devices_admin_update on public.devices for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists devices_admin_delete on public.devices;
create policy devices_admin_delete on public.devices for delete to authenticated
  using (public.is_admin());

-- conteúdo
drop policy if exists devotionals_read on public.devotionals;
create policy devotionals_read on public.devotionals for select to authenticated
  using ((active and public.is_approved()) or public.is_admin());
drop policy if exists devotionals_admin on public.devotionals;
create policy devotionals_admin on public.devotionals for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists routine_read on public.routine_items;
create policy routine_read on public.routine_items for select to authenticated
  using ((active and public.is_approved()) or public.is_admin());
drop policy if exists routine_admin on public.routine_items;
create policy routine_admin on public.routine_items for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- progresso: da própria pessoa; admin só lê (notas nem isso)
drop policy if exists progress_own on public.progress;
create policy progress_own on public.progress for all to authenticated
  using (member_id = public.my_member_id()) with check (member_id = public.my_member_id());
drop policy if exists progress_admin_read on public.progress;
create policy progress_admin_read on public.progress for select to authenticated
  using (public.is_admin());

drop policy if exists day_log_own on public.day_log;
create policy day_log_own on public.day_log for all to authenticated
  using (member_id = public.my_member_id()) with check (member_id = public.my_member_id());
drop policy if exists day_log_admin_read on public.day_log;
create policy day_log_admin_read on public.day_log for select to authenticated
  using (public.is_admin());

drop policy if exists notes_own on public.notes;
create policy notes_own on public.notes for all to authenticated
  using (member_id = public.my_member_id()) with check (member_id = public.my_member_id());

-- ─── Permissões da API (só "authenticated"; RLS filtra as linhas) ──────────
revoke all on public.admins, public.members, public.devices, public.devotionals, public.routine_items,
              public.progress, public.day_log, public.notes from anon;
grant usage on schema public to authenticated;
grant select on public.admins to authenticated;
grant select, insert, update, delete on public.members, public.devices, public.devotionals,
              public.routine_items, public.progress, public.day_log, public.notes to authenticated;
grant usage, select on all sequences in schema public to authenticated;

revoke all on function public.touch_device() from public, anon;
revoke all on function public.approve_device(uuid, uuid) from public, anon;
grant execute on function public.touch_device(), public.approve_device(uuid, uuid) to authenticated;
grant execute on function public.is_admin(), public.is_approved(), public.my_member_id() to authenticated;

-- ─── Visão do painel: pessoas + atividade ─────────────────────────────────
drop view if exists public.device_overview;
create or replace view public.member_overview with (security_invoker = true) as
select m.*,
       (select max(l.day) from public.day_log l where l.member_id = m.id) as last_day,
       (select count(*) from public.day_log l where l.member_id = m.id and l.done > 0) as active_days,
       (select count(*) from public.day_log l where l.member_id = m.id and l.total > 0 and l.done >= l.total) as full_days,
       (select count(*) from public.devices d where d.member_id = m.id) as device_count,
       (select max(d.last_seen_at) from public.devices d where d.member_id = m.id) as last_seen_at
from public.members m;
revoke all on public.member_overview from anon;
grant select on public.member_overview to authenticated;
