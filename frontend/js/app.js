/* =============================================
   SITEGEN — Frontend JS v2 (Stripe + Logo)
   ============================================= */

const API_BASE = 'https://siteia-production-6a07e278.up.railway.app';

// ── Token helpers ──────────────────────────────
function getToken() { return localStorage.getItem('sg_token'); }
function setToken(t) { localStorage.setItem('sg_token', t); }
function clearToken() { localStorage.removeItem('sg_token'); }
function getUserPlan() { return localStorage.getItem('sg_plan') || 'free'; }
function setUserPlan(p) { localStorage.setItem('sg_plan', p); }
function getUserRole() { return localStorage.getItem('sg_role') || ''; }
function setUserRole(r) { r ? localStorage.setItem('sg_role', r) : localStorage.removeItem('sg_role'); }

// Busca plano e papel (admin/membro) atualizados no servidor
async function refreshMe() {
  if (!getToken()) return;
  try {
    const res = await fetch(`${API_BASE}/me`, { headers: { 'Authorization': `Bearer ${getToken()}` } });
    if (res.status === 401) { clearToken(); updateAuthUI(); return; }
    const d = await res.json();
    if (d.plan) {
      setUserPlan(d.plan); setUserRole(d.role);
      d.isAdmin ? localStorage.setItem('sg_admin', '1') : localStorage.removeItem('sg_admin');
      updateAuthUI(); loadMySites();
    }
  } catch {}
}

// ── Toast ──────────────────────────────────────
function showToast(msg, duration = 3500) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), duration);
}

// ── Mobile menu ────────────────────────────────
document.getElementById('menuToggle').addEventListener('click', () => {
  document.getElementById('navMobile').classList.toggle('open');
});

// ── Modal ──────────────────────────────────────
function openModal(type) {
  document.getElementById('modalOverlay').classList.add('open');
  document.getElementById('modalLogin').style.display    = type === 'login'    ? '' : 'none';
  document.getElementById('modalRegister').style.display = type === 'register' ? '' : 'none';
  document.getElementById('modalForgot').style.display   = type === 'forgot'   ? '' : 'none';
  document.getElementById('modalReset').style.display    = type === 'reset'    ? '' : 'none';
  document.getElementById('modalMsg').style.display      = 'none';
}
function closeModal() {
  document.getElementById('modalOverlay').classList.remove('open');
  clearModalMsg();
}
function showModalMsg(msg, type = 'error') {
  const el = document.getElementById('modalMsg');
  el.textContent = msg;
  el.className = `modal-msg ${type}`;
  el.style.display = '';
}
function clearModalMsg() {
  const el = document.getElementById('modalMsg');
  el.style.display = 'none';
  el.textContent = '';
}

// ── Auth: Login ────────────────────────────────
async function handleLogin() {
  const email    = document.getElementById('loginEmail').value.trim();
  const password = document.getElementById('loginPassword').value;
  if (!email || !password) { showModalMsg('Preencha todos os campos.'); return; }
  try {
    const res  = await fetch(`${API_BASE}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
    const data = await res.json();
    if (!res.ok) { showModalMsg(data.error || 'Credenciais inválidas.'); return; }
    setToken(data.token);
    setUserPlan(data.user.plan);
    setUserRole(data.user.role);
    refreshMe();
    closeModal();
    showToast('Login realizado! ✓');
    updateAuthUI();
    loadMySites();
    acceptPendingInvite();
  } catch { showModalMsg('Erro ao conectar com o servidor.'); }
}

// ── Auth: Register ─────────────────────────────
async function handleRegister() {
  const name     = document.getElementById('regName').value.trim();
  const email    = document.getElementById('regEmail').value.trim();
  const password = document.getElementById('regPassword').value;
  if (!name || !email || !password) { showModalMsg('Preencha todos os campos.'); return; }
  if (password.length < 8) { showModalMsg('Senha deve ter no mínimo 8 caracteres.'); return; }
  try {
    const res  = await fetch(`${API_BASE}/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, email, password }) });
    const data = await res.json();
    if (!res.ok) { showModalMsg(data.error || 'Erro ao criar conta.'); return; }
    setToken(data.token);
    setUserPlan('free');
    setUserRole('');
    showModalMsg('Conta criada! ✓', 'success');
    setTimeout(() => { closeModal(); updateAuthUI(); acceptPendingInvite(); }, 1200);
  } catch { showModalMsg('Erro ao conectar com o servidor.'); }
}

