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

const app    = express();
const PORT   = process.env.PORT || 3001;
const stripe = Stripe(process.env.STRIPE_SECRET_KEY);

// ── Upload de logo (memória — max 2MB) ────────────────────────────────────
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (!file.mimetype.startsWith('image/')) return cb(new Error('Apenas imagens.'));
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
  console.log('✦ Banco de dados pronto');
}

// ── Limites por plano ─────────────────────────────────────────────────────
const PLAN_LIMITS = { free: 1, pro: Infinity, empresa: Infinity };
const PLAN_FEATURES = {
  free:    { logo: false, download: false },
  pro:     { logo: true,  download: true  },
  empresa: { logo: true,  download: true  },
};

// ── Segurança: Headers ────────────────────────────────────────────────────
app.use(helmet({ contentSecurityPolicy: false }));

// ── CORS ──────────────────────────────────────────────────────────────────
app.use(cors({
  origin: [
    'http://localhost:5500',
    'http://127.0.0.1:5500',
    'https://edutech12323.github.io',
    'null',
  ],
  methods: ['GET', 'POST'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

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

  if (event.type === 'customer.subscription.deleted') {
    const sub      = event.data.object;
    const customer = sub.customer;
    await pool.query('UPDATE users SET plan = $1 WHERE stripe_customer = $2', ['free', customer])
      .catch(err => console.error('Webhook unsub error:', err.message));
  }

  res.json({ received: true });
});

// ── Body parsing (depois do webhook) ─────────────────────────────────────
app.use(express.json({ limit: '10kb' }));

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
function authOptional(req, res, next) {
  const header = req.headers['authorization'];
  if (!header || !header.startsWith('Bearer ')) { req.user = null; return next(); }
  try { req.user = jwt.verify(header.slice(7), process.env.JWT_SECRET); }
  catch { req.user = null; }
  next();
}
function authRequired(req, res, next) {
  const header = req.headers['authorization'];
  if (!header || !header.startsWith('Bearer '))
    return res.status(401).json({ error: 'Token não fornecido.' });
  try { req.user = jwt.verify(header.slice(7), process.env.JWT_SECRET); next(); }
  catch { return res.status(401).json({ error: 'Token inválido ou expirado.' }); }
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

    const token = jwt.sign({ id, email: normalizedEmail, plan: 'free' }, process.env.JWT_SECRET, { expiresIn: '7d' });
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

    const token = jwt.sign({ id: user.id, email: user.email, plan: user.plan }, process.env.JWT_SECRET, { expiresIn: '7d' });
    res.json({ token, user: { name: user.name, email: user.email, plan: user.plan } });
  } catch (err) {
    console.error('Login error:', err.message);
    res.status(500).json({ error: 'Erro ao fazer login.' });
  }
});

