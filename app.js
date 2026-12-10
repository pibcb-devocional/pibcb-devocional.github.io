// ═══════════════════════════════════════════════════════════════
//  App do usuário (PWA)
// ═══════════════════════════════════════════════════════════════
(function () {
  const CFG = window.APP_CONFIG;
  const db = window.createDB();
  const $view = document.getElementById('view');
  const DEFAULT_BG = 'https://images.unsplash.com/photo-1501854140801-50d01698950b?w=1200&q=80';
  const PERIODS = [
    { key: 'morning', emoji: '🌅', title: 'Manhã — Consagração' },
    { key: 'day', emoji: '🧠', title: 'Durante o Dia — Vigilância' },
    { key: 'study', emoji: '📚', title: 'Estudo do Dia' },
    { key: 'night', emoji: '🌆', title: 'Noite — Exame Espiritual' },
  ];
  const MAX_BACK_DAYS = 30;

  const S = {
    uid: null, device: null, devotionals: [], routine: [], history: {},
    day: U.isoDay(), dayState: { progress: {}, note: '' }, tab: 'today', offline: false,
  };

  // ─── Cache local (para abrir offline) ────────────────────────
  const cache = {
    get(k) { try { return JSON.parse(localStorage.getItem('devo-c-' + k)); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem('devo-c-' + k, JSON.stringify(v)); } catch (e) { /* cheio */ } },
  };
  const isNetErr = (e) => /Failed to fetch|NetworkError|network|Load failed|fetch/i.test((e && e.message) || String(e));

  // ─── Fila de gravações offline ───────────────────────────────
  const QK = 'devo-queue';
  const qLoad = () => cache.get(QK) || [];
  const qSave = (q) => cache.set(QK, q);
  async function runOp(op) {
    if (op.t === 'check') return db.setCheck(op.day, op.key, op.checked);
    if (op.t === 'log') return db.saveDayLog(op.day, op.dev, op.done, op.total);
    if (op.t === 'note') return db.saveNote(op.day, op.content);
  }
  async function write(op) {
    try {
      await runOp(op);
      if (S.offline) { S.offline = false; flush(); }
    } catch (e) {
      if (isNetErr(e)) {
        const q = qLoad().filter((x) => x.id !== op.id);
        q.push(op); qSave(q); S.offline = true;
      } else {
        U.toast('⚠️ ' + U.errMsg(e));
      }
    }
  }
  async function flush() {
    let q = qLoad();
    if (!q.length) return;
    for (const op of q.slice()) {
      try { await runOp(op); q = q.filter((x) => x.id !== op.id); qSave(q); }
      catch (e) { if (isNetErr(e)) return; q = q.filter((x) => x.id !== op.id); qSave(q); }
    }
    U.toast('☁️ Progresso sincronizado');
  }
  window.addEventListener('online', flush);

  // ─── Fundo ───────────────────────────────────────────────────
  function setBg(url) {
    document.getElementById('bg').style.backgroundImage = `url("${(url || DEFAULT_BG).replace(/"/g, '')}")`;
  }

  // ─── Instalação (PWA) ────────────────────────────────────────
  let deferredPrompt = null;
  const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredPrompt = e; });
  window.addEventListener('appinstalled', () => { deferredPrompt = null; U.toast('✅ App instalado!'); });

  async function install() {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      await deferredPrompt.userChoice.catch(() => null);
      deferredPrompt = null;
      return;
    }
    const body = document.getElementById('installBody');
    body.innerHTML = isIOS()
      ? `<ol><li>Abra este site no <b>Safari</b>.</li>
           <li>Toque em <b>Compartilhar</b> (quadrado com seta ↑).</li>
           <li>Escolha <b>Adicionar à Tela de Início</b>.</li>
           <li>Toque em <b>Adicionar</b>.</li></ol>`
      : `<ol><li>Abra este site no <b>Chrome</b>.</li>
           <li>Toque no menu <b>⋮</b> (canto superior direito).</li>
           <li>Escolha <b>Instalar app</b> ou <b>Adicionar à tela inicial</b>.</li>
           <li>Confirme em <b>Instalar</b>.</li></ol>`;
    document.getElementById('installSheet').hidden = false;
  }
  document.getElementById('installSheet').addEventListener('click', (e) => {
    if (e.target.id === 'installSheet' || e.target.hasAttribute('data-close')) e.currentTarget.hidden = true;
  });
  const installBtn = () => isStandalone() ? '' :
    `<button class="btn ghost" data-act="install" style="margin-top:1rem">📲 Instalar app no celular</button>`;

  // ─── Cabeçalho comum ─────────────────────────────────────────
  const head = (extra = '') => `
    <header class="app-head">
      <div class="app-title">${U.esc(CFG.APP_NAME)}</div>
      <div class="app-tagline">${U.esc(CFG.APP_TAGLINE || '')}</div>
      ${extra}
      ${S.offline ? '<div class="offline-pill">OFFLINE · salvando no aparelho</div>' : ''}
    </header>`;

  // ═════════════════════════════════════════════════════════════
  //  Fluxo de acesso
  // ═════════════════════════════════════════════════════════════
  async function boot() {
    if (window.IS_DEMO) document.getElementById('demoBanner').hidden = false;
    setBg(DEFAULT_BG);
    try {
      S.uid = await db.ensureIdentity();
    } catch (e) {
      return renderError(e);
    }
    await checkDevice();
  }

  async function checkDevice() {
    let dev;
    try {
      dev = await db.myDevice();
      cache.set('device', dev);
    } catch (e) {
      dev = cache.get('device');
      if (!dev || !isNetErr(e)) return renderError(e);
      S.offline = true;
      db.useMember(dev.member_id);
    }
    S.device = dev;
    stopPolling();
    if (!dev) return renderRequest();
    if (dev.status === 'pending' || (dev.status === 'approved' && !dev.member_id)) return renderPending();
    if (dev.status === 'blocked') return renderBlocked();
    return startApp();
  }

  function renderError(e) {
    document.getElementById('tabbar').hidden = true;
    $view.innerHTML = head() + `
      <div class="card gate">
        <h2>Não foi possível conectar</h2>
        <p>${U.esc(U.errMsg(e))}</p>
        <button class="btn" data-act="retry" style="margin-top:1.2rem">Tentar novamente</button>
      </div>`;
  }

  function renderRequest() {
    document.getElementById('tabbar').hidden = true;
    $view.innerHTML = head() + `
      <div class="card gate">
        <h2>Bem-vindo(a)!</h2>
        <p>Este aplicativo é liberado por aparelho. Envie sua solicitação e o gerenciador vai autorizar o acesso deste celular.</p>
        <form id="reqForm" autocomplete="on">
          <div class="field"><label for="fName">Seu nome</label>
            <input id="fName" name="name" required minlength="2" maxlength="80" autocomplete="name" placeholder="Ex.: Maria Souza"></div>
          <div class="field"><label for="fContact">WhatsApp ou e-mail (opcional)</label>
            <input id="fContact" name="contact" maxlength="120" autocomplete="tel" placeholder="Para o gerenciador te identificar"></div>
          <button class="btn" type="submit">Solicitar acesso</button>
        </form>
        <p class="hint" style="margin-top:0.9rem">Já usava o app em outro celular? Use o mesmo nome:
          o gerenciador vincula este aparelho a você e seu progresso continua.</p>
        <div class="hint">Código deste aparelho: <b>${U.deviceCode(S.uid)}</b></div>
        ${installBtn()}
      </div>`;
    document.getElementById('reqForm').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const btn = ev.target.querySelector('button[type=submit]');
      btn.disabled = true; btn.textContent = 'Enviando…';
      try {
        await db.requestAccess({
          display_name: ev.target.name.value.trim(),
          contact: ev.target.contact.value.trim() || null,
          device_label: U.deviceLabel(),
        });
        await checkDevice();
      } catch (e) {
        U.toast('⚠️ ' + U.errMsg(e));
        btn.disabled = false; btn.textContent = 'Solicitar acesso';
      }
    });
  }

  let pollTimer = null;
  function stopPolling() { clearInterval(pollTimer); pollTimer = null; }

  function renderPending() {
    document.getElementById('tabbar').hidden = true;
    $view.innerHTML = head() + `
      <div class="card gate">
        <h2><span class="pulse"></span>Aguardando aprovação</h2>
        <p>Olá, <b>${U.esc(S.device.display_name)}</b>! Sua solicitação foi enviada. Assim que o gerenciador aprovar, o devocional abre automaticamente.</p>
        <div class="code-box"><div class="code-lbl">Código do aparelho</div>${U.deviceCode(S.uid)}</div>
        <p style="font-size:0.85rem">Se precisar, envie este código ao gerenciador para ele identificar seu celular.</p>
        <button class="btn ghost" data-act="retry" style="margin-top:1.2rem">Verificar agora</button>
        ${installBtn()}
        ${window.IS_DEMO ? '<p class="hint">Demo: abra o <a href="admin.html">painel</a>, aprove e volte aqui.</p>' : ''}
      </div>`;
    pollTimer = setInterval(async () => {
      try {
        const d = await db.myDevice();
        if (d && d.status !== 'pending') { U.toast('🙌 Acesso liberado!'); checkDevice(); }
      } catch (e) { /* tenta de novo depois */ }
    }, 15000);
  }

  function renderBlocked() {
    document.getElementById('tabbar').hidden = true;
    $view.innerHTML = head() + `
      <div class="card gate">
        <h2>Acesso não autorizado</h2>
        <p>O gerenciador não liberou este aparelho. Se achar que foi um engano, fale com ele e informe o código abaixo.</p>
        <div class="code-box"><div class="code-lbl">Código do aparelho</div>${U.deviceCode(S.uid)}</div>
        <button class="btn ghost" data-act="retry">Verificar novamente</button>
      </div>`;
  }

  // ═════════════════════════════════════════════════════════════
  //  App liberado
  // ═════════════════════════════════════════════════════════════
  async function startApp() {
    $view.innerHTML = '<div class="splash"><div class="spinner"></div></div>';
    try {
      const [devs, rout, hist] = await Promise.all([db.devotionals(), db.routine(), db.history()]);
      S.devotionals = devs; S.routine = rout;
      S.history = Object.fromEntries(hist.map((h) => [h.day, h]));
      cache.set('content', { devs, rout });
      cache.set('history', S.history);
      db.touch().catch(() => {});
      flush();
    } catch (e) {
      const c = cache.get('content');
      if (!c) return renderError(e);
      S.devotionals = c.devs; S.routine = c.rout; S.history = cache.get('history') || {};
      S.offline = true;
    }
    document.getElementById('tabbar').hidden = false;
    go(S.tab);
  }

  // Busca conteúdo novo publicado pelo gerenciador (sem travar a tela)
  let lastRefresh = Date.now();
  async function refreshContent(force) {
    if (!force && Date.now() - lastRefresh < 60000) return false;
    lastRefresh = Date.now();
    try {
      const [devs, rout] = await Promise.all([db.devotionals(), db.routine()]);
      if (!devs.length && !rout.length) { checkDevice(); return false; } // acesso revogado (RLS devolve vazio)
      const changed = JSON.stringify({ devs, rout }) !== JSON.stringify({ devs: S.devotionals, rout: S.routine });
      S.devotionals = devs; S.routine = rout;
      cache.set('content', { devs, rout });
      if (S.offline) { S.offline = false; flush(); }
      return changed;
    } catch (e) {
      if (/não aprovado|row-level|JWT/i.test((e && e.message) || '')) checkDevice();
      return false;
    }
  }

  function go(tab) {
    S.tab = tab;
    document.querySelectorAll('.tabbar button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    window.scrollTo({ top: 0 });
    if (tab === 'today') return renderToday();
    if (tab === 'history') return renderHistory();
    if (tab === 'notes') return renderNotes();
    if (tab === 'more') return renderMore();
  }
  document.getElementById('tabbar').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tab]');
    if (!b) return;
    if (b.dataset.tab === 'today') {
      S.day = U.isoDay();
      refreshContent(true).then((changed) => { if (changed && S.tab === 'today') renderToday(); });
    }
    go(b.dataset.tab);
  });

  // ─── Itens do dia ────────────────────────────────────────────
  function buildItems(dev) {
    const groups = PERIODS.map((p) => ({ ...p, items: [] }));
    const g = Object.fromEntries(groups.map((x) => [x.key, x]));
    S.routine.forEach((r) => g[r.period] && g[r.period].items.push({ key: 'routine:' + r.id, text: r.text }));
    if (dev) (dev.checklist || []).forEach((t, i) => g.study.items.push({ key: `study:${dev.id}:${i}`, text: t }));
    if (dev) g.study.title = 'Estudo do Dia — ' + dev.title;
    return groups.filter((x) => x.items.length);
  }
  function computeProgress(groups) {
    const keys = groups.flatMap((g) => g.items.map((i) => i.key));
    const done = keys.filter((k) => S.dayState.progress[k]).length;
    return { done, total: keys.length, pct: keys.length ? Math.round((done / keys.length) * 100) : 0 };
  }
  function streak() {
    const today = U.isoDay();
    let d = (S.history[today] && S.history[today].done > 0) ? today : U.addDays(today, -1);
    let n = 0;
    while (S.history[d] && S.history[d].done > 0) { n++; d = U.addDays(d, -1); }
    return n;
  }
  const fullDays = () => Object.values(S.history).filter((h) => h.total > 0 && h.done >= h.total).length;

  async function renderToday() {
    const day = S.day;
    const today = U.isoDay();
    const dev = U.pickDevotional(S.devotionals, day, CFG.PLAN_START);
    setBg(dev && dev.image_url);

    // estado do dia (servidor → cache)
    try {
      S.dayState = await db.dayState(day);
      cache.set('day-' + day, S.dayState);
    } catch (e) {
      S.dayState = cache.get('day-' + day) || { progress: {}, note: '' };
      if (isNetErr(e)) S.offline = true;
    }
    if (S.day !== day || S.tab !== 'today') return; // usuário mudou de tela enquanto carregava

    const groups = buildItems(dev);
    const pr = computeProgress(groups);
    const minDay = U.addDays(today, -MAX_BACK_DAYS);
    const label = !dev ? '' : dev._index ? `DIA ${dev._index} DE ${dev._count}` : 'DEVOCIONAL DO DIA';

    $view.innerHTML = head(`
      <div class="date-row">
        <button class="nav-day" data-act="prev" ${day <= minDay ? 'disabled' : ''} aria-label="Dia anterior">‹</button>
        <div class="date-badge">${U.esc(U.fmtLong(day))}</div>
        <button class="nav-day" data-act="next" ${day >= today ? 'disabled' : ''} aria-label="Próximo dia">›</button>
      </div>
      ${day !== today ? '<button class="back-today" data-act="today">voltar para hoje</button>' : ''}`) + `
      <div class="stats">
        <div class="stat"><div class="stat-num">${streak()}</div><div class="stat-lbl">🔥 Sequência</div></div>
        <div class="ring-wrap">
          <svg width="104" height="104" viewBox="0 0 100 100">
            <circle class="ring-bg" cx="50" cy="50" r="45"/><circle class="ring-fill" id="ring" cx="50" cy="50" r="45"/>
          </svg>
          <div class="ring-text"><span class="ring-pct" id="ringPct">${pr.pct}%</span><span class="ring-label">DO DIA</span></div>
        </div>
        <div class="stat"><div class="stat-num" id="fullDays">${fullDays()}</div><div class="stat-lbl">✅ Completos</div></div>
      </div>
      ${dev ? `
      <div class="card">
        <div class="day-hero" style="background:linear-gradient(135deg, ${U.esc(dev.theme_color || '#8B5E3C')}55 0%, transparent 65%)">
          <div class="day-number">${label}</div>
          <h1 class="day-title">${U.esc(dev.title)}</h1>
          ${dev.subtitle ? `<div class="day-subtitle">${U.esc(dev.subtitle)}</div>` : ''}
          ${dev.verse_ref || dev.verse_text ? `
          <div class="verse-block">
            <div class="verse-ref">📖 ${U.esc(dev.verse_ref || '')}</div>
            ${dev.verse_text ? `<div class="verse-text">“${U.esc(dev.verse_text)}”</div>` : ''}
          </div>` : ''}
        </div>
        ${(dev.sections || []).length ? `<div class="sections">${dev.sections.map((s) => `
          <div class="section-block">
            <div class="section-header"><span>${U.esc(s.icon || '•')}</span><span class="section-title">${U.esc(s.title)}</span></div>
            <p class="section-text">${U.esc(s.text)}</p>
          </div>`).join('')}</div>` : ''}
      </div>` : `<div class="card empty">Nenhum devocional cadastrado ainda.</div>`}
      ${groups.map((g) => `
      <div class="card check-card" data-group="${g.key}">
        <div class="check-head">
          <div class="check-head-l"><span>${g.emoji}</span><span class="check-title">${U.esc(g.title)}</span></div>
          <span class="check-count"></span>
        </div>
        ${g.items.map((it) => `
          <div class="check-item ${S.dayState.progress[it.key] ? 'checked' : ''}" data-key="${U.esc(it.key)}" role="checkbox"
               aria-checked="${!!S.dayState.progress[it.key]}" tabindex="0">
            <div class="check-box"><span class="check-mark">✓</span></div>
            <span class="check-label">${U.esc(it.text)}</span>
          </div>`).join('')}
      </div>`).join('')}
      ${dev && dev.prayer ? `
      <div class="card prayer">
        <div class="prayer-title">🙏 ORAÇÃO DO DIA</div>
        <p class="prayer-text">“${U.esc(dev.prayer)}”</p>
      </div>` : ''}
      <div class="card notes">
        <div class="check-head"><div class="check-head-l"><span>✍️</span><span class="check-title">Notas e reflexões</span></div></div>
        <textarea id="note" placeholder="O que Deus falou ao seu coração hoje?">${U.esc(S.dayState.note)}</textarea>
        <div class="note-status" id="noteStatus"></div>
      </div>`;

    updateProgressUI(groups, dev, false);

    // checks
    $view.querySelectorAll('.check-item').forEach((el) => {
      const toggle = () => {
        const key = el.dataset.key;
        const checked = !el.classList.contains('checked');
        el.classList.toggle('checked', checked);
        el.setAttribute('aria-checked', checked);
        if (navigator.vibrate) navigator.vibrate(12);
        S.dayState.progress[key] = checked;
        cache.set('day-' + day, S.dayState);
        write({ id: `check:${day}:${key}`, t: 'check', day, key, checked });
        updateProgressUI(groups, dev, true);
      };
      el.addEventListener('click', toggle);
      el.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggle(); } });
    });

    // notas com salvamento automático
    const ta = document.getElementById('note');
    const st = document.getElementById('noteStatus');
    let t;
    const saveNote = async () => {
      clearTimeout(t); S.flushNote = null;
      S.dayState.note = ta.value;
      cache.set('day-' + day, S.dayState);
      await write({ id: 'note:' + day, t: 'note', day, content: ta.value });
      st.textContent = S.offline ? 'salvo no aparelho (sincroniza ao reconectar)' : '✓ salvo';
    };
    ta.addEventListener('input', () => {
      st.textContent = 'digitando…';
      clearTimeout(t);
      S.flushNote = saveNote;               // se trocar de aba antes do tempo, salva na hora
      t = setTimeout(saveNote, 1100);
    });
  }

  function updateProgressUI(groups, dev, persist) {
    const pr = computeProgress(groups);
    const ring = document.getElementById('ring');
    if (ring) requestAnimationFrame(() => { ring.style.strokeDashoffset = 283 - (283 * pr.pct) / 100; });
    const pct = document.getElementById('ringPct');
    if (pct) pct.textContent = pr.pct + '%';
    groups.forEach((g) => {
      const n = g.items.filter((i) => S.dayState.progress[i.key]).length;
      const el = $view.querySelector(`[data-group="${g.key}"] .check-count`);
      if (el) el.textContent = `${n}/${g.items.length}`;
    });
    if (!persist) return;
    const day = S.day;
    const prev = S.history[day];
    S.history[day] = { day, done: pr.done, total: pr.total, devotional_id: dev ? dev.id : null };
    cache.set('history', S.history);
    write({ id: 'log:' + day, t: 'log', day, dev: dev ? dev.id : null, done: pr.done, total: pr.total });
    const fd = document.getElementById('fullDays');
    if (fd) fd.textContent = fullDays();
    if (pr.total && pr.done === pr.total && !(prev && prev.done >= prev.total)) {
      U.toast('🙌 Dia completo! Glória a Deus!');
    }
  }

  // ─── Progresso / histórico ───────────────────────────────────
  function renderHistory() {
    setBg(DEFAULT_BG);
    const today = U.isoDay();
    const logs = Object.values(S.history).filter((h) => h.total > 0).sort((a, b) => (a.day < b.day ? 1 : -1));
    const active = logs.filter((h) => h.done > 0).length;

    // calendário: últimas 5 semanas terminando nesta semana
    const end = new Date(today + 'T12:00:00');
    const start = new Date(end); start.setDate(end.getDate() - end.getDay() - 28);
    const cells = [];
    for (let i = 0; i < 35; i++) {
      const d = new Date(start); d.setDate(start.getDate() + i);
      const iso = U.isoDay(d);
      if (iso > today) { cells.push('<div class="cal-d empty"></div>'); continue; }
      const h = S.history[iso];
      const r = h && h.total ? h.done / h.total : 0;
      const lv = r >= 1 ? 'l3' : r >= 0.5 ? 'l2' : r > 0 ? 'l1' : '';
      const nav = iso >= U.addDays(today, -MAX_BACK_DAYS) ? `data-day="${iso}"` : '';
      cells.push(`<div class="cal-d ${lv} ${iso === today ? 'today' : ''}" ${nav} title="${iso}">${d.getDate()}</div>`);
    }

    $view.innerHTML = head() + `
      <div class="stats">
        <div class="stat"><div class="stat-num">${streak()}</div><div class="stat-lbl">🔥 Sequência</div></div>
        <div class="stat"><div class="stat-num">${active}</div><div class="stat-lbl">📖 Dias ativos</div></div>
        <div class="stat"><div class="stat-num">${fullDays()}</div><div class="stat-lbl">✅ Completos</div></div>
      </div>
      <div class="card">
        <div class="card-title">Últimas 5 semanas</div>
        <div class="calendar">
          ${['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((x) => `<div class="cal-h">${x}</div>`).join('')}
          ${cells.join('')}
        </div>
      </div>
      <div class="card">
        <div class="card-title">Histórico</div>
        <div class="hist">
          ${logs.length ? logs.slice(0, 60).map((h) => {
            const p = Math.round((h.done / h.total) * 100);
            const nav = h.day >= U.addDays(today, -MAX_BACK_DAYS) ? `data-day="${h.day}"` : '';
            return `<div class="hist-row" ${nav}>
              <div class="hist-date">${U.esc(U.fmtShort(h.day))}</div>
              <div class="hist-bar"><i style="width:${p}%"></i></div>
              <div class="hist-pct">${p}%</div></div>`;
          }).join('') : '<div class="empty">Seu progresso aparece aqui a partir do primeiro check. 🌱</div>'}
        </div>
      </div>`;
    $view.querySelectorAll('[data-day]').forEach((el) =>
      el.addEventListener('click', () => { S.day = el.dataset.day; go('today'); }));
  }

  // ─── Anotações (estilo Keep) ─────────────────────────────────
  function devForDay(day) {
    const h = S.history[day];
    const byId = h && h.devotional_id && S.devotionals.find((d) => d.id === h.devotional_id);
    return byId || U.pickDevotional(S.devotionals, day, CFG.PLAN_START);
  }
  async function renderNotes() {
    setBg(DEFAULT_BG);
    if (S.flushNote) await S.flushNote().catch(() => {});
    $view.innerHTML = head() + '<div class="splash" style="min-height:30vh"><div class="spinner"></div></div>';
    let notes;
    try {
      notes = await db.allNotes();
      cache.set('notes', notes);
    } catch (e) {
      notes = cache.get('notes') || [];
      if (isNetErr(e)) S.offline = true;
    }
    // anotações ainda não enviadas (offline) aparecem também
    qLoad().filter((op) => op.t === 'note').forEach((op) => {
      const i = notes.findIndex((n) => n.day === op.day);
      if (i >= 0) notes[i] = { ...notes[i], content: op.content };
      else notes.push({ day: op.day, content: op.content });
    });
    notes = notes.filter((n) => (n.content || '').trim()).sort((a, b) => (a.day < b.day ? 1 : -1));
    if (S.tab !== 'notes') return;
    S.notes = notes;
    $view.innerHTML = head() + `
      <div class="notes-bar">
        <input type="search" id="noteSearch" placeholder="🔍 Buscar nas anotações" value="${U.esc(S.noteFilter || '')}">
      </div>
      <div class="keep" id="keep"></div>`;
    const inp = document.getElementById('noteSearch');
    inp.addEventListener('input', () => { S.noteFilter = inp.value; drawNotes(); });
    drawNotes();
  }
  const cap = (x) => x.charAt(0).toUpperCase() + x.slice(1);
  function drawNotes() {
    const q = (S.noteFilter || '').trim().toLowerCase();
    const minDay = U.addDays(U.isoDay(), -MAX_BACK_DAYS);
    const items = (S.notes || []).map((n) => ({ ...n, dev: devForDay(n.day) }))
      .filter((n) => !q || n.content.toLowerCase().includes(q) || ((n.dev && n.dev.title) || '').toLowerCase().includes(q));
    const box = document.getElementById('keep');
    if (!items.length) {
      box.innerHTML = `<div class="card empty" style="grid-column:1/-1">${q ? 'Nenhuma anotação encontrada.' :
        'Suas anotações aparecem aqui. Escreva na aba <b>Hoje</b>, no campo “Anotações”. ✍️'}</div>`;
      return;
    }
    // duas colunas: cada nota vai para a coluna mais "baixa" → a mais recente fica sempre em cima
    const cols = [[], []]; const h = [0, 0];
    items.forEach((n) => {
      const c = h[0] <= h[1] ? 0 : 1;
      cols[c].push(n); h[c] += 4 + Math.min(n.content.length, 600) / 45 + (n.content.match(/\n/g) || []).length;
    });
    const card = (n) => `
      <article class="keep-card" data-note="${n.day}" style="--accent:${U.esc((n.dev && n.dev.theme_color) || '#C9A84C')}">
        <h3 class="keep-title">${U.esc((n.dev && n.dev.title) || 'Anotação')}</h3>
        <div class="keep-date">${U.esc(cap(U.fmtLong(n.day)))}</div>
        <div class="keep-text">${U.esc(n.content)}</div>
        ${n.day >= minDay ? '<div class="keep-open">Abrir o dia →</div>' : ''}
      </article>`;
    box.innerHTML = cols.map((c) => `<div class="keep-col">${c.map(card).join('')}</div>`).join('');
    box.querySelectorAll('[data-note]').forEach((el) => el.addEventListener('click', (e) => {
      const day = el.dataset.note;
      if (e.target.closest('.keep-open')) { S.day = day; return go('today'); }
      el.classList.toggle('open');
    }));
  }

  // ─── Mais ────────────────────────────────────────────────────
  function renderMore() {
    setBg(DEFAULT_BG);
    const d = S.device || {};
    $view.innerHTML = head() + `
      <div class="card more">
        <div class="card-title" style="padding:0 0 0.6rem">Este aparelho</div>
        <div class="kv"><span>Pessoa</span><span>${U.esc((d.member && d.member.display_name) || d.display_name || '—')}</span></div>
        <div class="kv"><span>Código</span><span>${U.deviceCode(S.uid)}</span></div>
        <div class="kv"><span>Status</span><span>✅ Aprovado</span></div>
        <div class="kv"><span>Aparelho</span><span>${U.esc(d.device_label || U.deviceLabel())}</span></div>
        <div class="kv"><span>Aprovado em</span><span>${U.esc(U.fmtDateTime(d.decided_at))}</span></div>
        <div class="kv"><span>Pendências offline</span><span>${qLoad().length}</span></div>
        ${installBtn()}
        <button class="btn ghost" data-act="update" style="margin-top:0.6rem">🔄 Buscar atualizações</button>
      </div>
      <div class="card more">
        <p style="font-size:0.85rem;line-height:1.6;color:rgba(245,237,216,0.7)">
          Seu progresso fica guardado na sua conta de pessoa. Se trocar de celular, limpar os dados do navegador
          ou reinstalar o app, basta solicitar acesso de novo: o gerenciador vincula o novo aparelho a você e
          seu histórico continua de onde parou.</p>
      </div>`;
  }

  // ─── Ações globais ───────────────────────────────────────────
  $view.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const a = b.dataset.act;
    if (a === 'retry') { $view.innerHTML = '<div class="splash"><div class="spinner"></div></div>'; return checkDevice(); }
    if (a === 'install') return install();
    if (a === 'prev') { S.day = U.addDays(S.day, -1); return renderToday(); }
    if (a === 'next') { S.day = U.addDays(S.day, 1); return renderToday(); }
    if (a === 'today') { S.day = U.isoDay(); return renderToday(); }
    if (a === 'update') {
      const reg = 'serviceWorker' in navigator && await navigator.serviceWorker.getRegistration();
      if (reg) await reg.update().catch(() => {});
      location.reload();
    }
  });

  // Ao voltar para o app num novo dia, abre o devocional de hoje
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (S.device && S.device.status === 'pending') return checkDevice();
    if (!S.device || S.device.status !== 'approved') return;
    const newDay = S.tab === 'today' && S.day < U.isoDay() && !$view.querySelector('.back-today');
    if (newDay) S.day = U.isoDay();
    refreshContent(false).then((changed) => {
      if ((changed || newDay) && S.tab === 'today' && !document.querySelector('#note:focus')) renderToday();
    });
    flush();
  });

  // ─── Service worker ──────────────────────────────────────────
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
    // Versão nova instalada → recarrega uma vez para usar os arquivos novos
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController && !reloaded) { reloaded = true; location.reload(); }
    });
  }

  boot();
})();
