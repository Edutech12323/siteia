/**
 * SITEGEN API
 * Node.js + Express | JWT Auth | Rate Limiting | Gemini | PostgreSQL | Stripe
 */

require('dotenv').config();

const express     = require('express');
const cors        = require('cors');
const helmet      = require('helmet');
const rateLimit   = require('express-rate-limit');
const bcrypt      = require('bcryptjs');
const jwt         = require('jsonwebtoken');
const validator   = require('validator');
const { Pool }    = require('pg');
const Stripe      = require('stripe');
const multer      = require('multer');
const crypto      = require('crypto');
const path        = require('path');
const { parse: parseHTML } = require('node-html-parser');

// Sem senha forte do login, a API não liga (evita login falso)
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.error('JWT_SECRET ausente ou curto (mínimo 32 caracteres). Corrija nas Variables do Railway.');
  process.exit(1);
}

const app    = express();
const PORT   = process.env.PORT || 3001;
// Railway fica na frente da API: usa o IP real do visitante nos limites
app.set('trust proxy', 1);
const stripe = Stripe(process.env.STRIPE_SECRET_KEY);

// ── Upload de logo (memória — max 2MB) ────────────────────────────────────
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    // Só estes tipos (SVG pode levar código escondido)
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.mimetype))
      return cb(new Error('Use uma imagem PNG, JPG, WEBP ou GIF.'));
    cb(null, true);
  },
});

// ── PostgreSQL ────────────────────────────────────────────────────────────
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false,
});

async function initDB() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id              TEXT PRIMARY KEY,
      name            TEXT NOT NULL,
      email           TEXT UNIQUE NOT NULL,
      hash            TEXT NOT NULL,
      plan            TEXT NOT NULL DEFAULT 'free',
      generations     INT  NOT NULL DEFAULT 0,
      stripe_customer TEXT,
      created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  // Tabela antiga não tinha essas colunas
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS stripe_customer TEXT`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS generations INT NOT NULL DEFAULT 0`);
  // Equipe: membro aponta para o admin
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS team_owner TEXT REFERENCES users(id) ON DELETE SET NULL`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS team_invites (
      token_hash TEXT PRIMARY KEY,
      owner_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      email      TEXT NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL
    )
  `);
  // Pedidos de troca de senha (guarda só o hash do token)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS password_resets (
      token_hash TEXT PRIMARY KEY,
      user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TIMESTAMPTZ NOT NULL,
      used       BOOLEAN NOT NULL DEFAULT FALSE
    )
  `);
  // Sites salvos de cada usuário
  await pool.query(`
    CREATE TABLE IF NOT EXISTS sites (
      id         SERIAL PRIMARY KEY,
      user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title      TEXT NOT NULL,
      html       TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  // Código de 6 números para trocar a senha logado (guarda só o hash)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS password_codes (
      user_id    TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      code_hash  TEXT NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL,
      tries      INT NOT NULL DEFAULT 0
    )
  `);
  // Versão do login: sobe quando a senha muda (derruba logins antigos)
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INT NOT NULL DEFAULT 0`);
  // Foto de perfil (imagem pequena em base64, ~10 KB)
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar TEXT`);
  // Publicação: link público /s/<slug>
  await pool.query(`ALTER TABLE sites ADD COLUMN IF NOT EXISTS slug TEXT UNIQUE`);
  await pool.query(`ALTER TABLE sites ADD COLUMN IF NOT EXISTS published BOOLEAN NOT NULL DEFAULT FALSE`);
  // Visitas por dia de cada site publicado
  await pool.query(`
    CREATE TABLE IF NOT EXISTS site_visits (
      site_id INT  NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
      day     DATE NOT NULL,
      count   INT  NOT NULL DEFAULT 0,
      PRIMARY KEY (site_id, day)
    )
  `);
  // Efeitos e 3D no site publicado (plano Empresa). Ligado por padrão; o dono pode desligar.
  await pool.query(`ALTER TABLE sites ADD COLUMN IF NOT EXISTS effects BOOLEAN NOT NULL DEFAULT TRUE`);
  // Menu abre cada parte do site numa página separada (nova aba)
  await pool.query(`ALTER TABLE sites ADD COLUMN IF NOT EXISTS multipage BOOLEAN NOT NULL DEFAULT FALSE`);
  console.log('✦ Banco de dados pronto');
}

// ── Limites por plano ─────────────────────────────────────────────────────
const PLAN_LIMITS = { free: 1, pro: Infinity, empresa: Infinity };
const PLAN_FEATURES = {
  // effects = efeitos e modelo 3D nos sites publicados. Para dar ao Pro também: troque false por true.
  free:    { logo: false, download: false, maxSites: 0,        branding: true,  multipage: false, effects: false },
  pro:     { logo: true,  download: true,  maxSites: 5,        branding: true,  multipage: false, effects: false },
  empresa: { logo: true,  download: true,  maxSites: Infinity, branding: false, multipage: true,  effects: true  },
};

// Selo "Feito com SiteGen" (some no plano Empresa)
const BRAND_TAG = '<a data-sitegen-brand href="https://edutech12323.github.io/siteia" target="_blank" style="position:fixed;bottom:10px;left:10px;z-index:9999;background:#000;color:#fff;font:600 11px system-ui,sans-serif;padding:5px 10px;border-radius:20px;text-decoration:none;opacity:.85">Feito com SiteGen</a>';
function addBranding(html) {
  if (html.includes('data-sitegen-brand')) return html;
  const i = html.lastIndexOf('</body>');
  return i === -1 ? html + BRAND_TAG : html.slice(0, i) + BRAND_TAG + html.slice(i);
}
function removeBranding(html) {
  return html.replace(/<a data-sitegen-brand[^>]*>.*?<\/a>/g, '');
}

// Tira imagens base64 do HTML antes de mandar ao Gemini (economiza tokens)
function stripImages(html) {
  const images = [];
  const clean = html.replace(/data:image\/[a-z+.-]+;base64,[A-Za-z0-9+/=]+/g, (m) => {
    images.push(m);
    return `__IMG${images.length - 1}__`;
  });
  return { clean, images };
}
function restoreImages(html, images) {
  return html.replace(/__IMG(\d+)__/g, (m, n) => images[Number(n)] ?? m);
}

// Chamada ao Gemini — devolve { html } ou { status, error }
// Os nomes dos modelos do Gemini mudam com frequência. Tenta um por um até um responder.
// Para escolher um modelo sem mexer no código: variável GEMINI_MODEL no Railway.
const GEMINI_MODELS = [...new Set([
  process.env.GEMINI_MODEL,
  'gemini-3.6-flash',
  'gemini-3.8-flash',
  'gemini-3.7-flash',
  'gemini-3.5-flash',
  'gemini-flash-latest',
].filter(m => typeof m === 'string' && /^[a-z0-9.\-]+$/i.test(m)))];
let geminiWorking = null;   // último modelo que funcionou (tenta ele primeiro)

const GEMINI_TOTAL_MS   = 4 * 60 * 1000;   // tempo máximo somando todas as tentativas
const GEMINI_CALL_MS    = 150 * 1000;      // tempo máximo de uma tentativa
const noThinkingConfig  = new Set();       // modelos que não aceitam "pensar pouco"

async function callGemini(systemPrompt, userText) {
  const order = geminiWorking ? [geminiWorking, ...GEMINI_MODELS.filter(m => m !== geminiWorking)] : GEMINI_MODELS;
  const startedAt = Date.now();
  let lastStatus = 500;
  let data = null;

  // Cada modelo pode ser tentado 2 vezes: o "cheio" (503) às vezes passa em segundos
  const attempts = order.flatMap(m => [m, m]);
  let lastModel = null;
  for (const model of attempts) {
    if (model === lastModel && lastStatus !== 503 && lastStatus !== 'thinking') continue;
    if (model === lastModel && lastStatus === 503) await new Promise(r => setTimeout(r, 2500));
    lastModel = model;

    const left = GEMINI_TOTAL_MS - (Date.now() - startedAt);
    if (left < 20000) { lastStatus = 504; break; }   // sem tempo para outra tentativa

    // Pensar pouco = responde bem mais rápido (o site não precisa de raciocínio longo)
    const generationConfig = { maxOutputTokens: 24576 };
    if (!noThinkingConfig.has(model)) generationConfig.thinkingConfig = { thinkingLevel: 'low' };

    let geminiRes;
    try {
      geminiRes = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY || '' },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: systemPrompt }] },
          contents: [{ parts: [{ text: userText }] }],
          generationConfig,
        }),
        signal: AbortSignal.timeout(Math.min(GEMINI_CALL_MS, left)),
      });
    } catch (err) {
      console.error(`Gemini ${model} sem resposta:`, err.message);
      lastStatus = 504;
      continue;
    }
    // Modelo não aceita thinkingLevel: tenta de novo sem ele
    if (geminiRes.status === 400 && generationConfig.thinkingConfig) {
      const body = await geminiRes.clone().text().catch(() => '');
      if (/thinking/i.test(body)) {
        noThinkingConfig.add(model);
        lastStatus = 'thinking';
        continue;
      }
    }
    if (geminiRes.ok) {
      data = await geminiRes.json();
      const text = (data?.candidates?.[0]?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join('').trim();
      if (text) { geminiWorking = model; data.__text = text; break; }
      console.error(`Gemini ${model} veio vazio:`, data?.candidates?.[0]?.finishReason || JSON.stringify(data).slice(0, 300));
      lastStatus = 502;
      data = null;
      continue;
    }
    const errData = await geminiRes.json().catch(() => ({}));
    console.error(`Gemini ${model} erro:`, geminiRes.status, JSON.stringify(errData).slice(0, 400));
    lastStatus = geminiRes.status;
    // Chave errada: não adianta trocar de modelo
    if (geminiRes.status === 400 && /API key/i.test(JSON.stringify(errData))) {
      return { status: 500, error: 'A chave do Gemini está errada. Confira a GEMINI_API_KEY no Railway.' };
    }
    if (geminiRes.status === 403) return { status: 500, error: 'A chave do Gemini não tem permissão. Confira a GEMINI_API_KEY.' };
  }

  if (!data) {
    if (lastStatus === 429) return { status: 429, error: 'Limite do Gemini atingido. Tente em instantes.' };
    if (lastStatus === 504) return { status: 504, error: 'O Gemini está lento agora. Tente de novo em alguns minutos.' };
    if (lastStatus === 503) return { status: 503, error: 'O Gemini está cheio agora. Tente de novo em alguns minutos.' };
    return { status: 500, error: 'Erro ao chamar o Gemini. Tente novamente.' };
  }
  let html = data.__text;
  html = html.replace(/^```html\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/, '');
  const start = html.indexOf('<!DOCTYPE');
  const end   = html.lastIndexOf('</html>');
  if (start !== -1 && end !== -1) html = html.slice(start, end + 7);
  return { html };
}

async function getUser(id) {
  const r = await pool.query('SELECT * FROM users WHERE id = $1', [id]);
  return r.rows[0] || null;
}

// ── Equipe ────────────────────────────────────────────────────────────────
const TEAM_MAX_MEMBERS = 4; // fora o admin

// Descobre o plano "de verdade" e de quem são os sites.
// Membro de equipe usa o plano do admin (só vale se o admin for Empresa).
async function getContext(userId) {
  const user = await getUser(userId);
  if (!user) return null;
  if (user.team_owner) {
    const owner = await getUser(user.team_owner);
    if (owner && owner.plan === 'empresa') {
      return { user, owner, ownerId: owner.id, plan: 'empresa', role: 'member' };
    }
    // Admin saiu do Empresa: membro volta a ser Free, sem acesso aos sites
    return { user, owner, ownerId: user.id, plan: 'free', role: 'member' };
  }
  return { user, owner: user, ownerId: user.id, plan: user.plan, role: user.plan === 'empresa' ? 'owner' : null };
}

// ── Segurança: Headers ────────────────────────────────────────────────────
app.use(helmet({ contentSecurityPolicy: false }));