// ── Esqueci minha senha ────────────────────────
async function handleForgot() {
  const email = document.getElementById('forgotEmail').value.trim();
  if (!email) { showModalMsg('Digite seu e-mail.'); return; }
  const btn = document.getElementById('forgotBtn');
  btn.disabled = true;
  try {
    const res  = await fetch(`${API_BASE}/auth/forgot`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }) });
    const data = await res.json();
    if (!res.ok) { showModalMsg(data.error || 'Erro ao enviar.'); return; }
    showModalMsg(data.message + ' Olhe também a caixa de spam.', 'success');
  } catch { showModalMsg('Erro ao conectar com o servidor.'); }
  finally { btn.disabled = false; }
}

// Token do link do e-mail (guardado só na memória)
let resetToken = null;

async function handleReset() {
  const p1 = document.getElementById('resetPassword').value;
  const p2 = document.getElementById('resetPassword2').value;
  if (p1.length < 8) { showModalMsg('Senha deve ter no mínimo 8 caracteres.'); return; }
  if (p1 !== p2)     { showModalMsg('As senhas não são iguais.'); return; }
  try {
    const res  = await fetch(`${API_BASE}/auth/reset`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: resetToken, password: p1 }) });
    const data = await res.json();
    if (!res.ok) { showModalMsg(data.error || 'Erro ao trocar a senha.'); return; }
    resetToken = null;
    showToast(data.message, 4000);
    openModal('login');
  } catch { showModalMsg('Erro ao conectar com o servidor.'); }
}

// ── Checkout Stripe ────────────────────────────
async function handleCheckout(plan) {
  if (!getToken()) { openModal('login'); showToast('Entre na sua conta primeiro.'); return; }
  try {
    const res  = await fetch(`${API_BASE}/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${getToken()}` },
      body: JSON.stringify({ plan }),
    });
    const data = await res.json();
    if (!res.ok) { showToast(data.error || 'Erro ao abrir checkout.'); return; }
    window.location.href = data.url;
  } catch { showToast('Erro ao conectar com o servidor.'); }
}

// ── Portal de assinatura (cancelar / trocar plano / cartão) ──
async function handlePortal() {
  if (!getToken()) { openModal('login'); return; }
  try {
    const res  = await fetch(`${API_BASE}/billing-portal`, { method: 'POST', headers: { 'Authorization': `Bearer ${getToken()}` } });
    const data = await res.json();
    if (!res.ok) { showToast(data.error || 'Erro ao abrir assinatura.'); return; }
    window.location.href = data.url;
  } catch { showToast('Erro ao conectar com o servidor.'); }
}

// ── Auth UI update ─────────────────────────────
function updateAuthUI() {
  const token = getToken();
  const plan  = getUserPlan();
  const links = document.querySelector('.nav-links');
  if (!links) return;

  // Remove botões antigos de auth
  links.querySelectorAll('button, .plan-badge').forEach(b => b.remove());

  if (token) {
    // Badge do plano
    const badge = document.createElement('span');
    badge.className = 'plan-badge auth-btn';
    badge.textContent = plan === 'free' ? 'Free' : plan === 'pro' ? '⚡ Pro' : '🏢 Empresa';
    badge.style.cssText = 'border:1px solid #333;border-radius:20px;padding:4px 12px;font-size:12px;color:#aaa;';
    links.appendChild(badge);

    // Botão Meus sites (só planos pagos)
    if (plan !== 'free') {
      const sitesBtn = document.createElement('button');
      sitesBtn.className = 'btn-outline auth-btn';
      sitesBtn.textContent = 'Meus sites';
      sitesBtn.onclick = () => {
        loadMySites().then(() => document.getElementById('meusSites').scrollIntoView({ behavior: 'smooth' }));
      };
      links.appendChild(sitesBtn);
    }

    // Botão do painel admin (só aparece para o dono do SiteGen)
    if (localStorage.getItem('sg_admin') === '1') {
      const adminBtn = document.createElement('button');
      adminBtn.className = 'btn-outline auth-btn';
      adminBtn.textContent = '⚙ Admin';
      adminBtn.onclick = () => { window.location.href = 'admin.html'; };
      links.appendChild(adminBtn);
    }

    // Botão Equipe (admin ou membro do plano Empresa)
    const role = getUserRole();
    if (role === 'owner' || role === 'member') {
      const teamBtn = document.createElement('button');
      teamBtn.className = 'btn-outline auth-btn';
      teamBtn.textContent = 'Equipe';
      teamBtn.onclick = () => loadTeam().then(() => document.getElementById('equipe').scrollIntoView({ behavior: 'smooth' }));
      links.appendChild(teamBtn);
    }

    // Botão Assinatura (só quem paga; membro de equipe não paga)
    if (plan !== 'free' && role !== 'member') {
      const subBtn = document.createElement('button');
      subBtn.className = 'btn-outline auth-btn';
      subBtn.textContent = 'Assinatura';
      subBtn.onclick = handlePortal;
      links.appendChild(subBtn);
    }

    // Botão upgrade (só free)
    if (plan === 'free') {
      const upBtn = document.createElement('button');
      upBtn.className = 'btn-primary auth-btn';
      upBtn.textContent = '⚡ Upgrade Pro';
      upBtn.onclick = () => handleCheckout('pro');
      links.appendChild(upBtn);
    }

    // Botão sair
    const logoutBtn = document.createElement('button');
    logoutBtn.className = 'btn-outline auth-btn';
    logoutBtn.textContent = 'Sair';
    logoutBtn.onclick = () => { clearToken(); localStorage.removeItem('sg_plan'); localStorage.removeItem('sg_role'); localStorage.removeItem('sg_admin'); location.reload(); };
    links.appendChild(logoutBtn);

    // Mostra campo de logo se plano permite
    const logoSection = document.getElementById('logoSection');
    if (logoSection) logoSection.style.display = (plan !== 'free') ? '' : 'none';
  } else {
    const loginBtn = document.createElement('button');
    loginBtn.className = 'btn-outline auth-btn';
    loginBtn.textContent = 'Entrar';
    loginBtn.onclick = () => openModal('login');
    links.appendChild(loginBtn);

    const regBtn = document.createElement('button');
    regBtn.className = 'btn-primary auth-btn';
    regBtn.textContent = 'Criar conta';
    regBtn.onclick = () => openModal('register');
    links.appendChild(regBtn);

    const logoSection = document.getElementById('logoSection');
    if (logoSection) logoSection.style.display = 'none';
  }
}

