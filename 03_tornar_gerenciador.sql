-- Transforma um usuário (criado em Authentication → Users) em gerenciador.
-- Troque o e-mail abaixo e rode no SQL Editor. Pode repetir para mais pessoas.
insert into public.admins (user_id)
select id from auth.users where email = 'SEU_EMAIL_AQUI@exemplo.com'
on conflict do nothing;

-- Conferir quem é gerenciador:
-- select u.email from public.admins a join auth.users u on u.id = a.user_id;
