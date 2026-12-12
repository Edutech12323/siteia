/* =============================================
   SITEGEN — Painel admin
   ============================================= */

const API_BASE = 'https://sitegen.up.railway.app';
const PLAN_NAMES = { free: 'Free', pro: 'Pro', empresa: 'Empresa' };

const token = localStorage.getItem('sg_token');
let adminSiteId = null;
let currentUser = null;

function showToast(msg, duration = 3500) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), duration);
}

function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined && text !== null) e.textContent = String(text); // sempre texto, nunca HTML
  return e;
}

async function api(path, options = {}) {
  const headers = { 'Authorization': `Bearer ${token}` };
  if (options.body) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Erro no servidor.');
  return data;
}

function deny() {
  document.getElementById('adminDenied').style.display = '';
  document.getElementById('adminApp').style.display = 'none';
}

// ── Números ──
async function loadStats() {
  const s = await api('/admin/stats');
  const box = document.getElementById('adminStats');
  box.innerHTML = '';
  const items = [
    ['Free', s.users.free],
    ['Pro', s.users.pro],
    ['Empresa', s.users.empresa],
    ['Sites', s.sites.total],
    ['No ar', s.sites.live],
    ['R$ / mês', (s.users.pro * 49 + s.users.empresa * 199).toLocaleString('pt-BR')],
  ];
  items.forEach(([label, value]) => {
    const card = el('div', 'admin-stat');
    card.append(el('strong', '', value), el('span', '', label));
    box.appendChild(card);
  });
}

// ── Usuários ──
async function searchUsers() {
  const q = document.getElementById('adminSearch').value.trim();
  try {
    const data = await api('/admin/users?q=' + encodeURIComponent(q));
    const body = document.getElementById('adminUsers');
    body.innerHTML = '';
    if (!data.users.length) {
      const tr = el('tr');
      const td = el('td', '', 'Nenhum cliente encontrado.');
      td.colSpan = 6;
      tr.appendChild(td);
      body.appendChild(tr);
      return;
    }
    data.users.forEach(u => body.appendChild(userRow(u)));
  } catch (e) { showToast(e.message); }
}

function userRow(u) {
  const tr = el('tr');
  const name = el('td', '', u.name);
  if (u.team_owner) name.appendChild(el('div', 'editor-hint', 'membro de equipe'));

  const planTd = el('td');
  const select = el('select', 'admin-select');
  Object.entries(PLAN_NAMES).forEach(([value, label]) => {
    const opt = el('option', '', label);
    opt.value = value;
    if (u.plan === value) opt.selected = true;
    select.appendChild(opt);
  });
  select.onchange = () => changePlan(u, select);
  planTd.appendChild(select);

  const actions = el('td');
  const sitesBtn = el('button', 'btn-outline admin-btn', 'Ver sites');
  sitesBtn.onclick = () => loadUserSites(u);
  const resetBtn = el('button', 'btn-outline admin-btn', 'Zerar gerações');
  resetBtn.onclick = () => resetGenerations(u, tr);
  const delBtn = el('button', 'btn-outline admin-btn admin-danger', 'Excluir conta');
  delBtn.onclick = () => deleteUser(u, tr);
  actions.append(sitesBtn, resetBtn, delBtn);

  tr.append(name, el('td', '', u.email), planTd, el('td', 'gen-cell', u.generations), el('td', '', u.sites), actions);
  return tr;
}

async function changePlan(u, select) {
  const plan = select.value;
  if (!confirm(`Mudar o plano de ${u.email} para ${PLAN_NAMES[plan]}?\n\nIsso NÃO mexe na cobrança do Stripe.`)) {
    select.value = u.plan;
    return;
  }
  try {
    const data = await api(`/admin/users/${encodeURIComponent(u.id)}`, { method: 'POST', body: JSON.stringify({ plan }) });
    u.plan = data.user.plan;
    showToast(`Plano de ${u.email} agora é ${PLAN_NAMES[u.plan]}. ✓`);
    loadStats();
  } catch (e) { select.value = u.plan; showToast(e.message); }
}

async function resetGenerations(u, tr) {
  if (!confirm(`Zerar as gerações de ${u.email}? A pessoa volta a poder gerar.`)) return;
  try {
    const data = await api(`/admin/users/${encodeURIComponent(u.id)}`, { method: 'POST', body: JSON.stringify({ resetGenerations: true }) });
    tr.querySelector('.gen-cell').textContent = data.user.generations;
    showToast('Gerações zeradas. ✓');
  } catch (e) { showToast(e.message); }
}