// ── Example quick-fill ─────────────────────────
function useExample(text) {
  document.getElementById('heroPrompt').value = text;
  document.getElementById('heroPromptBox').scrollIntoView({ behavior: 'smooth', block: 'center' });
  document.getElementById('heroPrompt').focus();
}

// ── Generate site ──────────────────────────────
let generatedHTML = '';
let canDownload   = false;
let currentSiteId = null;

async function handleHeroGenerate() {
  const prompt = document.getElementById('heroPrompt').value.trim();
  if (!prompt) { showToast('Descreva sua empresa primeiro.'); return; }
  if (!getToken()) {
    openModal('register');
    showToast('Crie uma conta grátis para gerar seu site.', 4000);
    return;
  }

  const btn    = document.getElementById('heroGenBtn');
  const label  = document.getElementById('heroGenLabel');
  const loader = document.getElementById('heroGenLoader');
  const logoInput = document.getElementById('logoInput');

  btn.disabled = true;
  label.style.display = 'none';
  loader.style.display = 'inline-block';

  try {
    const formData = new FormData();
    formData.append('prompt', prompt);
    if (logoInput && logoInput.files[0]) formData.append('logo', logoInput.files[0]);

    const headers = {};
    if (getToken()) headers['Authorization'] = `Bearer ${getToken()}`;

    const res  = await fetch(`${API_BASE}/generate`, { method: 'POST', headers, body: formData });
    const data = await res.json();

    if (!res.ok) {
      if (res.status === 401) {
        clearToken(); updateAuthUI();
        openModal('login');
        showToast('Sua sessão expirou. Entre de novo.');
        return;
      }
      if (res.status === 429 && data.error?.includes('gerações') && getUserPlan() === 'free') {
        showToast('Limite do plano gratuito atingido. Faça upgrade! 🚀');
        setTimeout(() => handleCheckout('pro'), 2000);
      } else {
        showToast(data.error || 'Erro ao gerar site.');
      }
      return;
    }

    generatedHTML = data.html;
    canDownload   = data.canDownload;
    currentSiteId = data.siteId || null;
    showResult(generatedHTML, canDownload);
    if (currentSiteId) loadMySites();
    if (data.saveLimit) showToast('Limite de sites salvos atingido. Apague um em Meus sites ou faça upgrade para Empresa.', 6000);
  } catch {
    showToast('Erro ao conectar com a API.');
  } finally {
    btn.disabled = false;
    label.style.display = '';
    loader.style.display = 'none';
  }
}

function showResult(html, allowDownload) {
  const section = document.getElementById('resultSection');
  section.style.display = '';
  section.scrollIntoView({ behavior: 'smooth', block: 'start' });

  // srcdoc + sandbox: o HTML gerado não consegue rodar scripts nem ler o login
  document.getElementById('previewFrame').srcdoc = html;

  const editBtn = document.getElementById('editResultBtn');
  if (editBtn) editBtn.style.display = currentSiteId ? '' : 'none';

  document.getElementById('codeBlock').textContent = html;

  // Botão download só para planos pagos
  const dlBtn = document.getElementById('downloadBtn');
  if (dlBtn) dlBtn.style.display = allowDownload ? '' : 'none';

  // Botão upgrade se free
  const upgradeBtn = document.getElementById('upgradeResultBtn');
  if (upgradeBtn) upgradeBtn.style.display = allowDownload ? 'none' : '';

  switchTab('preview');
}