// ── CORS ──────────────────────────────────────────────────────────────────
app.use(cors({
  // Só o site do SiteGen pode chamar a API. Testes locais só fora da produção.
  origin: process.env.NODE_ENV === 'production'
    ? ['https://edutech12323.github.io']
    : ['https://edutech12323.github.io', 'http://localhost:5500', 'http://127.0.0.1:5500'],
  methods: ['GET', 'POST', 'PUT', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

// ── Arquivos de efeitos e 3D ──────────────────────────────────────────────
// Só estes 3 arquivos (pasta api/public) são entregues. Os sites Empresa carregam eles.
// "cross-origin": o site publicado roda isolado (sandbox) e precisa poder ler estes arquivos.
const EFFECT_FILES = ['/efeitos.js', '/pet3d.js', '/modelos3d.js'];
app.get(EFFECT_FILES, (req, res) => {
  res.set({
    'Cross-Origin-Resource-Policy': 'cross-origin',
    'Cache-Control': 'public, max-age=3600',
    'Content-Type': 'application/javascript; charset=utf-8',
  });
  res.sendFile(req.path.slice(1), { root: path.join(__dirname, 'public'), dotfiles: 'deny' }, (err) => {
    if (err && !res.headersSent) res.status(404).type('text/plain').send('nao encontrado');
  });
});

// ── Preços do Stripe (mensal e anual) ─────────────────────────────────────
const PRICE_IDS = {
  pro:     { mensal: process.env.STRIPE_PRICE_PRO,     anual: process.env.STRIPE_PRICE_PRO_ANUAL },
  empresa: { mensal: process.env.STRIPE_PRICE_EMPRESA, anual: process.env.STRIPE_PRICE_EMPRESA_ANUAL },
};
function planFromPrice(priceId) {
  if (!priceId) return null;
  for (const [plan, ids] of Object.entries(PRICE_IDS)) {
    if (priceId === ids.mensal || priceId === ids.anual) return plan;
  }
  return null;
}

// ── Stripe webhook (precisa do body raw) ──────────────────────────────────
app.post('/webhook/stripe', express.raw({ type: 'application/json' }), async (req, res) => {
  const sig = req.headers['stripe-signature'];
  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, sig, process.env.STRIPE_WEBHOOK_SECRET || '');
  } catch {
    return res.status(400).send('Webhook error');
  }

  if (event.type === 'checkout.session.completed') {
    const session  = event.data.object;
    const userId   = session.metadata?.userId;
    const plan     = session.metadata?.plan;
    if (userId && plan) {
      await pool.query('UPDATE users SET plan = $1 WHERE id = $2', [plan, userId])
        .catch(err => console.error('Webhook DB error:', err.message));
    }
  }

  // Troca de plano feita no portal (Pro <-> Empresa)
  if (event.type === 'customer.subscription.updated') {
    const sub     = event.data.object;
    const priceId = sub.items?.data?.[0]?.price?.id;
    const plan    = planFromPrice(priceId);
    if (plan && ['active', 'trialing'].includes(sub.status)) {
      await pool.query('UPDATE users SET plan = $1 WHERE stripe_customer = $2', [plan, sub.customer])
        .catch(err => console.error('Webhook update error:', err.message));
    }
  }

  if (event.type === 'customer.subscription.deleted') {
    const sub      = event.data.object;
    const customer = sub.customer;
    await pool.query('UPDATE users SET plan = $1 WHERE stripe_customer = $2', ['free', customer])
      .catch(err => console.error('Webhook unsub error:', err.message));
  }

  res.json({ received: true });
});

// ── Body parsing (depois do webhook) ─────────────────────────────────────
// Rotas /sites recebem o HTML inteiro (com logo), então têm limite maior
const jsonSmall = express.json({ limit: '10kb' });
const jsonLarge = express.json({ limit: '8mb' }); // sites com fotos
const jsonAvatar = express.json({ limit: '100kb' }); // foto de perfil
app.use((req, res, next) => {
  if (req.path === '/me/avatar') return jsonAvatar(req, res, next);
  return (req.path.startsWith('/sites') || req.path.startsWith('/admin') ? jsonLarge : jsonSmall)(req, res, next);
});

// ── Rate Limiting ─────────────────────────────────────────────────────────
const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 100,
  message: { error: 'Muitas requisições. Tente novamente em 15 minutos.' },
  standardHeaders: true, legacyHeaders: false,
  validate: { xForwardedForHeader: false },
});
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 10,
  message: { error: 'Muitas tentativas. Tente novamente em 15 minutos.' },
  standardHeaders: true, legacyHeaders: false,
  validate: { xForwardedForHeader: false },
});
const generateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, max: 20,
  message: { error: 'Limite de requisições atingido. Tente em 1 hora.' },
  standardHeaders: true, legacyHeaders: false,
  validate: { xForwardedForHeader: false },
});

app.use(globalLimiter);

// ── Middleware JWT ────────────────────────────────────────────────────────
// Login vale 7 dias. "tv" = versão do login: muda quando a senha muda,
// e aí todos os logins antigos (em outros aparelhos) param de valer.
function signToken(user) {
  return jwt.sign(
    { id: user.id, email: user.email, tv: user.token_version || 0 },
    process.env.JWT_SECRET,
    { expiresIn: '7d', algorithm: 'HS256' }
  );
}
async function checkToken(header) {
  if (!header || !header.startsWith('Bearer ')) return null;
  const payload = jwt.verify(header.slice(7), process.env.JWT_SECRET, { algorithms: ['HS256'] });
  const row = (await pool.query('SELECT token_version FROM users WHERE id = $1', [payload.id])).rows[0];
  if (!row || (row.token_version || 0) !== (payload.tv || 0)) return null;   // conta apagada ou senha trocada
  return payload;
}
async function authOptional(req, res, next) {
  try { req.user = await checkToken(req.headers['authorization']); }
  catch { req.user = null; }
  next();
}
async function authRequired(req, res, next) {
  try {
    req.user = await checkToken(req.headers['authorization']);
    if (!req.user) return res.status(401).json({ error: 'Sessão expirada. Entre de novo.' });
    next();
  } catch { return res.status(401).json({ error: 'Sessão expirada. Entre de novo.' }); }
}

// ── Sanitização de prompt ─────────────────────────────────────────────────
function sanitizePrompt(text) {
  const blocked = [/ignore (all |previous |above |prior )?instructions?/gi, /system\s*prompt/gi, /you are now/gi, /act as/gi, /jailbreak/gi];
  for (const p of blocked) if (p.test(text)) return null;
  return text.trim().slice(0, 2000);
}

// ═══════════════════════════════════════════════════════════════════════════
// ROTAS
// ═══════════════════════════════════════════════════════════════════════════

app.get('/health', (req, res) => res.json({ status: 'ok', version: '2.0.0' }));

// ── POST /auth/register ───────────────────────────────────────────────────
app.post('/auth/register', authLimiter, async (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password) return res.status(400).json({ error: 'Nome, e-mail e senha são obrigatórios.' });
  if (!validator.isEmail(email))    return res.status(400).json({ error: 'E-mail inválido.' });
  if (password.length < 8)          return res.status(400).json({ error: 'Senha deve ter no mínimo 8 caracteres.' });
  if (name.length > 80)             return res.status(400).json({ error: 'Nome muito longo.' });

  const normalizedEmail = validator.normalizeEmail(email);
  try {
    const existing = await pool.query('SELECT id FROM users WHERE email = $1', [normalizedEmail]);
    if (existing.rows.length > 0) return res.status(409).json({ error: 'E-mail já cadastrado.' });

    const hash     = await bcrypt.hash(password, 12);
    const id       = `u_${Date.now()}`;
    const safeName = validator.escape(name);

    await pool.query(
      'INSERT INTO users (id, name, email, hash, plan, generations) VALUES ($1,$2,$3,$4,$5,$6)',
      [id, safeName, normalizedEmail, hash, 'free', 0]
    );

    const token = signToken({ id, email: normalizedEmail, token_version: 0 });
    res.status(201).json({ token, user: { name: safeName, email: normalizedEmail, plan: 'free' } });
  } catch (err) {
    console.error('Register error:', err.message);
    res.status(500).json({ error: 'Erro ao criar conta.' });
  }
});

// ── POST /auth/login ──────────────────────────────────────────────────────
app.post('/auth/login', authLimiter, async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password)       return res.status(400).json({ error: 'E-mail e senha são obrigatórios.' });
  if (!validator.isEmail(email)) return res.status(400).json({ error: 'E-mail inválido.' });

  const normalizedEmail = validator.normalizeEmail(email);
  try {
    const result = await pool.query('SELECT * FROM users WHERE email = $1', [normalizedEmail]);
    const user   = result.rows[0];
    const match  = await bcrypt.compare(password, user ? user.hash : '$2b$12$invalidhashforcomparison000000000');
    if (!user || !match) return res.status(401).json({ error: 'Credenciais inválidas.' });

    const ctx   = await getContext(user.id);
    const token = signToken(user);
    res.json({ token, user: { name: user.name, email: user.email, plan: ctx.plan, role: ctx.role } });
  } catch (err) {
    console.error('Login error:', err.message);
    res.status(500).json({ error: 'Erro ao fazer login.' });
  }
});

// ── E-mail (Brevo) ────────────────────────────────────────────────────────
async function sendEmail(to, subject, html) {
  if (!process.env.BREVO_API_KEY || !process.env.MAIL_FROM) {
    console.error('E-mail não configurado: faltam BREVO_API_KEY ou MAIL_FROM');
    return false;
  }
  const r = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': process.env.BREVO_API_KEY, 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: JSON.stringify({
      sender: { name: 'SiteGen', email: process.env.MAIL_FROM },
      to: [{ email: to }],
      subject,
      htmlContent: html,
    }),
  });
  if (!r.ok) console.error('Brevo error:', r.status, (await r.text()).slice(0, 300));
  return r.ok;
}
const hashToken = (t) => crypto.createHash('sha256').update(t).digest('hex');

// ── POST /auth/forgot — manda o link de troca de senha ────────────────────
app.post('/auth/forgot', authLimiter, async (req, res) => {
  const { email } = req.body || {};
  // Mesma resposta sempre: não revela se o e-mail tem conta
  const ok = { message: 'Se esse e-mail tiver conta, enviamos um link para trocar a senha.' };
  if (!email || typeof email !== 'string' || !validator.isEmail(email)) return res.json(ok);

  try {
    const user = (await pool.query('SELECT id, name, email FROM users WHERE email = $1',
      [validator.normalizeEmail(email)])).rows[0];
    if (!user) return res.json(ok);

    const token = crypto.randomBytes(32).toString('hex');
    await pool.query('DELETE FROM password_resets WHERE user_id = $1', [user.id]);
    await pool.query(
      `INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES ($1, $2, NOW() + INTERVAL '30 minutes')`,
      [hashToken(token), user.id]
    );

    const link = `https://edutech12323.github.io/siteia?reset=${token}`;
    await sendEmail(user.email, 'Trocar sua senha do SiteGen', `
      <div style="font-family:system-ui,sans-serif;max-width:480px;margin:auto;padding:24px">
        <h2 style="margin:0 0 12px">Trocar senha</h2>
        <p>Olá, ${user.name}. Clique no botão para criar uma senha nova:</p>
        <p style="margin:24px 0"><a href="${link}" style="background:#000;color:#fff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:700">Criar senha nova</a></p>
        <p style="color:#666;font-size:13px">O link vale por 30 minutos. Se não foi você, ignore este e-mail.</p>
      </div>`);
    res.json(ok);
  } catch (err) {
    console.error('Forgot error:', err.message);
    res.json(ok);
  }
});

// ── POST /auth/reset — grava a senha nova ─────────────────────────────────
app.post('/auth/reset', authLimiter, async (req, res) => {
  const { token, password } = req.body || {};
  if (!token || typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token))
    return res.status(400).json({ error: 'Link inválido.' });
  if (!password || typeof password !== 'string' || password.length < 8)
    return res.status(400).json({ error: 'Senha deve ter no mínimo 8 caracteres.' });

  try {
    const row = (await pool.query(
      'SELECT user_id FROM password_resets WHERE token_hash = $1 AND used = FALSE AND expires_at > NOW()',
      [hashToken(token)]
    )).rows[0];
    if (!row) return res.status(400).json({ error: 'Link expirado ou já usado. Peça outro.' });

    const hash = await bcrypt.hash(password, 12);
    // Senha nova: todos os logins antigos param de valer
    await pool.query('UPDATE users SET hash = $1, token_version = token_version + 1 WHERE id = $2', [hash, row.user_id]);
    await pool.query('DELETE FROM password_resets WHERE user_id = $1', [row.user_id]);
    res.json({ message: 'Senha trocada! Agora é só entrar.' });
  } catch (err) {
    console.error('Reset error:', err.message);
    res.status(500).json({ error: 'Erro ao trocar a senha.' });
  }
});

