-- ═══════════════════════════════════════════════════════════════════════════
--  Gerenciadores: ACESSO DIRETO com senha provisória
--  (complementa o 05_gerenciadores.sql — pode rodar quantas vezes quiser)
--
--  • Um gerenciador cria o acesso de outra pessoa informando e-mail + senha
--    provisória. A conta já nasce confirmada (não depende de e-mail).
--  • No primeiro acesso, o painel obriga a pessoa a criar uma senha nova.
--  • "Redefinir senha" de um gerenciador passa a definir uma nova senha
--    provisória (a conta é mantida).
-- ═══════════════════════════════════════════════════════════════════════════

create extension if not exists pgcrypto with schema extensions;

alter table public.admins add column if not exists must_change_pw boolean not null default false;

-- Lista (agora com a marca "senha provisória")
drop function if exists public.list_admins();
create function public.list_admins()
returns table (email text, since timestamptz, pending boolean, expires_at timestamptz, is_me boolean, must_change boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Apenas gerenciadores'; end if;
  return query
    select lower(u.email)::text, a.created_at, false, null::timestamptz, a.user_id = auth.uid(), a.must_change_pw
      from public.admins a join auth.users u on u.id = a.user_id
    union all
    select i.email, i.created_at, true, i.expires_at, false, false
      from public.admin_invites i
     order by 3, 1;
end $$;

-- Cria o gerenciador com senha provisória, ou redefine a senha de um existente.
create or replace function public.set_admin_password(p_email text, p_password text)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare
  v_email text := lower(trim(p_email));
  v_user  uuid;
  v_new   boolean := false;
begin
  if not public.is_admin() then raise exception 'Apenas gerenciadores'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'E-mail inválido'; end if;
  if length(coalesce(p_password, '')) < 8 then raise exception 'A senha provisória precisa ter pelo menos 8 caracteres'; end if;

  select id into v_user from auth.users
   where lower(email) = v_email and coalesce(is_anonymous, false) = false
   order by created_at limit 1;

  if v_user = auth.uid() then
    raise exception 'Para trocar a sua própria senha, peça a outro gerenciador';
  end if;

  if v_user is null then
    v_new  := true;
    v_user := gen_random_uuid();
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                            confirmation_token, recovery_token, email_change_token_new, email_change)
    values ('00000000-0000-0000-0000-000000000000', v_user, 'authenticated', 'authenticated', v_email,
            crypt(p_password, gen_salt('bf')), now(),
            '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now(),
            '', '', '', '');
    insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (v_user::text, v_user,
            jsonb_build_object('sub', v_user::text, 'email', v_email, 'email_verified', true),
            'email', now(), now(), now());
  else
    update auth.users
       set encrypted_password = crypt(p_password, gen_salt('bf')),
           email_confirmed_at = coalesce(email_confirmed_at, now()),
           updated_at = now()
     where id = v_user;
  end if;

  insert into public.admins (user_id, must_change_pw) values (v_user, true)
  on conflict (user_id) do update set must_change_pw = true;
  delete from public.admin_invites where email = v_email;
  return case when v_new then 'created' else 'updated' end;
end $$;

-- O próprio gerenciador: precisa trocar a senha?
create or replace function public.admin_must_change_password()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select must_change_pw from public.admins where user_id = auth.uid()), false);
$$;

-- Chamado pelo painel depois que a pessoa grava a senha nova
create or replace function public.admin_password_changed()
returns void language sql security definer set search_path = public as $$
  update public.admins set must_change_pw = false where user_id = auth.uid();
$$;

revoke all on function public.list_admins(), public.set_admin_password(text, text),
                       public.admin_must_change_password(), public.admin_password_changed() from public, anon;
grant execute on function public.list_admins(), public.set_admin_password(text, text),
                          public.admin_must_change_password(), public.admin_password_changed() to authenticated;