function switchTab(tab) {
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  document.querySelector(`[data-tab="${tab}"]`).classList.add('active');
  document.getElementById('tabPreview').style.display = tab === 'preview' ? '' : 'none';
  document.getElementById('tabCode').style.display    = tab === 'code'    ? '' : 'none';
}

function copyCode() {
  if (!generatedHTML) return;
  navigator.clipboard.writeText(generatedHTML).then(() => showToast('HTML copiado! ✓'));
}

function downloadCode() {
  if (!generatedHTML) return;
  if (!canDownload) { showToast('Faça upgrade para baixar o site! 🚀'); handleCheckout('pro'); return; }
  const blob = new Blob([generatedHTML], { type: 'text/html' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'meu-site.html';
  a.click();
  showToast('Download iniciado! ✓');
}

// ═════════════════════════════════════════════
//   MEUS SITES
// ═════════════════════════════════════════════
function authHeaders(json = false) {
  const h = { 'Authorization': `Bearer ${getToken()}` };
  if (json) h['Content-Type'] = 'application/json';
  return h;
}

async function loadMySites() {
  const section = document.getElementById('meusSites');
  if (!getToken() || getUserPlan() === 'free') { section.style.display = 'none'; return; }
  try {
    const res  = await fetch(`${API_BASE}/sites`, { headers: authHeaders() });
    const data = await res.json();
    if (!res.ok) { section.style.display = 'none'; return; }

    section.style.display = '';
    document.getElementById('sitesCount').textContent =
      data.max ? `${data.sites.length} de ${data.max}` : `${data.sites.length} sites`;

    const grid = document.getElementById('sitesGrid');
    grid.innerHTML = '';
    if (!data.sites.length) {
      const empty = document.createElement('p');
      empty.className = 'editor-hint';
      empty.textContent = 'Nenhum site salvo ainda. Gere um site lá em cima.';
      grid.appendChild(empty);
      return;
    }
    data.sites.forEach(site => {
      const card = document.createElement('div');
      card.className = 'site-card';

      const title = document.createElement('h4');
      title.textContent = site.title;          // textContent: título nunca vira HTML
      const date = document.createElement('p');
      date.textContent = 'Editado em ' + new Date(site.updated_at).toLocaleString('pt-BR');
      let live = null;
      if (site.published && site.slug) {
        live = document.createElement('p');
        live.className = 'site-live';
        live.append('🌐 No ar: ');
        const a = document.createElement('a');
        a.href = publicUrl(site.slug);
        a.target = '_blank';
        a.rel = 'noopener';
        a.textContent = publicUrl(site.slug);
        live.appendChild(a);
      }

      const actions = document.createElement('div');
      actions.className = 'site-card-actions';
      const editBtn = document.createElement('button');
      editBtn.className = 'btn-primary';
      editBtn.textContent = 'Editar';
      editBtn.onclick = () => openEditor(site.id);
      const delBtn = document.createElement('button');
      delBtn.className = 'btn-outline';
      delBtn.textContent = 'Excluir';
      delBtn.onclick = () => deleteSite(site.id, site.title);
      actions.append(editBtn, delBtn);

      card.append(title, date);
      if (live) card.appendChild(live);
      card.appendChild(actions);
      grid.appendChild(card);
    });
  } catch { section.style.display = 'none'; }
}

async function deleteSite(id, title) {
  if (!confirm(`Excluir o site "${title}"? Isso não pode ser desfeito.`)) return;
  try {
    const res = await fetch(`${API_BASE}/sites/${id}`, { method: 'DELETE', headers: authHeaders() });
    const data = await res.json();
    if (!res.ok) { showToast(data.error || 'Erro ao excluir.'); return; }
    if (editorSiteId === id) closeEditor();
    showToast('Site excluído.');
    loadMySites();
  } catch { showToast('Erro ao conectar com o servidor.'); }
}

// ═════════════════════════════════════════════
//   EDITOR (IA + cores + textos)
// ═════════════════════════════════════════════
let editorSiteId = null;

async function openEditor(id) {
  if (!id) return;
  try {
    const res  = await fetch(`${API_BASE}/sites/${id}`, { headers: authHeaders() });
    const data = await res.json();
    if (!res.ok) { showToast(data.error || 'Erro ao abrir site.'); return; }
    editorSiteId = id;
    document.getElementById('editorTitle').value = data.title;
    renderPublish(data.slug, data.published, data.title);
    document.getElementById('editorSection').style.display = '';
    loadIntoEditor(data.html);
    document.getElementById('editorSection').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch { showToast('Erro ao conectar com o servidor.'); }
}

function closeEditor() {
  editorSiteId = null;
  document.getElementById('editorSection').style.display = 'none';
}

// Coloca o HTML no iframe e liga a edição de textos e imagens
function loadIntoEditor(html) {
  const frame = document.getElementById('editorFrame');
  frame.onload = () => {
    const doc = frame.contentDocument;
    if (!doc) return;
    doc.designMode = 'on';     // deixa clicar e digitar em qualquer texto
    selectImage(null);
    lastRange = null;
    // Clicar numa foto seleciona ela
    doc.addEventListener('click', (e) => {
      selectImage(e.target && e.target.tagName === 'IMG' ? e.target : null);
    });
    // Guarda onde o cursor estava, para saber onde pôr a imagem nova
    const saveRange = () => {
      const sel = doc.getSelection();
      if (sel && sel.rangeCount) lastRange = sel.getRangeAt(0).cloneRange();
    };
    doc.addEventListener('mouseup', saveRange);
    doc.addEventListener('keyup', saveRange);
    renderColors();
  };
  frame.srcdoc = html;
}

// Lê o HTML atual do editor (já com os textos trocados)
function getEditorHtml() {
  const doc = document.getElementById('editorFrame').contentDocument;
  if (!doc || !doc.documentElement) return '';
  // Tira a borda de seleção antes de ler, para não salvar ela
  const sel = selectedImg;
  if (sel) sel.style.outline = selectedOutline;
  const html = '<!DOCTYPE html>\n' + doc.documentElement.outerHTML;
  if (sel) sel.style.outline = '3px solid #3b82f6';
  return html;
}

// ═════════════════════════════════════════════
//   IMAGENS NO EDITOR
// ═════════════════════════════════════════════
let selectedImg = null;
let selectedOutline = '';   // borda original da foto selecionada
let lastRange   = null;
let imageMode   = 'add';
const MAX_SITE_BYTES = 7.5 * 1024 * 1024;

function selectImage(img) {
  if (selectedImg) selectedImg.style.outline = selectedOutline;
  selectedImg = img;
  if (img) {
    selectedOutline = img.style.outline || '';
    img.style.outline = '3px solid #3b82f6';
  }
  document.getElementById('imgReplaceBtn').disabled = !img;
  document.getElementById('imgRemoveBtn').disabled  = !img;
  document.getElementById('imageHint').textContent = img
    ? 'Foto selecionada. Troque ou remova.'
    : 'Clique numa foto do site para trocar ou remover. Para adicionar, clique no lugar do site e aperte "Adicionar imagem".';
}

function pickImage(mode) {
  imageMode = mode;
  const input = document.getElementById('imageFileInput');
  input.value = '';
  input.click();
}

// Diminui a foto no navegador: no máximo 1000px e ~80% de qualidade
function compressImage(file) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) return reject(new Error('Escolha um arquivo de imagem.'));
    if (file.size > 15 * 1024 * 1024) return reject(new Error('Imagem muito grande (máximo 15 MB).'));
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Não deu para ler a imagem.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Formato de imagem não suportado.'));
      img.onload = () => {
        const scale  = Math.min(1, 1000 / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width  = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        let url = canvas.toDataURL('image/webp', 0.8);
        // Navegador sem webp: usa png (se tiver fundo transparente) ou jpeg
        if (!url.startsWith('data:image/webp')) {
          url = file.type === 'image/png' ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.8);
        }
        resolve(url);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

document.getElementById('imageFileInput').addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  const doc = document.getElementById('editorFrame').contentDocument;
  if (!doc) return;

  let dataUrl;
  try { dataUrl = await compressImage(file); }
  catch (err) { showToast(err.message); return; }

  if (getEditorHtml().length + dataUrl.length > MAX_SITE_BYTES) {
    showToast('O site já tem muitas fotos. Remova alguma antes de adicionar.', 5000);
    return;
  }

  if (imageMode === 'replace' && selectedImg) {
    selectedImg.src = dataUrl;
    selectedImg.removeAttribute('srcset');   // senão o navegador mostra a foto antiga
    showToast('Foto trocada! Clique em Salvar. ✓');
    return;
  }

  // Foto nova: vai depois da foto selecionada, ou onde estava o cursor
  const img = doc.createElement('img');
  img.src = dataUrl;
  img.alt = 'Imagem';
  img.style.cssText = 'max-width:100%;height:auto;display:block;margin:12px auto;border-radius:10px;';
  if (selectedImg) {
    selectedImg.after(img);
  } else if (lastRange && doc.body.contains(lastRange.startContainer)) {
    lastRange.collapse(false);
    lastRange.insertNode(img);
  } else {
    showToast('Clique primeiro no lugar do site onde quer a imagem.', 4000);
    return;
  }
  selectImage(img);
  img.scrollIntoView({ behavior: 'smooth', block: 'center' });
  showToast('Imagem adicionada! Clique em Salvar. ✓');
});

function removeSelectedImage() {
  if (!selectedImg) return;
  if (!confirm('Remover esta foto do site?')) return;
  const img = selectedImg;
  selectImage(null);
  img.remove();
  showToast('Foto removida. Clique em Salvar para guardar.');
}

// Cores em #hex usadas no CSS do site
const COLOR_RE = /(?<=[:\s,(])#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g;

function toSixDigits(hex) {
  hex = hex.replace('#', '').toLowerCase();
  if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
  return '#' + hex;
}

function renderColors() {
  const box  = document.getElementById('editorColors');
  const html = getEditorHtml();
  const counts = {};
  (html.match(COLOR_RE) || []).forEach(c => {
    const key = c.toLowerCase();
    counts[key] = (counts[key] || 0) + 1;
  });
  const colors = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 10).map(e => e[0]);

  box.innerHTML = '';
  if (!colors.length) {
    const p = document.createElement('p');
    p.className = 'editor-hint';
    p.textContent = 'Nenhuma cor encontrada. Use a IA: "muda a cor principal para azul".';
    box.appendChild(p);
    return;
  }
  colors.forEach(original => {
    const label = document.createElement('label');
    label.className = 'color-chip';
    const input = document.createElement('input');
    input.type  = 'color';
    input.value = toSixDigits(original);
    input.title = 'Trocar ' + original;
    input.addEventListener('change', () => replaceColor(original, input.value));
    label.appendChild(input);
    box.appendChild(label);
  });
}

function replaceColor(oldColor, newColor) {
  const html = getEditorHtml();
  const escaped = oldColor.replace('#', '\\#');
  const re = new RegExp(`(?<=[:\\s,(])${escaped}\\b`, 'gi');
  loadIntoEditor(html.replace(re, newColor));
}

async function applyAiEdit() {
  const input = document.getElementById('editorAiInput');
  const instruction = input.value.trim();
  if (!instruction) { showToast('Escreva o que quer mudar.'); return; }

  const btn    = document.getElementById('editorAiBtn');
  const label  = document.getElementById('editorAiLabel');
  const loader = document.getElementById('editorAiLoader');
  btn.disabled = true; label.style.display = 'none'; loader.style.display = 'inline-block';

  try {
    const res = await fetch(`${API_BASE}/sites/${editorSiteId}/ai`, {
      method: 'POST',
      headers: authHeaders(true),
      body: JSON.stringify({ instruction, html: getEditorHtml() }),
    });
    const data = await res.json();
    if (!res.ok) { showToast(data.error || 'Erro ao editar com IA.'); return; }
    loadIntoEditor(data.html);
    input.value = '';
    showToast('Pronto! Clique em Salvar para guardar. ✓');
  } catch {
    showToast('Erro ao conectar com a API.');
  } finally {
    btn.disabled = false; label.style.display = ''; loader.style.display = 'none';
  }
}

// ═════════════════════════════════════════════
//   PUBLICAR
// ═════════════════════════════════════════════
function publicUrl(slug) { return `${API_BASE}/s/${slug}`; }

// Sugere um nome de link a partir do título: "Padaria do Zé" -> "padaria-do-ze"
function slugify(text) {
  return (text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
}

function renderPublish(slug, published, title) {
  document.getElementById('publishPrefix').textContent = `${API_BASE}/s/`;
  const input  = document.getElementById('publishSlug');
  const status = document.getElementById('publishStatus');
  const pubBtn = document.getElementById('publishBtn');
  const unBtn  = document.getElementById('unpublishBtn');
  input.value = slug || slugify(title);
  status.innerHTML = '';
  if (published && slug) {
    status.className = 'editor-hint publish-live';
    status.append('🌐 No ar: ');
    const a = document.createElement('a');
    a.href = publicUrl(slug);
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = publicUrl(slug);
    status.append(a, ' · Cada "Salvar" atualiza o site no ar.');
    pubBtn.textContent = 'Trocar link';
    unBtn.style.display = '';
  } else {
    status.className = 'editor-hint';
    status.textContent = 'Use letras, números e hífen. Ex: padaria-do-ze';
    pubBtn.textContent = 'Publicar';
    unBtn.style.display = 'none';
  }
}

async function publishSite() {
  if (!editorSiteId) return;
  const slug = slugify(document.getElementById('publishSlug').value);
  if (slug.length < 3) { showToast('O nome do link precisa de pelo menos 3 letras.'); return; }
  const btn = document.getElementById('publishBtn');
  btn.disabled = true;
  try {
    // Salva antes, para publicar a versão que está na tela
    const saved = await saveEditor(true);
    if (!saved) return;
    const res  = await fetch(`${API_BASE}/sites/${editorSiteId}/publish`, { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ slug }) });
    const data = await res.json();
    if (!res.ok) { showToast(data.error || 'Erro ao publicar.', 5000); return; }
    renderPublish(data.slug, true, '');
    showToast('Site publicado! 🎉', 4000);
    loadMySites();
  } catch { showToast('Erro ao conectar com o servidor.'); }
  finally { btn.disabled = false; }
}