// ── POST /checkout ────────────────────────────────────────────────────────
app.post('/checkout', authRequired, async (req, res) => {
  const { plan } = req.body;
  const billing = req.body?.billing === 'anual' ? 'anual' : 'mensal';
  if (!['pro', 'empresa'].includes(plan))
    return res.status(400).json({ error: 'Plano inválido.' });

  const priceId = PRICE_IDS[plan][billing];
  if (!priceId)
    return res.status(503).json({ error: 'O plano anual ainda não está disponível. Tente o mensal.' });

  try {
    const result = await pool.query('SELECT * FROM users WHERE id = $1', [req.user.id]);
    const user   = result.rows[0];
    if (!user) return res.status(404).json({ error: 'Usuário não encontrado.' });
    if (user.team_owner)
      return res.status(400).json({ error: 'Você faz parte de uma equipe. Saia da equipe antes de assinar.' });

    // Cria ou reutiliza customer no Stripe
    let customerId = user.stripe_customer;
    // Cliente salvo pode ser do modo teste (não existe no modo real): cria outro
    if (customerId) {
      try {
        const existing = await stripe.customers.retrieve(customerId);
        if (existing.deleted) customerId = null;
      } catch { customerId = null; }
    }
    if (!customerId) {
      const customer = await stripe.customers.create({ email: user.email, name: user.name });
      customerId = customer.id;
      await pool.query('UPDATE users SET stripe_customer = $1 WHERE id = $2', [customerId, user.id]);
    }

    const session = await stripe.checkout.sessions.create({
      customer: customerId,
      payment_method_types: ['card'],
      line_items: [{ price: priceId, quantity: 1 }],
      mode: 'subscription',
      allow_promotion_codes: true,   // campo "cupom" na tela do Stripe (ex: NATAL20)
      success_url: `https://edutech12323.github.io/siteia?sucesso=1&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url:  `https://edutech12323.github.io/siteia?cancelado=1`,
      metadata: { userId: user.id, plan, billing },
    });

    res.json({ url: session.url });
  } catch (err) {
    console.error('Checkout error:', err.message);
    res.status(500).json({ error: 'Erro ao criar checkout.' });
  }
});

// ── POST /billing-portal — cliente gerencia/cancela a assinatura ─────────
app.post('/billing-portal', authRequired, async (req, res) => {
  try {
    const user = await getUser(req.user.id);
    if (!user) return res.status(404).json({ error: 'Usuário não encontrado.' });
    if (!user.stripe_customer)
      return res.status(400).json({ error: 'Você ainda não tem uma assinatura.' });
    const portal = await stripe.billingPortal.sessions.create({
      customer:   user.stripe_customer,
      return_url: 'https://edutech12323.github.io/siteia?portal=1',
    });
    res.json({ url: portal.url });
  } catch (err) {
    console.error('Portal error:', err.message);
    res.status(500).json({ error: 'Erro ao abrir o portal de assinatura.' });
  }
});

// ── POST /checkout/confirm — confere o pagamento direto no Stripe ────────
app.post('/checkout/confirm', authRequired, async (req, res) => {
  const { sessionId } = req.body;
  if (!sessionId || typeof sessionId !== 'string' || !sessionId.startsWith('cs_'))
    return res.status(400).json({ error: 'Sessão inválida.' });
  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    const plan    = session.metadata?.plan;
    if (session.metadata?.userId !== req.user.id)
      return res.status(403).json({ error: 'Sessão de outro usuário.' });
    if (session.status !== 'complete' || !['pro', 'empresa'].includes(plan))
      return res.status(402).json({ error: 'Pagamento não concluído.' });
    await pool.query('UPDATE users SET plan = $1 WHERE id = $2', [plan, req.user.id]);
    res.json({ plan });
  } catch (err) {
    console.error('Confirm error:', err.message);
    res.status(500).json({ error: 'Erro ao confirmar pagamento.' });
  }
});

// ── Visual animado (plano Empresa) ────────────────────────────────────────
// O site publicado não roda JavaScript, então tudo é feito só com CSS.
// DESLIGADO a pedido: os sites voltam a ser gerados como antes.
// Para ligar de novo, troque false por true.
const ANIMATIONS_ON = false;

const ANIMATION_RULES = `

VISUAL PREMIUM ANIMADO (obrigatório):
- Estilo de agência moderna: tipografia grande e marcante, muito espaço, cores fortes ou gradientes coerentes com o negócio.
- Pode usar Google Fonts com <link> (ex: uma fonte display forte para títulos + uma fonte limpa para textos).
- Hero impactante: título gigante entrando com animação (fade + subir, letras ou palavras em sequência com animation-delay).
- Uma palavra-chave do negócio ENORME e semitransparente atrás do conteúdo do hero (texto de fundo, opacity baixa).
- 3 a 6 elementos decorativos flutuando devagar (formas, círculos com blur, ícones ou emojis do tema) com @keyframes de float/rotate em loop, posicionados com position:absolute e pointer-events:none.
- Cards e botões com hover: levantar (translateY), sombra maior, leve zoom na imagem, transição de 0.3s.
- Painéis com efeito vidro (backdrop-filter: blur, fundo translúcido, borda clara).
- Seções aparecendo ao rolar a página: use animation-timeline: view() dentro de @supports (animation-timeline: view()) { ... }, com fade + subir. Fora do @supports o conteúdo deve ficar SEMPRE visível (nunca opacity:0 sem o @supports).
- Botões com brilho ou gradiente animado sutil.
- Obrigatório: @media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; transition: none !important; } }
- NÃO use JavaScript nenhum: só CSS. Nada pode depender de script para aparecer.
- As animações devem ser suaves e elegantes, nunca piscando ou rápidas demais. O texto precisa continuar fácil de ler no celular.

ANIMAÇÕES COMBINANDO COM O NEGÓCIO (obrigatório):
Primeiro descubra o tipo de negócio. Depois escolha decorações, cores e o "jeito" das animações que combinam com ele.
Faça as decorações com SVG inline ou emojis (nunca imagens de fora). Use estes exemplos como guia:
- Pet shop / veterinário: patinhas 🐾 andando em fila pela tela, ossinhos e bolinhas quicando, coração pulsando. Jeito: divertido e alegre. Cores quentes e amigáveis.
- Dentista / clínica odontológica: dente com brilho ✨ piscando suave, bolhas subindo, linha de "limpeza" passando. Jeito: calmo e limpo. Branco, azul claro e verde-água.
- Clínica / saúde / psicologia: ondas lentas, batimento suave, folhas. Jeito: calmo e acolhedor.
- Padaria / café / confeitaria: vapor subindo da xícara, grãos de café ou trigo balançando, migalhas caindo devagar. Jeito: aconchegante. Tons de marrom, creme e dourado.
- Restaurante / pizzaria / lanchonete: ingredientes flutuando, fumacinha, prato girando devagar. Jeito: apetitoso. Vermelho, laranja e amarelo.
- Sorveteria / açaí / doces: gotas pingando, bolinhas coloridas quicando. Jeito: divertido. Cores pastel.
- Salão de beleza / estética / barbearia: brilhos ✨, pétalas caindo, tesoura abrindo e fechando. Jeito: elegante.
- Loja de roupas / acessórios: etiquetas balançando, cabides, fade elegante tipo vitrine. Jeito: sofisticado.
- Academia / esporte: barras pulsando, contadores, entradas rápidas com energia. Jeito: forte e rápido. Cores vibrantes.
- Oficina / mecânica / auto: engrenagens girando, faixa de velocidade, pneu rodando. Jeito: firme.
- Segurança / portaria / condomínio: escudo com brilho, linha de "scanner" passando, ponto de radar pulsando. Jeito: sério e confiável. Azul-marinho e dourado.
- Advocacia / contabilidade / consultoria: linhas finas douradas desenhando, números subindo devagar. Jeito: sóbrio e elegante, pouco movimento.
- Imobiliária / construção: casinhas e chaves flutuando, linhas de planta baixa se desenhando. Jeito: confiável.
- Floricultura / jardinagem: pétalas e folhas caindo devagar, flores balançando. Jeito: delicado.
- Escola / curso / infantil: lápis, estrelas e balões flutuando. Jeito: divertido e colorido.
- Tecnologia / app / agência: partículas, grade em movimento, brilho neon. Jeito: moderno.
Se o negócio não estiver na lista, crie decorações com objetos típicos dele, seguindo a mesma ideia.
Ajuste o movimento ao negócio: saúde, advocacia e segurança = pouco e lento; pet, doces, infantil e academia = mais vivo.`;