// Popup "Tem certeza?" — só libera o botão quando o e-mail digitado confere
function confirmDelete(u) {
  return new Promise((resolve) => {
    const overlay = document.getElementById('confirmOverlay');
    const input   = document.getElementById('confirmEmail');
    const ok      = document.getElementById('confirmOk');
    const cancel  = document.getElementById('confirmCancel');
    const target  = String(u.email).toLowerCase();

    document.getElementById('confirmText').textContent  = `Você vai remover a conta de ${u.name} (${u.email}).`;
    document.getElementById('confirmSites').textContent = u.sites;
    input.value = '';
    input.placeholder = u.email;
    ok.disabled = true;

    const done = (answer) => {
      overlay.classList.remove('open');
      input.oninput = ok.onclick = cancel.onclick = overlay.onclick = null;
      document.removeEventListener('keydown', onKey);
      resolve(answer);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') done(false);
      if (e.key === 'Enter' && !ok.disabled) done(true);
    };

    input.oninput  = () => { ok.disabled = input.value.trim().toLowerCase() !== target; };
    ok.onclick     = () => done(true);
    cancel.onclick = () => done(false);
    overlay.onclick = (e) => { if (e.target === overlay) done(false); };   // clicar fora = cancelar
    document.addEventListener('keydown', onKey);

    overlay.classList.add('open');
    setTimeout(() => input.focus(), 50);
  });
}

async function deleteUser(u, tr) {
  if (!(await confirmDelete(u))) return;
  try {
    const data = await api(`/admin/users/${encodeURIComponent(u.id)}`, { method: 'DELETE' });
    tr.remove();
    if (currentUser && currentUser.id === u.id) {
      document.getElementById('adminSitesBox').style.display = 'none';
      closeAdminEditor();
    }
    showToast(data.canceled ? `Conta excluída e ${data.canceled} assinatura(s) cancelada(s). ✓` : 'Conta excluída. ✓', 5000);
    loadStats();
  } catch (e) { showToast(e.message, 5000); }
}

// ── Sites do cliente ──
async function loadUserSites(u) {
  currentUser = u;
  try {
    const data = await api(`/admin/users/${encodeURIComponent(u.id)}/sites`);
    document.getElementById('adminSitesBox').style.display = '';
    document.getElementById('adminSitesTitle').textContent = `Sites de ${u.name} (${u.email})`;
    const grid = document.getElementById('adminSites');
    grid.innerHTML = '';
    if (!data.sites.length) {
      grid.appendChild(el('p', 'editor-hint', 'Esse cliente não tem sites salvos.'));
    }
    data.sites.forEach(s => {
      const card = el('div', 'site-card');
      card.append(el('h4', '', s.title), el('p', '', 'Editado em ' + new Date(s.updated_at).toLocaleString('pt-BR')));
      if (s.slug) {
        const live = el('p', s.published ? 'site-live' : '');
        live.append(s.published ? '🌐 No ar: ' : '⏸ Fora do ar: ');
        const a = el('a', '', `${API_BASE}/${s.slug}`);
        a.href = `${API_BASE}/${s.slug}`;
        a.target = '_blank';
        a.rel = 'noopener';
        live.appendChild(a);
        card.appendChild(live);
      }
      const actions = el('div', 'site-card-actions');
      const open = el('button', 'btn-primary', 'Abrir');
      open.onclick = () => openAdminSite(s.id);
      actions.appendChild(open);
      const move = el('button', 'btn-outline', 'Mover');
      move.onclick = () => moveSite(s);
      actions.appendChild(move);
      if (s.slug) {
        const toggle = el('button', 'btn-outline', s.published ? 'Tirar do ar' : 'Pôr no ar');
        toggle.onclick = () => togglePublished(s);
        actions.appendChild(toggle);
      }
      card.appendChild(actions);
      grid.appendChild(card);
    });
    document.getElementById('adminSitesBox').scrollIntoView({ behavior: 'smooth' });
  } catch (e) { showToast(e.message); }
}

