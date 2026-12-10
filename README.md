# 🙏 Devocional PIBCB — PWA

App devocional diário instalável pelo navegador (PWA), com aprovação de acesso por aparelho.

- **App:** https://pedrocristovam.github.io/Devocional_PIBCB_PWA/
- **Painel do gerenciador:** https://pedrocristovam.github.io/Devocional_PIBCB_PWA/admin.html
- **Banco:** Supabase (projeto `devocional-pibcb`, região São Paulo)

## Como funciona
1. A pessoa abre o app no celular e toca em **Instalar app** (Android/Chrome) ou em *Compartilhar → Adicionar à Tela de Início* (iPhone/Safari).
2. O app cria uma identidade única para o aparelho, mostra um **código** e envia a solicitação de acesso.
3. O gerenciador aprova no painel e o app libera na hora. Na aprovação, ele escolhe **➕ Nova pessoa** ou **🔗 vincular a uma pessoa já cadastrada**. Use o vínculo quando alguém troca de celular, reinstala o app ou usa um segundo aparelho: o progresso, a sequência e as notas continuam, porque pertencem à pessoa, não ao aparelho. O painel sugere o vínculo sozinho quando o nome ou o telefone batem.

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
| `04_migracao_pessoas.sql` | Migração para o modelo pessoa × aparelhos (já aplicada) |
| `05_gerenciadores.sql` | Convites e gestão de gerenciadores (já aplicado) |
| `06_acesso_direto.sql` | Acesso direto de gerenciador com senha provisória (troca obrigatória no 1º acesso) (já aplicado) |
| `07_imagens.sql` | Biblioteca de imagens (aba "Links de imagens") com 30 imagens pré-carregadas (já aplicado) |

## Atualizar o código
Edite os arquivos, aumente `VERSION` em `sw.js` (ex.: `devo-v2`) e faça commit. O GitHub Pages republica sozinho.

## Gerenciadores
No painel, aba **Gerenciadores**: informe o e-mail e toque em **Gerar convite**. Envie a mensagem com o **código** para a pessoa (WhatsApp).
Ela abre o painel, toca em **Recebi um convite — criar conta**, cria a senha com aquele e-mail e digita o código.
- O código vale 7 dias; 5 tentativas erradas invalidam o convite (gere um novo).
- **Esqueci minha senha:** outro gerenciador toca em **Redefinir senha** ao lado do e-mail e envia o novo código.
- Ninguém remove a si mesmo, e sempre sobra pelo menos um gerenciador.
- O e-mail padrão do Supabase só entrega para o time do projeto, por isso o fluxo usa código em vez de e-mail e a opção *Confirm email* fica desligada.
