// ═══════════════════════════════════════════════════════════════
//  Painel do pastor
// ═══════════════════════════════════════════════════════════════
(function () {
  const CFG = window.APP_CONFIG;
  const db = window.createDB({ admin: true });
  const $view = document.getElementById('view');
  const esc = U.esc;
  const PERIOD_NAMES = { morning: '🌅 Manhã — Consagração', day: '🧠 Durante o Dia — Vigilância', night: '🌆 Noite — Exame Espiritual' };
  const S = { user: null, tab: 'pending', devices: [], members: [], devotionals: [], routine: [], admins: [], images: [], filter: '' };

  if (window.IS_DEMO) document.getElementById('demoBanner').hidden = false;

  // ─── Login / contas ──────────────────────────────────────────
  const PANEL_URL = location.origin + location.pathname;
  let pollTimer = null;

  async function boot() {
    try {
      S.user = await db.adminUser();
      if (S.user && !(await db.isAdmin())) return renderNotAuthorized(S.user.email);
      if (S.user && (await db.mustChangePassword())) return renderChangePassword(S.user.email);
    } catch (e) { S.user = null; }
    if (!S.user) return renderLogin('login');
    await loadAll();
    render();
    clearInterval(pollTimer);
    pollTimer = setInterval(async () => { if (S.tab === 'pending' || S.tab === 'people') { await loadDevices(); if (!document.querySelector('input:focus, select:focus') && !document.querySelector('.move-row:not([hidden])')) render(); } }, 30000);
  }

  const shell = (inner) => `
    <div style="max-width:420px;margin:8vh auto 0">
      <header class="app-head"><div class="app-title">${esc(CFG.APP_NAME)}</div>
        <div class="app-tagline">Painel do pastor</div></header>
      <div class="card gate">${inner}</div>
    </div>`;

  function renderLogin(mode, msg, ok) {
    if (mode === 'reset') {
      $view.innerHTML = shell(`
        <h2 style="font-size:1.5rem">Esqueci minha senha</h2>
        <p>Peça a outro gerenciador para abrir a aba <b>Gerenciadores</b> e tocar em <b>Redefinir senha</b> ao lado do seu e-mail.</p>
        <p style="margin-top:0.6rem">Ele vai te passar uma <b>senha provisória</b>. Entre com ela e o painel vai pedir para você criar uma senha nova.</p>
        <div class="auth-links"><button class="link-btn" data-auth="login">Voltar para entrar</button></div>`);
      document.querySelectorAll('[data-auth]').forEach((b) => b.addEventListener('click', () => renderLogin(b.dataset.auth)));
      return;
    }
    const signup = mode === 'signup';
    $view.innerHTML = shell(`
      <h2 style="font-size:1.5rem">${signup ? 'Criar conta de gerenciador' : 'Entrar'}</h2>
      ${signup ? '<p style="font-size:0.85rem">Use o e-mail que recebeu o convite. Depois de criar a conta, você vai digitar o <b>código de convite</b>.</p>' : ''}
      <form id="authForm">
        <div class="field"><label>E-mail</label><input name="email" type="email" required autocomplete="username"></div>
        <div class="field"><label>Senha</label><input name="password" type="password" required ${signup ? 'minlength="8"' : ''}
            autocomplete="${signup ? 'new-password' : 'current-password'}">${signup ? '<small>Mínimo de 8 caracteres.</small>' : ''}</div>
        ${signup ? '<div class="field"><label>Confirmar senha</label><input name="password2" type="password" required minlength="8" autocomplete="new-password"></div>' : ''}
        <button class="btn" type="submit">${signup ? 'Criar conta' : 'Entrar'}</button>
        <p class="hint" id="authMsg" style="color:${ok ? 'var(--ok)' : 'var(--bad)'}">${esc(msg || '')}</p>
      </form>
      <div class="auth-links">
        ${signup ? '<button class="link-btn" data-auth="login">Já tenho conta — entrar</button>'
                 : '<button class="link-btn" data-auth="signup">Recebi um convite — criar conta</button>'}
        <button class="link-btn" data-auth="reset">Esqueci minha senha</button>
      </div>`);
    document.querySelectorAll('[data-auth]').forEach((b) => b.addEventListener('click', () => renderLogin(b.dataset.auth)));
    document.getElementById('authForm').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const f = ev.target; const b = f.querySelector('button'); const email = f.email.value.trim();
      const fail = (m) => { document.getElementById('authMsg').textContent = m; b.disabled = false; };
      b.disabled = true;
      try {
        if (signup) {
          if (f.password.value !== f.password2.value) return fail('As senhas não conferem.');
          const r = await db.signUp(email, f.password.value, PANEL_URL);
          if (r.needsConfirm) return renderLogin('login', 'Conta criada. Confirme o e-mail recebido e depois entre.', true);
        } else {
          await db.signIn(email, f.password.value);
        }
        return boot();
      } catch (e) { fail(U.errMsg(e)); }
    });
  }

  function renderChangePassword(email) {
    $view.innerHTML = shell(`
      <h2 style="font-size:1.5rem">Crie sua senha</h2>
      <p>Você entrou como <b>${esc(email)}</b> com uma senha provisória. Para continuar, escolha uma senha só sua.</p>
      <form id="pwForm" style="margin-top:1rem">
        <input type="email" name="username" value="${esc(email)}" autocomplete="username" hidden>
        <div class="field"><label>Nova senha</label><input name="password" type="password" required minlength="8" autocomplete="new-password"><small>Mínimo de 8 caracteres.</small></div>
        <div class="field"><label>Confirmar nova senha</label><input name="password2" type="password" required minlength="8" autocomplete="new-password"></div>
        <button class="btn" type="submit">Salvar e entrar</button>
        <p class="hint" id="pwMsg" style="color:var(--bad)"></p>
      </form>
      <button class="btn ghost" data-x="out" style="margin-top:0.6rem">Sair</button>`);
    $view.querySelector('[data-x=out]').onclick = async () => { await db.signOut(); renderLogin('login'); };
    document.getElementById('pwForm').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const f = ev.target; const b = f.querySelector('button'); const msg = document.getElementById('pwMsg');
      if (f.password.value !== f.password2.value) { msg.textContent = 'As senhas não conferem.'; return; }
      b.disabled = true;
      try { await db.changeOwnPassword(f.password.value); U.toast('🔒 Senha criada!'); return boot(); }
      catch (e) { msg.textContent = U.errMsg(e); b.disabled = false; }
    });
  }

  function renderNotAuthorized(email) {
    $view.innerHTML = shell(`
      <h2 style="font-size:1.5rem">Código de convite</h2>
      <p>Você entrou como <b>${esc(email)}</b>. Digite o código que o gerenciador te enviou para liberar o painel.</p>
      <form id="codeForm" style="margin-top:1rem">
        <div class="field"><input name="code" required maxlength="9" placeholder="ABC-123" autocomplete="one-time-code"
          style="text-transform:uppercase;letter-spacing:0.25em;text-align:center;font-family:'Cinzel',serif;font-size:1.3rem"></div>
        <button class="btn" type="submit">Ativar acesso</button>
        <p class="hint" id="codeMsg" style="color:var(--bad)"></p>
      </form>
      <button class="btn ghost" data-x="out" style="margin-top:0.6rem">Sair</button>`);
    $view.querySelector('[data-x=out]').onclick = async () => { await db.signOut(); renderLogin('login'); };
    document.getElementById('codeForm').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const msg = document.getElementById('codeMsg'); const b = ev.target.querySelector('button');
      b.disabled = true;
      try {
        const r = await db.claimInvite(ev.target.code.value);
        if (r === 'ok') { U.toast('🙌 Acesso de gerenciador liberado!'); return boot(); }
        msg.textContent = r === 'no_invite'
          ? `Não há convite válido para ${email} (pode ter expirado ou excedido as tentativas). Peça um novo código.`
          : `Código incorreto. Restam ${r.split(':')[1]} tentativa(s).`;
      } catch (e) { msg.textContent = U.errMsg(e); }
      b.disabled = false;
    });
  }

  // ─── Dados ───────────────────────────────────────────────────
  async function loadDevices() {
    const [d, m] = await Promise.all([db.devices(), db.members()]);
    S.devices = d; S.members = m;
  }
  async function loadAll() {
    try {
      const [d, m, v, r, a, im] = await Promise.all([db.devices(), db.members(), db.allDevotionals(), db.allRoutine(), db.listAdmins(), db.images().catch(() => [])]);
      S.devices = d; S.members = m; S.devotionals = v; S.routine = r; S.admins = a; S.images = im;
    } catch (e) { U.toast('⚠️ ' + U.errMsg(e)); }
  }
  async function act(fn, okMsg) {
    try { await fn(); if (okMsg) U.toast(okMsg); return true; }
    catch (e) { U.toast('⚠️ ' + U.errMsg(e), 4000); return false; }
  }

  // ─── Estrutura ───────────────────────────────────────────────
  function render() {
    const pending = S.devices.filter((d) => d.status === 'pending').length;
    const tabs = [
      ['pending', `Solicitações${pending ? `<span class="badge">${pending}</span>` : ''}`],
      ['people', 'Pessoas'],
      ['devotionals', 'Devocionais'],
      ['images', 'Links de imagens'],
      ['routine', 'Checklists da rotina'],
      ['admins', 'Gerenciadores'],
    ];
    $view.innerHTML = `
      <div class="adm-head">
        <div><div class="app-title">${esc(CFG.APP_NAME)}</div><div class="app-tagline">Painel do pastor</div></div>
        <div class="adm-user">${esc(S.user.email || '')} <button class="link-btn" data-act="logout">sair</button></div>
      </div>
      <nav class="adm-tabs">${tabs.map(([k, l]) => `<button data-tab="${k}" class="${S.tab === k ? 'active' : ''}">${l}</button>`).join('')}</nav>
      <div id="tab"></div>`;
    const t = document.getElementById('tab');
    if (S.tab === 'pending') t.innerHTML = renderPending();
    if (S.tab === 'people') t.innerHTML = renderPeople();
    if (S.tab === 'devotionals') t.innerHTML = renderDevotionals();
    if (S.tab === 'routine') { t.innerHTML = renderRoutine(); bindRoutine(); }
    if (S.tab === 'images') { t.innerHTML = renderImages(); bindImages(); }
    if (S.tab === 'admins') { t.innerHTML = renderAdmins(); bindAdmins(); }
    const f = document.getElementById('fSearch');
    if (f) f.addEventListener('input', () => { S.filter = f.value; const pos = f.selectionStart; render(); const n = document.getElementById('fSearch'); n.focus(); n.setSelectionRange(pos, pos); });
  }

  // ─── Pessoas × aparelhos ─────────────────────────────────────
  const statusPill = (s) => `<span class="pill ${s}">${{ pending: 'pendente', approved: 'ativo', blocked: 'bloqueado' }[s]}</span>`;
  const norm = (x) => String(x || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\D+/g, (m) => m).trim();
  const digits = (x) => String(x || '').replace(/\D/g, '');
  const memberName = (id) => (S.members.find((m) => m.id === id) || {}).display_name || '—';
  const memberLabel = (m) => `${m.display_name} · ${m.device_count} aparelho(s)${m.last_day ? ' · ativo em ' + U.fmtShort(m.last_day) : ''}`;

  // Sugere uma pessoa existente com nome ou contato parecido
  function suggestMember(d) {
    const n = norm(d.display_name); const first = n.split(/\s+/)[0]; const tel = digits(d.contact);
    let best = null; let score = 0;
    S.members.forEach((m) => {
      const mn = norm(m.display_name); let sc = 0;
      if (tel.length >= 8 && digits(m.contact).endsWith(tel.slice(-8))) sc += 3;
      if (d.contact && m.contact && norm(d.contact) === norm(m.contact)) sc += 3;
      if (mn === n) sc += 3; else if (mn.includes(n) || n.includes(mn)) sc += 2;
      else if (first.length > 2 && mn.split(/\s+/)[0] === first) sc += 1;
      if (sc > score) { score = sc; best = m; }
    });
    return score >= 2 ? best : null;
  }

  function memberSelect(id, selected, excludeId) {
    return `<select class="mselect" data-for="${id}">
      <option value="">➕ Nova pessoa</option>
      ${S.members.filter((m) => m.id !== excludeId).map((m) =>
        `<option value="${m.id}" ${selected === m.id ? 'selected' : ''}>🔗 ${esc(memberLabel(m))}</option>`).join('')}
    </select>`;
  }

  function requestRow(d) {
    const sug = suggestMember(d);
    return `<div class="dev-row req">
      <div class="dev-main">
        <div class="dev-name">${esc(d.display_name)} ${statusPill(d.status)}</div>
        <div class="dev-meta">
          Código <span class="dev-code">${U.deviceCode(d.id)}</span> · ${esc(d.device_label || '—')}
          ${d.contact ? ` · ${esc(d.contact)}` : ''}<br>Pediu em ${U.fmtDateTime(d.requested_at)}
          ${sug ? `<br><b class="sug">💡 Parece ser ${esc(sug.display_name)}, que já está cadastrado(a). Pré-selecionei o vínculo.</b>` : ''}
        </div>
        <div class="link-row">
          <label class="dev-meta">Aprovar como:</label>
          ${memberSelect(d.id, sug ? sug.id : '')}
        </div>
      </div>
      <div class="dev-actions">
        <button class="sbtn ok" data-act="approve" data-id="${d.id}">✓ Aprovar</button>
        ${d.status === 'pending'
          ? `<button class="sbtn bad" data-act="block" data-id="${d.id}">✕ Recusar</button>`
          : `<button class="sbtn" data-act="remove" data-id="${d.id}">Excluir</button>`}
      </div>
    </div>`;
  }

  function renderPending() {
    const list = S.devices.filter((d) => d.status === 'pending');
    const refused = S.devices.filter((d) => d.status === 'blocked' && !d.member_id);
    return `<div class="card panel">
      <div class="toolbar"><span class="dev-meta">Confira o código que aparece no celular. Se a pessoa já usava o app
        (trocou de celular ou reinstalou), escolha <b>🔗 o nome dela</b> para o progresso continuar.</span>
        <button class="sbtn" data-act="refresh">↻ Atualizar</button></div>
      ${list.length ? list.map(requestRow).join('') : '<div class="empty">Nenhuma solicitação pendente. 🙌</div>'}
    </div>
    ${refused.length ? `<div class="card panel"><div class="section-h" style="margin-top:0">Recusados</div>
      ${refused.map(requestRow).join('')}</div>` : ''}`;
  }

  function deviceLine(d, m) {
    const acts = [];
    if (d.status === 'approved') acts.push(`<button class="sbtn bad" data-act="block" data-id="${d.id}">Bloquear</button>`);
    if (d.status === 'blocked') acts.push(`<button class="sbtn ok" data-act="unblock" data-id="${d.id}">Desbloquear</button>`);
    if (S.members.length > 1) acts.push(`<button class="sbtn" data-act="move" data-id="${d.id}">Mover…</button>`);
    acts.push(`<button class="sbtn" data-act="remove" data-id="${d.id}" title="Remove só o aparelho; o progresso da pessoa é mantido">Remover</button>`);
    return `<div class="device-line">
      <div class="dev-meta">📱 <span class="dev-code">${U.deviceCode(d.id)}</span> ${statusPill(d.status)} · ${esc(d.device_label || '—')}<br>
        Último acesso ${U.fmtDateTime(d.last_seen_at)} · desde ${U.fmtDateTime(d.decided_at)}</div>
      <div class="dev-actions">${acts.join('')}</div>
      <div class="move-row" id="move-${d.id}" hidden>
        <select class="mselect" data-move="${d.id}">
          ${S.members.filter((x) => x.id !== m.id).map((x) => `<option value="${x.id}">${esc(memberLabel(x))}</option>`).join('')}
        </select>
        <button class="sbtn gold" data-act="do-move" data-id="${d.id}">Mover</button>
      </div>
    </div>`;
  }

  function renderPeople() {
    const today = U.isoDay();
    const q = norm(S.filter);
    const devs = (m) => S.devices.filter((d) => d.member_id === m.id);
    const list = S.members.filter((m) => !q || norm(m.display_name + ' ' + (m.contact || '')).includes(q) ||
      devs(m).some((d) => U.deviceCode(d.id).toLowerCase().replace('-', '').includes(q.replace('-', ''))));
    return `
      <div class="kpis">
        <div class="kpi"><b>${S.members.length}</b><span>Pessoas</span></div>
        <div class="kpi"><b>${S.devices.filter((d) => d.status === 'approved' && d.member_id).length}</b><span>Aparelhos ativos</span></div>
        <div class="kpi"><b>${S.members.filter((m) => m.last_day === today).length}</b><span>Ativos hoje</span></div>
        <div class="kpi"><b>${S.devices.filter((d) => d.status === 'pending').length}</b><span>Pendentes</span></div>
      </div>
      <div class="card panel">
        <div class="toolbar">
          <input id="fSearch" placeholder="Buscar por nome, contato ou código do aparelho" value="${esc(S.filter)}">
          <button class="sbtn" data-act="refresh">↻</button>
        </div>
        ${list.length ? list.map((m) => `
          <div class="person">
            <div class="person-head">
              <div class="dev-main">
                <div class="dev-name">${esc(m.display_name)}</div>
                <div class="dev-meta">${m.contact ? esc(m.contact) + ' · ' : ''}${m.active_days || 0} dias ativos ·
                  ${m.full_days || 0} completos${m.last_day ? ' · último dia ' + esc(U.fmtShort(m.last_day)) : ''}</div>
              </div>
              <div class="dev-actions">
                <button class="sbtn" data-act="rename" data-id="${m.id}">Renomear</button>
                <button class="sbtn bad" data-act="del-member" data-id="${m.id}">Excluir pessoa</button>
              </div>
            </div>
            ${devs(m).length ? devs(m).map((d) => deviceLine(d, m)).join('')
              : '<div class="dev-meta" style="padding:0.4rem 0">Nenhum aparelho vinculado. Aprove um pedido novo e escolha esta pessoa para continuar o progresso.</div>'}
          </div>`).join('') : '<div class="empty">Nenhuma pessoa cadastrada ainda.</div>'}
      </div>`;
  }

  // ─── Gerenciadores ───────────────────────────────────────────
  const inviteMessage = (inv) =>
    `Olá! Você foi convidado(a) para ser gerenciador(a) do ${CFG.APP_NAME}.\n\n` +
    `1. Abra: ${PANEL_URL}\n2. Toque em "Recebi um convite — criar conta" e use o e-mail ${inv.email}\n` +
    `   (se já tiver conta, é só entrar)\n3. Digite o código: ${inv.code}\n\nO código vale por 7 dias.`;

  const accessMessage = (inv) =>
    `Olá! ${inv.reset ? 'Sua senha' : 'Seu acesso'} de gerenciador(a) do ${CFG.APP_NAME} ${inv.reset ? 'foi redefinida' : 'está pronto'}.\n\n` +
    `1. Abra: ${PANEL_URL}\n2. E-mail: ${inv.email}\n3. Senha provisória: ${inv.password}\n\n` +
    `No primeiro acesso o painel vai pedir para você criar uma senha nova.`;
  const genTempPassword = () => {
    const A = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
    const r = crypto.getRandomValues(new Uint32Array(8)); let p = '';
    for (const n of r) p += A[n % A.length];
    return p.slice(0, 4) + '-' + p.slice(4);
  };

  function renderAdmins() {
    const list = S.admins || [];
    const inv = S.lastInvite;
    const acc = S.lastAccess;
    return `
      ${acc ? `<div class="card panel invite-box">
        <div class="section-h" style="margin-top:0">${acc.reset ? 'Senha redefinida' : 'Acesso criado'} para ${esc(acc.email)}</div>
        <div class="code-box" style="margin:0.6rem 0 1rem"><div class="code-lbl">Senha provisória</div>${esc(acc.password)}</div>
        <p class="dev-meta">Envie os dados abaixo para a pessoa. No primeiro acesso ela será obrigada a criar uma senha nova.
          A senha provisória aparece só agora.</p>
        <textarea readonly id="inviteMsg" style="min-height:150px;margin-top:0.6rem;font-size:0.85rem">${esc(accessMessage(acc))}</textarea>
        <div class="toolbar" style="margin-top:0.6rem">
          <button class="btn" data-act="copy-invite">📋 Copiar mensagem</button>
          <a class="btn ghost" style="text-decoration:none" target="_blank" rel="noopener"
             href="https://wa.me/?text=${encodeURIComponent(accessMessage(acc))}">WhatsApp</a>
          <button class="sbtn" data-act="close-invite">Fechar</button>
        </div>
      </div>` : ''}
      ${inv ? `<div class="card panel invite-box">
        <div class="section-h" style="margin-top:0">Convite para ${esc(inv.email)}</div>
        <div class="code-box" style="margin:0.6rem 0 1rem"><div class="code-lbl">Código de convite</div>${esc(inv.code)}</div>
        <p class="dev-meta">Envie a mensagem abaixo para a pessoa (WhatsApp, por exemplo). O código aparece só agora — se perder, gere outro.</p>
        <textarea readonly id="inviteMsg" style="min-height:150px;margin-top:0.6rem;font-size:0.85rem">${esc(inviteMessage(inv))}</textarea>
        <div class="toolbar" style="margin-top:0.6rem">
          <button class="btn" data-act="copy-invite">📋 Copiar mensagem</button>
          <a class="btn ghost" style="text-decoration:none" target="_blank" rel="noopener"
             href="https://wa.me/?text=${encodeURIComponent(inviteMessage(inv))}">WhatsApp</a>
          <button class="sbtn" data-act="close-invite">Fechar</button>
        </div>
      </div>` : ''}
      <div class="card panel">
        <p class="dev-meta" style="margin-bottom:1rem">Gerenciadores aprovam aparelhos, editam devocionais e adicionam outros gerenciadores.
          Informe o e-mail e escolha: <b>Criar acesso direto</b> (com senha provisória, trocada no primeiro acesso)
          ou <b>Gerar convite</b> (a pessoa cria a própria conta e digita um código).</p>
        <form id="addAdmin">
          <div class="toolbar">
            <input name="email" type="email" required placeholder="e-mail do novo gerenciador" autocomplete="off">
          </div>
          <div class="toolbar" style="margin-top:0.5rem">
            <input name="password" type="text" minlength="8" value="${esc(S.tempPw || (S.tempPw = genTempPassword()))}"
              autocomplete="off" spellcheck="false" title="Senha provisória" style="font-family:monospace;max-width:12rem">
            <button class="sbtn" type="button" data-act="regen-pw" title="Gerar outra senha">↻</button>
            <button class="btn" type="submit" name="mode" value="direct">＋ Criar acesso direto</button>
            <button class="btn ghost" type="submit" name="mode" value="invite">Gerar convite</button>
          </div>
          <small class="dev-meta">Senha provisória (mín. 8 caracteres) — usada só no acesso direto.</small>
        </form>
        ${list.map((a) => `
          <div class="dev-row">
            <div class="dev-main">
              <div class="dev-name">${esc(a.email)} ${a.is_me ? '<span class="pill today">você</span>' : ''}
                ${a.pending ? '<span class="pill pending">convite pendente</span>' : a.must_change ? '<span class="pill pending">senha provisória</span>' : '<span class="pill approved">ativo</span>'}</div>
              <div class="dev-meta">${a.pending ? `Convidado em ${U.fmtDateTime(a.since)} · expira em ${U.fmtDateTime(a.expires_at)}` : `Gerenciador desde ${U.fmtDateTime(a.since)}`}</div>
            </div>
            <div class="dev-actions">${a.is_me ? '' : a.pending
              ? `<button class="sbtn" data-act="new-code" data-email="${esc(a.email)}">Novo código</button>
                 <button class="sbtn bad" data-act="rm-admin" data-email="${esc(a.email)}">Cancelar convite</button>`
              : `<button class="sbtn" data-act="reset-admin" data-email="${esc(a.email)}">Redefinir senha</button>
                 <button class="sbtn bad" data-act="rm-admin" data-email="${esc(a.email)}">Remover</button>`}</div>
          </div>`).join('') || '<div class="empty">Nenhum gerenciador listado.</div>'}
      </div>`;
  }
  async function showAccess(email, password, reset) {
    let r;
    if (await act(async () => { r = await db.setAdminPassword(email, password); })) {
      S.lastInvite = null; S.tempPw = null;
      S.lastAccess = { email, password, reset: reset || r === 'updated' };
      S.admins = await db.listAdmins(); render(); window.scrollTo({ top: 0 });
    }
  }
  async function showInvite(email, fn) {
    let code;
    if (await act(async () => { code = await fn(); })) {
      S.lastAccess = null;
      S.lastInvite = { email, code };
      S.admins = await db.listAdmins(); render(); window.scrollTo({ top: 0 });
    }
  }
  function bindAdmins() {
    document.getElementById('addAdmin').addEventListener('submit', (ev) => {
      ev.preventDefault();
      const f = ev.target;
      const email = f.email.value.trim().toLowerCase();
      const mode = (ev.submitter && ev.submitter.value) || 'direct';
      if (mode === 'invite') return showInvite(email, () => db.addAdmin(email));
      const pw = f.password.value.trim();
      if (pw.length < 8) return U.toast('⚠️ A senha provisória precisa ter pelo menos 8 caracteres', 4000);
      showAccess(email, pw, false);
    });
    const pw = document.querySelector('#addAdmin [name=password]');
    if (pw) pw.addEventListener('input', () => { S.tempPw = pw.value; });
  }

  // ─── Devocionais ─────────────────────────────────────────────
  function renderDevotionals() {
    const today = U.isoDay();
    const active = S.devotionals.filter((d) => d.active);
    const todayDev = U.pickDevotional(active, today, CFG.PLAN_START);
    const pool = active.filter((d) => !d.publish_date).length;
    return `<div class="card panel">
      <div class="toolbar">
        <span class="dev-meta">${pool} devocional(is) na rotação diária (ciclo de ${pool} dias) ·
          devocionais com data fixa substituem a rotação naquele dia.</span>
        <button class="btn" data-act="new-dev">＋ Novo devocional</button>
      </div>
      ${S.devotionals.length ? S.devotionals.map((d) => `
        <div class="dev-row">
          <div class="thumb" style="background-image:url('${esc(d.image_url || '')}')"></div>
          <div class="dev-main">
            <div class="dev-name">${esc(d.title)}
              ${todayDev && todayDev.id === d.id ? '<span class="pill today">hoje</span>' : ''}
              ${!d.active ? '<span class="pill off">inativo</span>' : ''}</div>
            <div class="dev-meta">${esc(d.verse_ref || '')} ·
              ${d.publish_date ? `📅 ${esc(U.fmtShort(d.publish_date))}` : `rotação · posição ${d.position}`} ·
              ${(d.checklist || []).length} itens de estudo</div>
          </div>
          <div class="dev-actions">
            <button class="sbtn gold" data-act="edit-dev" data-id="${d.id}">Editar</button>
            <button class="sbtn" data-act="dup-dev" data-id="${d.id}">Duplicar</button>
            <button class="sbtn bad" data-act="del-dev" data-id="${d.id}">Excluir</button>
          </div>
        </div>`).join('') : '<div class="empty">Nenhum devocional ainda.</div>'}
    </div>`;
  }

  function blankDev() {
    const maxPos = S.devotionals.reduce((m, d) => Math.max(m, d.position || 0), 0);
    return { title: '', subtitle: '', verse_ref: '', verse_text: '', image_url: '', theme_color: '#8B5E3C',
      sections: [{ icon: '📖', title: 'Reflexão do Dia', text: '' }], checklist: [''], prayer: '',
      publish_date: null, position: maxPos + 1, active: true };
  }

  function openEditor(dev) {
    const d = JSON.parse(JSON.stringify(dev));
    const t = document.getElementById('tab');
    const secHtml = (s, i) => `
      <div class="sub-item" data-sec="${i}">
        <div class="row"><input class="icon" value="${esc(s.icon)}" data-f="icon" maxlength="4" aria-label="Ícone">
          <input value="${esc(s.title)}" data-f="title" placeholder="Título da seção">
          <button type="button" class="sbtn bad" data-rm-sec="${i}">✕</button></div>
        <textarea data-f="text" placeholder="Texto">${esc(s.text)}</textarea>
      </div>`;
    const chkHtml = (c, i) => `
      <div class="inline-row" data-chk="${i}"><input value="${esc(c)}" placeholder="Ex.: Li e meditei em ...">
        <button type="button" class="sbtn bad" data-rm-chk="${i}">✕</button></div>`;

    t.innerHTML = `<div class="card panel">
      <form id="devForm">
        <div class="toolbar"><div class="section-h" style="margin:0">${d.id ? 'Editar devocional' : 'Novo devocional'}</div>
          <button type="button" class="sbtn" data-act="cancel-edit">← Voltar</button></div>
        <div class="form-grid">
          <div class="field full"><label>Título *</label><input name="title" required value="${esc(d.title)}"></div>
          <div class="field full"><label>Subtítulo</label><input name="subtitle" value="${esc(d.subtitle)}"></div>
          <div class="field"><label>Referência bíblica</label><input name="verse_ref" value="${esc(d.verse_ref)}" placeholder="Ex.: Neemias 13.7"></div>
          <div class="field"><label>Cor do tema</label><input name="theme_color" type="color" class="color-in" value="${esc(d.theme_color || '#8B5E3C')}"></div>
          <div class="field full"><label>Texto do versículo</label><textarea name="verse_text" style="min-height:80px">${esc(d.verse_text)}</textarea></div>
          <div class="field full"><label>Imagem de fundo</label>
            <input type="hidden" name="image_url" value="${esc(d.image_url || '')}">
            <div class="img-preview" id="imgPrev" style="background-image:url('${esc(d.image_url || '')}')"></div>
            <small>Toque numa imagem para escolher. Para cadastrar novas, use a aba <b>Links de imagens</b>.</small>
            <div class="img-picker" id="imgPicker">${pickerHtml(d.image_url)}</div></div>
          <div class="field"><label>Data fixa (opcional)</label><input name="publish_date" type="date" value="${esc(d.publish_date || '')}">
            <small>Vazio = entra na rotação diária.</small></div>
          <div class="field"><label>Posição na rotação</label><input name="position" type="number" value="${d.position || 0}"></div>
          <div class="field full"><label class="check-in"><input name="active" type="checkbox" ${d.active ? 'checked' : ''}> Ativo (visível no app)</label></div>
        </div>

        <div class="section-h">Seções do texto</div>
        <div class="sub-list" id="secList">${(d.sections || []).map(secHtml).join('')}</div>
        <button type="button" class="sbtn" data-add-sec style="margin-top:0.6rem">＋ Adicionar seção</button>

        <div class="section-h">Checklist de estudo do dia</div>
        <div class="sub-list" id="chkList">${(d.checklist || []).map(chkHtml).join('')}</div>
        <button type="button" class="sbtn" data-add-chk style="margin-top:0.6rem">＋ Adicionar item</button>

        <div class="section-h">Oração do dia</div>
        <textarea name="prayer">${esc(d.prayer)}</textarea>

        <div class="sticky-actions">
          <button type="button" class="btn ghost" data-act="cancel-edit">Cancelar</button>
          <button type="submit" class="btn">Salvar</button>
        </div>
      </form></div>`;

    const form = document.getElementById('devForm');
    const collect = () => {
      d.sections = [...form.querySelectorAll('[data-sec]')].map((el) => ({
        icon: el.querySelector('[data-f=icon]').value.trim(),
        title: el.querySelector('[data-f=title]').value.trim(),
        text: el.querySelector('[data-f=text]').value.trim() }));
      d.checklist = [...form.querySelectorAll('[data-chk] input')].map((i) => i.value.trim());
    };
    const redrawLists = () => {
      document.getElementById('secList').innerHTML = d.sections.map(secHtml).join('');
      document.getElementById('chkList').innerHTML = d.checklist.map(chkHtml).join('');
    };
    form.addEventListener('click', (e) => {
      const pick = e.target.closest('[data-pick]');
      if (pick) {
        form.image_url.value = pick.dataset.pick;
        document.getElementById('imgPrev').style.backgroundImage = pick.dataset.pick ? `url('${pick.dataset.pick.replace(/'/g, '')}')` : '';
        form.querySelectorAll('[data-pick]').forEach((b) => b.classList.toggle('sel', b === pick));
        return;
      }
      const el = e.target;
      if (el.hasAttribute('data-add-sec')) { collect(); d.sections.push({ icon: '💡', title: '', text: '' }); redrawLists(); }
      if (el.hasAttribute('data-add-chk')) { collect(); d.checklist.push(''); redrawLists();
        const ins = form.querySelectorAll('[data-chk] input'); ins[ins.length - 1].focus(); }
      if (el.dataset.rmSec !== undefined) { collect(); d.sections.splice(+el.dataset.rmSec, 1); redrawLists(); }
      if (el.dataset.rmChk !== undefined) { collect(); d.checklist.splice(+el.dataset.rmChk, 1); redrawLists(); }
    });
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      collect();
      const row = {
        id: d.id, title: form.title.value.trim(), subtitle: form.subtitle.value.trim() || null,
        verse_ref: form.verse_ref.value.trim() || null, verse_text: form.verse_text.value.trim() || null,
        image_url: form.image_url.value.trim() || null, theme_color: form.theme_color.value,
        sections: d.sections.filter((s) => s.title || s.text), checklist: d.checklist.filter(Boolean),
        prayer: form.prayer.value.trim() || null, publish_date: form.publish_date.value || null,
        position: parseInt(form.position.value, 10) || 0, active: form.active.checked,
      };
      if (!row.id) delete row.id;
      const btn = form.querySelector('button[type=submit]');
      btn.disabled = true;
      const ok = await act(() => db.saveDevotional(row), '✓ Devocional salvo');
      btn.disabled = false;
      if (ok) { S.devotionals = await db.allDevotionals(); render(); }
    });
    window.scrollTo({ top: 0 });
  }

  // ─── Biblioteca de imagens ───────────────────────────────────
  const cssUrl = (u) => String(u || '').replace(/['"()\\]/g, '');
  function pickerHtml(current) {
    const list = S.images || [];
    const extra = current && !list.some((i) => i.url === current) ? [{ url: current, label: 'Imagem atual' }] : [];
    return `<button type="button" class="pick none ${!current ? 'sel' : ''}" data-pick=""><span>Sem imagem</span></button>` +
      extra.concat(list).map((i) => `
        <button type="button" class="pick ${i.url === current ? 'sel' : ''}" data-pick="${esc(i.url)}" title="${esc(i.label || '')}"
          style="background-image:url('${esc(cssUrl(i.url))}')"><span>${esc(i.label || '')}</span></button>`).join('') +
      (list.length ? '' : '<div class="dev-meta" style="grid-column:1/-1">Nenhuma imagem cadastrada ainda.</div>');
  }
  function renderImages() {
    const used = (url) => S.devotionals.filter((d) => d.image_url === url).length;
    return `<div class="card panel">
      <p class="dev-meta" style="margin-bottom:1rem">Cadastre aqui os links das imagens de fundo. No editor do devocional,
        o pastor escolhe uma delas vendo as miniaturas. Dica: no Unsplash, clique com o botão direito na foto →
        “Copiar endereço da imagem”.</p>
      <form id="addImg">
        <div class="toolbar">
          <input name="url" type="url" required placeholder="https://images.unsplash.com/photo-...">
        </div>
        <div class="toolbar" style="margin-top:0.5rem">
          <input name="label" maxlength="60" placeholder="Nome (ex.: Lago ao amanhecer)">
          <button class="btn" type="submit">＋ Adicionar imagem</button>
        </div>
        <div class="img-preview" id="newImgPrev" hidden></div>
      </form>
      <div class="section-h">${(S.images || []).length} imagem(ns)</div>
      <div class="img-lib">${(S.images || []).map((i) => `
        <div class="img-card">
          <div class="img-thumb" style="background-image:url('${esc(cssUrl(i.url))}')"></div>
          <input value="${esc(i.label || '')}" data-img-label="${i.id}" maxlength="60" placeholder="Sem nome" aria-label="Nome da imagem">
          <div class="img-foot">
            <span class="dev-meta">${used(i.url) ? `em ${used(i.url)} devocional(is)` : 'não usada'}</span>
            <button class="sbtn bad" data-act="del-img" data-id="${i.id}">Excluir</button>
          </div>
        </div>`).join('') || '<div class="empty">Nenhuma imagem cadastrada.</div>'}</div>
    </div>`;
  }
  function bindImages() {
    const f = document.getElementById('addImg');
    const prev = document.getElementById('newImgPrev');
    f.url.addEventListener('input', () => {
      const u = f.url.value.trim();
      prev.hidden = !/^https?:\/\//.test(u);
      prev.style.backgroundImage = prev.hidden ? '' : `url('${cssUrl(u)}')`;
    });
    f.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const url = f.url.value.trim();
      if (!/^https?:\/\//.test(url)) return U.toast('⚠️ Informe um link começando com https://', 4000);
      const ok = await new Promise((res) => { const im = new Image(); im.onload = () => res(true); im.onerror = () => res(false); im.src = url; setTimeout(() => res(false), 12000); });
      if (!ok && !confirm('Não consegui carregar essa imagem (o link pode não ser de uma imagem). Adicionar mesmo assim?')) return;
      if (await act(() => db.addImage(url, f.label.value.trim()), '✓ Imagem adicionada')) { S.images = await db.images(); render(); }
    });
    document.querySelectorAll('[data-img-label]').forEach((inp) => inp.addEventListener('change', () =>
      act(() => db.updateImage(+inp.dataset.imgLabel, inp.value.trim()), '✓ Nome salvo')
        .then(async (ok) => { if (ok) S.images = await db.images(); })));
  }

  // ─── Rotina ──────────────────────────────────────────────────
  function renderRoutine() {
    return `<div class="card panel">
      <p class="dev-meta" style="margin-bottom:1rem">Estes itens aparecem todos os dias, junto com o checklist do devocional.
        Alterações salvam ao sair do campo.</p>
      ${Object.entries(PERIOD_NAMES).map(([p, name]) => `
        <div class="routine-group">
          <div class="section-h">${name}</div>
          ${S.routine.filter((r) => r.period === p).map((r) => `
            <div class="routine-item" data-rid="${r.id}">
              <input class="pos" type="number" value="${r.position}" data-f="position" title="Ordem">
              <input type="text" value="${esc(r.text)}" data-f="text">
              <label class="check-in" title="Ativo"><input type="checkbox" data-f="active" ${r.active ? 'checked' : ''}> ativo</label>
              <button class="sbtn bad" data-act="del-rt" data-id="${r.id}">✕</button>
            </div>`).join('')}
          <div class="routine-item"><input type="text" placeholder="Novo item…" data-new="${p}">
            <button class="sbtn gold" data-act="add-rt" data-p="${p}">＋</button></div>
        </div>`).join('')}
    </div>`;
  }
  function bindRoutine() {
    document.querySelectorAll('[data-rid]').forEach((row) => {
      row.querySelectorAll('[data-f]').forEach((inp) => inp.addEventListener('change', async () => {
        const id = +row.dataset.rid;
        const r = S.routine.find((x) => x.id === id);
        const upd = { id, period: r.period,
          text: row.querySelector('[data-f=text]').value.trim(),
          position: parseInt(row.querySelector('[data-f=position]').value, 10) || 0,
          active: row.querySelector('[data-f=active]').checked };
        if (upd.text.length < 2) return U.toast('Texto muito curto');
        if (await act(() => db.saveRoutine(upd), '✓ Salvo')) Object.assign(r, upd);
      }));
    });
    document.querySelectorAll('[data-new]').forEach((inp) => inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); inp.nextElementSibling.click(); }
    }));
  }

  // ─── Ações ───────────────────────────────────────────────────
  $view.addEventListener('click', async (e) => {
    const tabBtn = e.target.closest('[data-tab]');
    if (tabBtn) {
      S.tab = tabBtn.dataset.tab; S.lastInvite = null;
      render();
      if (S.tab === 'pending' || S.tab === 'people') { await loadDevices().catch(() => {}); render(); }
      if (S.tab === 'admins') { S.admins = await db.listAdmins().catch(() => S.admins); render(); }
      if (S.tab === 'images') { S.images = await db.images().catch(() => S.images); render(); }
      return;
    }
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const id = b.dataset.id;
    const dev = () => S.devices.find((x) => x.id === id);
    switch (b.dataset.act) {
      case 'logout': await db.signOut(); S.user = null; clearInterval(pollTimer); return renderLogin('login');
      case 'new-code': return showInvite(b.dataset.email, () => db.addAdmin(b.dataset.email));
      case 'reset-admin': {
        const email = b.dataset.email;
        const pw = prompt(`Nova senha provisória para ${email} (mín. 8 caracteres).\nNo próximo acesso a pessoa será obrigada a criar uma senha nova.`, genTempPassword());
        if (pw === null) return;
        if (pw.trim().length < 8) return U.toast('⚠️ A senha provisória precisa ter pelo menos 8 caracteres', 4000);
        return showAccess(email, pw.trim(), true);
      }
      case 'regen-pw': {
        S.tempPw = genTempPassword();
        const i = document.querySelector('#addAdmin [name=password]'); if (i) i.value = S.tempPw;
        return;
      }
      case 'copy-invite': {
        const t = document.getElementById('inviteMsg');
        try { await navigator.clipboard.writeText(t.value); } catch (e) { t.select(); document.execCommand('copy'); }
        return U.toast('📋 Mensagem copiada');
      }
      case 'close-invite': S.lastInvite = null; S.lastAccess = null; return render();
      case 'rm-admin': {
        const email = b.dataset.email;
        if (!confirm(`Remover ${email} dos gerenciadores?`)) return;
        if (await act(() => db.removeAdmin(email), 'Gerenciador removido')) { S.admins = await db.listAdmins(); render(); }
        return;
      }
      case 'refresh': await loadDevices(); render(); return U.toast('Atualizado');
      case 'approve': {
        const sel = document.querySelector(`select[data-for="${id}"]`);
        const target = sel ? sel.value : '';
        const name = dev().display_name;
        if (target && !confirm(`Vincular este aparelho a ${memberName(target)}? O progresso dela(e) passa a aparecer neste celular.`)) return;
        if (await act(() => db.approveDevice(id, target || null),
          target ? `🔗 Aparelho vinculado a ${memberName(target)}` : `✓ ${name} aprovado(a)`)) { await loadDevices(); render(); }
        return;
      }
      case 'block':
        if (!confirm(dev().status === 'pending' ? `Recusar o pedido de ${dev().display_name}?` : 'Bloquear este aparelho? O progresso da pessoa é mantido.')) return;
        if (await act(() => db.setDeviceStatus(id, 'blocked'), 'Aparelho bloqueado')) { await loadDevices(); render(); }
        return;
      case 'unblock':
        if (await act(() => db.setDeviceStatus(id, 'approved'), 'Aparelho desbloqueado')) { await loadDevices(); render(); }
        return;
      case 'move': { const r = document.getElementById('move-' + id); r.hidden = !r.hidden; return; }
      case 'do-move': {
        const target = document.querySelector(`select[data-move="${id}"]`).value;
        if (!confirm(`Mover este aparelho para ${memberName(target)}?`)) return;
        if (await act(() => db.approveDevice(id, target), `Aparelho movido para ${memberName(target)}`)) { await loadDevices(); render(); }
        return;
      }
      case 'remove':
        if (!confirm('Remover este aparelho? Ele perde o acesso e precisará pedir de novo. O progresso da pessoa é mantido.')) return;
        if (await act(() => db.removeDevice(id), 'Aparelho removido')) { await loadDevices(); render(); }
        return;
      case 'rename': {
        const m = S.members.find((x) => x.id === id);
        const n = prompt('Novo nome:', m.display_name);
        if (!n || n.trim().length < 2) return;
        if (await act(() => db.renameMember(id, n.trim()), 'Nome atualizado')) { await loadDevices(); render(); }
        return;
      }
      case 'del-member': {
        const m = S.members.find((x) => x.id === id);
        if (!confirm(`Excluir ${m.display_name}? Isso apaga TODO o progresso e as notas dela(e) e remove os aparelhos vinculados. Não dá para desfazer.`)) return;
        if (await act(() => db.deleteMember(id), 'Pessoa excluída')) { await loadDevices(); render(); }
        return;
      }
      case 'del-img': {
        const img = S.images.find((x) => String(x.id) === id);
        const n = S.devotionals.filter((d) => d.image_url === img.url).length;
        if (!confirm(n ? `Esta imagem está em ${n} devocional(is). Eles continuam com ela, mas ela sai da lista. Excluir?` : 'Excluir esta imagem da lista?')) return;
        if (await act(() => db.deleteImage(img.id), 'Imagem excluída')) { S.images = await db.images(); render(); }
        return;
      }
      case 'new-dev': return openEditor(blankDev());
      case 'edit-dev': return openEditor(S.devotionals.find((x) => String(x.id) === id));
      case 'dup-dev': {
        const src = S.devotionals.find((x) => String(x.id) === id);
        const copy = { ...JSON.parse(JSON.stringify(src)), id: undefined, title: src.title + ' (cópia)',
          publish_date: null, active: false, position: blankDev().position };
        return openEditor(copy);
      }
      case 'del-dev': {
        const src = S.devotionals.find((x) => String(x.id) === id);
        if (!confirm(`Excluir o devocional "${src.title}"? O progresso já registrado dos usuários é mantido.`)) return;
        if (await act(() => db.deleteDevotional(src.id), 'Devocional excluído')) { S.devotionals = await db.allDevotionals(); render(); }
        return;
      }
      case 'cancel-edit': return render();
      case 'add-rt': {
        const p = b.dataset.p;
        const inp = document.querySelector(`[data-new="${p}"]`);
        const text = inp.value.trim();
        if (text.length < 2) return U.toast('Digite o texto do item');
        const pos = S.routine.filter((r) => r.period === p).reduce((m, r) => Math.max(m, r.position), 0) + 1;
        if (await act(() => db.saveRoutine({ period: p, text, position: pos, active: true }), '✓ Item adicionado')) {
          S.routine = await db.allRoutine(); render();
        }
        return;
      }
      case 'del-rt':
        if (!confirm('Excluir este item da rotina?')) return;
        if (await act(() => db.deleteRoutine(+id), 'Item excluído')) { S.routine = await db.allRoutine(); render(); }
        return;
    }
  });

  boot();
})();
