-- ═══════════════════════════════════════════════════════════════════════════
--  Devocional PIBCB — Banco de dados (Supabase / PostgreSQL)
--  Rode este arquivo inteiro no Supabase: Dashboard → SQL Editor → New query
-- ═══════════════════════════════════════════════════════════════════════════
--
--  Modelo de acesso
--  ────────────────
--  • Cada celular entra com "login anônimo" do Supabase. Isso cria um usuário
--    único para aquele aparelho (auth.uid()), guardado no próprio celular.
--    Esse UID é o "ID do aparelho".
--  • O aparelho envia uma solicitação (tabela devices, status = 'pending').
--  • O gerenciador (usuário com e-mail/senha listado em public.admins) aprova
--    ou bloqueia. Só aparelhos 'approved' leem devocionais e salvam progresso.
--  • Tudo é garantido por Row Level Security no banco — não depende do app.
-- ═══════════════════════════════════════════════════════════════════════════

-- ─── Gerenciadores ─────────────────────────────────────────────────────────
create table if not exists public.admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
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

-- ─── Funções auxiliares usadas pelas políticas ─────────────────────────────
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

create or replace function public.is_approved()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.devices where id = auth.uid() and status = 'approved');
$$;

-- Atualiza "último acesso" do próprio aparelho (sem dar permissão de UPDATE geral)
create or replace function public.touch_device()
returns void language sql security definer set search_path = public as $$
  update public.devices set last_seen_at = now() where id = auth.uid();
$$;

-- Ao aprovar/bloquear, registra a data da decisão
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

-- ─── Conteúdo: devocionais ─────────────────────────────────────────────────
--  sections  = [{"icon":"📖","title":"Reflexão do Dia","text":"..."}]
--  checklist = ["Li e meditei em ...", "..."]
--  publish_date preenchida → aparece exatamente nessa data.
--  publish_date vazia      → entra na rotação diária (ordem por "position").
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

-- ─── Conteúdo: checklists fixos da rotina (manhã / dia / noite) ────────────
create table if not exists public.routine_items (
  id         bigint generated always as identity primary key,
  period     text not null check (period in ('morning', 'day', 'night')),
  text       text not null check (char_length(text) between 2 and 200),
  position   int not null default 0,
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

-- ─── Progresso do usuário ──────────────────────────────────────────────────
--  item_key: 'routine:<id>' ou 'study:<devotional_id>:<índice>'
create table if not exists public.progress (
  device_id  uuid not null default auth.uid() references public.devices (id) on delete cascade,
  day        date not null,
  item_key   text not null check (char_length(item_key) <= 60),
  checked    boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (device_id, day, item_key)
);

-- Resumo por dia (alimenta histórico, sequência e o painel do gerenciador)
create table if not exists public.day_log (
  device_id     uuid not null default auth.uid() references public.devices (id) on delete cascade,
  day           date not null,
  devotional_id bigint references public.devotionals (id) on delete set null,
  done          int not null default 0 check (done >= 0),
  total         int not null default 0 check (total >= 0),
  updated_at    timestamptz not null default now(),
  primary key (device_id, day)
);

create table if not exists public.notes (
  device_id  uuid not null default auth.uid() references public.devices (id) on delete cascade,
  day        date not null,
  content    text not null default '' check (char_length(content) <= 10000),
  updated_at timestamptz not null default now(),
  primary key (device_id, day)
);

create index if not exists idx_devices_status on public.devices (status);
create index if not exists idx_day_log_day on public.day_log (day);

-- ═══════════════════════════════════════════════════════════════════════════
--  Row Level Security
-- ═══════════════════════════════════════════════════════════════════════════
alter table public.admins        enable row level security;
alter table public.devices       enable row level security;
alter table public.devotionals   enable row level security;
alter table public.routine_items enable row level security;
alter table public.progress      enable row level security;
alter table public.day_log       enable row level security;
alter table public.notes         enable row level security;

-- admins: cada um só enxerga a si mesmo (o app usa isso para saber se é admin)
drop policy if exists admins_self on public.admins;
create policy admins_self on public.admins for select to authenticated
  using (user_id = auth.uid());

-- devices
drop policy if exists devices_select on public.devices;
create policy devices_select on public.devices for select to authenticated
  using (id = auth.uid() or public.is_admin());

drop policy if exists devices_request on public.devices;
create policy devices_request on public.devices for insert to authenticated
  with check (id = auth.uid() and status = 'pending' and decided_at is null);

drop policy if exists devices_admin_update on public.devices;
create policy devices_admin_update on public.devices for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists devices_admin_delete on public.devices;
create policy devices_admin_delete on public.devices for delete to authenticated
  using (public.is_admin());

-- devotionals / routine_items: leitura p/ aprovados, escrita p/ admin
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

-- progress / day_log / notes: o próprio aparelho aprovado; admin só lê
drop policy if exists progress_own on public.progress;
create policy progress_own on public.progress for all to authenticated
  using (device_id = auth.uid() and public.is_approved())
  with check (device_id = auth.uid() and public.is_approved());

drop policy if exists progress_admin_read on public.progress;
create policy progress_admin_read on public.progress for select to authenticated
  using (public.is_admin());

drop policy if exists day_log_own on public.day_log;
create policy day_log_own on public.day_log for all to authenticated
  using (device_id = auth.uid() and public.is_approved())
  with check (device_id = auth.uid() and public.is_approved());

drop policy if exists day_log_admin_read on public.day_log;
create policy day_log_admin_read on public.day_log for select to authenticated
  using (public.is_admin());

-- Notas são pessoais: nem o gerenciador lê.
drop policy if exists notes_own on public.notes;
create policy notes_own on public.notes for all to authenticated
  using (device_id = auth.uid() and public.is_approved())
  with check (device_id = auth.uid() and public.is_approved());

-- Permissões da API (explícitas: funcionam mesmo com o "auto-grant" do Supabase desligado).
-- Só o papel "authenticated" (aparelhos e gerenciador logados) acessa; RLS filtra as linhas.
revoke all on public.admins, public.devices, public.devotionals, public.routine_items,
              public.progress, public.day_log, public.notes from anon;
grant usage on schema public to authenticated;
grant select on public.admins to authenticated;
grant select, insert, update, delete on public.devices, public.devotionals, public.routine_items,
              public.progress, public.day_log, public.notes to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- Permissões de execução das funções
revoke all on function public.touch_device() from public, anon;
grant execute on function public.touch_device() to authenticated;
grant execute on function public.is_admin(), public.is_approved() to authenticated;

-- ─── Visão para o painel: aparelhos + atividade ────────────────────────────
create or replace view public.device_overview with (security_invoker = true) as
select d.*,
       (select max(l.day) from public.day_log l where l.device_id = d.id) as last_day,
       (select count(*)   from public.day_log l where l.device_id = d.id and l.done > 0) as active_days,
       (select count(*)   from public.day_log l where l.device_id = d.id and l.total > 0 and l.done >= l.total) as full_days
from public.devices d;

revoke all on public.device_overview from anon;
grant select on public.device_overview to authenticated;