async function unpublishSite() {
  if (!editorSiteId) return;
  if (!confirm('Tirar o site do ar? O link para de funcionar.')) return;
  try {
    const res  = await fetch(`${API_BASE}/sites/${editorSiteId}/unpublish`, { method: 'POST', headers: authHeaders() });
    const data = await res.json();
    if (!res.ok) { showToast(data.error || 'Erro ao despublicar.'); return; }
    renderPublish(document.getElementById('publishSlug').value, false, '');
    showToast('Site fora do ar.');
    loadMySites();
  } catch { showToast('Erro ao conectar com o servidor.'); }
}

async function saveEditor(quiet = false) {
  const html = getEditorHtml();
  if (!html || !editorSiteId) return false;
  const btn = document.getElementById('editorSaveBtn');
  btn.disabled = true;
  try {
    const res = await fetch(`${API_BASE}/sites/${editorSiteId}`, {
      method: 'PUT',
      headers: authHeaders(true),
      body: JSON.stringify({ html, title: document.getElementById('editorTitle').value }),
    });
    const data = await res.json();
    if (!res.ok) { showToast(data.error || 'Erro ao salvar.'); return false; }
    if (!quiet) showToast('Site salvo! ✓');
    loadMySites();
    return true;
  } catch {
    showToast('Erro ao conectar com o servidor.');
    return false;
  } finally { btn.disabled = false; }
}

function downloadEditor() {
  const html = getEditorHtml();
  if (!html) return;
  const blob = new Blob([html], { type: 'text/html' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = (document.getElementById('editorTitle').value || 'meu-site').replace(/[^\w\- ]+/g, '').trim() + '.html';
  a.click();
}

// ═════════════════════════════════════════════
//   EQUIPE
// ═════════════════════════════════════════════
function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;   // sempre texto, nunca HTML
  return e;
}

async function loadTeam() {
  const section = document.getElementById('equipe');
  const body    = document.getElementById('teamBody');
  const count   = document.getElementById('teamCount');
  try {
    const res  = await fetch(`${API_BASE}/team`, { headers: authHeaders() });
    const data = await res.json();
    if (!res.ok) { section.style.display = 'none'; showToast(data.error || 'Erro ao carregar equipe.'); return; }
    section.style.display = '';
    body.innerHTML = '';

    // ── Visão do membro ──
    if (data.role === 'member') {
      count.textContent = '';
      const box = el('div', 'editor-box');
      box.appendChild(el('h4', '', data.active
        ? `Você faz parte da equipe de ${data.ownerName}.`
        : `A equipe de ${data.ownerName} não está mais ativa.`));
      box.appendChild(el('p', 'editor-hint', 'Você vê e edita os mesmos sites da equipe em Meus sites.'));
      const leave = el('button', 'btn-outline', 'Sair da equipe');
      leave.style.marginTop = '12px';
      leave.onclick = leaveTeam;
      box.appendChild(leave);
      body.appendChild(box);
      return;
    }

    // ── Visão do admin ──
    const used = data.members.length + data.invites.length;
    count.textContent = `${used} de ${data.max} pessoas`;

    const inviteBox = el('div', 'editor-box');
    inviteBox.appendChild(el('h4', '', '✉ Convidar pessoa'));
    const row = el('div', 'editor-ai');
    const input = el('input');
    input.type = 'email';
    input.placeholder = 'email@dapessoa.com';
    input.id = 'teamInviteEmail';
    const btn = el('button', 'btn-primary', 'Convidar');
    btn.onclick = () => inviteMember(input.value.trim(), btn);
    row.append(input, btn);
    inviteBox.appendChild(row);
    inviteBox.appendChild(el('p', 'editor-hint', 'A pessoa recebe um e-mail e entra com esse mesmo e-mail. Todos editam os sites da empresa.'));
    body.appendChild(inviteBox);

    const grid = el('div', 'sites-grid');
    grid.style.marginTop = '14px';

    const adminCard = el('div', 'site-card');
    adminCard.append(el('h4', '', 'Você'), el('p', '', 'Admin'));
    grid.appendChild(adminCard);

    data.members.forEach(m => {
      const card = el('div', 'site-card');
      card.append(el('h4', '', m.name), el('p', '', m.email));
      const actions = el('div', 'site-card-actions');
      const rm = el('button', 'btn-outline', 'Remover');
      rm.onclick = () => removeMember(m.id, m.name);
      actions.appendChild(rm);
      card.appendChild(actions);
      grid.appendChild(card);
    });

    data.invites.forEach(i => {
      const card = el('div', 'site-card');
      card.append(el('h4', '', i.email), el('p', '', 'Convite enviado · aguardando'));
      const actions = el('div', 'site-card-actions');
      const cancel = el('button', 'btn-outline', 'Cancelar convite');
      cancel.onclick = () => cancelInvite(i.email);
      actions.appendChild(cancel);
      card.appendChild(actions);
      grid.appendChild(card);
    });

    body.appendChild(grid);
  } catch { section.style.display = 'none'; }
}

async function inviteMember(email, btn) {
  if (!email) { showToast('Digite o e-mail da pessoa.'); return; }
  btn.disabled = true;
  try {
    const res  = await fetch(`${API_BASE}/team/invite`, { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ email }) });
    const data = await res.json();
    if (!res.ok) { showToast(data.error || 'Erro ao convidar.'); return; }
    showToast(data.message);
    loadTeam();
  } catch { showToast('Erro ao conectar com o servidor.'); }
  finally { btn.disabled = false; }
}