// ── POST /generate ────────────────────────────────────────────────────────
// Precisa de conta: sem login não tem como contar o limite do plano Free
app.post('/generate', generateLimiter, authRequired, upload.single('logo'), async (req, res) => {
  const prompt = req.body?.prompt;
  if (!prompt || typeof prompt !== 'string')
    return res.status(400).json({ error: 'Prompt é obrigatório.' });

  const cleanPrompt = sanitizePrompt(prompt);
  if (!cleanPrompt) return res.status(400).json({ error: 'Prompt contém conteúdo não permitido.' });

  let userPlan = 'free';
  let ownerId  = null;   // de quem são os sites (o admin, se for equipe)

  if (req.user) {
    try {
      const ctx = await getContext(req.user.id);
      if (ctx) {
        userPlan = ctx.plan || 'free';
        ownerId  = ctx.ownerId;
        const limit = PLAN_LIMITS[userPlan] ?? 1;
        if (ctx.user.generations >= limit)
          return res.status(429).json({ error: 'Limite de gerações atingido. Faça upgrade do plano.' });
      }
    } catch (err) { console.error('DB check error:', err.message); }
  }

  // Logo em base64 (só planos Pro/Empresa)
  let logoBase64 = '';
  if (req.file && PLAN_FEATURES[userPlan]?.logo) {
    logoBase64 = `data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}`;
  }

  // A imagem NÃO vai para o Gemini (gastaria milhares de tokens).
  // O Gemini usa um marcador e a API troca pela imagem depois.
  const logoInstrucao = logoBase64
    ? `\n- O usuário forneceu uma logo. Inclua ela no topo do site usando esta tag exatamente: <img src="__LOGO__" alt="Logo" style="max-height:60px;object-fit:contain;">`
    : '';

  // Visual animado premium: só no plano Empresa
  const animRules = ANIMATIONS_ON && userPlan === 'empresa' ? ANIMATION_RULES : '';

  const systemPrompt = `Você é um desenvolvedor web expert. Gere um site HTML completo, profissional e bonito.${animRules}

REGRAS:
- Retorne APENAS o código HTML completo (do <!DOCTYPE html> ao </html>)
- Use CSS inline no <style> — sem arquivos externos
- Design moderno, responsivo e profissional
- Paleta de cores coerente com o negócio
- Inclua seções: hero, serviços/sobre, contato
- Meta tags SEO básicas
- Links para fora do site (WhatsApp, redes sociais, mapas) com target="_blank" rel="noopener"
- Use um único <h1>, no destaque (hero) da página. O SiteGen coloca o modelo 3D e os efeitos ali sozinho.
- NÃO escreva <script> nenhum (nem Three.js): os efeitos e o 3D são adicionados pelo SiteGen
- NÃO inclua JavaScript externo
- Comece com <!DOCTYPE html> e termine com </html>${logoInstrucao}`;

  try {
    const result = await callGemini(systemPrompt, `Crie um site para: ${cleanPrompt}`);
    if (result.error) return res.status(result.status).json({ error: result.error });

    let html = result.html;
    if (logoBase64) html = html.split('__LOGO__').join(logoBase64);
    if (PLAN_FEATURES[userPlan]?.branding) html = addBranding(html);

    if (req.user) {
      await pool.query('UPDATE users SET generations = generations + 1 WHERE id = $1', [req.user.id])
        .catch(err => console.error('Counter error:', err.message));
    }

    // Salva o site automaticamente (Pro: até 5, Empresa: ilimitado)
    let siteId = null;
    let saveLimit = false;
    const maxSites = PLAN_FEATURES[userPlan]?.maxSites ?? 0;
    if (req.user && ownerId && maxSites > 0) {
      try {
        const count = await pool.query('SELECT COUNT(*)::int AS n FROM sites WHERE user_id = $1', [ownerId]);
        if (count.rows[0].n < maxSites) {
          const title = cleanPrompt.slice(0, 60);
          const ins = await pool.query(
            'INSERT INTO sites (user_id, title, html) VALUES ($1, $2, $3) RETURNING id',
            [ownerId, title, html]
          );
          siteId = ins.rows[0].id;
        } else {
          saveLimit = true;
        }
      } catch (err) { console.error('Save site error:', err.message); }
    }

    res.json({
      html,
      canDownload: PLAN_FEATURES[userPlan]?.download ?? false,
      plan: userPlan,
      siteId,
      saveLimit,
    });
  } catch (err) {
    console.error('Generate error:', err.message);
    res.status(500).json({ error: 'Erro ao gerar site. Tente novamente.' });
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// MEUS SITES (só Pro e Empresa)
// ═══════════════════════════════════════════════════════════════════════════

// Confere se tem plano pago. Devolve { id, plan }:
// id = dono dos sites (o admin, quando é membro de equipe)
async function requirePaid(req, res) {
  const ctx = await getContext(req.user.id);
  if (!ctx) { res.status(404).json({ error: 'Usuário não encontrado.' }); return null; }
  if (!(PLAN_FEATURES[ctx.plan]?.maxSites > 0)) {
    res.status(403).json({ error: 'Faça upgrade para salvar e editar sites.' });
    return null;
  }
  return { id: ctx.ownerId, plan: ctx.plan };
}
function parseSiteId(raw) {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

// ── GET /sites — lista ────────────────────────────────────────────────────
app.get('/sites', authRequired, async (req, res) => {
  try {
    const user = await requirePaid(req, res); if (!user) return;
    const isEmpresa = user.plan === 'empresa';
    const r = await pool.query(
      `SELECT s.id, s.title, s.slug, s.published, s.created_at, s.updated_at,
              COALESCE(SUM(v.count), 0)::int AS visits_total,
              COALESCE(SUM(v.count) FILTER (WHERE v.day >= CURRENT_DATE - 6), 0)::int AS visits_7d,
              COALESCE(SUM(v.count) FILTER (WHERE v.day = CURRENT_DATE), 0)::int AS visits_today
         FROM sites s
         LEFT JOIN site_visits v ON v.site_id = s.id
        WHERE s.user_id = $1
        GROUP BY s.id
        ORDER BY s.updated_at DESC`,
      [user.id]
    );
    // Visitas só aparecem no plano Empresa
    const sites = r.rows.map(s => isEmpresa ? s : { ...s, visits_total: null, visits_7d: null, visits_today: null });
    const max = PLAN_FEATURES[user.plan].maxSites;
    res.json({ sites, max: Number.isFinite(max) ? max : null, plan: user.plan });
  } catch (err) {
    console.error('List sites error:', err.message);
    res.status(500).json({ error: 'Erro ao listar sites.' });
  }
});

// ── GET /sites/:id — abre um site ─────────────────────────────────────────
app.get('/sites/:id', authRequired, async (req, res) => {
  const id = parseSiteId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Site inválido.' });
  try {
    const user = await requirePaid(req, res); if (!user) return;
    const r = await pool.query('SELECT id, title, html, slug, published, multipage, effects FROM sites WHERE id = $1 AND user_id = $2', [id, user.id]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Site não encontrado.' });
    res.json(r.rows[0]);
  } catch (err) {
    console.error('Get site error:', err.message);
    res.status(500).json({ error: 'Erro ao abrir site.' });
  }
});

// ── PUT /sites/:id — salva edição (textos / cores) ────────────────────────
app.put('/sites/:id', authRequired, async (req, res) => {
  const id = parseSiteId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Site inválido.' });
  let { html, title } = req.body || {};
  let multipage = typeof req.body?.multipage === 'boolean' ? req.body.multipage : null;
  let effects   = typeof req.body?.effects === 'boolean' ? req.body.effects : null;
  if (typeof html !== 'string' || !html.trim()) return res.status(400).json({ error: 'HTML vazio.' });
  try {
    const user = await requirePaid(req, res); if (!user) return;
    if (multipage && !PLAN_FEATURES[user.plan].multipage) multipage = null;   // só Empresa liga
    if (!PLAN_FEATURES[user.plan].effects) effects = null;                    // só Empresa mexe nos efeitos
    html = PLAN_FEATURES[user.plan].branding ? addBranding(html) : removeBranding(html);
    const safeTitle = typeof title === 'string' && title.trim() ? title.trim().slice(0, 80) : null;
    const r = await pool.query(
      `UPDATE sites SET html = $1, title = COALESCE($2, title), multipage = COALESCE($5, multipage),
              effects = COALESCE($6, effects), updated_at = NOW()
       WHERE id = $3 AND user_id = $4 RETURNING id`,
      [html, safeTitle, id, user.id, multipage, effects]
    );
    if (!r.rows[0]) return res.status(404).json({ error: 'Site não encontrado.' });
    res.json({ ok: true });
  } catch (err) {
    console.error('Save site error:', err.message);
    res.status(500).json({ error: 'Erro ao salvar site.' });
  }
});

// ── POST /sites/:id/duplicate — copia um site (só Empresa) ────────────────
app.post('/sites/:id/duplicate', authRequired, async (req, res) => {
  const id = parseSiteId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Site inválido.' });
  try {
    const user = await requirePaid(req, res); if (!user) return;
    if (user.plan !== 'empresa') return res.status(403).json({ error: 'Copiar site é do plano Empresa.' });
    const r = await pool.query(
      `INSERT INTO sites (user_id, title, html, multipage)
       SELECT user_id, LEFT('Cópia de ' || title, 80), html, multipage FROM sites WHERE id = $1 AND user_id = $2
       RETURNING id, title`,
      [id, user.id]
    );
    if (!r.rows[0]) return res.status(404).json({ error: 'Site não encontrado.' });
    res.json(r.rows[0]);
  } catch (err) {
    console.error('Duplicate site error:', err.message);
    res.status(500).json({ error: 'Erro ao copiar o site.' });
  }
});

// ── DELETE /sites/:id ─────────────────────────────────────────────────────
app.delete('/sites/:id', authRequired, async (req, res) => {
  const id = parseSiteId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Site inválido.' });
  try {
    const user = await requirePaid(req, res); if (!user) return;
    const r = await pool.query('DELETE FROM sites WHERE id = $1 AND user_id = $2 RETURNING id', [id, user.id]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Site não encontrado.' });
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete site error:', err.message);
    res.status(500).json({ error: 'Erro ao excluir site.' });
  }
});

// ── Publicar / despublicar ────────────────────────────────────────────────
const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;
// Nomes que são rotas da API (ou podem virar) não podem ser link de site
const RESERVED_SLUGS = new Set([
  'admin', 'api', 'www', 'sitegen', 'siteia', 'suporte', 'login', 'teste',
  'health', 'me', 'plans', 'sites', 'team', 'auth', 'checkout', 'webhook',
  'billing-portal', 'generate', 'favicon', 'robots', 'static', 'assets',
]);

app.post('/sites/:id/publish', authRequired, async (req, res) => {
  const id = parseSiteId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Site inválido.' });
  const slug = typeof req.body?.slug === 'string' ? req.body.slug.trim().toLowerCase() : '';
  if (!SLUG_RE.test(slug) || slug.includes('--'))
    return res.status(400).json({ error: 'Nome do link: 3 a 40 letras, números ou hífen. Ex: padaria-do-ze' });
  if (RESERVED_SLUGS.has(slug)) return res.status(400).json({ error: 'Esse nome é reservado. Escolha outro.' });

  try {
    const user = await requirePaid(req, res); if (!user) return;
    const taken = (await pool.query('SELECT id FROM sites WHERE slug = $1 AND id <> $2', [slug, id])).rows[0];
    if (taken) return res.status(409).json({ error: 'Esse link já está em uso. Escolha outro.' });

    const r = await pool.query(
      'UPDATE sites SET slug = $1, published = TRUE WHERE id = $2 AND user_id = $3 RETURNING slug',
      [slug, id, user.id]
    );
    if (!r.rows[0]) return res.status(404).json({ error: 'Site não encontrado.' });
    res.json({ slug, published: true });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'Esse link já está em uso. Escolha outro.' });
    console.error('Publish error:', err.message);
    res.status(500).json({ error: 'Erro ao publicar.' });
  }
});

app.post('/sites/:id/unpublish', authRequired, async (req, res) => {
  const id = parseSiteId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Site inválido.' });
  try {
    const user = await requirePaid(req, res); if (!user) return;
    const r = await pool.query('UPDATE sites SET published = FALSE WHERE id = $1 AND user_id = $2 RETURNING id', [id, user.id]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Site não encontrado.' });
    res.json({ published: false });
  } catch (err) {
    console.error('Unpublish error:', err.message);
    res.status(500).json({ error: 'Erro ao despublicar.' });
  }
});

// ── GET /s/:slug — site publicado (página pública) ────────────────────────
const OFFLINE_PAGE = '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Site fora do ar</title></head><body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#000;color:#fff;font-family:system-ui,sans-serif;text-align:center"><div><h1 style="font-size:24px">Site fora do ar</h1><p style="color:#888">Este endereço não existe ou foi despublicado.</p></div></body></html>';

// Links para fora do site (WhatsApp, Instagram, mapa...) abrem em aba nova.
// Links internos (#servicos) continuam no mesmo site.
function openLinksInNewTab(html) {
  return html.replace(/<a\b[^>]*>/gi, (tag) => {
    const href = (tag.match(/\bhref\s*=\s*["']([^"']*)["']/i) || [])[1] || '';
    if (!/^(https?:)?\/\//i.test(href.trim())) return tag;   // só links externos
    let t = tag;
    if (/\btarget\s*=/i.test(t)) t = t.replace(/\btarget\s*=\s*["'][^"']*["']/i, 'target="_blank"');
    else t = t.replace(/>$/, ' target="_blank">');
    if (!/\brel\s*=/i.test(t)) t = t.replace(/>$/, ' rel="noopener noreferrer">');
    return t;
  });
}

// ── Páginas separadas: /nome/produtos mostra só a parte "produtos" ──
const PAGE_RE = /^[a-z0-9][a-z0-9_-]{0,40}$/i;
const KEEP_TAGS = new Set(['header', 'nav', 'footer', 'style', 'script', 'link', 'meta']);

// Acha o id de cada parte do site (seções com id). A seção de produtos do editor vira "produtos".
function sectionIds(root) {
  root.querySelectorAll('[data-sg-products]').forEach(s => { if (!s.getAttribute('id')) s.setAttribute('id', 'produtos'); });
  return new Set(root.querySelectorAll('[id]').map(e => e.getAttribute('id')));
}

// Menu: link "#produtos" -> abre "/nome/produtos" numa aba nova
function menuToPages(html, slug) {
  const root = parseHTML(html, { comment: true });
  const ids  = sectionIds(root);
  root.querySelectorAll('header a[href^="#"], nav a[href^="#"]').forEach(a => {
    const id = a.getAttribute('href').slice(1);
    if (!id || !ids.has(id) || !PAGE_RE.test(id)) return;
    a.setAttribute('href', `/${slug}/${id}`);
    a.setAttribute('target', '_blank');
    a.setAttribute('rel', 'noopener');
  });
  return root.toString();
}

// Monta a página de uma parte só: topo + essa parte + rodapé
function buildSectionPage(html, slug, pageId) {
  const root = parseHTML(html, { comment: true });
  sectionIds(root);
  const target = root.querySelector(`[id="${pageId}"]`);
  const body   = root.querySelector('body');
  if (!target || !body || target === body) return null;

  // Sobe até a parte que fica direto dentro do <body> (ou do <main>)
  let block = target;
  while (block.parentNode && block.parentNode !== body && block.parentNode.tagName !== 'MAIN') block = block.parentNode;
  const container = block.parentNode;
  if (!container) return null;

  const keep = (el) => el === block || KEEP_TAGS.has(String(el.tagName || '').toLowerCase()) ||
    el.querySelector?.('header, nav, footer') || el.hasAttribute?.('data-sitegen-brand');
  container.childNodes.filter(n => n.nodeType === 1 && !keep(n)).forEach(n => n.remove());
  if (container !== body) {
    body.childNodes.filter(n => n.nodeType === 1 && n !== container && !keep(n)).forEach(n => n.remove());
  }

  // Links "#outra-parte" voltam para o site principal; o logo/início também
  root.querySelectorAll('a[href^="#"]').forEach(a => {
    const id = a.getAttribute('href').slice(1);
    if (id === pageId) return;
    a.setAttribute('href', id ? `/${slug}#${id}` : `/${slug}`);
    a.removeAttribute('target');
  });
  return root.toString();
}

// ── Visitas: conta 1 por abertura, sem contar robôs ──
const BOT_RE = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|curl|wget|python|headless|lighthouse/i;
function countVisit(req, siteId) {
  if (BOT_RE.test(req.get('user-agent') || '')) return;
  pool.query(
    `INSERT INTO site_visits (site_id, day, count) VALUES ($1, CURRENT_DATE, 1)
     ON CONFLICT (site_id, day) DO UPDATE SET count = site_visits.count + 1`,
    [siteId]
  ).catch(err => console.error('Visit error:', err.message));
}

// ── Google e WhatsApp: título, descrição e link certos (Empresa) ──
// Nos outros planos o Google não mostra o site (noindex).
function applySEO(html, { indexable, url, fallbackTitle }) {
  const root = parseHTML(html, { comment: true });
  const head = root.querySelector('head');
  if (!head) return html;
  const text = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const esc  = (s) => text(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  head.querySelectorAll('meta[name="robots"]').forEach(m => m.remove());
  if (!indexable) {
    head.insertAdjacentHTML('beforeend', '<meta name="robots" content="noindex, nofollow">');
    return root.toString();
  }

  const title = text(root.querySelector('title')?.text) || text(fallbackTitle) || 'Site';
  let desc = head.querySelector('meta[name="description"]')?.getAttribute('content');
  if (!text(desc)) {
    const p = root.querySelectorAll('body p').map(e => text(e.text)).find(t => t.length > 40) || title;
    desc = p.length > 160 ? p.slice(0, 157) + '...' : p;
    head.insertAdjacentHTML('beforeend', `<meta name="description" content="${esc(desc)}">`);
  }
  const add = (sel, tag) => { if (!head.querySelector(sel)) head.insertAdjacentHTML('beforeend', tag); };
  add('meta[property="og:title"]',       `<meta property="og:title" content="${esc(title)}">`);
  add('meta[property="og:description"]', `<meta property="og:description" content="${esc(desc)}">`);
  add('meta[property="og:type"]',        '<meta property="og:type" content="website">');
  add('meta[property="og:url"]',         `<meta property="og:url" content="${esc(url)}">`);
  add('meta[name="twitter:card"]',       '<meta name="twitter:card" content="summary">');
  add('link[rel="canonical"]',           `<link rel="canonical" href="${esc(url)}">`);
  head.insertAdjacentHTML('beforeend', '<meta name="robots" content="index, follow">');
  return root.toString();
}

// ── Carrinho (Empresa): o formulário do site manda as quantidades para cá ──
// Os nomes e preços vêm do site salvo no banco, nunca do visitante.
function parseBRL(s) {
  const t = String(s || '').replace(/[^\d,.]/g, '');
  if (!t) return null;
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
  return Number.isFinite(n) ? n : null;
}
const brl = (n) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const cleanText = (s, max) => String(s || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

// Aponta o formulário do carrinho para /nome/pedido e diz se o site tem carrinho
function prepareCart(html, slug) {
  if (!html.includes('data-sg-cart')) return { html, hasCart: false };
  const root = parseHTML(html, { comment: true });
  const form = root.querySelector('form[data-sg-cart]');
  if (!form) return { html, hasCart: false };
  form.setAttribute('action', `/${slug}/pedido`);
  form.setAttribute('method', 'get');
  form.setAttribute('target', '_blank');
  return { html: root.toString(), hasCart: true };
}

// Nome e preço do produto: funciona nos produtos da IA (h4, span...) e nos do editor (h3, strong)
function cardTitle(card) {
  return card.querySelector('h1,h2,h3,h4,h5,h6') || card.querySelector('[class*="title"],[class*="name"]');
}
function cardPriceNode(card) {
  return card.querySelectorAll('*').find(e => !e.childNodes.some(n => n.nodeType === 1) && /R\$\s*\d/.test(e.text)) || null;
}
// ── Estoque (Empresa): data-sg-stock no card do produto ──
// Vazio = sem controle. 0 = esgotado. 1 a 5 = "Restam N".
function readStock(card) {
  const raw = card.getAttribute('data-sg-stock');
  if (raw === undefined || raw === null || raw === '') return null;
  const n = parseInt(raw, 10);
  return Number.isFinite(n) ? Math.max(0, n) : null;
}

function applyStock(html) {
  if (!html.includes('data-sg-stock')) return html;
  const root = parseHTML(html, { comment: true });
  const badge = (text, bg) =>
    `<span data-sg-stockbadge style="display:inline-block;align-self:flex-start;background:${bg};color:#fff;font:700 12px system-ui,sans-serif;padding:3px 10px;border-radius:20px;margin-bottom:4px">${text}</span>`;
  root.querySelectorAll('[data-sg-product][data-sg-stock]').forEach(card => {
    const n = readStock(card);
    if (n === null) return;
    const body = cardTitle(card)?.parentNode || card;
    const qty  = card.querySelector('input[name^="q"]');
    if (n === 0) {
      card.setAttribute('style', (card.getAttribute('style') || '') + ';opacity:.6;');
      body.insertAdjacentHTML('afterbegin', badge('Esgotado', '#dc2626'));
      card.querySelectorAll('[data-sg-order]').forEach(a => a.remove());
      if (qty) { qty.setAttribute('disabled', ''); qty.setAttribute('max', '0'); qty.setAttribute('value', '0'); }
    } else {
      if (n <= 5) body.insertAdjacentHTML('afterbegin', badge(`Restam ${n}`, '#ea580c'));
      if (qty) qty.setAttribute('max', String(Math.min(99, n)));
    }
  });
  return root.toString();
}

const CART_MSG_PAGE = (msg, slug) => `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Pedido</title></head><body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f4f4f4;color:#111;font-family:system-ui,sans-serif;text-align:center;padding:20px"><div><h1 style="font-size:22px">${msg}</h1><p><a href="/${slug}#produtos" style="color:#111">← Voltar aos produtos</a></p></div></body></html>`;

app.get('/:slug/pedido', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.set('Content-Security-Policy', "sandbox allow-popups allow-popups-to-escape-sandbox; default-src 'none'; style-src 'unsafe-inline'");
  const slug = String(req.params.slug || '').toLowerCase();
  if (!SLUG_RE.test(slug)) return res.status(404).type('html').send(OFFLINE_PAGE);
  try {
    const site = (await pool.query('SELECT user_id, html FROM sites WHERE slug = $1 AND published = TRUE', [slug])).rows[0];
    if (!site) return res.status(404).type('html').send(OFFLINE_PAGE);
    const ctx = await getContext(site.user_id);
    if (!ctx || ctx.plan !== 'empresa') return res.redirect(302, `/${slug}`);

    const root  = parseHTML(site.html, { comment: true });
    const form  = root.querySelector('form[data-sg-cart]');
    let phone   = String(form?.getAttribute('data-sg-phone') || '').replace(/\D/g, '');
    if (phone.length === 10 || phone.length === 11) phone = '55' + phone;
    if (!/^\d{12,13}$/.test(phone)) return res.type('html').send(CART_MSG_PAGE('O pedido pelo WhatsApp não está configurado.', slug));

    const lines = [];
    const stockErrors = [];
    let total = 0;
    root.querySelectorAll('[data-sg-product][data-sg-pid]').forEach(card => {
      const pid = card.getAttribute('data-sg-pid');
      if (!/^\d{1,4}$/.test(pid)) return;
      const qty = Math.min(99, Math.max(0, parseInt(req.query['q' + pid], 10) || 0));
      if (!qty) return;
      const name  = cleanText(cardTitle(card)?.text, 80) || 'Produto';
      // Estoque: não deixa pedir mais do que tem
      const stock = readStock(card);
      if (stock !== null && qty > stock) {
        stockErrors.push(stock === 0 ? `${name} está esgotado.` : `Só temos ${stock} de ${name}.`);
        return;
      }
      const price = parseBRL(cardPriceNode(card)?.text);
      if (price !== null) {
        total += price * qty;
        lines.push(`${qty}x ${name} — ${brl(price * qty)}`);
      } else {
        lines.push(`${qty}x ${name}`);
      }
    });
    if (stockErrors.length) {
      const list = stockErrors.map(e => e.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))).join('<br>');
      return res.type('html').send(CART_MSG_PAGE(`Ops! ${list}<br><small style="font-weight:400">Volte e diminua a quantidade.</small>`, slug));
    }
    if (!lines.length) return res.type('html').send(CART_MSG_PAGE('Escolha a quantidade de pelo menos 1 produto.', slug));

    const nome = cleanText(req.query.nome, 60);
    const obs  = cleanText(req.query.obs, 300);
    let msg = `Olá! Quero fazer um pedido:\n\n${lines.join('\n')}`;
    if (total > 0) msg += `\n\n*Total: ${brl(total)}*`;
    if (nome) msg += `\n\nNome: ${nome}`;
    if (obs)  msg += `\nObs: ${obs}`;
    res.redirect(302, `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`);
  } catch (err) {
    console.error('Cart error:', err.message);
    res.status(500).type('html').send(OFFLINE_PAGE);
  }
});

// ── Efeitos e modelo 3D do ramo (plano Empresa) ──
// Os scripts entram na hora de mostrar o site, então valem também para os sites que já existem.
// Sem acento e em minúsculas: "Padaria" e "padaria" contam igual.
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// [tema, palavras que identificam o ramo]. Os temas são os de api/public/modelos3d.js
const TEMAS_3D = [
  ['pet',          /\bpets?\b|petshop|cachorr|\bgatos?\b|veterin|racao|racoes|banho e tosa/g],
  ['odontologia',  /odont|dentist|dental|ortodont|clareamento|implante/g],
  ['advocacia',    /advoca|juridic|direito|tribunal|trabalhista/g],
  ['mecanica',     /mecanic|oficina|auto ?pecas|funilaria|borracharia|automotiv|\bcarros?\b/g],
  ['salao',        /salao|barbear|cabeleir|manicure|estetica|beleza|esmalteria|sobrancelha/g],
  ['academia',     /academia|musculacao|crossfit|pilates|fitness|personal trainer|treino/g],
  ['cftv',         /cftv|camera|monitoramento|videomonitor/g],
  ['condominio',   /condomin|portaria|zeladoria|sindic|facilities/g],
  ['seguranca',    /seguranca|vigilan|alarme|vigia|escolta|\bguarda\b/g],
  ['natural',      /natural|floricult|florista|jardin|organic|horta|\bplantas?\b|fitoterap/g],
  ['restaurante',  /restaurante|pizzaria|lanchonete|hamburguer|padaria|cafeteria|confeitaria|marmita|churrasc|sushi|cardapio/g],
  ['imobiliaria',  /imobili|corretor|imoveis|aluguel|incorporadora/g],
  ['loja',         /\bloja\b|\bmoda\b|roupa|boutique|calcado|acessorios|variedades/g],
  ['clinica',      /clinica|saude|psicolog|medic|fisioterap|nutricion|consultorio|terapia/g],
];

function detectTheme(root) {
  const partes = [
    root.querySelector('title')?.text,
    ...root.querySelectorAll('h1,h2,h3').map(e => e.text),
    String(root.querySelector('body')?.text || '').slice(0, 4000),
  ];
  const texto = semAcento(partes.join(' '));
  let melhor = null, pontos = 0;
  for (const [tema, re] of TEMAS_3D) {
    const n = (texto.match(re) || []).length;
    if (n > pontos) { pontos = n; melhor = tema; }
  }
  return melhor;   // null = ramo não reconhecido: só os efeitos, sem modelo 3D
}

// Cor principal do site: variável de cor do CSS, ou a cor viva mais usada
function siteColor(html) {
  const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map(m => m[1]).join('\n');
  const hex = (h) => {
    h = h.replace('#', '').toLowerCase();
    if (h.length === 3) h = h.split('').map(c => c + c).join('');
    return /^[0-9a-f]{6}$/.test(h) ? '#' + h : null;
  };
  const nomeada = css.match(/--(?:primary|accent|brand|main|cor-principal|cor-primaria|color-primary)[\w-]*\s*:\s*(#[0-9a-f]{3,6})\b/i);
  if (nomeada && hex(nomeada[1])) return hex(nomeada[1]);
  const conta = {};
  for (const m of css.matchAll(/#([0-9a-f]{6}|[0-9a-f]{3})\b/gi)) {
    const c = hex(m[1]); if (!c) continue;
    const r = parseInt(c.slice(1, 3), 16), g = parseInt(c.slice(3, 5), 16), b = parseInt(c.slice(5, 7), 16);
    if (Math.max(r, g, b) - Math.min(r, g, b) < 40) continue;   // cinza, branco e preto não contam
    conta[c] = (conta[c] || 0) + 1;
  }
  const top = Object.entries(conta).sort((a, b) => b[1] - a[1])[0];
  return top ? top[0] : '#e05263';
}

function applyEffects(html) {
  if (html.includes('efeitos.js')) return { html, added: false };   // já tem: não repete
  const root = parseHTML(html, { comment: true });
  const body = root.querySelector('body');
  if (!body) return { html, added: false };

  const cor   = siteColor(html);
  const tema  = detectTheme(root);
  const ehPet = tema === 'pet';

  // O modelo 3D entra no destaque (hero), onde está o primeiro <h1>
  if (tema) {
    const caixa = ehPet
      ? '<div id="pet3d" style="max-width:480px;margin:auto"></div>'
      : `<div data-3d="${tema}" style="max-width:480px;margin:auto"></div>`;
    const h1 = root.querySelector('h1');
    if (h1) {
      let hero = h1;
      while (hero.parentNode && hero.parentNode !== body && hero.parentNode.tagName !== 'MAIN' && hero.parentNode.tagName) hero = hero.parentNode;
      hero.insertAdjacentHTML(hero === h1 ? 'afterend' : 'beforeend', caixa);
    } else {
      body.insertAdjacentHTML('afterbegin', caixa);
    }
  }
  const scripts =
    `<script src="/efeitos.js" data-tema="${ehPet ? 'pet' : 'geral'}" data-cor="${cor}"></script>` +
    (ehPet ? '<script src="/pet3d.js"></script>' : tema ? '<script src="/modelos3d.js"></script>' : '');
  body.insertAdjacentHTML('beforeend', scripts);
  return { html: root.toString(), added: true, tema, cor };
}

// Link antigo (/s/nome) continua funcionando; o novo é só /nome (registrado no fim)
app.get('/s/:slug', servePublicSite);

async function servePublicSite(req, res) {
  // Sandbox: a página não roda scripts nem envia formulários (evita golpe e roubo de dados).
  // Só o carrinho do plano Empresa pode enviar, e só para o próprio SiteGen (/nome/pedido).
  const CSP_BASE = "default-src 'none'; img-src data: https:; style-src 'unsafe-inline' https:; font-src data: https:; media-src https:; frame-src https://www.google.com https://www.youtube.com";
  res.set('Content-Security-Policy', `sandbox allow-popups allow-popups-to-escape-sandbox; ${CSP_BASE}`);
  // Site de cliente não pode pedir câmera, microfone, localização nem pagamento
  res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  res.set('X-Frame-Options', 'SAMEORIGIN');   // não pode ser colocado dentro de outro site (golpe)
  res.set('Cache-Control', 'public, max-age=60');
  res.type('html');

  const slug = String(req.params.slug || '').toLowerCase();
  if (!SLUG_RE.test(slug)) return res.status(404).send(OFFLINE_PAGE);
  try {
    const site = (await pool.query('SELECT id, user_id, title, html, multipage, effects FROM sites WHERE slug = $1 AND published = TRUE', [slug])).rows[0];
    if (!site) return res.status(404).send(OFFLINE_PAGE);
    // Só fica no ar enquanto o dono tiver plano pago
    const ctx = await getContext(site.user_id);
    if (!ctx || !(PLAN_FEATURES[ctx.plan]?.maxSites > 0)) return res.status(404).send(OFFLINE_PAGE);

    let html = site.html;
    const page = req.params.page ? String(req.params.page) : null;
    const canMultipage = !!PLAN_FEATURES[ctx.plan]?.multipage;   // só plano Empresa
    if (page) {
      // Página de uma parte só (ex: /nome/produtos)
      if (!canMultipage) return res.redirect(302, `/${slug}#${encodeURIComponent(page)}`);
      if (page.toLowerCase() === 'pedido') return res.redirect(302, `/${slug}`);
      if (!PAGE_RE.test(page)) return res.status(404).send(OFFLINE_PAGE);
      html = buildSectionPage(html, slug, page);
      if (!html) return res.redirect(302, `/${slug}`);   // parte não existe: volta ao site
    } else if (site.multipage && canMultipage) {
      html = menuToPages(html, slug);
    }

    const isEmpresa = ctx.plan === 'empresa';
    if (isEmpresa) {
      try { html = applyStock(html); } catch (err) { console.error('Stock error:', err.message); }
    }
    const rawHost = String(req.get('host') || '');
    const host = /^[a-z0-9.-]+(:\d+)?$/i.test(rawHost) ? rawHost : 'sitegen.up.railway.app';
    const url = `https://${host}/${slug}${page ? '/' + page : ''}`;
    try { html = applySEO(html, { indexable: isEmpresa, url, fallbackTitle: site.title }); }
    catch (err) { console.error('SEO error:', err.message); }
    let hasCart = false;
    if (isEmpresa) {
      const cart = prepareCart(html, slug);
      html = cart.html;
      hasCart = cart.hasCart;
    }

    // Efeitos e 3D: só plano Empresa, só na página principal, e só se o dono não desligou
    let hasEffects = false;
    if (PLAN_FEATURES[ctx.plan]?.effects && site.effects !== false && !page) {
      try { const fx = applyEffects(html); html = fx.html; hasEffects = fx.added; }
      catch (err) { console.error('Effects error:', err.message); }
    }

    // Proteção da página: sem scripts, a não ser os 3 arquivos do SiteGen e a biblioteca 3D
    if (hasCart || hasEffects) {
      const flags = 'allow-popups allow-popups-to-escape-sandbox' + (hasCart ? ' allow-forms' : '') + (hasEffects ? ' allow-scripts' : '');
      let csp = `sandbox ${flags}; ${CSP_BASE}`;
      if (hasEffects) csp += "; script-src 'self' https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js";
      if (hasCart)    csp += `; form-action 'self' https://${host} https://wa.me https://api.whatsapp.com`;
      res.set('Content-Security-Policy', csp);
    }
    countVisit(req, site.id);
    res.send(openLinksInNewTab(html));
  } catch (err) {
    console.error('Public site error:', err.message);
    res.status(500).send(OFFLINE_PAGE);
  }
}

// ── POST /sites/:id/ai — edita o site com a IA ────────────────────────────
app.post('/sites/:id/ai', generateLimiter, authRequired, async (req, res) => {
  const id = parseSiteId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Site inválido.' });
  const { instruction, html: draftHtml } = req.body || {};
  if (!instruction || typeof instruction !== 'string')
    return res.status(400).json({ error: 'Escreva o que quer mudar.' });
  const cleanInstruction = sanitizePrompt(instruction.slice(0, 500));
  if (!cleanInstruction) return res.status(400).json({ error: 'Pedido contém conteúdo não permitido.' });

  try {
    const user = await requirePaid(req, res); if (!user) return;
    const r = await pool.query('SELECT html FROM sites WHERE id = $1 AND user_id = $2', [id, user.id]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Site não encontrado.' });

    // Usa o rascunho da tela (com edições ainda não salvas), se veio
    const baseHtml = typeof draftHtml === 'string' && draftHtml.trim() ? draftHtml : r.rows[0].html;
    const { clean, images } = stripImages(removeBranding(baseHtml));

    const wantsAnim = ANIMATIONS_ON && user.plan === 'empresa' && /anima|moderno|movimento|efeito|premium/i.test(cleanInstruction);
    const systemPrompt = `Você é um desenvolvedor web expert. Você recebe um site HTML completo e um pedido de alteração.${wantsAnim ? ANIMATION_RULES : ''}

REGRAS:
- Aplique SOMENTE a alteração pedida. Mantenha todo o resto igual.
- Retorne APENAS o HTML completo (do <!DOCTYPE html> ao </html>)
- Mantenha os marcadores como __IMG0__, __IMG1__ exatamente como estão
- Links para fora do site (WhatsApp, redes sociais, mapas) com target="_blank" rel="noopener"
- NÃO inclua JavaScript externo`;

    const result = await callGemini(systemPrompt, `PEDIDO: ${cleanInstruction}\n\nSITE ATUAL:\n${clean}`);
    if (result.error) return res.status(result.status).json({ error: result.error });

    let html = restoreImages(result.html, images);
    if (PLAN_FEATURES[user.plan].branding) html = addBranding(html);
    res.json({ html });
  } catch (err) {
    console.error('AI edit error:', err.message);
    res.status(500).json({ error: 'Erro ao editar com IA.' });
  }
});

// ── GET /me ───────────────────────────────────────────────────────────────
app.get('/me', authRequired, async (req, res) => {
  try {
    const ctx = await getContext(req.user.id);
    if (!ctx) return res.status(404).json({ error: 'Usuário não encontrado.' });
    res.json({
      name: ctx.user.name,
      email: ctx.user.email,
      plan: ctx.plan,
      generations: ctx.user.generations,
      role: ctx.role,
      teamOwnerName: ctx.role === 'member' && ctx.owner ? ctx.owner.name : null,
      isAdmin: isAdminEmail(ctx.user.email),
      avatar: ctx.user.avatar || null,
    });
  } catch (err) {
    res.status(500).json({ error: 'Erro ao buscar usuário.' });
  }
});

// ── POST /me/name — troca o nome do usuário ───────────────────────────────
app.post('/me/name', authRequired, async (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (name.length < 2)  return res.status(400).json({ error: 'O nome precisa ter pelo menos 2 letras.' });
  if (name.length > 80) return res.status(400).json({ error: 'Nome muito longo (máximo 80).' });
  try {
    const safeName = validator.escape(name);   // mesmo cuidado do cadastro
    await pool.query('UPDATE users SET name = $1 WHERE id = $2', [safeName, req.user.id]);
    res.json({ name: safeName });
  } catch (err) {
    console.error('Name error:', err.message);
    res.status(500).json({ error: 'Erro ao salvar o nome.' });
  }
});

// ── Trocar senha com código no e-mail ─────────────────────────────────────
const CODE_TTL_MIN   = 10;
const CODE_MAX_TRIES = 5;
const codeHash = (userId, code) => crypto.createHash('sha256').update(`${userId}:${code}`).digest('hex');

// 1) Manda um código de 6 números para o e-mail da conta
app.post('/me/password/code', authLimiter, authRequired, async (req, res) => {
  try {
    const user = await getUser(req.user.id);
    if (!user) return res.status(404).json({ error: 'Usuário não encontrado.' });

    const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    await pool.query(
      `INSERT INTO password_codes (user_id, code_hash, expires_at, tries)
       VALUES ($1, $2, NOW() + INTERVAL '${CODE_TTL_MIN} minutes', 0)
       ON CONFLICT (user_id) DO UPDATE SET code_hash = EXCLUDED.code_hash, expires_at = EXCLUDED.expires_at, tries = 0`,
      [user.id, codeHash(user.id, code)]
    );

    const sent = await sendEmail(user.email, `Seu código do SiteGen: ${code}`, `
      <div style="font-family:system-ui,sans-serif;max-width:480px;margin:auto;padding:24px">
        <h2 style="margin:0 0 12px">Trocar senha</h2>
        <p>Olá, ${user.name}. Use este código para trocar sua senha:</p>
        <p style="font-size:32px;font-weight:900;letter-spacing:8px;margin:20px 0;background:#f4f4f4;padding:14px;text-align:center;border-radius:10px">${code}</p>
        <p style="color:#666;font-size:13px">O código vale por ${CODE_TTL_MIN} minutos. Se não foi você, ignore este e-mail e sua senha continua a mesma.</p>
      </div>`);
    if (!sent) return res.status(500).json({ error: 'Não foi possível enviar o e-mail. Tente de novo.' });

    // Mostra o e-mail meio escondido: ed***@gmail.com
    const [local, domain] = user.email.split('@');
    res.json({ message: `Enviamos um código para ${local.slice(0, 2)}***@${domain}.` });
  } catch (err) {
    console.error('Password code error:', err.message);
    res.status(500).json({ error: 'Erro ao enviar o código.' });
  }
});

// 2) Confere o código e grava a senha nova
app.post('/me/password', authLimiter, authRequired, async (req, res) => {
  const { code, password } = req.body || {};
  if (typeof code !== 'string' || !/^\d{6}$/.test(code.trim()))
    return res.status(400).json({ error: 'O código tem 6 números.' });
  if (typeof password !== 'string' || password.length < 8)
    return res.status(400).json({ error: 'A senha nova precisa ter no mínimo 8 caracteres.' });
  if (password.length > 200) return res.status(400).json({ error: 'Senha muito longa.' });

  try {
    const row = (await pool.query('SELECT code_hash, expires_at, tries FROM password_codes WHERE user_id = $1', [req.user.id])).rows[0];
    if (!row || new Date(row.expires_at) < new Date())
      return res.status(400).json({ error: 'Código expirado. Peça um novo.' });
    if (row.tries >= CODE_MAX_TRIES) {
      await pool.query('DELETE FROM password_codes WHERE user_id = $1', [req.user.id]);
      return res.status(429).json({ error: 'Muitas tentativas erradas. Peça um código novo.' });
    }

    const expected = Buffer.from(row.code_hash, 'hex');
    const given    = Buffer.from(codeHash(req.user.id, code.trim()), 'hex');
    if (!crypto.timingSafeEqual(expected, given)) {
      await pool.query('UPDATE password_codes SET tries = tries + 1 WHERE user_id = $1', [req.user.id]);
      const left = CODE_MAX_TRIES - row.tries - 1;
      return res.status(400).json({ error: left > 0 ? `Código errado. Você tem mais ${left} tentativa(s).` : 'Código errado. Peça um código novo.' });
    }

    const hash = await bcrypt.hash(password, 12);
    // Senha nova: derruba os outros aparelhos e devolve um login novo para este
    const updated = (await pool.query(
      'UPDATE users SET hash = $1, token_version = token_version + 1 WHERE id = $2 RETURNING id, email, token_version',
      [hash, req.user.id]
    )).rows[0];
    await pool.query('DELETE FROM password_codes WHERE user_id = $1', [req.user.id]);
    await pool.query('DELETE FROM password_resets WHERE user_id = $1', [req.user.id]);
    res.json({ message: 'Senha trocada! ✓', token: signToken(updated) });
  } catch (err) {
    console.error('Password change error:', err.message);
    res.status(500).json({ error: 'Erro ao trocar a senha.' });
  }
});

// ── POST /me/avatar — troca ou remove a foto de perfil ────────────────────
const AVATAR_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/;
app.post('/me/avatar', authRequired, async (req, res) => {
  const { avatar } = req.body || {};
  if (avatar !== null && (typeof avatar !== 'string' || !AVATAR_RE.test(avatar) || avatar.length > 80000))
    return res.status(400).json({ error: 'Foto inválida ou grande demais.' });
  try {
    await pool.query('UPDATE users SET avatar = $1 WHERE id = $2', [avatar, req.user.id]);
    res.json({ avatar });
  } catch (err) {
    console.error('Avatar error:', err.message);
    res.status(500).json({ error: 'Erro ao salvar a foto.' });
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// PAINEL ADMIN (só e-mails em ADMIN_EMAILS, no Railway)
// ═══════════════════════════════════════════════════════════════════════════
const ADMIN_EMAILS = (process.env.ADMIN_EMAILS || '')
  .split(',').map(e => e.trim()).filter(e => validator.isEmail(e))
  .map(e => validator.normalizeEmail(e));

function isAdminEmail(email) { return !!email && ADMIN_EMAILS.includes(email); }

// Quem não é admin recebe 404, como se a rota não existisse
async function requireAdmin(req, res, next) {
  try {
    const u = await getUser(req.user.id);
    if (!u || !isAdminEmail(u.email)) return res.status(404).json({ error: 'Rota não encontrada.' });
    req.admin = u;
    next();
  } catch { res.status(500).json({ error: 'Erro interno.' }); }
}
const adminLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 300,
  message: { error: 'Muitas requisições no painel. Espere um pouco.' },
  standardHeaders: true, legacyHeaders: false,
});
const admin = [adminLimiter, authRequired, requireAdmin];
const logAdmin = (req, what) => console.log(`[ADMIN] ${req.admin.email}: ${what}`);
const PLANS = ['free', 'pro', 'empresa'];

// ── Números gerais ──
app.get('/admin/stats', ...admin, async (req, res) => {
  try {
    const plans = (await pool.query('SELECT plan, COUNT(*)::int AS n FROM users GROUP BY plan')).rows;
    const sites = (await pool.query('SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE published)::int AS live FROM sites')).rows[0];
    const byPlan = { free: 0, pro: 0, empresa: 0 };
    plans.forEach(p => { byPlan[p.plan] = p.n; });
    res.json({ users: byPlan, sites });
  } catch (err) {
    console.error('Admin stats error:', err.message);
    res.status(500).json({ error: 'Erro ao carregar números.' });
  }
});

// ── Buscar usuários por nome ou e-mail ──
app.get('/admin/users', ...admin, async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  try {
    const r = await pool.query(
      `SELECT u.id, u.name, u.email, u.plan, u.generations, u.team_owner, u.created_at,
              (SELECT COUNT(*)::int FROM sites s WHERE s.user_id = u.id) AS sites
         FROM users u
        WHERE $1 = '' OR u.email ILIKE '%' || $1 || '%' OR u.name ILIKE '%' || $1 || '%'
        ORDER BY u.created_at DESC
        LIMIT 50`,
      [q]
    );
    res.json({ users: r.rows });
  } catch (err) {
    console.error('Admin users error:', err.message);
    res.status(500).json({ error: 'Erro ao buscar usuários.' });
  }
});

// ── Mudar plano / zerar gerações ──
app.post('/admin/users/:id', ...admin, async (req, res) => {
  const id = String(req.params.id);
  const { plan, resetGenerations } = req.body || {};
  if (plan !== undefined && !PLANS.includes(plan)) return res.status(400).json({ error: 'Plano inválido.' });
  try {
    if (plan) await pool.query('UPDATE users SET plan = $1 WHERE id = $2', [plan, id]);
    if (resetGenerations) await pool.query('UPDATE users SET generations = 0 WHERE id = $1', [id]);
    const u = (await pool.query('SELECT id, name, email, plan, generations FROM users WHERE id = $1', [id])).rows[0];
    if (!u) return res.status(404).json({ error: 'Usuário não encontrado.' });
    logAdmin(req, `user ${u.email} plan=${plan ?? '-'} reset=${!!resetGenerations}`);
    res.json({ user: u });
  } catch (err) {
    console.error('Admin update user error:', err.message);
    res.status(500).json({ error: 'Erro ao atualizar usuário.' });
  }
});

// ── Backup: baixa todas as tabelas num arquivo JSON ──
const backupLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, max: 10,
  message: { error: 'Muitos backups seguidos. Espere um pouco.' },
  standardHeaders: true, legacyHeaders: false,
});
app.get('/admin/backup', backupLimiter, authRequired, requireAdmin, async (req, res) => {
  try {
    const [users, sites, invites] = await Promise.all([
      pool.query('SELECT * FROM users ORDER BY created_at'),
      pool.query('SELECT * FROM sites ORDER BY id'),
      pool.query('SELECT * FROM team_invites'),
    ]);
    const backup = {
      app: 'SiteGen',
      version: 1,
      created_at: new Date().toISOString(),
      counts: { users: users.rowCount, sites: sites.rowCount, team_invites: invites.rowCount },
      tables: { users: users.rows, sites: sites.rows, team_invites: invites.rows },
    };
    const day = new Date().toISOString().slice(0, 10);
    res.set('Content-Type', 'application/json; charset=utf-8');
    res.set('Content-Disposition', `attachment; filename="sitegen-backup-${day}.json"`);
    res.set('Cache-Control', 'no-store');
    logAdmin(req, `baixou backup (${users.rowCount} usuários, ${sites.rowCount} sites)`);
    res.send(JSON.stringify(backup));
  } catch (err) {
    console.error('Backup error:', err.message);
    res.status(500).json({ error: 'Erro ao gerar o backup.' });
  }
});

// ── Excluir conta (sites, convites e pedidos de senha saem junto) ──
app.delete('/admin/users/:id', ...admin, async (req, res) => {
  const id = String(req.params.id);
  try {
    const u = await getUser(id);
    if (!u) return res.status(404).json({ error: 'Usuário não encontrado.' });
    if (u.id === req.admin.id || isAdminEmail(u.email))
      return res.status(400).json({ error: 'Não dá para excluir uma conta de admin.' });

    // Para a cobrança antes de apagar, senão o cliente continua pagando
    let canceled = 0;
    if (u.stripe_customer) {
      try {
        const subs = await stripe.subscriptions.list({ customer: u.stripe_customer, status: 'all', limit: 20 });
        for (const s of subs.data) {
          if (['active', 'trialing', 'past_due', 'unpaid', 'incomplete'].includes(s.status)) {
            await stripe.subscriptions.cancel(s.id);
            canceled++;
          }
        }
      } catch (err) {
        // Cliente do modo teste não existe no modo real: pode seguir
        if (err?.code !== 'resource_missing') {
          console.error('Admin delete stripe error:', err.message);
          return res.status(502).json({ error: 'Não deu para cancelar a assinatura no Stripe. Nada foi apagado.' });
        }
      }
    }

    // Membros da equipe dessa conta voltam a ser contas normais (ON DELETE SET NULL)
    await pool.query('DELETE FROM users WHERE id = $1', [id]);
    logAdmin(req, `EXCLUIU conta ${u.email} (assinaturas canceladas: ${canceled})`);
    res.json({ ok: true, canceled });
  } catch (err) {
    console.error('Admin delete user error:', err.message);
    res.status(500).json({ error: 'Erro ao excluir a conta.' });
  }
});

// ── Sites de um usuário ──
app.get('/admin/users/:id/sites', ...admin, async (req, res) => {
  try {
    const r = await pool.query(
      'SELECT id, title, slug, published, updated_at FROM sites WHERE user_id = $1 ORDER BY updated_at DESC',
      [String(req.params.id)]
    );
    res.json({ sites: r.rows });
  } catch (err) {
    console.error('Admin user sites error:', err.message);
    res.status(500).json({ error: 'Erro ao listar sites.' });
  }
});

// ── Abrir um site ──
app.get('/admin/sites/:id', ...admin, async (req, res) => {
  const id = parseSiteId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Site inválido.' });
  try {
    const r = await pool.query('SELECT id, title, html, slug, published, user_id FROM sites WHERE id = $1', [id]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Site não encontrado.' });
    logAdmin(req, `abriu site ${id}`);
    res.json(r.rows[0]);
  } catch (err) {
    console.error('Admin get site error:', err.message);
    res.status(500).json({ error: 'Erro ao abrir site.' });
  }
});

// ── Salvar edição feita pelo admin ──
app.put('/admin/sites/:id', ...admin, async (req, res) => {
  const id = parseSiteId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Site inválido.' });
  const { html, title } = req.body || {};
  if (typeof html !== 'string' || !html.trim()) return res.status(400).json({ error: 'HTML vazio.' });
  try {
    const safeTitle = typeof title === 'string' && title.trim() ? title.trim().slice(0, 80) : null;
    const r = await pool.query(
      'UPDATE sites SET html = $1, title = COALESCE($2, title), updated_at = NOW() WHERE id = $3 RETURNING id',
      [html, safeTitle, id]
    );
    if (!r.rows[0]) return res.status(404).json({ error: 'Site não encontrado.' });
    logAdmin(req, `editou site ${id}`);
    res.json({ ok: true });
  } catch (err) {
    console.error('Admin save site error:', err.message);
    res.status(500).json({ error: 'Erro ao salvar site.' });
  }
});

// ── Mover um site para outra conta (mesmo link, mesmas visitas) ──
app.post('/admin/sites/:id/move', ...admin, async (req, res) => {
  const id = parseSiteId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Site inválido.' });
  const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
  if (!validator.isEmail(email)) return res.status(400).json({ error: 'E-mail inválido.' });
  try {
    const site = (await pool.query('SELECT id, title, user_id FROM sites WHERE id = $1', [id])).rows[0];
    if (!site) return res.status(404).json({ error: 'Site não encontrado.' });

    const target = (await pool.query('SELECT id FROM users WHERE email = $1', [validator.normalizeEmail(email)])).rows[0];
    if (!target) return res.status(404).json({ error: 'Nenhuma conta com esse e-mail. Crie a conta primeiro.' });

    // Membro de equipe: o site vai para o dono da equipe (onde os sites ficam)
    const ctx = await getContext(target.id);
    const ownerId = ctx.ownerId;
    if (ownerId === site.user_id) return res.status(400).json({ error: 'O site já é dessa conta.' });

    const max = PLAN_FEATURES[ctx.plan]?.maxSites ?? 0;
    if (!(max > 0))
      return res.status(400).json({ error: 'A conta nova é Free. Mude o plano dela para Pro ou Empresa antes de mover.' });
    const count = (await pool.query('SELECT COUNT(*)::int AS n FROM sites WHERE user_id = $1', [ownerId])).rows[0].n;
    if (count >= max)
      return res.status(400).json({ error: `A conta nova já tem ${count} de ${max} sites. Apague um ou mude para Empresa.` });

    await pool.query('UPDATE sites SET user_id = $1, updated_at = NOW() WHERE id = $2', [ownerId, id]);
    logAdmin(req, `moveu site ${id} ("${site.title}") de ${site.user_id} para ${ownerId} (${email})`);
    res.json({ ok: true, plan: ctx.plan });
  } catch (err) {
    console.error('Admin move site error:', err.message);
    res.status(500).json({ error: 'Erro ao mover o site.' });
  }
});

// ── Colocar no ar / tirar do ar ──
app.post('/admin/sites/:id/published', ...admin, async (req, res) => {
  const id = parseSiteId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Site inválido.' });
  const published = req.body?.published === true;
  try {
    const r = await pool.query('UPDATE sites SET published = $1 WHERE id = $2 AND (slug IS NOT NULL OR $1 = FALSE) RETURNING id', [published, id]);
    if (!r.rows[0]) return res.status(400).json({ error: published ? 'Esse site nunca foi publicado (não tem link).' : 'Site não encontrado.' });
    logAdmin(req, `site ${id} published=${published}`);
    res.json({ published });
  } catch (err) {
    console.error('Admin publish error:', err.message);
    res.status(500).json({ error: 'Erro ao mudar publicação.' });
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// EQUIPE (plano Empresa)
// ═══════════════════════════════════════════════════════════════════════════

// ── GET /team — admin vê membros e convites; membro vê de quem é a equipe ─
app.get('/team', authRequired, async (req, res) => {
  try {
    const ctx = await getContext(req.user.id);
    if (!ctx) return res.status(404).json({ error: 'Usuário não encontrado.' });
    if (ctx.role === 'member')
      return res.json({ role: 'member', ownerName: ctx.owner?.name || '', active: ctx.plan === 'empresa' });
    if (ctx.role !== 'owner')
      return res.status(403).json({ error: 'Equipe é só no plano Empresa.' });

    const members = await pool.query('SELECT id, name, email FROM users WHERE team_owner = $1 ORDER BY name', [ctx.user.id]);
    const invites = await pool.query(
      'SELECT email, expires_at FROM team_invites WHERE owner_id = $1 AND expires_at > NOW() ORDER BY email',
      [ctx.user.id]
    );
    res.json({ role: 'owner', max: TEAM_MAX_MEMBERS, members: members.rows, invites: invites.rows });
  } catch (err) {
    console.error('Team error:', err.message);
    res.status(500).json({ error: 'Erro ao carregar equipe.' });
  }
});

// ── POST /team/invite — admin convida por e-mail ──────────────────────────
app.post('/team/invite', authLimiter, authRequired, async (req, res) => {
  const { email } = req.body || {};
  if (!email || typeof email !== 'string' || !validator.isEmail(email))
    return res.status(400).json({ error: 'E-mail inválido.' });
  const target = validator.normalizeEmail(email);

  try {
    const ctx = await getContext(req.user.id);
    if (!ctx || ctx.role !== 'owner') return res.status(403).json({ error: 'Só o admin do plano Empresa pode convidar.' });
    if (target === ctx.user.email) return res.status(400).json({ error: 'Você já é o admin.' });

    const members = (await pool.query('SELECT COUNT(*)::int AS n FROM users WHERE team_owner = $1', [ctx.user.id])).rows[0].n;
    await pool.query('DELETE FROM team_invites WHERE owner_id = $1 AND (email = $2 OR expires_at <= NOW())', [ctx.user.id, target]);
    const pending = (await pool.query('SELECT COUNT(*)::int AS n FROM team_invites WHERE owner_id = $1', [ctx.user.id])).rows[0].n;
    if (members + pending >= TEAM_MAX_MEMBERS)
      return res.status(400).json({ error: `Sua equipe já tem o máximo de ${TEAM_MAX_MEMBERS} pessoas.` });

    const already = (await pool.query('SELECT team_owner FROM users WHERE email = $1', [target])).rows[0];
    if (already?.team_owner === ctx.user.id) return res.status(400).json({ error: 'Essa pessoa já está na equipe.' });

    const token = crypto.randomBytes(32).toString('hex');
    await pool.query(
      `INSERT INTO team_invites (token_hash, owner_id, email, expires_at) VALUES ($1, $2, $3, NOW() + INTERVAL '7 days')`,
      [hashToken(token), ctx.user.id, target]
    );

    const link = `https://edutech12323.github.io/siteia?convite=${token}`;
    const sent = await sendEmail(target, `${ctx.user.name} convidou você para a equipe no SiteGen`, `
      <div style="font-family:system-ui,sans-serif;max-width:480px;margin:auto;padding:24px">
        <h2 style="margin:0 0 12px">Convite para equipe</h2>
        <p>${ctx.user.name} convidou você para editar os sites da equipe no SiteGen.</p>
        <p style="margin:24px 0"><a href="${link}" style="background:#000;color:#fff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:700">Aceitar convite</a></p>
        <p style="color:#666;font-size:13px">Entre ou crie a conta com este e-mail: ${target}. O convite vale por 7 dias.</p>
      </div>`);
    if (!sent) return res.status(500).json({ error: 'Não foi possível enviar o e-mail do convite.' });
    res.json({ message: 'Convite enviado! ✓' });
  } catch (err) {
    console.error('Invite error:', err.message);
    res.status(500).json({ error: 'Erro ao convidar.' });
  }
});

// ── DELETE /team/invites — admin cancela um convite ───────────────────────
app.delete('/team/invites', authRequired, async (req, res) => {
  const { email } = req.body || {};
  if (!email || typeof email !== 'string') return res.status(400).json({ error: 'E-mail inválido.' });
  await pool.query('DELETE FROM team_invites WHERE owner_id = $1 AND email = $2', [req.user.id, email])
    .catch(err => console.error('Cancel invite error:', err.message));
  res.json({ ok: true });
});

// ── POST /team/accept — pessoa convidada entra na equipe ──────────────────
app.post('/team/accept', authRequired, async (req, res) => {
  const { token } = req.body || {};
  if (!token || typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token))
    return res.status(400).json({ error: 'Convite inválido.' });
  try {
    const invite = (await pool.query(
      'SELECT owner_id, email FROM team_invites WHERE token_hash = $1 AND expires_at > NOW()',
      [hashToken(token)]
    )).rows[0];
    if (!invite) return res.status(400).json({ error: 'Convite expirado ou já usado.' });

    const user = await getUser(req.user.id);
    if (!user) return res.status(404).json({ error: 'Usuário não encontrado.' });
    // O convite só vale para o e-mail convidado
    if (user.email !== invite.email)
      return res.status(403).json({ error: `Este convite é para ${invite.email}. Entre com esse e-mail.` });

    const owner = await getUser(invite.owner_id);
    if (!owner || owner.plan !== 'empresa') return res.status(400).json({ error: 'Essa equipe não está mais ativa.' });

    const ownTeam = (await pool.query('SELECT COUNT(*)::int AS n FROM users WHERE team_owner = $1', [user.id])).rows[0].n;
    if (ownTeam > 0 || user.plan !== 'free')
      return res.status(400).json({ error: 'Sua conta tem plano pago ou equipe própria. Cancele antes de entrar em outra equipe.' });

    await pool.query('UPDATE users SET team_owner = $1 WHERE id = $2', [owner.id, user.id]);
    await pool.query('DELETE FROM team_invites WHERE token_hash = $1', [hashToken(token)]);
    res.json({ message: `Você entrou na equipe de ${owner.name}! ✓`, plan: 'empresa' });
  } catch (err) {
    console.error('Accept error:', err.message);
    res.status(500).json({ error: 'Erro ao aceitar convite.' });
  }
});

// ── DELETE /team/members/:id — admin tira alguém ──────────────────────────
app.delete('/team/members/:id', authRequired, async (req, res) => {
  try {
    const r = await pool.query(
      'UPDATE users SET team_owner = NULL WHERE id = $1 AND team_owner = $2 RETURNING id',
      [String(req.params.id), req.user.id]
    );
    if (!r.rows[0]) return res.status(404).json({ error: 'Membro não encontrado.' });
    res.json({ ok: true });
  } catch (err) {
    console.error('Remove member error:', err.message);
    res.status(500).json({ error: 'Erro ao remover membro.' });
  }
});

// ── POST /team/leave — membro sai da equipe ───────────────────────────────
app.post('/team/leave', authRequired, async (req, res) => {
  await pool.query('UPDATE users SET team_owner = NULL WHERE id = $1', [req.user.id])
    .catch(err => console.error('Leave error:', err.message));
  res.json({ ok: true });
});

// ── GET /plans ────────────────────────────────────────────────────────────
app.get('/plans', (req, res) => {
  res.json({
    free:    { name: 'Grátis',  price: 0,   generations: 1,  logo: false, download: false, sites: 0,  branding: true  },
    pro:     { name: 'Pro',     price: 49,  generations: -1, logo: true,  download: true,  sites: 5,  branding: true  },
    empresa: { name: 'Empresa', price: 199, generations: -1, logo: true,  download: true,  sites: -1, branding: false },
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// GOOGLE: robots.txt, mapa do site e arquivo de verificação do Search Console
// ═══════════════════════════════════════════════════════════════════════════
function publicBase(req) {
  const host = String(req.get('host') || '');
  return `https://${/^[a-z0-9.-]+(:\d+)?$/i.test(host) ? host : 'sitegen.up.railway.app'}`;
}

app.get('/robots.txt', (req, res) => {
  res.type('text/plain').set('Cache-Control', 'public, max-age=3600').send(
    `User-agent: *\nAllow: /\nDisallow: /*/pedido\nDisallow: /admin\n\nSitemap: ${publicBase(req)}/sitemap.xml\n`
  );
});

// Lista para o Google com todos os sites publicados do plano Empresa
app.get('/sitemap.xml', async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT s.slug, s.updated_at
         FROM sites s JOIN users u ON u.id = s.user_id
        WHERE s.published = TRUE AND s.slug IS NOT NULL AND u.plan = 'empresa'
        ORDER BY s.updated_at DESC
        LIMIT 50000`
    );
    const base = publicBase(req);
    const urls = r.rows
      .filter(s => SLUG_RE.test(s.slug))
      .map(s => `  <url><loc>${base}/${s.slug}</loc><lastmod>${new Date(s.updated_at).toISOString().slice(0, 10)}</lastmod></url>`)
      .join('\n');
    res.type('application/xml').set('Cache-Control', 'public, max-age=3600').send(
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`
    );
  } catch (err) {
    console.error('Sitemap error:', err.message);
    res.status(500).type('text/plain').send('erro');
  }
});

// Search Console: o nome do arquivo (ex: google1a2b3c4d.html) fica em GOOGLE_VERIFY_FILE no Railway
app.get('/:file', (req, res, next) => {
  const file = process.env.GOOGLE_VERIFY_FILE || '';
  if (!/^google[a-z0-9]+\.html$/i.test(file) || req.params.file !== file) return next();
  res.type('text/plain').send(`google-site-verification: ${file}`);
});

// ── GET /:slug — link curto do site publicado (depois de todas as rotas) ──
app.get('/:slug', servePublicSite);
app.get('/:slug/:page', servePublicSite);   // página separada, ex: /padaria-do-ze/produtos

// ── 404 ───────────────────────────────────────────────────────────────────
app.use((req, res) => res.status(404).json({ error: 'Rota não encontrada.' }));
app.use((err, req, res, next) => { console.error(err); res.status(500).json({ error: 'Erro interno.' }); });

// ── Start ─────────────────────────────────────────────────────────────────
initDB().then(() => {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`\n✦ SiteGen API v2 rodando em http://127.0.0.1:${PORT}`);
    console.log(`  Ambiente: ${process.env.NODE_ENV || 'development'}`);
  });
}).catch(err => { console.error('Erro ao conectar no banco:', err.message); process.exit(1); });
