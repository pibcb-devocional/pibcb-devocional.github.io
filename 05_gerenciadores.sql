-- ═══════════════════════════════════════════════════════════════════════════
--  Gerenciadores: convite por e-mail + CÓDIGO (não depende de envio de e-mail)
--  Pode rodar quantas vezes quiser.
--
--  Fluxo:
--   1. Um gerenciador adiciona o e-mail no painel → recebe um código (ex.: K7P-4QX)
--      e envia à pessoa (WhatsApp etc.).
--   2. A pessoa cria a conta no painel com esse e-mail (ou entra, se já tiver)
--      e digita o código → vira gerenciadora.
--   • Código vale 7 dias; 5 tentativas erradas invalidam o convite.
--   • "Redefinir senha": um gerenciador apaga a conta da pessoa e gera novo código.
--  Requer: Authentication → Sign In / Providers → "Confirm email" DESLIGADO
--  (o e-mail padrão do Supabase só entrega para o time do projeto).
-- ═══════════════════════════════════════════════════════════════════════════

drop function if exists public.add_admin(text);
drop function if exists public.claim_admin_invite();
drop function if exists public.claim_admin_invite(text);
drop function if exists public.list_admins();
drop table if exists public.admin_invites;

create table public.admin_invites (
  email      text primary key check (email = lower(email) and position('@' in email) > 1),
  code       text not null,
  attempts   int  not null default 0,
  invited_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days'
);
alter table public.admin_invites enable row level security;  -- sem políticas: só via funções
revoke all on public.admin_invites from anon, authenticated;

-- Código legível, sem caracteres ambíguos (0/O, 1/I/L)
create or replace function public._new_invite_code()
returns text language plpgsql volatile set search_path = public as $$
declare a text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; r text := ''; i int;
begin
  for i in 1..6 loop
    r := r || substr(a, 1 + floor(random() * length(a))::int, 1);
  end loop;
  return substr(r, 1, 3) || '-' || substr(r, 4, 3);
end $$;
revoke all on function public._new_invite_code() from public, anon, authenticated;

-- Lista gerenciadores ativos + convites pendentes
create or replace function public.list_admins()
returns table (email text, since timestamptz, pending boolean, expires_at timestamptz, is_me boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Apenas gerenciadores'; end if;
  return query
    select lower(u.email)::text, a.created_at, false, null::timestamptz, a.user_id = auth.uid()
      from public.admins a join auth.users u on u.id = a.user_id
    union all
    select i.email, i.created_at, true, i.expires_at, false
      from public.admin_invites i
     order by 3, 1;
end $$;

-- Cria (ou renova) convite e devolve o código
create or replace function public.add_admin(p_email text)
returns text language plpgsql security definer set search_path = public as $$
declare v_email text := lower(trim(p_email)); v_code text := public._new_invite_code();
begin
  if not public.is_admin() then raise exception 'Apenas gerenciadores'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'E-mail inválido'; end if;
  if exists (select 1 from public.admins a join auth.users u on u.id = a.user_id where lower(u.email) = v_email) then
    raise exception 'Este e-mail já é gerenciador';
  end if;
  insert into public.admin_invites (email, code, invited_by)
    values (v_email, v_code, auth.uid())
  on conflict (email) do update
    set code = excluded.code, attempts = 0, invited_by = excluded.invited_by,
        created_at = now(), expires_at = now() + interval '7 days';
  return v_code;
end $$;

-- A pessoa logada digita o código do convite feito para o e-mail dela.
-- Devolve status (sem exceção, para o contador de tentativas ser gravado):
--   'ok' | 'no_invite' | 'wrong:<restantes>'
create or replace function public.claim_admin_invite(p_code text)
returns text language plpgsql security definer set search_path = public as $$
declare v_email text; inv public.admin_invites%rowtype;
begin
  select lower(email) into v_email from auth.users
   where id = auth.uid() and coalesce(is_anonymous, false) = false;
  if v_email is null then return 'no_invite'; end if;
  if public.is_admin() then return 'ok'; end if;

  select * into inv from public.admin_invites where email = v_email for update;
  if not found or inv.expires_at < now() or inv.attempts >= 5 then
    return 'no_invite';
  end if;
  if upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')) <> replace(inv.code, '-', '') then
    update public.admin_invites set attempts = attempts + 1 where email = v_email;
    return 'wrong:' || (5 - inv.attempts - 1);
  end if;

  insert into public.admins (user_id) values (auth.uid()) on conflict do nothing;
  delete from public.admin_invites where email = v_email;
  return 'ok';
end $$;

-- Remove gerenciador ou cancela convite (não remove a si mesmo nem o último)
create or replace function public.remove_admin(p_email text)
returns void language plpgsql security definer set search_path = public as $$
declare v_email text := lower(trim(p_email)); v_user uuid;
begin
  if not public.is_admin() then raise exception 'Apenas gerenciadores'; end if;
  delete from public.admin_invites where email = v_email;
  select a.user_id into v_user from public.admins a join auth.users u on u.id = a.user_id
   where lower(u.email) = v_email;
  if v_user is null then return; end if;
  if v_user = auth.uid() then raise exception 'Você não pode remover a si mesmo'; end if;
  if (select count(*) from public.admins) <= 1 then raise exception 'Precisa existir pelo menos um gerenciador'; end if;
  delete from public.admins where user_id = v_user;
end $$;

-- "Esqueci a senha": apaga a conta da pessoa e gera um novo convite/código
create or replace function public.reset_admin_access(p_email text)
returns text language plpgsql security definer set search_path = public, auth as $$
declare v_email text := lower(trim(p_email)); v_user uuid;
begin
  if not public.is_admin() then raise exception 'Apenas gerenciadores'; end if;
  select a.user_id into v_user from public.admins a join auth.users u on u.id = a.user_id
   where lower(u.email) = v_email;
  if v_user is null then raise exception 'Gerenciador não encontrado'; end if;
  if v_user = auth.uid() then raise exception 'Para trocar a sua própria senha, peça a outro gerenciador'; end if;
  delete from auth.users where id = v_user;           -- remove conta (e o vínculo de gerenciador)
  return public.add_admin(v_email);                   -- novo convite com novo código
end $$;

-- E-mails que já têm conta (sem e-mail de confirmação, contas antigas não confirmadas
-- não conseguiriam entrar): confirma todas as contas com e-mail.
update auth.users set email_confirmed_at = coalesce(email_confirmed_at, now())
 where email is not null and coalesce(is_anonymous, false) = false;

revoke all on function public.list_admins(), public.add_admin(text), public.remove_admin(text),
                       public.claim_admin_invite(text), public.reset_admin_access(text) from public, anon;
grant execute on function public.list_admins(), public.add_admin(text), public.remove_admin(text),
                          public.claim_admin_invite(text), public.reset_admin_access(text) to authenticated;
