/* =============================================
   SITEGEN — Frontend JS v2 (Stripe + Logo)
   ============================================= */

const API_BASE = 'https://sitegen.up.railway.app';

// ── Token helpers ──────────────────────────────
function getToken() { return localStorage.getItem('sg_token'); }
function setToken(t) { localStorage.setItem('sg_token', t); }
function clearToken() { localStorage.removeItem('sg_token'); }
function getUserPlan() { return localStorage.getItem('sg_plan') || 'free'; }
function setUserPlan(p) { localStorage.setItem('sg_plan', p); }
function getUserRole() { return localStorage.getItem('sg_role') || ''; }
function setUserRole(r) { r ? localStorage.setItem('sg_role', r) : localStorage.removeItem('sg_role'); }

// Nome para o "Olá". O servidor guarda o nome com &amp; etc., então desfaz aqui
function decodeName(s) {
  const map = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#x27;': "'", '&#x2F;': '/', '&#96;': '`' };
  return String(s || '').replace(/&(amp|lt|gt|quot|#x27|#x2F|#96);/g, m => map[m]);
}
function getUserAvatar() { return localStorage.getItem('sg_avatar') || ''; }
function setUserAvatar(a) {
  try { a ? localStorage.setItem('sg_avatar', a) : localStorage.removeItem('sg_avatar'); } catch {}
}
function getUserName() { return localStorage.getItem('sg_name') || ''; }
function setUserName(n) { n ? localStorage.setItem('sg_name', decodeName(n)) : localStorage.removeItem('sg_name'); }

// Busca plano e papel (admin/membro) atualizados no servidor
async function refreshMe() {
  if (!getToken()) return;
  try {
    const res = await fetch(`${API_BASE}/me`, { headers: { 'Authorization': `Bearer ${getToken()}` } });
    if (res.status === 401) { clearToken(); updateAuthUI(); return; }
    const d = await res.json();
    if (d.plan) {
      setUserPlan(d.plan); setUserRole(d.role); setUserName(d.name); setUserAvatar(d.avatar);
      if (d.email) localStorage.setItem('sg_email', d.email);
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
  document.getElementById('modalSettings').style.display = type === 'settings' ? '' : 'none';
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
    setUserName(data.user.name);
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
    setUserName(data.user?.name || name);
    if (data.user?.email) localStorage.setItem('sg_email', data.user.email);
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
// ── Mensal ou anual ────────────────────────────
let currentBilling = 'mensal';

function setBilling(billing) {
  currentBilling = billing === 'anual' ? 'anual' : 'mensal';
  document.querySelectorAll('.billing-opt').forEach(b => {
    b.classList.toggle('active', b.dataset.billing === currentBilling);
  });
  // Textos vêm só dos atributos do próprio HTML (não de usuário)
  document.querySelectorAll('[data-mensal]').forEach(el => {
    el.innerHTML = el.dataset[currentBilling] || '';
  });
}

async function handleCheckout(plan, billing = currentBilling) {
  if (!getToken()) { openModal('login'); showToast('Entre na sua conta primeiro.'); return; }
  try {
    const res  = await fetch(`${API_BASE}/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${getToken()}` },
      body: JSON.stringify({ plan, billing }),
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
function logout() {
  clearToken();
  ['sg_plan', 'sg_role', 'sg_admin', 'sg_name', 'sg_avatar', 'sg_email'].forEach(k => localStorage.removeItem(k));
  location.reload();
}

function navButton(text, className, onclick) {
  const b = document.createElement('button');
  b.className = className;
  b.textContent = text;
  b.onclick = onclick;
  return b;
}

// Lista do que a conta pode fazer, para o topo e o menu do celular
function accountItems(plan, role) {
  const items = [];
  if (plan !== 'free') {
    items.push({ text: 'Meus sites', main: true, run: () => loadMySites().then(() => document.getElementById('meusSites').scrollIntoView({ behavior: 'smooth' })) });
  } else {
    items.push({ text: '⚡ Upgrade Pro', main: true, primary: true, run: () => handleCheckout('pro') });
  }
  if (role === 'owner' || role === 'member') {
    items.push({ text: '👥 Equipe', run: () => loadTeam().then(() => document.getElementById('equipe').scrollIntoView({ behavior: 'smooth' })) });
  }
  if (plan !== 'free' && role !== 'member') items.push({ text: '💳 Assinatura', run: handlePortal });
  if (localStorage.getItem('sg_admin') === '1') items.push({ text: '⚙ Painel admin', run: () => { window.location.href = 'admin.html'; } });
  items.push({ text: '⚙ Configurações', run: openSettings });
  items.push({ text: '↪ Sair', danger: true, run: logout });
  return items;
}

function closeAccountMenu() {
  const menu = document.getElementById('accountMenu');
  const btn  = document.getElementById('accountMenuBtn');
  if (menu) menu.hidden = true;
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

function updateAuthUI() {
  const token   = getToken();
  const plan    = getUserPlan();
  const role    = getUserRole();
  const account = document.getElementById('navAccount');
  const mobile  = document.getElementById('navMobileAccount');
  const hello   = document.getElementById('navHello');
  if (!account) return;
  account.innerHTML = '';
  if (mobile) mobile.innerHTML = '';

  const logoSection = document.getElementById('logoSection');
  if (logoSection) logoSection.style.display = (token && plan !== 'free') ? '' : 'none';

  // Botão "Instalar app" (só aparece quando dá para instalar)
  if (typeof canShowInstall === 'function' && canShowInstall()) {
    account.appendChild(navButton('📲 Instalar app', 'btn-outline install-btn', installApp));
    if (mobile) mobile.appendChild(navButton('📲 Instalar app', 'btn-outline', () => {
      document.getElementById('navMobile').classList.remove('open');
      installApp();
    }));
  }

  if (!token) {
    hello.style.display = 'none';
    account.append(
      navButton('Entrar', 'btn-outline', () => openModal('login')),
      navButton('Criar conta', 'btn-primary', () => openModal('register')),
    );
    if (mobile) mobile.append(
      navButton('Entrar', 'btn-outline', () => openModal('login')),
      navButton('Criar conta', 'btn-primary', () => openModal('register')),
    );
    return;
  }

  // ── Esquerda: "Olá, bem-vindo(a)" + nome ──
  const fullName = getUserName().trim();
  if (fullName) {
    document.getElementById('navHelloName').textContent = fullName;   // texto, nunca HTML
    hello.title = fullName;
    hello.style.display = '';
    renderAvatar(fullName);
  } else {
    hello.style.display = 'none';
  }

  // ── Direita: plano + ação principal + menu "Conta" ──
  const badge = document.createElement('span');
  badge.className = 'plan-badge';
  badge.textContent = plan === 'free' ? 'Free' : plan === 'pro' ? '⚡ Pro' : '🏢 Empresa';
  account.appendChild(badge);

  const items = accountItems(plan, role);
  const main  = items.find(i => i.main);
  account.appendChild(navButton(main.text, main.primary ? 'btn-primary' : 'btn-outline', main.run));

  const wrap = document.createElement('div');
  wrap.className = 'account-wrap';
  const menuBtn = navButton('Conta ▾', 'btn-outline account-btn', (e) => {
    e.stopPropagation();
    const menu = document.getElementById('accountMenu');
    menu.hidden = !menu.hidden;
    menuBtn.setAttribute('aria-expanded', String(!menu.hidden));
  });
  menuBtn.id = 'accountMenuBtn';
  menuBtn.setAttribute('aria-haspopup', 'true');
  menuBtn.setAttribute('aria-expanded', 'false');

  const menu = document.createElement('div');
  menu.className = 'account-menu';
  menu.id = 'accountMenu';
  menu.hidden = true;
  menu.setAttribute('role', 'menu');
  if (fullName) {
    const who = document.createElement('div');
    who.className = 'account-menu-who';
    who.textContent = fullName;
    menu.appendChild(who);
  }
  items.filter(i => !i.main).forEach(i => {
    const it = navButton(i.text, 'account-menu-item' + (i.danger ? ' danger' : ''), () => { closeAccountMenu(); i.run(); });
    it.setAttribute('role', 'menuitem');
    menu.appendChild(it);
  });
  wrap.append(menuBtn, menu);
  account.appendChild(wrap);

  // ── Menu do celular: tudo em lista ──
  if (mobile) {
    if (fullName) {
      const who = document.createElement('div');
      who.className = 'account-menu-who';
      who.textContent = `Olá, ${fullName} · ${badge.textContent}`;
      mobile.appendChild(who);
    }
    items.forEach(i => mobile.appendChild(navButton(i.text, i.primary ? 'btn-primary' : 'btn-outline', () => {
      document.getElementById('navMobile').classList.remove('open');
      i.run();
    })));
  }
}

// ═════════════════════════════════════════════
//   FOTO DE PERFIL
// ═════════════════════════════════════════════
function renderAvatar(fullName) {
  const avatar = getUserAvatar();
  ['navAvatar', 'settingsAvatar'].forEach(id => {
    const box = document.getElementById(id);
    if (!box) return;
    box.innerHTML = '';
    if (avatar && avatar.startsWith('data:image/')) {
      const img = document.createElement('img');
      img.src = avatar;
      img.alt = '';
      box.appendChild(img);
    } else {
      // Sem foto: primeira letra do nome
      box.textContent = (fullName || '?').trim().charAt(0).toUpperCase() || '?';
    }
  });
  const rm = document.getElementById('settingsRemovePhoto');
  if (rm) rm.style.display = avatar ? '' : 'none';
}

// ── Configurações da conta ──
// ── Trocar senha com código ──
function resetPasswordForm() {
  document.getElementById('pwStep1').style.display = '';
  document.getElementById('pwStep2').style.display = 'none';
  ['pwCode', 'pwNew', 'pwNew2'].forEach(id => { document.getElementById(id).value = ''; });
}

async function sendPasswordCode() {
  const btn = document.getElementById('pwSendBtn');
  btn.disabled = true;
  try {
    const res  = await fetch(`${API_BASE}/me/password/code`, { method: 'POST', headers: authHeaders() });
    const data = await res.json();
    if (!res.ok) { showModalMsg(data.error || 'Erro ao enviar o código.'); return; }
    document.getElementById('pwSentMsg').textContent = data.message + ' Olhe também o spam. O código vale 10 minutos.';
    document.getElementById('pwStep1').style.display = 'none';
    document.getElementById('pwStep2').style.display = '';
    clearModalMsg();
    document.getElementById('pwCode').focus();
  } catch { showModalMsg('Erro ao conectar com o servidor.'); }
  finally { btn.disabled = false; }
}

async function changePassword() {
  const code = document.getElementById('pwCode').value.replace(/\D/g, '');
  const p1   = document.getElementById('pwNew').value;
  const p2   = document.getElementById('pwNew2').value;
  if (code.length !== 6) { showModalMsg('Digite o código de 6 números do e-mail.'); return; }
  if (p1.length < 8)     { showModalMsg('A senha nova precisa ter no mínimo 8 caracteres.'); return; }
  if (p1 !== p2)         { showModalMsg('As senhas não são iguais.'); return; }
  const btn = document.getElementById('pwSaveBtn');
  btn.disabled = true;
  try {
    const res  = await fetch(`${API_BASE}/me/password`, { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ code, password: p1 }) });
    const data = await res.json();
    if (!res.ok) { showModalMsg(data.error || 'Erro ao trocar a senha.'); return; }
    if (data.token) setToken(data.token);   // este aparelho continua logado
    resetPasswordForm();
    showModalMsg('Senha trocada! Use a senha nova no próximo login. ✓', 'success');
  } catch { showModalMsg('Erro ao conectar com o servidor.'); }
  finally { btn.disabled = false; }
}

function openSettings() {
  resetPasswordForm();
  document.getElementById('settingsName').value  = getUserName();
  document.getElementById('settingsEmail').value = localStorage.getItem('sg_email') || '';
  renderAvatar(getUserName());
  openModal('settings');
}

async function saveSettings() {
  const name = document.getElementById('settingsName').value.trim();
  if (name.length < 2) { showModalMsg('O nome precisa ter pelo menos 2 letras.'); return; }
  const btn = document.getElementById('settingsSaveBtn');
  btn.disabled = true;
  try {
    const res  = await fetch(`${API_BASE}/me/name`, { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ name }) });
    const data = await res.json();
    if (!res.ok) { showModalMsg(data.error || 'Erro ao salvar.'); return; }
    setUserName(data.name);
    updateAuthUI();
    renderAvatar(getUserName());
    showModalMsg('Salvo! ✓', 'success');
  } catch { showModalMsg('Erro ao conectar com o servidor.'); }
  finally { btn.disabled = false; }
}

function pickAvatar() {
  const input = document.getElementById('avatarInput');
  input.value = '';
  input.click();
}

// Corta o meio da foto em quadrado e diminui para 160x160
function makeAvatar(file) {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return reject(new Error('Use uma foto JPG, PNG ou WEBP.'));
    if (file.size > 15 * 1024 * 1024) return reject(new Error('Foto muito grande (máximo 15 MB).'));
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Não deu para ler a foto.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Formato de foto não suportado.'));
      img.onload = () => {
        const side = Math.min(img.width, img.height);
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 160;
        canvas.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 160, 160);
        let url = canvas.toDataURL('image/webp', 0.85);
        if (!url.startsWith('data:image/webp')) url = canvas.toDataURL('image/jpeg', 0.85);
        resolve(url);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

async function saveAvatar(avatar) {
  const res  = await fetch(`${API_BASE}/me/avatar`, { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ avatar }) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Erro ao salvar a foto.');
  setUserAvatar(data.avatar);
  updateAuthUI();
}

document.getElementById('avatarInput').addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  try {
    const avatar = await makeAvatar(file);
    await saveAvatar(avatar);
    showToast('Foto de perfil salva! ✓');
  } catch (err) { showToast(err.message || 'Erro ao conectar com o servidor.'); }
});

async function removeAvatar() {
  if (!confirm('Remover sua foto de perfil?')) return;
  try {
    await saveAvatar(null);
    showToast('Foto removida.');
  } catch (err) { showToast(err.message || 'Erro ao conectar com o servidor.'); }
}

// Fecha o menu "Conta" ao clicar fora ou apertar Esc
document.addEventListener('click', (e) => {
  if (!e.target.closest || !e.target.closest('.account-wrap')) closeAccountMenu();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAccountMenu(); });

// ── Example quick-fill ─────────────────────────
// Aceita a chave de um exemplo pronto (ex: 'odontologia', de exemplos.js) ou um texto solto
function useExample(chaveOuTexto) {
  const pronto = window.EXEMPLOS && window.EXEMPLOS[chaveOuTexto];
  const box = document.getElementById('heroPrompt');
  box.value = pronto || chaveOuTexto;
  box.rows = pronto ? 14 : 3;   // o prompt pronto é maior: mostra tudo, sem rolar
  document.getElementById('heroPromptBox').scrollIntoView({ behavior: 'smooth', block: 'center' });
  box.focus({ preventScroll: true });
  if (pronto) showToast('Exemplo pronto na caixa! Troque o nome e os textos e clique em Gerar.', 5000);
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
  showToast('Criando seu site... pode levar até 2 minutos ⏳', 8000);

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
        // Empresa: atalho para ver se o Google já achou o site
        if (data.plan === 'empresa') {
          const g = document.createElement('a');
          g.href = 'https://www.google.com/search?q=' + encodeURIComponent('site:' + publicUrl(site.slug).replace(/^https?:\/\//, ''));
          g.target = '_blank';
          g.rel = 'noopener';
          g.className = 'google-check';
          g.textContent = '🔎 Ver no Google';
          g.title = 'O Google leva de 1 a 4 semanas para achar um site novo.';
          live.append(' · ', g);
        }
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
      const isEmpresa = data.plan === 'empresa';
      if (isEmpresa) {
        const copyBtn = document.createElement('button');
        copyBtn.className = 'btn-outline';
        copyBtn.textContent = 'Copiar';
        copyBtn.onclick = () => duplicateSite(site.id, copyBtn);
        const stockBtn = document.createElement('button');
        stockBtn.className = 'btn-outline';
        stockBtn.textContent = '📦 Estoque';
        stockBtn.onclick = () => openStock(site.id);
        actions.append(editBtn, stockBtn, copyBtn, delBtn);
      } else {
        actions.append(editBtn, delBtn);
      }

      // Visitas: números no Empresa, cadeado nos outros planos
      const visits = document.createElement('p');
      visits.className = 'site-visits';
      if (isEmpresa) {
        visits.textContent = site.published
          ? `👁 ${site.visits_today} hoje · ${site.visits_7d} em 7 dias · ${site.visits_total} no total`
          : `👁 ${site.visits_total} visitas (publique para contar)`;
      } else {
        visits.classList.add('locked');
        visits.append('🔒 Contador de visitas no ');
        const up = document.createElement('a');
        up.href = '#';
        up.textContent = 'plano Empresa';
        up.onclick = (e) => { e.preventDefault(); handleCheckout('empresa'); };
        visits.appendChild(up);
      }

      card.append(title, date);
      if (live) card.appendChild(live);
      card.appendChild(visits);
      card.appendChild(actions);
      grid.appendChild(card);
    });
  } catch { section.style.display = 'none'; }
}

async function duplicateSite(id, btn) {
  btn.disabled = true;
  try {
    const res  = await fetch(`${API_BASE}/sites/${id}/duplicate`, { method: 'POST', headers: authHeaders() });
    const data = await res.json();
    if (!res.ok) { showToast(data.error || 'Erro ao copiar.'); return; }
    showToast(`Copiado: "${data.title}" ✓`);
    loadMySites();
  } catch { showToast('Erro ao conectar com o servidor.'); }
  finally { btn.disabled = false; }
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
    document.getElementById('orderWhats').value = '';   // outro site: busca o número de novo
    document.getElementById('editorTitle').value = data.title;
    renderPublish(data.slug, data.published, data.title);
    // Páginas separadas: só no plano Empresa
    const isEmpresa = getUserPlan() === 'empresa';
    const check = document.getElementById('multipageCheck');
    check.disabled = !isEmpresa;
    check.checked  = isEmpresa && !!data.multipage;
    const fxCheck = document.getElementById('effectsCheck');
    fxCheck.disabled = !isEmpresa;
    fxCheck.checked  = isEmpresa && data.effects !== false;
    document.getElementById('multipageUpgrade').style.display = isEmpresa ? 'none' : '';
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
    try {
      const adopted = adoptProducts(doc);
      if (adopted.moved) showToast(`${adopted.moved} produto(s) juntado(s) à lista de produtos! Clique em Salvar. ✓`, 6000);
    } catch (err) { console.error('adoptProducts:', err); }
    setupOrderBox();
    // Clicar numa foto seleciona ela
    selectProduct(null);
    doc.addEventListener('click', (e) => {
      selectImage(e.target && e.target.tagName === 'IMG' ? e.target : null);
      selectProduct(e.target && e.target.closest ? e.target.closest('[data-sg-product]') : null);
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
function compressImage(file, maxSide = 1000) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) return reject(new Error('Escolha um arquivo de imagem.'));
    if (file.size > 15 * 1024 * 1024) return reject(new Error('Imagem muito grande (máximo 15 MB).'));
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Não deu para ler a imagem.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Formato de imagem não suportado.'));
      img.onload = () => {
        const scale  = Math.min(1, maxSide / Math.max(img.width, img.height));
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

// ═════════════════════════════════════════════
//   PRODUTOS NO EDITOR
// ═════════════════════════════════════════════
let selectedProduct = null;

// Foto padrão do produto (cinza com uma imagem), para trocar depois
const PRODUCT_PLACEHOLDER = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="450" viewBox="0 0 600 450">' +
  '<rect width="600" height="450" fill="#d4d4d4"/>' +
  '<g fill="none" stroke="#8a8a8a" stroke-width="14" stroke-linejoin="round">' +
  '<rect x="200" y="140" width="200" height="160" rx="16"/><path d="M215 285l60-60 45 45 30-30 35 45"/></g>' +
  '<circle cx="355" cy="185" r="16" fill="#8a8a8a"/></svg>'
);

function selectProduct(card) {
  selectedProduct = card || null;
  document.getElementById('prodRemoveBtn').disabled = !selectedProduct;
}

// "29,90" ou "29.90" -> "R$ 29,90"
function formatPrice(raw) {
  const cleaned = String(raw || '').trim().replace(/[^\d,.]/g, '');
  if (!cleaned) return null;
  let normal = cleaned;
  if (cleaned.includes(',')) normal = cleaned.replace(/\./g, '').replace(',', '.');
  const value = Number(normal);
  if (!Number.isFinite(value) || value < 0 || value > 10000000) return null;
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

// Põe "Produtos" no menu do site, copiando o estilo dos links que já existem
function addMenuLink(doc, id, text) {
  if (doc.querySelector(`a[href="#${id}"]`)) return;
  const links = doc.querySelectorAll('nav a[href^="#"], header a[href^="#"]');
  const last  = links[links.length - 1];
  if (!last || !last.parentNode) return;
  // Se o link está dentro de um <li>, copia o <li> inteiro
  const item = last.parentNode.tagName === 'LI' ? last.parentNode : last;
  const copy = item.cloneNode(true);
  const a = copy.tagName === 'A' ? copy : copy.querySelector('a');
  a.setAttribute('href', `#${id}`);
  a.textContent = text;
  item.after(copy);
}

// ── Produtos que a IA já criou no site ──
// Um "produto" = bloco com foto + preço em R$. A grade = o lugar onde vários desses blocos ficam juntos.
const PRICE_RE = /R\$\s*\d/;
function leafPriceEls(card) {
  return [...card.querySelectorAll('*')].filter(e => !e.children.length && PRICE_RE.test(e.textContent));
}
function cardPriceEl(card) { return leafPriceEls(card)[0] || null; }
function cardTitleEl(card) {
  return card.querySelector('h1,h2,h3,h4,h5,h6') || card.querySelector('[class*="title"],[class*="name"]');
}
function isProductCard(el) {
  return el && el.nodeType === 1 && !!el.querySelector('img') && leafPriceEls(el).length > 0 && el.textContent.length < 1200;
}
function findExistingGrid(doc) {
  const all = doc.body.querySelectorAll('*');
  for (const p of all) {
    const kids = [...p.children];
    const cards = kids.filter(isProductCard);
    if (cards.length >= 2 && cards.length >= kids.length - 1) return p;
  }
  return null;
}
// Marca os produtos da IA para o estoque, o carrinho e o "remover" funcionarem neles
function adoptProducts(doc) {
  const result = { grid: false, moved: 0 };
  const grid = findExistingGrid(doc);
  if (!grid) return result;
  result.grid = true;
  const aiCards = [...grid.children].filter(isProductCard);
  aiCards.forEach(c => {
    c.setAttribute('data-sg-product', '');
    if (!c.getAttribute('data-sg-pid')) c.setAttribute('data-sg-pid', String(nextProductId(doc)));
  });

  // Produtos que foram para o fim da página (seção "Produtos" do editor antigo):
  // viram cards iguais aos da grade e entram junto com os outros.
  const own = doc.querySelector('[data-sg-products-grid]');
  const tpl = aiCards[aiCards.length - 1];
  if (own && own !== grid && tpl) {
    [...own.querySelectorAll('[data-sg-product]')].forEach(old => {
      const moved = cloneProductCard(tpl, {
        name:  old.querySelector('h3')?.textContent.trim() || 'Produto',
        price: old.querySelector('strong')?.textContent.trim() || '',
        desc:  old.querySelector('p')?.textContent.trim() || '',
        photo: old.querySelector('img')?.getAttribute('src') || PRODUCT_PLACEHOLDER,
      });
      moved.setAttribute('data-sg-pid', String(nextProductId(doc)));
      const st = old.getAttribute('data-sg-stock');
      if (st !== null) moved.setAttribute('data-sg-stock', st);
      grid.appendChild(moved);
      old.remove();
      result.moved++;
      if (siteHasCart(doc)) addQtyInput(doc, moved);
    });
    const section = own.closest('[data-sg-products]');
    (section || own).remove();
  }
  return result;
}

// Botão "Juntar produtos": roda de novo e diz o que aconteceu
function mergeProductsNow() {
  const doc = document.getElementById('editorFrame').contentDocument;
  if (!doc || !doc.body) return;
  let r;
  try { r = adoptProducts(doc); }
  catch (err) { showToast('Erro ao juntar os produtos: ' + err.message, 6000); return; }
  if (!r.grid)       showToast('Não achei a lista de produtos do site. Peça à IA: "coloque os produtos em uma grade".', 6000);
  else if (r.moved)  showToast(`${r.moved} produto(s) juntado(s) à lista de produtos! Clique em Salvar. ✓`, 5000);
  else               showToast('Já está tudo junto: não tem produtos soltos.', 4000);
}

// Copia um produto que já existe e troca nome, preço, foto e descrição
function cloneProductCard(template, { name, price, desc, photo }) {
  const doc  = template.ownerDocument;
  const card = template.cloneNode(true);
  // Tira o que é só do produto antigo: selo ("Mais vendido"), estrelas, preço riscado, botões nossos
  const extraRe = /(^|[-_ ])(tag|badge|rating|stars?|reviews?|ribbon|old|discount)($|[-_ ])/i;
  card.querySelectorAll('*').forEach(e => {
    if (e !== card && extraRe.test(String(e.getAttribute('class') || ''))) e.remove();
  });
  card.querySelectorAll('s, del, [data-sg-order], [data-sg-qty], [data-sg-stockbadge]').forEach(e => e.remove());
  ['data-sg-pid', 'data-sg-stock'].forEach(a => card.removeAttribute(a));
  card.setAttribute('data-sg-product', '');
  card.style.outline = '';

  const img = card.querySelector('img');
  if (img) { img.src = photo; img.alt = name; img.removeAttribute('srcset'); img.style.outline = ''; }

  const title = cardTitleEl(card);
  if (title) title.textContent = name;                       // texto, nunca HTML

  const prices = leafPriceEls(card);
  if (prices[0]) prices[0].textContent = price;
  prices.slice(1).forEach(e => e.remove());

  // Descrição: usa o parágrafo que já existe, ou cria um embaixo do nome
  const paras = [...card.querySelectorAll('p')].filter(p => !PRICE_RE.test(p.textContent));
  if (paras[0]) {
    if (desc) paras[0].textContent = desc; else paras[0].remove();
    paras.slice(1).forEach(p => p.remove());
  } else if (desc && title) {
    const p = doc.createElement('p');
    p.textContent = desc;
    title.after(p);
  }

  // Botões de WhatsApp: mantém o número, troca o nome do produto na mensagem
  card.querySelectorAll('a[href]').forEach(a => {
    const href = a.getAttribute('href') || '';
    if (/wa\.me|whatsapp/i.test(href) && /[?&]text=/.test(href)) {
      a.setAttribute('href', href.replace(/([?&]text=)[^&]*/, '$1' + encodeURIComponent('Gostaria de comprar: ' + name)));
    }
  });
  return card;
}

// Acha a seção de produtos do site, ou cria uma antes do rodapé
function getProductsGrid(doc) {
  let grid = doc.querySelector('[data-sg-products-grid]');
  if (grid) return grid;

  const section = doc.createElement('section');
  section.setAttribute('data-sg-products', '');
  if (!doc.getElementById('produtos')) section.id = 'produtos';
  addMenuLink(doc, 'produtos', 'Produtos');
  section.style.cssText = 'padding:56px 20px;';
  const title = doc.createElement('h2');
  title.textContent = 'Produtos';
  title.style.cssText = 'text-align:center;font-size:32px;margin:0 0 28px;';
  grid = doc.createElement('div');
  grid.setAttribute('data-sg-products-grid', '');
  grid.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:20px;max-width:1100px;margin:0 auto;';
  section.append(title, grid);

  const footer = doc.querySelector('footer');
  if (footer && footer.parentNode) footer.parentNode.insertBefore(section, footer);
  else doc.body.appendChild(section);
  return grid;
}

document.getElementById('prodPhoto').addEventListener('change', (e) => {
  const f = e.target.files && e.target.files[0];
  document.getElementById('prodPhotoLabel').textContent = f ? 'Foto escolhida ✓' : 'Foto (opcional)';
});

async function addProduct() {
  const doc = document.getElementById('editorFrame').contentDocument;
  if (!doc || !doc.body) return;
  const name  = document.getElementById('prodName').value.trim();
  const price = formatPrice(document.getElementById('prodPrice').value);
  const desc  = document.getElementById('prodDesc').value.trim();
  const stock = getUserPlan() === 'empresa' ? parseStock(document.getElementById('prodStock').value) : null;
  const file  = document.getElementById('prodPhoto').files[0];
  if (!name)  { showToast('Escreva o nome do produto.'); return; }
  if (!price) { showToast('Escreva um preço válido. Ex: 29,90'); return; }

  const btn = document.getElementById('prodAddBtn');
  btn.disabled = true;
  try {
    let photo = PRODUCT_PLACEHOLDER;
    if (file) {
      try { photo = await compressImage(file); }
      catch (err) { showToast(err.message); return; }
    }
    if (getEditorHtml().length + photo.length > MAX_SITE_BYTES) {
      showToast('O site já tem muitas fotos. Remova alguma antes de adicionar.', 5000);
      return;
    }

    // Se o site já tem produtos (feitos pela IA), o novo entra no MESMO lugar,
    // copiando o visual de um produto que já existe. Senão, cria a seção "Produtos".
    const existingGrid = findExistingGrid(doc);
    let card;
    if (existingGrid) {
      const cards = [...existingGrid.children].filter(isProductCard);
      card = cloneProductCard(cards[cards.length - 1], { name, price, desc, photo });
      card.setAttribute('data-sg-pid', String(nextProductId(doc)));
      if (stock !== null) card.setAttribute('data-sg-stock', String(stock));
      existingGrid.appendChild(card);
    } else {
      // Monta o card do produto (tudo como texto, nunca como HTML)
      card = doc.createElement('div');
      card.setAttribute('data-sg-product', '');
      card.setAttribute('data-sg-pid', String(nextProductId(doc)));
      if (stock !== null) card.setAttribute('data-sg-stock', String(stock));
      card.style.cssText = 'border:1px solid rgba(127,127,127,.3);border-radius:14px;overflow:hidden;display:flex;flex-direction:column;';
      const img = doc.createElement('img');
      img.src = photo;
      img.alt = name;
      img.style.cssText = 'width:100%;aspect-ratio:4/3;object-fit:cover;display:block;';
      const body = doc.createElement('div');
      body.style.cssText = 'padding:16px;display:flex;flex-direction:column;gap:6px;';
      const h3 = doc.createElement('h3');
      h3.textContent = name;
      h3.style.cssText = 'margin:0;font-size:18px;';
      body.appendChild(h3);
      if (desc) {
        const p = doc.createElement('p');
        p.textContent = desc;
        p.style.cssText = 'margin:0;font-size:14px;opacity:.75;';
        body.appendChild(p);
      }
      const priceEl = doc.createElement('strong');
      priceEl.textContent = price;
      priceEl.style.cssText = 'font-size:20px;margin-top:4px;';
      body.appendChild(priceEl);
      card.append(img, body);
      getProductsGrid(doc).appendChild(card);
    }

    // Empresa: com carrinho, ganha quantidade; sem carrinho, botão de pedir
    const phone = getOrderPhone();
    if (getUserPlan() === 'empresa') {
      if (siteHasCart(doc)) addQtyInput(doc, card);
      else if (phone) addOrderButton(doc, card, phone);
    }
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });

    ['prodName', 'prodPrice', 'prodDesc', 'prodStock', 'prodPhoto'].forEach(id => { document.getElementById(id).value = ''; });
    if (!document.getElementById('stockPanel').hidden) toggleStockPanel(true);   // atualiza a lista
    document.getElementById('prodPhotoLabel').textContent = 'Foto (opcional)';
    showToast(file ? 'Produto adicionado! Clique em Salvar. ✓' : 'Produto adicionado! Clique na foto cinza para trocar. ✓', 4500);
  } finally { btn.disabled = false; }
}

// ═════════════════════════════════════════════
//   PEDIR NO WHATSAPP (só Empresa)
// ═════════════════════════════════════════════
// "(41) 99705-5012" -> "5541997055012"
function normalizePhone(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.length === 10 || d.length === 11) d = '55' + d;
  return /^\d{12,13}$/.test(d) ? d : null;
}
function getOrderPhone() { return normalizePhone(document.getElementById('orderWhats').value); }

// Acha um WhatsApp que já está no site (wa.me/...) para preencher sozinho
function findSitePhone(doc) {
  const a = doc.querySelector('a[href*="wa.me/"], a[href*="api.whatsapp.com"]');
  const m = a && a.getAttribute('href').match(/(?:wa\.me\/|phone=)(\d{10,13})/);
  return m ? m[1] : '';
}

function addOrderButton(doc, card, phone) {
  if (card.querySelector('[data-sg-order]')) return;
  const name  = cardTitleEl(card)?.textContent.trim() || 'este produto';
  const price = cardPriceEl(card)?.textContent.trim() || '';
  const msg   = `Olá! Quero pedir: ${name}${price ? ' · ' + price : ''}`;
  const a = doc.createElement('a');
  a.setAttribute('data-sg-order', '');
  a.href = `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`;
  a.target = '_blank';
  a.rel = 'noopener';
  a.textContent = 'Pedir no WhatsApp';
  a.style.cssText = 'display:block;margin-top:10px;background:#25D366;color:#fff;text-align:center;padding:10px 12px;border-radius:10px;font-weight:700;text-decoration:none;font-size:15px;';
  const body = cardTitleEl(card)?.parentNode || card;
  body.appendChild(a);
}

function addOrderButtonsToAll() {
  if (getUserPlan() !== 'empresa') { handleCheckout('empresa'); return; }
  const doc = document.getElementById('editorFrame').contentDocument;
  if (!doc) return;
  if (siteHasCart(doc)) { showToast('O carrinho está ligado: ele já manda o pedido pelo WhatsApp.'); return; }
  const phone = getOrderPhone();
  if (!phone) { showToast('Digite o WhatsApp com DDD. Ex: (41) 99705-5012'); return; }
  const cards = doc.querySelectorAll('[data-sg-product]');
  if (!cards.length) { showToast('O site ainda não tem produtos. Adicione um primeiro.'); return; }
  let added = 0;
  cards.forEach(c => {
    if (c.querySelector('[data-sg-order]')) return;
    addOrderButton(doc, c, phone);
    added++;
  });
  showToast(added ? `Botão posto em ${added} produto(s)! Clique em Salvar. ✓` : 'Todos os produtos já têm o botão.', 4500);
}

// ═════════════════════════════════════════════
//   CARRINHO (só Empresa): quantidade em cada produto + "Finalizar pedido"
//   O site publicado não roda código: o formulário manda as quantidades
//   para o servidor, que monta a lista e abre o WhatsApp.
// ═════════════════════════════════════════════
function nextProductId(doc) {
  let max = 0;
  doc.querySelectorAll('[data-sg-pid]').forEach(c => { max = Math.max(max, Number(c.getAttribute('data-sg-pid')) || 0); });
  return max + 1;
}

function addQtyInput(doc, card) {
  if (!card.getAttribute('data-sg-pid')) card.setAttribute('data-sg-pid', String(nextProductId(doc)));
  if (card.querySelector('[data-sg-qty]')) return;
  const label = doc.createElement('label');
  label.setAttribute('data-sg-qty', '');
  label.style.cssText = 'display:flex;align-items:center;gap:8px;margin-top:10px;font-size:14px;font-weight:600;';
  label.append('Quantidade');
  const input = doc.createElement('input');
  input.type = 'number';
  input.name = 'q' + card.getAttribute('data-sg-pid');
  input.setAttribute('form', 'sg-cart');
  input.min = '0';
  input.max = '99';
  input.value = '0';
  input.setAttribute('inputmode', 'numeric');
  input.style.cssText = 'width:74px;padding:8px 10px;border:1px solid rgba(127,127,127,.5);border-radius:8px;font-size:16px;background:#fff;color:#111;';
  label.appendChild(input);
  (cardTitleEl(card)?.parentNode || card).appendChild(label);
}

function buildCartBox(doc, phone) {
  const box = doc.createElement('div');
  box.setAttribute('data-sg-cartbox', '');
  box.id = 'sg-cart-box';
  box.style.cssText = 'max-width:1100px;margin:32px auto 0;padding:22px;border:2px solid #25D366;border-radius:16px;';
  const h = doc.createElement('h3');
  h.textContent = '🛒 Finalizar pedido';
  h.style.cssText = 'margin:0 0 6px;font-size:22px;';
  const p = doc.createElement('p');
  p.textContent = 'Escolha as quantidades nos produtos acima e envie tudo junto pelo WhatsApp.';
  p.style.cssText = 'margin:0 0 14px;opacity:.8;';

  const form = doc.createElement('form');
  form.setAttribute('data-sg-cart', '');
  form.id = 'sg-cart';
  form.setAttribute('data-sg-phone', phone);
  form.method = 'get';
  form.action = 'pedido';
  form.target = '_blank';
  form.style.cssText = 'display:flex;flex-wrap:wrap;gap:10px;';
  const field = (name, ph, max) => {
    const i = doc.createElement('input');
    i.name = name; i.placeholder = ph; i.maxLength = max;
    i.style.cssText = 'flex:1;min-width:200px;padding:12px;border:1px solid rgba(127,127,127,.5);border-radius:10px;font-size:15px;background:#fff;color:#111;';
    return i;
  };
  const send = doc.createElement('button');
  send.type = 'submit';
  send.textContent = 'Enviar pedido no WhatsApp';
  send.style.cssText = 'background:#25D366;color:#fff;border:none;border-radius:10px;padding:12px 20px;font-size:16px;font-weight:800;cursor:pointer;';
  form.append(field('nome', 'Seu nome', 60), field('obs', 'Observação: endereço, horário, sabor...', 300), send);
  box.append(h, p, form);

  // Botão fixo para chegar no carrinho de qualquer parte do site
  const fab = doc.createElement('a');
  fab.setAttribute('data-sg-cartlink', '');
  fab.href = '#sg-cart-box';
  fab.textContent = '🛒 Fazer pedido';
  fab.style.cssText = 'position:fixed;left:16px;bottom:16px;z-index:9998;background:#25D366;color:#fff;padding:12px 18px;border-radius:30px;font-weight:800;text-decoration:none;box-shadow:0 6px 20px rgba(0,0,0,.25);font-family:system-ui,sans-serif;';
  return { box, fab };
}

function siteHasCart(doc) { return !!doc.querySelector('form[data-sg-cart]'); }

function toggleCart() {
  if (getUserPlan() !== 'empresa') { handleCheckout('empresa'); return; }
  const doc = document.getElementById('editorFrame').contentDocument;
  if (!doc) return;

  if (siteHasCart(doc)) {
    if (!confirm('Desligar o carrinho? Os campos de quantidade e o "Finalizar pedido" saem do site.')) return;
    doc.querySelectorAll('[data-sg-qty], [data-sg-cartbox], [data-sg-cartlink]').forEach(e => e.remove());
    updateCartButton();
    showToast('Carrinho desligado. Clique em Salvar.');
    return;
  }

  const phone = getOrderPhone();
  if (!phone) { showToast('Digite o WhatsApp com DDD. Ex: (41) 99705-5012'); return; }
  const cards = doc.querySelectorAll('[data-sg-product]');
  if (!cards.length) { showToast('O site ainda não tem produtos. Adicione um primeiro.'); return; }

  // Com carrinho, o botão de pedir 1 produto sai (o carrinho manda tudo junto)
  doc.querySelectorAll('[data-sg-order]').forEach(e => e.remove());
  cards.forEach(c => addQtyInput(doc, c));
  const grid = getProductsGrid(doc);
  const { box, fab } = buildCartBox(doc, phone);
  grid.after(box);
  doc.body.appendChild(fab);
  box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  updateCartButton();
  showToast('Carrinho ligado! Clique em Salvar. ✓', 4000);
}

function updateCartButton() {
  const btn = document.getElementById('cartToggleBtn');
  const doc = document.getElementById('editorFrame').contentDocument;
  if (!btn) return;
  if (getUserPlan() !== 'empresa') { btn.textContent = '🛒 Carrinho (upgrade)'; return; }
  btn.textContent = doc && siteHasCart(doc) ? 'Desligar carrinho' : '🛒 Ligar carrinho';
}

// Ao abrir o editor: libera (Empresa) ou tranca (outros) e preenche o número
function setupOrderBox() {
  const isEmpresa = getUserPlan() === 'empresa';
  const input = document.getElementById('orderWhats');
  const btn   = document.getElementById('orderAllBtn');
  input.disabled = !isEmpresa;
  btn.textContent = isEmpresa ? 'Pôr em todos os produtos' : 'Fazer upgrade';
  document.getElementById('orderBox').classList.toggle('locked', !isEmpresa);
  const doc = document.getElementById('editorFrame').contentDocument;
  if (isEmpresa && doc && !input.value) {
    const cartPhone = doc.querySelector('form[data-sg-cart]')?.getAttribute('data-sg-phone') || '';
    const p = cartPhone || findSitePhone(doc);
    if (p) input.value = p.startsWith('55') ? p.slice(2) : p;
  }
  updateCartButton();

  // Destaque 3D: só Empresa
  setupHero3D(isEmpresa, doc);

  // Estoque: só Empresa
  document.getElementById('prodStock').disabled = !isEmpresa;
  document.getElementById('stockPanel').hidden = true;
  if (pendingStockPanel) {
    pendingStockPanel = false;
    if (isEmpresa) toggleStockPanel(true);
  }
}

// ═════════════════════════════════════════════
//   ESTOQUE (só Empresa): número fica no card do produto (data-sg-stock)
// ═════════════════════════════════════════════
var pendingStockPanel = false;   // aberto pelo botão "Estoque" em Meus sites

// ═════════════════════════════════════════════
//   DESTAQUE 3D (só Empresa): produto sem fundo flutuando, só com CSS
// ═════════════════════════════════════════════
const H3D_CSS = `
.sg3d{position:relative;overflow:hidden;min-height:min(88vh,820px);display:flex;align-items:center;padding:60px 6vw;color:#fff;isolation:isolate}
.sg3d-word{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:clamp(90px,24vw,360px);font-weight:900;letter-spacing:-.04em;line-height:1;text-transform:uppercase;color:#fff;opacity:.09;white-space:nowrap;pointer-events:none;z-index:-1;animation:sg3d-word 14s ease-in-out infinite alternate}
.sg3d-inner{width:100%;max-width:1200px;margin:0 auto;display:grid;grid-template-columns:1fr 1.1fr;gap:40px;align-items:center}
.sg3d-inner.sg3d-solo{grid-template-columns:1fr}
.sg3d-title{font-size:clamp(38px,6vw,80px);line-height:1.02;margin:0 0 14px;font-weight:800;color:#fff;animation:sg3d-in 1s ease both}
.sg3d-sub{font-size:clamp(16px,1.6vw,20px);opacity:.9;max-width:460px;margin:0;color:#fff;animation:sg3d-in 1s .2s ease both}
.sg3d-stage{position:relative;display:flex;justify-content:center;align-items:center;perspective:1000px;min-height:360px}
.sg3d-glow{position:absolute;width:70%;aspect-ratio:1;border-radius:50%;background:rgba(255,255,255,.35);filter:blur(60px);animation:sg3d-pulse 5s ease-in-out infinite}
.sg3d-main{position:relative;max-width:100%;max-height:68vh;object-fit:contain;filter:drop-shadow(0 35px 35px rgba(0,0,0,.35));animation:sg3d-float 6s ease-in-out infinite}
.sg3d-shadow{position:absolute;bottom:2%;width:45%;height:22px;border-radius:50%;background:rgba(0,0,0,.35);filter:blur(12px);animation:sg3d-shadow 6s ease-in-out infinite}
.sg3d-deco{position:absolute;pointer-events:none;object-fit:contain;filter:drop-shadow(0 15px 15px rgba(0,0,0,.3));animation:sg3d-spin 9s ease-in-out infinite}
.sg3d-d1{width:clamp(60px,9vw,130px);top:10%;left:44%;animation-duration:8s}
.sg3d-d2{width:clamp(50px,7vw,100px);top:16%;right:5%;animation-delay:-2s;filter:blur(2px) drop-shadow(0 15px 15px rgba(0,0,0,.3))}
.sg3d-d3{width:clamp(70px,11vw,160px);bottom:6%;left:3%;animation-delay:-4s;filter:blur(3px)}
.sg3d-d4{width:clamp(50px,7vw,100px);bottom:12%;right:12%;animation-delay:-6s;animation-duration:11s}
@keyframes sg3d-float{0%,100%{transform:translateY(0) rotateY(-12deg) rotateZ(-3deg)}50%{transform:translateY(-22px) rotateY(12deg) rotateZ(3deg)}}
@keyframes sg3d-shadow{0%,100%{transform:scale(1);opacity:.35}50%{transform:scale(.8);opacity:.2}}
@keyframes sg3d-pulse{0%,100%{transform:scale(.9);opacity:.6}50%{transform:scale(1.05);opacity:.9}}
@keyframes sg3d-spin{0%,100%{transform:translate(0,0) rotate(0deg)}33%{transform:translate(10px,-18px) rotate(14deg)}66%{transform:translate(-8px,10px) rotate(-10deg)}}
@keyframes sg3d-in{from{opacity:0;transform:translateY(30px)}to{opacity:1;transform:none}}
@keyframes sg3d-word{from{transform:translateX(-3%)}to{transform:translateX(3%)}}
@media (max-width:800px){.sg3d-inner{grid-template-columns:1fr;text-align:center}.sg3d-sub{margin:0 auto}.sg3d-stage{min-height:280px}.sg3d-d1{left:70%}}
@media (prefers-reduced-motion:reduce){.sg3d,.sg3d *{animation:none!important}}
`;

function setupHero3D(isEmpresa, doc) {
  ['h3dMain', 'h3dExtras', 'h3dTitle', 'h3dSub', 'h3dWord', 'h3dColor'].forEach(id => {
    document.getElementById(id).disabled = !isEmpresa;
  });
  document.getElementById('hero3dBox').classList.toggle('locked', !isEmpresa);
  const has = !!(doc && doc.querySelector('[data-sg-hero3d]'));
  document.getElementById('h3dBtn').textContent = !isEmpresa ? 'Fazer upgrade' : has ? '✨ Trocar destaque' : '✨ Criar destaque';
  document.getElementById('h3dRemoveBtn').style.display = isEmpresa && has ? '' : 'none';
  ['h3dMain', 'h3dExtras'].forEach(id => { document.getElementById(id).value = ''; });
  document.getElementById('h3dMainLabel').textContent  = 'Foto principal (sem fundo)';
  document.getElementById('h3dExtraLabel').textContent = 'Enfeites (até 4)';
}

document.getElementById('h3dMain').addEventListener('change', (e) => {
  document.getElementById('h3dMainLabel').textContent = e.target.files[0] ? 'Foto escolhida ✓' : 'Foto principal (sem fundo)';
});
document.getElementById('h3dExtras').addEventListener('change', (e) => {
  const n = Math.min(4, e.target.files.length);
  document.getElementById('h3dExtraLabel').textContent = n ? `${n} enfeite(s) ✓` : 'Enfeites (até 4)';
  if (e.target.files.length > 4) showToast('Só os 4 primeiros enfeites serão usados.');
});

async function addHero3D() {
  if (getUserPlan() !== 'empresa') { handleCheckout('empresa'); return; }
  const doc = document.getElementById('editorFrame').contentDocument;
  if (!doc || !doc.body) return;

  const mainFile = document.getElementById('h3dMain').files[0];
  const old = doc.querySelector('[data-sg-hero3d]');
  const oldMain = old?.querySelector('.sg3d-main')?.getAttribute('src');
  if (!mainFile && !oldMain) { showToast('Escolha a foto principal (PNG sem fundo).'); return; }

  const btn = document.getElementById('h3dBtn');
  btn.disabled = true;
  try {
    let mainSrc = oldMain;
    let decoSrcs = old ? [...old.querySelectorAll('.sg3d-deco')].map(i => i.getAttribute('src')) : [];
    try {
      if (mainFile) mainSrc = await compressImage(mainFile, 900);
      const extras = [...document.getElementById('h3dExtras').files].slice(0, 4);
      if (extras.length) decoSrcs = await Promise.all(extras.map(f => compressImage(f, 320)));
    } catch (err) { showToast(err.message); return; }

    const added = mainSrc.length + decoSrcs.join('').length;
    if (getEditorHtml().length + added > MAX_SITE_BYTES) {
      showToast('O site já tem muitas fotos. Remova alguma antes de criar o destaque.', 5000);
      return;
    }

    // Textos: o que foi digitado, ou o que já estava no destaque antigo
    const title = document.getElementById('h3dTitle').value.trim() || old?.querySelector('.sg3d-title')?.textContent.trim() || '';
    const sub   = document.getElementById('h3dSub').value.trim()   || old?.querySelector('.sg3d-sub')?.textContent.trim()   || '';
    const word  = document.getElementById('h3dWord').value.trim()  || old?.querySelector('.sg3d-word')?.textContent.trim()  || '';
    let color = document.getElementById('h3dColor').value;
    if (!/^#[0-9a-f]{6}$/i.test(color)) color = '#5b21b6';

    // Monta a seção (textos sempre como texto, nunca HTML)
    const section = doc.createElement('section');
    section.setAttribute('data-sg-hero3d', '');
    section.className = 'sg3d';
    section.style.backgroundColor = color;
    section.style.backgroundImage =
      `radial-gradient(ellipse at 65% 45%, color-mix(in srgb, ${color} 65%, white) 0%, ${color} 55%, color-mix(in srgb, ${color} 55%, black) 100%)`;

    if (word) {
      const w = doc.createElement('div');
      w.className = 'sg3d-word';
      w.setAttribute('aria-hidden', 'true');
      w.textContent = word;
      section.appendChild(w);
    }

    const inner = doc.createElement('div');
    inner.className = 'sg3d-inner' + (title || sub ? '' : ' sg3d-solo');
    if (title || sub) {
      const text = doc.createElement('div');
      text.className = 'sg3d-text';
      if (title) { const h = doc.createElement('h2'); h.className = 'sg3d-title'; h.textContent = title; text.appendChild(h); }
      if (sub)   { const p = doc.createElement('p');  p.className = 'sg3d-sub';   p.textContent = sub;   text.appendChild(p); }
      inner.appendChild(text);
    }
    const stage = doc.createElement('div');
    stage.className = 'sg3d-stage';
    const glow = doc.createElement('div'); glow.className = 'sg3d-glow';
    const main = doc.createElement('img');
    main.className = 'sg3d-main';
    main.src = mainSrc;
    main.alt = title || 'Produto em destaque';
    const shadow = doc.createElement('div'); shadow.className = 'sg3d-shadow';
    stage.append(glow, main, shadow);
    inner.appendChild(stage);
    section.appendChild(inner);

    decoSrcs.forEach((src, i) => {
      const d = doc.createElement('img');
      d.className = `sg3d-deco sg3d-d${i + 1}`;
      d.src = src;
      d.alt = '';
      d.setAttribute('aria-hidden', 'true');
      section.appendChild(d);
    });

    // Estilo das animações (uma vez só)
    let style = doc.querySelector('style[data-sg-hero3d-style]');
    if (!style) {
      style = doc.createElement('style');
      style.setAttribute('data-sg-hero3d-style', '');
      (doc.head || doc.body).appendChild(style);
    }
    style.textContent = H3D_CSS;

    // Entra no lugar do antigo, ou logo depois do topo do site
    if (old) old.replaceWith(section);
    else {
      const top = doc.body.querySelector(':scope > header, :scope > nav');
      if (top) top.after(section); else doc.body.prepend(section);
    }
    section.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setupHero3D(true, doc);
    showToast('Destaque 3D pronto! Clique em Salvar. ✓', 4500);
  } finally { btn.disabled = false; }
}

function removeHero3D() {
  const doc = document.getElementById('editorFrame').contentDocument;
  if (!doc) return;
  if (!confirm('Remover o Destaque 3D do site?')) return;
  doc.querySelectorAll('[data-sg-hero3d], style[data-sg-hero3d-style]').forEach(e => e.remove());
  setupHero3D(getUserPlan() === 'empresa', doc);
  showToast('Destaque removido. Clique em Salvar.');
}

function parseStock(raw) {
  const t = String(raw ?? '').trim();
  if (t === '') return null;
  const n = parseInt(t, 10);
  return Number.isFinite(n) ? Math.min(99999, Math.max(0, n)) : null;
}

function setCardStock(doc, card, n) {
  if (!card.getAttribute('data-sg-pid')) card.setAttribute('data-sg-pid', String(nextProductId(doc)));
  if (n === null) card.removeAttribute('data-sg-stock');
  else card.setAttribute('data-sg-stock', String(n));
}

function toggleStockPanel(forceOpen) {
  if (getUserPlan() !== 'empresa') { handleCheckout('empresa'); return; }
  const panel = document.getElementById('stockPanel');
  if (!forceOpen && !panel.hidden) { panel.hidden = true; return; }
  const doc = document.getElementById('editorFrame').contentDocument;
  if (!doc) return;
  const cards = doc.querySelectorAll('[data-sg-product]');
  if (!cards.length) { showToast('O site ainda não tem produtos. Adicione um primeiro.'); return; }

  const list = document.getElementById('stockList');
  list.innerHTML = '';
  cards.forEach(card => {
    const row = document.createElement('label');
    row.className = 'stock-row';
    const name = document.createElement('span');
    name.className = 'stock-name';
    name.textContent = cardTitleEl(card)?.textContent.trim() || 'Produto';   // texto, nunca HTML
    const price = document.createElement('span');
    price.className = 'stock-price';
    price.textContent = cardPriceEl(card)?.textContent.trim() || '';
    const input = document.createElement('input');
    input.type = 'number';
    input.min = '0';
    input.max = '99999';
    input.placeholder = 'sem controle';
    input.value = card.getAttribute('data-sg-stock') ?? '';
    input.oninput = () => {
      const n = parseStock(input.value);
      setCardStock(doc, card, n);
      row.classList.toggle('out', n === 0);
    };
    row.classList.toggle('out', parseStock(input.value) === 0);
    row.append(name, price, input);
    list.appendChild(row);
  });
  panel.hidden = false;
  panel.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function openStock(siteId) {
  pendingStockPanel = true;
  openEditor(siteId);
}

function removeSelectedProduct() {
  if (!selectedProduct) return;
  if (!confirm('Remover este produto do site?')) return;
  const card = selectedProduct;
  const section = card.closest('[data-sg-products]');
  selectProduct(null);
  selectImage(null);
  card.remove();
  // Seção vazia sai junto (e o botão fixo do carrinho também)
  if (section && !section.querySelector('[data-sg-product]')) {
    section.remove();
    card.ownerDocument.querySelectorAll('[data-sg-cartlink]').forEach(e => e.remove());
    updateCartButton();
  }
  showToast('Produto removido. Clique em Salvar para guardar.');
}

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
function publicUrl(slug) { return `${API_BASE}/${slug}`; }

// Sugere um nome de link a partir do título: "Padaria do Zé" -> "padaria-do-ze"
function slugify(text) {
  return (text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
}

function renderPublish(slug, published, title) {
  document.getElementById('publishPrefix').textContent = `${API_BASE}/`;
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
      body: JSON.stringify({
        html,
        title: document.getElementById('editorTitle').value,
        multipage: document.getElementById('multipageCheck').checked,
        effects:   document.getElementById('effectsCheck').checked,
      }),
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

// ═════════════════════════════════════════════
//   PROMOÇÃO DE ANO NOVO — vale até 05/01/2027 (liga e some sozinho)
//   Para uma promoção nova: troque a data abaixo e os textos no index.html
// ═════════════════════════════════════════════
const XMAS_END = new Date('2027-01-06T00:00:00-03:00');   // 06/01 às 00:00 = vale até o fim do dia 05/01

function startChristmas() {
  if (Date.now() >= XMAS_END.getTime()) return;

  document.getElementById('xmasBar').style.display = '';
  document.getElementById('xmasCount').style.display = '';
  document.querySelectorAll('.xmas-only').forEach(e => { e.style.display = ''; });

  // Contagem regressiva
  const pad = n => String(n).padStart(2, '0');
  const tick = () => {
    const left = XMAS_END.getTime() - Date.now();
    if (left <= 0) { location.reload(); return; }   // acabou: recarrega sem o tema
    const s = Math.floor(left / 1000);
    document.getElementById('xmasDays').textContent  = Math.floor(s / 86400);
    document.getElementById('xmasHours').textContent = pad(Math.floor(s % 86400 / 3600));
    document.getElementById('xmasMins').textContent  = pad(Math.floor(s % 3600 / 60));
    document.getElementById('xmasSecs').textContent  = pad(s % 60);
  };
  tick();
  setInterval(tick, 1000);

  // Confete dourado e colorido (não roda se a pessoa pediu menos movimento no aparelho)
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const snow   = document.getElementById('xmasSnow');
  const colors = ['#C59B43', '#E6C87A', '#ffffff', '#f43f5e', '#38bdf8', '#a78bfa'];
  const count  = window.innerWidth < 700 ? 22 : 42;
  for (let i = 0; i < count; i++) {
    const f = document.createElement('span');
    f.className = 'xmas-flake ny-confetti';
    const size = 6 + Math.random() * 7;
    f.style.width  = size + 'px';
    f.style.height = (size * (1.2 + Math.random())) + 'px';
    f.style.background = colors[Math.floor(Math.random() * colors.length)];
    f.style.borderRadius = Math.random() < 0.3 ? '50%' : '2px';
    f.style.left = Math.random() * 100 + 'vw';
    f.style.opacity = (0.55 + Math.random() * 0.4).toFixed(2);
    f.style.setProperty('--drift', (Math.random() * 120 - 60) + 'px');
    f.style.animationDuration = (7 + Math.random() * 8) + 's, ' + (2 + Math.random() * 3) + 's';
    f.style.animationDelay = (-Math.random() * 15) + 's, 0s';
    snow.appendChild(f);
  }
}

// ═════════════════════════════════════════════
//   APP INSTALÁVEL (PWA)
// ═════════════════════════════════════════════
// var + function: podem ser usados antes desta linha sem erro
var installPrompt = null;
function isInstalledApp() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}
function isIOS() { return /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream; }

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(new URL('sw.js', window.location.href)).catch(() => {});
  });
}

// Chrome/Edge/Android avisam quando dá para instalar
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  updateAuthUI();
});
window.addEventListener('appinstalled', () => {
  installPrompt = null;
  updateAuthUI();
  showToast('App instalado! Procure o ícone do SiteGen. 🎉', 5000);
});

function canShowInstall() {
  return !isInstalledApp() && (installPrompt || isIOS());
}

async function installApp() {
  if (installPrompt) {
    installPrompt.prompt();
    const choice = await installPrompt.userChoice.catch(() => null);
    installPrompt = null;
    updateAuthUI();
    if (choice && choice.outcome === 'dismissed') showToast('Tudo bem! Dá para instalar depois.');
    return;
  }
  if (isIOS()) {
    // iPhone não tem botão automático: explica o caminho
    showToast('No iPhone: toque em Compartilhar (□↑) e depois em "Adicionar à Tela de Início".', 8000);
  }
}

// ── Init ───────────────────────────────────────
startChristmas();
updateAuthUI();
loadMySites();
refreshMe();
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });
