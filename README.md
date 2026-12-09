# 🙏 Devocional PIBCB — PWA

App devocional diário instalável pelo navegador (PWA), com aprovação de acesso por aparelho.

- **App:** https://pedrocristovam.github.io/Devocional_PIBCB_PWA/
- **Painel do gerenciador:** https://pedrocristovam.github.io/Devocional_PIBCB_PWA/admin.html
- **Banco:** Supabase (projeto `devocional-pibcb`, região São Paulo)

## Como funciona
1. A pessoa abre o app no celular e toca em **Instalar app** (Android/Chrome) ou em *Compartilhar → Adicionar à Tela de Início* (iPhone/Safari).
2. O app cria uma identidade única para o aparelho, mostra um **código** e envia a solicitação de acesso.
3. O gerenciador aprova no painel e o app libera na hora.

Os devocionais e os checklists são editados no painel, sem mexer no código.

## Arquivos
| Arquivo | Função |
|---|---|
| `index.html`, `app.js`, `app.css` | App do usuário |
| `admin.html`, `admin.js`, `admin.css` | Painel do gerenciador |
| `config.js` | URL e chave pública (anon) do Supabase |
| `db.js`, `common.js` | Acesso a dados e utilitários |
| `sw.js`, `manifest.webmanifest`, `*.png` | PWA (offline, instalação, ícones) |
| `01_schema.sql`, `02_seed.sql`, `03_tornar_gerenciador.sql` | Banco (já aplicados) |

## Atualizar o código
Edite os arquivos, aumente `VERSION` em `sw.js` (ex.: `devo-v2`) e faça commit. O GitHub Pages republica sozinho.

## Novo gerenciador
Crie o usuário em Supabase → Authentication → Users e rode `03_tornar_gerenciador.sql` com o e-mail dele.