async function cancelInvite(email) {
  await fetch(`${API_BASE}/team/invites`, { method: 'DELETE', headers: authHeaders(true), body: JSON.stringify({ email }) }).catch(() => {});
  loadTeam();
}

async function removeMember(id, name) {
  if (!confirm(`Tirar ${name} da equipe? A pessoa perde o acesso aos sites.`)) return;
  try {
    const res  = await fetch(`${API_BASE}/team/members/${encodeURIComponent(id)}`, { method: 'DELETE', headers: authHeaders() });
    const data = await res.json();
    if (!res.ok) { showToast(data.error || 'Erro ao remover.'); return; }
    showToast('Pessoa removida da equipe.');
    loadTeam();
  } catch { showToast('Erro ao conectar com o servidor.'); }
}

async function leaveTeam() {
  if (!confirm('Sair da equipe? Você perde o acesso aos sites da equipe.')) return;
  await fetch(`${API_BASE}/team/leave`, { method: 'POST', headers: authHeaders() }).catch(() => {});
  document.getElementById('equipe').style.display = 'none';
  showToast('Você saiu da equipe.');
  refreshMe();
}

// Convite pelo link do e-mail: aceita na hora ou depois do login
async function acceptPendingInvite() {
  const token = sessionStorage.getItem('sg_invite');
  if (!token || !getToken()) return;
  sessionStorage.removeItem('sg_invite');
  try {
    const res  = await fetch(`${API_BASE}/team/accept`, { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ token }) });
    const data = await res.json();
    if (!res.ok) { showToast(data.error || 'Erro ao aceitar convite.', 6000); return; }
    showToast(data.message, 5000);
    refreshMe();
  } catch { showToast('Erro ao conectar com o servidor.'); }
}