async function moveSite(s) {
  const email = prompt(`Mover o site "${s.title}" para qual conta?\n\nDigite o e-mail da conta nova:`);
  if (email === null) return;
  const target = email.trim();
  if (!target) return;
  if (!confirm(`Mover "${s.title}" para ${target}?\n\nO link continua o mesmo. A conta atual perde o site.`)) return;
  try {
    const data = await api(`/admin/sites/${s.id}/move`, { method: 'POST', body: JSON.stringify({ email: target }) });
    showToast(`Site movido para ${target} ✓` + (data.plan === 'pro' ? ' (conta Pro: sem os extras do Empresa)' : ''), 6000);
    if (currentUser) loadUserSites(currentUser);
    searchUsers();
  } catch (e) { showToast(e.message, 6000); }
}

async function togglePublished(s) {
  const next = !s.published;
  if (!confirm(next ? 'Colocar este site no ar?' : 'Tirar este site do ar? O link para de funcionar.')) return;
  try {
    await api(`/admin/sites/${s.id}/published`, { method: 'POST', body: JSON.stringify({ published: next }) });
    showToast(next ? 'Site no ar. ✓' : 'Site fora do ar. ✓');
    loadUserSites(currentUser);
    loadStats();
  } catch (e) { showToast(e.message); }
}

// ── Editor do admin ──
async function openAdminSite(id) {
  try {
    const s = await api(`/admin/sites/${id}`);
    adminSiteId = id;
    document.getElementById('adminEditorTitle').value = s.title;
    const frame = document.getElementById('adminFrame');
    frame.onload = () => { if (frame.contentDocument) frame.contentDocument.designMode = 'on'; };
    frame.srcdoc = s.html;
    document.getElementById('adminEditor').style.display = '';
    document.getElementById('adminEditor').scrollIntoView({ behavior: 'smooth' });
  } catch (e) { showToast(e.message); }
}

function closeAdminEditor() {
  adminSiteId = null;
  document.getElementById('adminEditor').style.display = 'none';
}

async function saveAdminSite() {
  const doc = document.getElementById('adminFrame').contentDocument;
  if (!doc || !adminSiteId) return;
  const html = '<!DOCTYPE html>\n' + doc.documentElement.outerHTML;
  const btn = document.getElementById('adminSaveBtn');
  btn.disabled = true;
  try {
    await api(`/admin/sites/${adminSiteId}`, {
      method: 'PUT',
      body: JSON.stringify({ html, title: document.getElementById('adminEditorTitle').value }),
    });
    showToast('Site do cliente salvo. ✓');
    if (currentUser) loadUserSites(currentUser);
  } catch (e) { showToast(e.message); }
  finally { btn.disabled = false; }
}

// ── Backup ──
function showLastBackup() {
  const box  = document.getElementById('backupLast');
  const last = localStorage.getItem('sg_last_backup');
  if (!last) {
    box.textContent = '⚠ Você ainda não baixou nenhum backup neste computador.';
    box.style.color = '#f87171';
    return;
  }
  const days = Math.floor((Date.now() - Number(last)) / 86400000);
  box.textContent = `Último backup: ${new Date(Number(last)).toLocaleString('pt-BR')}` + (days >= 7 ? ` · ⚠ já faz ${days} dias` : '');
  box.style.color = days >= 7 ? '#f87171' : '';
}

async function downloadBackup() {
  const btn = document.getElementById('backupBtn');
  btn.disabled = true;
  btn.textContent = 'Gerando...';
  try {
    const res = await fetch(`${API_BASE}/admin/backup`, { headers: { 'Authorization': `Bearer ${token}` } });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || 'Erro ao gerar o backup.');
    }
    const blob = await res.blob();
    const name = (res.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/)?.[1]
      || `sitegen-backup-${new Date().toISOString().slice(0, 10)}.json`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    localStorage.setItem('sg_last_backup', String(Date.now()));
    showLastBackup();
    showToast(`Backup baixado (${(blob.size / 1024 / 1024).toFixed(1)} MB). Guarde num lugar seguro. ✓`, 5000);
  } catch (e) {
    showToast(e.message, 5000);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Baixar backup';
  }
}

// ── Início ──
document.getElementById('adminSearch').addEventListener('keydown', e => { if (e.key === 'Enter') searchUsers(); });

(async () => {
  if (!token) return deny();
  try {
    await loadStats();
    document.getElementById('adminApp').style.display = '';
    showLastBackup();
    searchUsers();
  } catch { deny(); }
})();
