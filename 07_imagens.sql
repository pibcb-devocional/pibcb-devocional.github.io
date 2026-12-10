-- ═══════════════════════════════════════════════════════════════════════════
--  Biblioteca de imagens (aba "Links de imagens" do painel)
--  O pastor cadastra links de imagens; no editor do devocional ele escolhe uma
--  delas vendo as miniaturas. Já vem com 30 imagens de natureza (Unsplash).
--  Pode rodar quantas vezes quiser (não duplica).
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.image_library (
  id         bigint generated always as identity primary key,
  url        text not null unique check (url ~ '^https?://'),
  label      text,
  position   int  not null default 0,
  created_at timestamptz not null default now()
);
alter table public.image_library enable row level security;

drop policy if exists image_library_admin on public.image_library;
create policy image_library_admin on public.image_library for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

revoke all on public.image_library from anon, authenticated;
grant select, insert, update, delete on public.image_library to authenticated;

insert into public.image_library (url, label, position) values
  ('https://images.unsplash.com/photo-1518495973542-4542c06a5843?w=1200&q=80', 'Luz entre as árvores', 1),
  ('https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?w=1200&q=80', 'Montanhas e lago', 2),
  ('https://images.unsplash.com/photo-1470071459604-3b5ec3a7fe05?w=1200&q=80', 'Vale ao amanhecer', 3),
  ('https://images.unsplash.com/photo-1444927714506-8492d94b4e3d?w=1200&q=80', 'Montanhas na névoa', 4),
  ('https://images.unsplash.com/photo-1519681393784-d120267933ba?w=1200&q=80', 'Céu estrelado', 5),
  ('https://images.unsplash.com/photo-1501854140801-50d01698950b?w=1200&q=80', 'Colinas verdes', 6),
  ('https://images.unsplash.com/photo-1506905925346-21bda4d32df4?w=1200&q=80', 'Picos ao entardecer', 7),
  ('https://images.unsplash.com/photo-1469474968028-56623f02e42e?w=1200&q=80', 'Campo dourado', 8),
  ('https://images.unsplash.com/photo-1441974231531-c6227db76b6e?w=1200&q=80', 'Floresta', 9),
  ('https://images.unsplash.com/photo-1472214103451-9374bd1c798e?w=1200&q=80', 'Pôr do sol no campo', 10),
  ('https://images.unsplash.com/photo-1447752875215-b2761acb3c5d?w=1200&q=80', 'Ponte na mata', 11),
  ('https://images.unsplash.com/photo-1433086966358-54859d0ed716?w=1200&q=80', 'Cachoeira', 12),
  ('https://images.unsplash.com/photo-1426604966848-d7adac402bff?w=1200&q=80', 'Vale e penhascos', 13),
  ('https://images.unsplash.com/photo-1501785888041-af3ef285b470?w=1200&q=80', 'Lago azul', 14),
  ('https://images.unsplash.com/photo-1470770841072-f978cf4d019e?w=1200&q=80', 'Casa no lago', 15),
  ('https://images.unsplash.com/photo-1465146344425-f00d5f5c8f07?w=1200&q=80', 'Campo de papoulas', 16),
  ('https://images.unsplash.com/photo-1418065460487-3e41a6c84dc5?w=1200&q=80', 'Floresta na neblina', 17),
  ('https://images.unsplash.com/photo-1500534314209-a25ddb2bd429?w=1200&q=80', 'Colinas suaves', 18),
  ('https://images.unsplash.com/photo-1507525428034-b723cf961d3e?w=1200&q=80', 'Praia ao nascer do sol', 19),
  ('https://images.unsplash.com/photo-1505142468610-359e7d316be0?w=1200&q=80', 'Mar visto do alto', 20),
  ('https://images.unsplash.com/photo-1475924156734-496f6cac6ec1?w=1200&q=80', 'Mar ao entardecer', 21),
  ('https://images.unsplash.com/photo-1490750967868-88aa4486c946?w=1200&q=80', 'Flores amarelas', 22),
  ('https://images.unsplash.com/photo-1500382017468-9049fed747ef?w=1200&q=80', 'Sol no horizonte', 23),
  ('https://images.unsplash.com/photo-1502082553048-f009c37129b9?w=1200&q=80', 'Árvore solitária', 24),
  ('https://images.unsplash.com/photo-1473448912268-2022ce9509d8?w=1200&q=80', 'Rio na floresta', 25),
  ('https://images.unsplash.com/photo-1511497584788-876760111969?w=1200&q=80', 'Pinheiros', 26),
  ('https://images.unsplash.com/photo-1454496522488-7a8e488e8606?w=1200&q=80', 'Montanhas nevadas', 27),
  ('https://images.unsplash.com/photo-1464278533981-50106e6176b1?w=1200&q=80', 'Reflexo no lago', 28),
  ('https://images.unsplash.com/photo-1508739773434-c26b3d09e071?w=1200&q=80', 'Montanha ao entardecer', 29),
  ('https://images.unsplash.com/photo-1495616811223-4d98c6e9c869?w=1200&q=80', 'Pôr do sol no mar', 30)
on conflict (url) do nothing;

select count(*) as imagens from public.image_library;