// ── POST /checkout ────────────────────────────────────────────────────────
app.post('/checkout', authRequired, async (req, res) => {
  const { plan } = req.body;
  if (!['pro', 'empresa'].includes(plan))
    return res.status(400).json({ error: 'Plano inválido.' });

  const priceId = plan === 'pro'
    ? process.env.STRIPE_PRICE_PRO
    : process.env.STRIPE_PRICE_EMPRESA;

  try {
    const result = await pool.query('SELECT * FROM users WHERE id = $1', [req.user.id]);
    const user   = result.rows[0];
    if (!user) return res.status(404).json({ error: 'Usuário não encontrado.' });

    // Cria ou reutiliza customer no Stripe
    let customerId = user.stripe_customer;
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
      success_url: `https://edutech12323.github.io/siteia?sucesso=1&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url:  `https://edutech12323.github.io/siteia?cancelado=1`,
      metadata: { userId: user.id, plan },
    });

    res.json({ url: session.url });
  } catch (err) {
    console.error('Checkout error:', err.message);
    res.status(500).json({ error: 'Erro ao criar checkout.' });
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

// ── POST /generate ────────────────────────────────────────────────────────
app.post('/generate', generateLimiter, authOptional, upload.single('logo'), async (req, res) => {
  const prompt = req.body?.prompt;
  if (!prompt || typeof prompt !== 'string')
    return res.status(400).json({ error: 'Prompt é obrigatório.' });

  const cleanPrompt = sanitizePrompt(prompt);
  if (!cleanPrompt) return res.status(400).json({ error: 'Prompt contém conteúdo não permitido.' });

  let userPlan = 'free';
  let userRow  = null;

  if (req.user) {
    try {
      const result = await pool.query('SELECT * FROM users WHERE id = $1', [req.user.id]);
      userRow  = result.rows[0];
      userPlan = userRow?.plan || 'free';
      const limit = PLAN_LIMITS[userPlan] ?? 1;
      if (userRow && userRow.generations >= limit)
        return res.status(429).json({ error: 'Limite de gerações atingido. Faça upgrade do plano.' });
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

  const systemPrompt = `Você é um desenvolvedor web expert. Gere um site HTML completo, profissional e bonito.

REGRAS:
- Retorne APENAS o código HTML completo (do <!DOCTYPE html> ao </html>)
- Use CSS inline no <style> — sem arquivos externos
- Design moderno, responsivo e profissional
- Paleta de cores coerente com o negócio
- Inclua seções: hero, serviços/sobre, contato
- Meta tags SEO básicas
- NÃO inclua JavaScript externo
- Comece com <!DOCTYPE html> e termine com </html>${logoInstrucao}`;

  try {
    const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.6-flash:generateContent?key=${process.env.GEMINI_API_KEY}`;

    const geminiRes = await fetch(geminiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents: [{ parts: [{ text: `Crie um site para: ${cleanPrompt}` }] }],
        generationConfig: { maxOutputTokens: 8192, temperature: 0.7 },
      }),
    });

    if (!geminiRes.ok) {
      const errData = await geminiRes.json().catch(() => ({}));
      console.error('Gemini error:', geminiRes.status, errData);
      if (geminiRes.status === 429) return res.status(429).json({ error: 'Limite do Gemini atingido. Tente em instantes.' });
      return res.status(500).json({ error: 'Erro ao chamar o Gemini. Tente novamente.' });
    }

    const geminiData = await geminiRes.json();
    let html = geminiData?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? '';
    if (!html) return res.status(500).json({ error: 'Gemini não retornou conteúdo.' });

    html = html.replace(/^```html\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/, '');
    const start = html.indexOf('<!DOCTYPE');
    const end   = html.lastIndexOf('</html>');
    if (start !== -1 && end !== -1) html = html.slice(start, end + 7);
    if (logoBase64) html = html.split('__LOGO__').join(logoBase64);

    if (req.user) {
      await pool.query('UPDATE users SET generations = generations + 1 WHERE id = $1', [req.user.id])
        .catch(err => console.error('Counter error:', err.message));
    }

    res.json({
      html,
      canDownload: PLAN_FEATURES[userPlan]?.download ?? false,
      plan: userPlan,
    });
  } catch (err) {
    console.error('Generate error:', err.message);
    res.status(500).json({ error: 'Erro ao gerar site. Tente novamente.' });
  }
});

// ── GET /me ───────────────────────────────────────────────────────────────
app.get('/me', authRequired, async (req, res) => {
  try {
    const result = await pool.query('SELECT name, email, plan, generations FROM users WHERE id = $1', [req.user.id]);
    if (!result.rows[0]) return res.status(404).json({ error: 'Usuário não encontrado.' });
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Erro ao buscar usuário.' });
  }
});

// ── GET /plans ────────────────────────────────────────────────────────────
app.get('/plans', (req, res) => {
  res.json({
    free:    { name: 'Grátis',  price: 0,   generations: 1,  logo: false, download: false },
    pro:     { name: 'Pro',     price: 49,  generations: -1, logo: true,  download: true  },
    empresa: { name: 'Empresa', price: 199, generations: -1, logo: true,  download: true  },
  });
});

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
