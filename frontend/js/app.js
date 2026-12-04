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
    closeModal();
    showToast('Login realizado! ✓');
    updateAuthUI();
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
    showModalMsg('Conta criada! ✓', 'success');
    setTimeout(() => { closeModal(); updateAuthUI(); }, 1200);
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
    logoutBtn.onclick = () => { clearToken(); localStorage.removeItem('sg_plan'); location.reload(); };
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

async function handleHeroGenerate() {
  const prompt = document.getElementById('heroPrompt').value.trim();
  if (!prompt) { showToast('Descreva sua empresa primeiro.'); return; }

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
    showResult(generatedHTML, canDownload);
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

  const frame = document.getElementById('previewFrame');
  const doc = frame.contentDocument || frame.contentWindow.document;
  doc.open(); doc.write(html); doc.close();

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
if (params.get('cancelado')) {
  showToast('Pagamento cancelado.');
  window.history.replaceState({}, '', window.location.pathname);
}

// ── Init ───────────────────────────────────────
updateAuthUI();
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });
