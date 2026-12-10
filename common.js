// Utilitários compartilhados entre app e painel
(function () {
  const U = {};

  U.esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // Data local (fuso do aparelho) no formato AAAA-MM-DD
  U.isoDay = (d = new Date()) => {
    const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
    return z.toISOString().slice(0, 10);
  };
  U.addDays = (iso, n) => {
    const d = new Date(iso + 'T12:00:00');
    d.setDate(d.getDate() + n);
    return U.isoDay(d);
  };
  U.daysBetween = (a, b) =>
    Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);

  U.fmtLong = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('pt-BR',
    { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  U.fmtShort = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('pt-BR',
    { weekday: 'short', day: '2-digit', month: 'short' });
  U.fmtDateTime = (ts) => ts ? new Date(ts).toLocaleString('pt-BR',
    { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';

  // Qual devocional aparece em determinado dia:
  // 1º um com data fixa igual; senão, rotação entre os sem data.
  U.pickDevotional = (list, day, planStart) => {
    if (!list || !list.length) return null;
    const fixed = list.find((d) => d.publish_date === day);
    if (fixed) return fixed;
    const pool = list.filter((d) => !d.publish_date);
    if (!pool.length) return null;
    const n = pool.length;
    const idx = ((U.daysBetween(planStart || '2025-01-01', day) % n) + n) % n;
    return Object.assign({ _index: idx + 1, _count: n }, pool[idx]);
  };

  // Código curto e legível do aparelho, mostrado ao usuário e ao gerenciador
  U.deviceCode = (uid) => (uid || '').replace(/-/g, '').slice(0, 8).toUpperCase().replace(/(.{4})/, '$1-');

  U.deviceLabel = () => {
    const ua = navigator.userAgent;
    const os = /iPhone|iPad|iPod/.test(ua) ? 'iPhone/iPad'
      : /Android/.test(ua) ? 'Android'
      : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Outro';
    const br = /Edg\//.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung Internet'
      : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /FxiOS|Firefox\//.test(ua) ? 'Firefox'
      : /Safari\//.test(ua) ? 'Safari' : 'Navegador';
    return `${os} · ${br}`;
  };

  U.toast = (msg, ms = 2800) => {
    let t = document.getElementById('toast');
    if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; document.body.appendChild(t); }
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(U._tt);
    U._tt = setTimeout(() => t.classList.remove('show'), ms);
  };

  U.errMsg = (e) => {
    const m = (e && (e.message || e.error_description)) || String(e);
    if (/Failed to fetch|NetworkError|network/i.test(m)) return 'Sem conexão com a internet.';
    if (/Anonymous sign-ins are disabled/i.test(m)) return 'Login anônimo desativado no Supabase (veja o README).';
    if (/Invalid login credentials/i.test(m)) return 'E-mail ou senha incorretos.';
    if (/duplicate key.*publish_date/i.test(m)) return 'Já existe um devocional para essa data.';
    if (/duplicate key.*image_library/i.test(m)) return 'Esta imagem já está na lista.';
    if (/image_library_url_check/i.test(m)) return 'O link precisa começar com http:// ou https://';
    if (/row-level security/i.test(m)) return 'Sem permissão para esta ação.';
    if (/Email not confirmed/i.test(m)) return 'Confirme seu e-mail pelo link enviado antes de entrar.';
    if (/User already registered/i.test(m)) return 'Este e-mail já tem conta. Use "Entrar" ou "Esqueci minha senha".';
    if (/Password should be at least/i.test(m)) return 'A senha precisa ter pelo menos 8 caracteres.';
    if (/rate limit|too many/i.test(m)) return 'Muitas tentativas. Aguarde alguns minutos e tente de novo.';
    return m;
  };

  window.U = U;
})();
