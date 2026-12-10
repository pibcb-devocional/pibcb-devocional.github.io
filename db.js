// ═══════════════════════════════════════════════════════════════
//  Camada de dados — mesma interface para Supabase e modo demo
//  Progresso pertence à PESSOA (member); cada aparelho aprovado é
//  vinculado a uma pessoa pelo gerenciador.
// ═══════════════════════════════════════════════════════════════
(function () {
  const CFG = window.APP_CONFIG || {};
  const IS_DEMO = !CFG.SUPABASE_URL || !CFG.SUPABASE_ANON_KEY;

  function must({ data, error }) {
    if (error) throw error;
    return data;
  }
  const now = () => new Date().toISOString();

  // ─── Supabase ────────────────────────────────────────────────
  function supabaseBackend(isAdmin) {
    const c = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, {
      auth: {
        // chaves separadas: o login do gerenciador não sobrescreve a identidade do aparelho
        storageKey: isAdmin ? 'devo-admin-auth' : 'devo-device-auth',
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    });
    let uid = null;
    let mid = null; // pessoa vinculada ao aparelho

    return {
      mode: 'supabase',

      // ── Identidade do aparelho ──
      async ensureIdentity() {
        let { data: { session } } = await c.auth.getSession();
        if (!session) {
          const res = must(await c.auth.signInAnonymously());
          session = res.session;
        }
        uid = session.user.id;
        return uid;
      },
      useMember(m) { mid = m || null; },
      async myDevice() {
        const d = must(await c.from('devices').select('*, member:members(display_name)').eq('id', uid).maybeSingle());
        mid = d ? d.member_id : null;
        return d;
      },
      async requestAccess(p) {
        must(await c.from('devices').insert({ id: uid, ...p }));
      },
      async touch() {
        await c.rpc('touch_device');
      },

      // ── Conteúdo ──
      async devotionals() {
        return must(await c.from('devotionals').select('*').eq('active', true)
          .order('position').order('id'));
      },
      async routine() {
        return must(await c.from('routine_items').select('*').eq('active', true)
          .order('position').order('id'));
      },

      // ── Progresso (da pessoa) ──
      async dayState(day) {
        const [p, n] = await Promise.all([
          c.from('progress').select('item_key,checked').eq('member_id', mid).eq('day', day),
          c.from('notes').select('content').eq('member_id', mid).eq('day', day).maybeSingle(),
        ]);
        const progress = {};
        must(p).forEach((r) => { progress[r.item_key] = r.checked; });
        return { progress, note: (must(n) || {}).content || '' };
      },
      async setCheck(day, key, checked) {
        must(await c.from('progress').upsert(
          { member_id: mid, day, item_key: key, checked, updated_at: now() },
          { onConflict: 'member_id,day,item_key' }));
      },
      async saveDayLog(day, devotional_id, done, total) {
        must(await c.from('day_log').upsert(
          { member_id: mid, day, devotional_id, done, total, updated_at: now() },
          { onConflict: 'member_id,day' }));
      },
      async saveNote(day, content) {
        must(await c.from('notes').upsert(
          { member_id: mid, day, content, updated_at: now() },
          { onConflict: 'member_id,day' }));
      },
      // Todas as anotações da pessoa (mais recente primeiro)
      async allNotes() {
        return must(await c.from('notes').select('day,content,updated_at')
          .eq('member_id', mid).neq('content', '').order('day', { ascending: false }).limit(1000));
      },
      async history(limit = 400) {
        return must(await c.from('day_log').select('day,done,total,devotional_id')
          .eq('member_id', mid).order('day', { ascending: false }).limit(limit));
      },

      // ── Gerenciador ──
      async adminUser() {
        const { data: { session } } = await c.auth.getSession();
        if (!session || session.user.is_anonymous) return null;
        return session.user;
      },
      async signIn(email, password) {
        must(await c.auth.signInWithPassword({ email, password }));
      },
      async signOut() { await c.auth.signOut(); },
      async isAdmin() { return must(await c.rpc('is_admin')) === true; },
      // ── Contas de gerenciador ──
      async signUp(email, password, redirectTo) {
        const r = must(await c.auth.signUp({ email, password, options: { emailRedirectTo: redirectTo } }));
        return { needsConfirm: !r.session };
      },
      // 'ok' | 'no_invite' | 'wrong:<restantes>'
      async claimInvite(code) { return must(await c.rpc('claim_admin_invite', { p_code: code })); },
      async listAdmins() { return must(await c.rpc('list_admins')); },
      async addAdmin(email) { return must(await c.rpc('add_admin', { p_email: email })); },          // devolve o código
      async resetAdminAccess(email) { return must(await c.rpc('reset_admin_access', { p_email: email })); }, // novo código
      async removeAdmin(email) { must(await c.rpc('remove_admin', { p_email: email })); },
      // Acesso direto: cria (ou redefine) com senha provisória → 'created' | 'updated'
      async setAdminPassword(email, pw) { return must(await c.rpc('set_admin_password', { p_email: email, p_password: pw })); },
      async mustChangePassword() { return must(await c.rpc('admin_must_change_password')) === true; },
      async changeOwnPassword(pw) {
        must(await c.auth.updateUser({ password: pw }));
        must(await c.rpc('admin_password_changed'));
      },
      async devices() {
        return must(await c.from('devices').select('*').order('requested_at', { ascending: false }));
      },
      async members() {
        return must(await c.from('member_overview').select('*').order('display_name'));
      },
      // memberId nulo = nova pessoa; senão vincula (ou move) o aparelho para ela
      async approveDevice(id, memberId) {
        return must(await c.rpc('approve_device', { p_device: id, p_member: memberId || null }));
      },
      async setDeviceStatus(id, status) {
        must(await c.from('devices').update({ status }).eq('id', id));
      },
      async removeDevice(id) {
        must(await c.from('devices').delete().eq('id', id));
      },
      async renameMember(id, display_name) {
        must(await c.from('members').update({ display_name }).eq('id', id));
      },
      async deleteMember(id) {
        must(await c.from('members').delete().eq('id', id));
      },
      async allDevotionals() {
        return must(await c.from('devotionals').select('*').order('position').order('id'));
      },
      async saveDevotional(d) {
        const { id, created_at, ...row } = d;
        row.updated_at = now();
        if (id) must(await c.from('devotionals').update(row).eq('id', id));
        else must(await c.from('devotionals').insert(row));
      },
      async deleteDevotional(id) { must(await c.from('devotionals').delete().eq('id', id)); },
      // ── Biblioteca de imagens ──
      async images() { return must(await c.from('image_library').select('*').order('position').order('id')); },
      async addImage(url, label) {
        const maxPos = must(await c.from('image_library').select('position').order('position', { ascending: false }).limit(1));
        return must(await c.from('image_library').insert({ url, label: label || null, position: ((maxPos[0] || {}).position || 0) + 1 }).select().single());
      },
      async updateImage(id, label) { must(await c.from('image_library').update({ label: label || null }).eq('id', id)); },
      async deleteImage(id) { must(await c.from('image_library').delete().eq('id', id)); },
      async allRoutine() {
        return must(await c.from('routine_items').select('*').order('period').order('position').order('id'));
      },
      async saveRoutine(r) {
        const { id, created_at, ...row } = r;
        if (id) must(await c.from('routine_items').update(row).eq('id', id));
        else must(await c.from('routine_items').insert(row));
      },
      async deleteRoutine(id) { must(await c.from('routine_items').delete().eq('id', id)); },
    };
  }

  // ─── Modo demonstração (localStorage) ────────────────────────
  function demoBackend() {
    const KEY = 'devo-demo-db-v2';
    const load = () => {
      let s = null;
      try { s = JSON.parse(localStorage.getItem(KEY)); } catch (e) { /* vazio */ }
      if (!s) {
        const seed = JSON.parse(JSON.stringify(window.DEMO_SEED || { devotionals: [], routine: [] }));
        s = { uid: null, devices: {}, members: {}, devotionals: seed.devotionals, routine: seed.routine,
              progress: {}, daylog: {}, notes: {}, admin: false, seq: 1000 };
      }
      return s;
    };
    const save = (s) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* cheio */ } };
    const st = () => load();
    const nap = () => new Promise((r) => setTimeout(r, 120));
    const myMid = (s) => {
      const d = s.devices[s.uid];
      return d && d.status === 'approved' && d.member_id ? d.member_id : null;
    };
    const guard = (s) => { const m = myMid(s); if (!m) throw new Error('Aparelho não aprovado'); return m; };
    const sortPos = (a, b) => (a.position - b.position) || (a.id - b.id);

    return {
      mode: 'demo',
      async ensureIdentity() {
        const s = st();
        if (!s.uid) { s.uid = crypto.randomUUID(); save(s); }
        return s.uid;
      },
      useMember() {},
      async myDevice() {
        await nap(); const s = st(); const d = s.devices[s.uid];
        if (!d) return null;
        const m = d.member_id && s.members[d.member_id];
        return { ...d, member: m ? { display_name: m.display_name } : null };
      },
      async requestAccess(p) {
        const s = st();
        s.devices[s.uid] = { id: s.uid, ...p, status: 'pending', member_id: null, requested_at: now(),
                             decided_at: null, last_seen_at: null };
        save(s);
      },
      async touch() { const s = st(); if (s.devices[s.uid]) { s.devices[s.uid].last_seen_at = now(); save(s); } },
      async devotionals() { await nap(); const s = st(); guard(s); return s.devotionals.filter((d) => d.active).sort(sortPos); },
      async routine() { const s = st(); guard(s); return s.routine.filter((r) => r.active).sort(sortPos); },
      async dayState(day) {
        await nap(); const s = st(); const m = guard(s);
        return { progress: ((s.progress[m] || {})[day]) || {}, note: ((s.notes[m] || {})[day]) || '' };
      },
      async setCheck(day, key, checked) {
        const s = st(); const m = guard(s);
        s.progress[m] = s.progress[m] || {};
        s.progress[m][day] = s.progress[m][day] || {};
        s.progress[m][day][key] = checked; save(s);
      },
      async saveDayLog(day, devotional_id, done, total) {
        const s = st(); const m = guard(s);
        s.daylog[m] = s.daylog[m] || {};
        s.daylog[m][day] = { day, devotional_id, done, total }; save(s);
      },
      async saveNote(day, content) {
        const s = st(); const m = guard(s);
        s.notes[m] = s.notes[m] || {}; s.notes[m][day] = content; save(s);
      },
      async allNotes() {
        const s = st(); const m = guard(s);
        return Object.entries(s.notes[m] || {}).filter(([, c]) => (c || '').trim())
          .map(([day, content]) => ({ day, content, updated_at: null }))
          .sort((a, b) => (a.day < b.day ? 1 : -1));
      },
      async history() {
        const s = st(); const m = guard(s);
        return Object.values(s.daylog[m] || {}).sort((a, b) => (a.day < b.day ? 1 : -1));
      },

      // Demo: o 1º e-mail que entra vira gerenciador; os demais precisam de convite + código
      async adminUser() { const s = st(); return s.adminEmail ? { email: s.adminEmail } : null; },
      async signIn(email) {
        const s = st(); const e = (email || 'gerenciador@demo').toLowerCase();
        s.admins = s.admins || [];
        if (!s.admins.length) s.admins.push({ email: e, since: now(), pending: false });
        s.adminEmail = e; save(s);
      },
      async signUp(email) { await this.signIn(email); return { needsConfirm: false }; },
      async signOut() { const s = st(); s.adminEmail = null; save(s); },
      async isAdmin() { const s = st(); return !!(s.admins || []).find((a) => a.email === s.adminEmail && !a.pending); },
      async claimInvite(code) {
        const s = st(); const a = (s.admins || []).find((x) => x.email === s.adminEmail);
        if (a && !a.pending) return 'ok';
        if (!a || (a.attempts || 0) >= 5) return 'no_invite';
        if (String(code).toUpperCase().replace(/[^A-Z0-9]/g, '') !== a.code.replace('-', '')) {
          a.attempts = (a.attempts || 0) + 1; save(s); return 'wrong:' + (5 - a.attempts);
        }
        a.pending = false; a.since = now(); delete a.code; save(s); return 'ok';
      },
      async listAdmins() {
        const s = st();
        return (s.admins || []).map(({ code, attempts, ...a }) => ({ ...a, is_me: a.email === s.adminEmail }))
          .sort((x, y) => (x.pending - y.pending) || x.email.localeCompare(y.email));
      },
      async addAdmin(email) {
        const s = st(); const e = email.trim().toLowerCase();
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw new Error('E-mail inválido');
        s.admins = s.admins || [];
        if (s.admins.some((a) => a.email === e && !a.pending)) throw new Error('Este e-mail já é gerenciador');
        const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; let c = '';
        for (let i = 0; i < 6; i++) c += A[Math.floor(Math.random() * A.length)];
        const code = c.slice(0, 3) + '-' + c.slice(3);
        s.admins = s.admins.filter((a) => a.email !== e);
        s.admins.push({ email: e, code, attempts: 0, since: now(), pending: true,
                        expires_at: new Date(Date.now() + 7 * 864e5).toISOString() });
        save(s); return code;
      },
      async resetAdminAccess(email) {
        const s = st(); if (email === s.adminEmail) throw new Error('Para trocar a sua própria senha, peça a outro gerenciador');
        s.admins = (s.admins || []).filter((a) => a.email !== email); save(s);
        return this.addAdmin(email);
      },
      async setAdminPassword(email, pw) {
        const s = st(); const e = email.trim().toLowerCase();
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw new Error('E-mail inválido');
        if ((pw || '').length < 8) throw new Error('A senha provisória precisa ter pelo menos 8 caracteres');
        if (e === s.adminEmail) throw new Error('Para trocar a sua própria senha, peça a outro gerenciador');
        s.admins = s.admins || [];
        const old = s.admins.find((a) => a.email === e && !a.pending);
        s.admins = s.admins.filter((a) => a.email !== e);
        s.admins.push({ email: e, since: old ? old.since : now(), pending: false, must_change: true });
        save(s); return old ? 'updated' : 'created';
      },
      async mustChangePassword() { const s = st(); return !!(s.admins || []).find((a) => a.email === s.adminEmail && a.must_change); },
      async changeOwnPassword() { const s = st(); const a = (s.admins || []).find((x) => x.email === s.adminEmail); if (a) a.must_change = false; save(s); },
      async removeAdmin(email) {
        const s = st(); const e = email.toLowerCase();
        if (e === s.adminEmail) throw new Error('Você não pode remover a si mesmo');
        s.admins = (s.admins || []).filter((a) => a.email !== e); save(s);
      },
      async devices() {
        await nap();
        return Object.values(st().devices).sort((a, b) => (a.requested_at < b.requested_at ? 1 : -1));
      },
      async members() {
        const s = st();
        return Object.values(s.members).map((m) => {
          const logs = Object.values(s.daylog[m.id] || {});
          const devs = Object.values(s.devices).filter((d) => d.member_id === m.id);
          return { ...m,
            last_day: logs.map((l) => l.day).sort().pop() || null,
            active_days: logs.filter((l) => l.done > 0).length,
            full_days: logs.filter((l) => l.total > 0 && l.done >= l.total).length,
            device_count: devs.length,
            last_seen_at: devs.map((d) => d.last_seen_at).filter(Boolean).sort().pop() || null };
        }).sort((a, b) => a.display_name.localeCompare(b.display_name));
      },
      async approveDevice(id, memberId) {
        const s = st(); const d = s.devices[id];
        let m = memberId;
        if (!m) {
          m = crypto.randomUUID();
          s.members[m] = { id: m, display_name: d.display_name, contact: d.contact || null, created_at: now() };
        } else if (!s.members[m]) throw new Error('Pessoa não encontrada');
        Object.assign(d, { member_id: m, status: 'approved', decided_at: now() });
        save(s); return m;
      },
      async setDeviceStatus(id, status) {
        const s = st(); Object.assign(s.devices[id], { status, decided_at: now() }); save(s);
      },
      async removeDevice(id) { const s = st(); delete s.devices[id]; save(s); },
      async renameMember(id, display_name) { const s = st(); s.members[id].display_name = display_name; save(s); },
      async deleteMember(id) {
        const s = st(); delete s.members[id]; delete s.progress[id]; delete s.daylog[id]; delete s.notes[id];
        Object.keys(s.devices).forEach((k) => { if (s.devices[k].member_id === id) delete s.devices[k]; });
        save(s);
      },
      async allDevotionals() { await nap(); return st().devotionals.slice().sort(sortPos); },
      async saveDevotional(d) {
        const s = st();
        if (d.publish_date && s.devotionals.some((x) => x.publish_date === d.publish_date && x.id !== d.id)) {
          throw new Error('Já existe um devocional para essa data.');
        }
        if (d.id) s.devotionals = s.devotionals.map((x) => (x.id === d.id ? { ...x, ...d } : x));
        else s.devotionals.push({ ...d, id: ++s.seq });
        save(s);
      },
      async deleteDevotional(id) { const s = st(); s.devotionals = s.devotionals.filter((x) => x.id !== id); save(s); },
      async images() {
        const s = st();
        if (!s.images) { s.images = ((window.DEMO_SEED || {}).images || []).map((x, i) => ({ id: ++s.seq, url: x.url, label: x.label, position: i + 1 })); save(s); }
        return s.images.slice().sort(sortPos);
      },
      async addImage(url, label) {
        const list = await this.images(); const s = st();
        if (list.some((x) => x.url === url)) throw new Error('Esta imagem já está na lista');
        const row = { id: ++s.seq, url, label: label || null, position: list.length + 1 };
        s.images.push(row); save(s); return row;
      },
      async updateImage(id, label) { const s = st(); const x = (s.images || []).find((i) => i.id === id); if (x) x.label = label || null; save(s); },
      async deleteImage(id) { const s = st(); s.images = (s.images || []).filter((x) => x.id !== id); save(s); },
      async allRoutine() { return st().routine.slice().sort(sortPos); },
      async saveRoutine(r) {
        const s = st();
        if (r.id) s.routine = s.routine.map((x) => (x.id === r.id ? { ...x, ...r } : x));
        else s.routine.push({ ...r, id: ++s.seq });
        save(s);
      },
      async deleteRoutine(id) { const s = st(); s.routine = s.routine.filter((x) => x.id !== id); save(s); },
    };
  }

  window.createDB = function (opts = {}) {
    if (IS_DEMO) return demoBackend();
    return supabaseBackend(!!opts.admin);
  };
  window.IS_DEMO = IS_DEMO;
})();