// ── Verifica sucesso/cancelamento do Stripe ────
const params = new URLSearchParams(window.location.search);
if (params.get('sucesso')) {
  showToast('Pagamento confirmado! Bem-vindo ao Pro 🎉', 5000);
  // Confirma o pagamento no servidor e atualiza o plano
  const sessionId = params.get('session_id');
  if (getToken() && sessionId) {
    fetch(`${API_BASE}/checkout/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${getToken()}` },
      body: JSON.stringify({ sessionId }),
    })
      .then(r => r.json())
      .then(d => { if (d.plan) { setUserPlan(d.plan); updateAuthUI(); } else if (d.error) showToast(d.error); })
      .catch(() => {});
  }
  window.history.replaceState({}, '', window.location.pathname);
}
// Veio do convite da equipe
if (params.get('convite')) {
  sessionStorage.setItem('sg_invite', params.get('convite'));
  window.history.replaceState({}, '', window.location.pathname);
  if (getToken()) {
    acceptPendingInvite();
  } else {
    openModal('register');
    showToast('Crie a conta (ou entre) com o e-mail que recebeu o convite.', 6000);
  }
}

// Veio do link do e-mail: abre a tela de senha nova e tira o token da URL
if (params.get('reset')) {
  resetToken = params.get('reset');
  window.history.replaceState({}, '', window.location.pathname);
  openModal('reset');
}

// Voltou do portal: busca o plano atualizado no servidor
if (params.get('portal') && getToken()) {
  fetch(`${API_BASE}/me`, { headers: { 'Authorization': `Bearer ${getToken()}` } })
    .then(r => r.json())
    .then(d => { if (d.plan) { setUserPlan(d.plan); updateAuthUI(); loadMySites(); } })
    .catch(() => {});
  window.history.replaceState({}, '', window.location.pathname);
}
if (params.get('cancelado')) {
  showToast('Pagamento cancelado.');
  window.history.replaceState({}, '', window.location.pathname);
}

// ── Init ───────────────────────────────────────
updateAuthUI();
loadMySites();
refreshMe();
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });
