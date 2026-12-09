// ═══════════════════════════════════════════════════════════════
//  Painel do gerenciador
// ═══════════════════════════════════════════════════════════════
(function () {
  const CFG = window.APP_CONFIG;
  const db = window.createDB({ admin: true });
  const $view = document.getElementById('view');
  const esc = U.esc;
  const PERIOD_NAMES = { morning: '🌅 Manhã — Consagração', day: '🧠 Durante o Dia — Vigilância', night: '🌆 Noite — Exame Espiritual' };
  const S = { user: null, tab: 'pending', devices: [], members: [], devotionals: [], routine: [], filter: '' };

  if (window.IS_DEMO) document.getElementById('demoBanner').hidden = false;

  // ─── Login ───────────────────────────────────────────────────
  async function boot() {
    try {
      S.user = await db.adminUser();
      if (S.user && !(await db.isAdmin())) {
        await db.signOut(); S.user = null;
        return renderLogin('Este usuário não está cadastrado como gerenciador.');
      }
    } catch (e) { S.user = null; }
    if (!S.user) return renderLogin();
    await loadAll();
    render();
    setInterval(async () => { if (S.tab === 'pending' || S.tab === 'people') { await loadDevices(); if (!document.querySelector('input:focus, select:focus') && !document.querySelector('.move-row:not([hidden])')) render(); } }, 30000);
  }

  function renderLogin(msg) {
    $view.innerHTML = `
      <div style="max-width:420px;margin:8vh auto 0">
        <header class="app-head"><div class="app-title">${esc(CFG.APP_NAME)}</div>
          <div class="app-tagline">Painel do gerenciador</div></header>
        <div class="card gate">
          <form id="login">
            <div class="field"><label>E-mail</label><input name="email" type="email" required autocomplete="username"></div>
            <div class="field"><label>Senha</label><input name="password" type="password" required autocomplete="current-password"></div>
            <button class="btn" type="submit">Entrar</button>
            <p class="hint" id="loginMsg" style="color:var(--bad)">${esc(msg || '')}</p>
          </form>
        </div>
      </div>`;
    document.getElementById('login').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const f = ev.target; const b = f.querySelector('button');
      b.disabled = true; b.textContent = 'Entrando…';
      try {
        await db.signIn(f.email.value.trim(), f.password.value);
        if (!(await db.isAdmin())) { await db.signOut(); throw new Error('Este usuário não está cadastrado como gerenciador.'); }
        boot();
      } catch (e) {
        document.getElementById('loginMsg').textContent = U.errMsg(e);
        b.disabled = false; b.textContent = 'Entrar';
      }
    });
  }

  // ─── Dados ───────────────────────────────────────────────────
  async function loadDevices() {
    const [d, m] = await Promise.all([db.devices(), db.members()]);
    S.devices = d; S.members = m;
  }
  async function loadAll() {
    try {
      const [d, m, v, r] = await Promise.all([db.devices(), db.members(), db.allDevotionals(), db.allRoutine()]);
      S.devices = d; S.members = m; S.devotionals = v; S.routine = r;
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
      ['routine', 'Checklists da rotina'],
    ];
    $view.innerHTML = `
      <div class="adm-head">
        <div><div class="app-title">${esc(CFG.APP_NAME)}</div><div class="app-tagline">Painel do gerenciador</div></div>
        <div class="adm-user">${esc(S.user.email || '')} <button class="link-btn" data-act="logout">sair</button></div>
      </div>
      <nav class="adm-tabs">${tabs.map(([k, l]) => `<button data-tab="${k}" class="${S.tab === k ? 'active' : ''}">${l}</button>`).join('')}</nav>
      <div id="tab"></div>`;
    const t = document.getElementById('tab');
    if (S.tab === 'pending') t.innerHTML = renderPending();
    if (S.tab === 'people') t.innerHTML = renderPeople();
    if (S.tab === 'devotionals') t.innerHTML = renderDevotionals();
    if (S.tab === 'routine') { t.innerHTML = renderRoutine(); bindRoutine(); }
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
          <div class="field full"><label>Imagem de fundo (URL)</label>
            <input name="image_url" value="${esc(d.image_url)}" placeholder="https://images.unsplash.com/...">
            <small>Dica: use fotos de natureza do Unsplash (copie o endereço da imagem).</small>
            <div class="img-preview" id="imgPrev" style="background-image:url('${esc(d.image_url || '')}')"></div></div>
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
    form.image_url.addEventListener('input', () => {
      document.getElementById('imgPrev').style.backgroundImage = `url('${form.image_url.value.replace(/'/g, '')}')`;
    });
    form.addEventListener('click', (e) => {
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
      S.tab = tabBtn.dataset.tab;
      render();
      if (S.tab === 'pending' || S.tab === 'people') { await loadDevices().catch(() => {}); render(); }
      return;
    }
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const id = b.dataset.id;
    const dev = () => S.devices.find((x) => x.id === id);
    switch (b.dataset.act) {
      case 'logout': await db.signOut(); S.user = null; return renderLogin();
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
