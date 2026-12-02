/* =============================================
   SITEGEN — Frontend JS
   ============================================= */

const API_BASE = 'https://siteia-production-6a07e278.up.railway.app';

// ── Token helpers ──────────────────────────────
function getToken() { return localStorage.getItem('sg_token'); }
function setToken(t) { localStorage.setItem('sg_token', t); }
function clearToken() { localStorage.removeItem('sg_token'); }

// ── Toast ──────────────────────────────────────
function showToast(msg, duration = 3000) {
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
let currentModal = null;

function openModal(type) {
  document.getElementById('modalOverlay').classList.add('open');
  document.getElementById('modalLogin').style.display    = type === 'login'    ? '' : 'none';
  document.getElementById('modalRegister').style.display = type === 'register' ? '' : 'none';
  document.getElementById('modalMsg').style.display      = 'none';
  currentModal = type;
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

  if (!email || !password) {
    showModalMsg('Preencha todos os campos.');
    return;
  }

  try {
    const res = await fetch(`${API_BASE}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json();

    if (!res.ok) { showModalMsg(data.error || 'Credenciais inválidas.'); return; }

    setToken(data.token);
    closeModal();
    showToast('Login realizado! ✓');
    updateAuthUI();
  } catch {
    showModalMsg('Erro ao conectar com o servidor.');
  }
}

// ── Auth: Register ─────────────────────────────
async function handleRegister() {
  const name     = document.getElementById('regName').value.trim();
  const email    = document.getElementById('regEmail').value.trim();
  const password = document.getElementById('regPassword').value;

  if (!name || !email || !password) {
    showModalMsg('Preencha todos os campos.');
    return;
  }
  if (password.length < 8) {
    showModalMsg('Senha deve ter no mínimo 8 caracteres.');
    return;
  }

  try {
    const res = await fetch(`${API_BASE}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, email, password }),
    });
    const data = await res.json();

    if (!res.ok) { showModalMsg(data.error || 'Erro ao criar conta.'); return; }

    setToken(data.token);
    showModalMsg('Conta criada com sucesso! ✓', 'success');
    setTimeout(() => { closeModal(); updateAuthUI(); }, 1200);
  } catch {
    showModalMsg('Erro ao conectar com o servidor.');
  }
}

// ── Auth UI update ─────────────────────────────
function updateAuthUI() {
  const token = getToken();
  const links = document.querySelector('.nav-links');
  if (!links) return;
  const btns = links.querySelectorAll('button');
  if (token) {
    btns.forEach(b => b.style.display = 'none');
    if (!document.getElementById('logoutBtn')) {
      const btn = document.createElement('button');
      btn.id = 'logoutBtn';
      btn.className = 'btn-outline';
      btn.textContent = 'Sair';
      btn.onclick = () => { clearToken(); location.reload(); };
      links.appendChild(btn);
    }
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

async function handleHeroGenerate() {
  const prompt = document.getElementById('heroPrompt').value.trim();
  if (!prompt) { showToast('Descreva sua empresa primeiro.'); return; }

  const btn   = document.getElementById('heroGenBtn');
  const label = document.getElementById('heroGenLabel');
  const loader= document.getElementById('heroGenLoader');

  btn.disabled = true;
  label.style.display = 'none';
  loader.style.display = 'inline-block';

  try {
    const headers = { 'Content-Type': 'application/json' };
    if (getToken()) headers['Authorization'] = `Bearer ${getToken()}`;

    const res = await fetch(`${API_BASE}/generate`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ prompt }),
    });

    const data = await res.json();

    if (!res.ok) {
      showToast(data.error || 'Erro ao gerar site.');
      return;
    }

    generatedHTML = data.html;
    showResult(generatedHTML);
  } catch {
    showToast('Erro ao conectar com a API. Verifique se o servidor está rodando.');
  } finally {
    btn.disabled = false;
    label.style.display = '';
    loader.style.display = 'none';
  }
}

function showResult(html) {
  const section = document.getElementById('resultSection');
  section.style.display = '';
  section.scrollIntoView({ behavior: 'smooth', block: 'start' });

  // Preview
  const frame = document.getElementById('previewFrame');
  const doc = frame.contentDocument || frame.contentWindow.document;
  doc.open();
  doc.write(html);
  doc.close();

  // Code
  document.getElementById('codeBlock').textContent = html;

  // Reset tabs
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
  const blob = new Blob([generatedHTML], { type: 'text/html' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'meu-site.html';
  a.click();
  showToast('Download iniciado! ✓');
}

// ── Init ───────────────────────────────────────
updateAuthUI();

// Close modal on Escape
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeModal();
});
