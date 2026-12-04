/**
 * SITEGEN API
 * Node.js + Express | JWT Auth | Rate Limiting | Google Gemini | PostgreSQL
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

const app  = express();
const PORT = process.env.PORT || 3001;

// ── PostgreSQL ────────────────────────────────────────────────────────────
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false,
});

async function initDB() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id          TEXT PRIMARY KEY,
      name        TEXT NOT NULL,
      email       TEXT UNIQUE NOT NULL,
      hash        TEXT NOT NULL,
      plan        TEXT NOT NULL DEFAULT 'free',
      generations INT  NOT NULL DEFAULT 0,
      created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  console.log('✦ Banco de dados pronto');
}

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

// ── Body parsing ──────────────────────────────────────────────────────────
app.use(express.json({ limit: '10kb' }));

// ── Rate Limiting ─────────────────────────────────────────────────────────
const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  message: { error: 'Muitas requisições. Tente novamente em 15 minutos.' },
  standardHeaders: true,
  legacyHeaders: false,
  validate: { xForwardedForHeader: false },
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: { error: 'Muitas tentativas de login. Tente novamente em 15 minutos.' },
  standardHeaders: true,
  legacyHeaders: false,
  validate: { xForwardedForHeader: false },
});

const generateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  message: { error: 'Limite de gerações atingido. Tente novamente em 1 hora.' },
  standardHeaders: true,
  legacyHeaders: false,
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
  const blocked = [
    /ignore (all |previous |above |prior )?instructions?/gi,
    /system\s*prompt/gi,
    /you are now/gi,
    /act as/gi,
    /jailbreak/gi,
  ];
  for (const p of blocked) if (p.test(text)) return null;
  return text.trim().slice(0, 2000);
}

// ═══════════════════════════════════════════════════════════════════════════
// ROTAS
// ═══════════════════════════════════════════════════════════════════════════

app.get('/health', (req, res) => res.json({ status: 'ok', version: '1.0.0' }));

// ── POST /auth/register ───────────────────────────────────────────────────
app.post('/auth/register', authLimiter, async (req, res) => {
  const { name, email, password } = req.body;

  if (!name || !email || !password)
    return res.status(400).json({ error: 'Nome, e-mail e senha são obrigatórios.' });
  if (!validator.isEmail(email))
    return res.status(400).json({ error: 'E-mail inválido.' });
  if (password.length < 8)
    return res.status(400).json({ error: 'Senha deve ter no mínimo 8 caracteres.' });
  if (name.length > 80)
    return res.status(400).json({ error: 'Nome muito longo.' });

  const normalizedEmail = validator.normalizeEmail(email);

  try {
    const existing = await pool.query('SELECT id FROM users WHERE email = $1', [normalizedEmail]);
    if (existing.rows.length > 0)
      return res.status(409).json({ error: 'E-mail já cadastrado.' });

    const hash = await bcrypt.hash(password, 12);
    const id   = `u_${Date.now()}`;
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

  if (!email || !password)
    return res.status(400).json({ error: 'E-mail e senha são obrigatórios.' });
  if (!validator.isEmail(email))
    return res.status(400).json({ error: 'E-mail inválido.' });

  const normalizedEmail = validator.normalizeEmail(email);

  try {
    const result = await pool.query('SELECT * FROM users WHERE email = $1', [normalizedEmail]);
    const user   = result.rows[0];

    const passwordToCheck = user ? user.hash : '$2b$12$invalidhashforcomparison000000000';
    const match = await bcrypt.compare(password, passwordToCheck);

    if (!user || !match)
      return res.status(401).json({ error: 'Credenciais inválidas.' });

    const token = jwt.sign({ id: user.id, email: user.email, plan: user.plan }, process.env.JWT_SECRET, { expiresIn: '7d' });
    res.json({ token, user: { name: user.name, email: user.email, plan: user.plan } });
  } catch (err) {
    console.error('Login error:', err.message);
    res.status(500).json({ error: 'Erro ao fazer login.' });
  }
});

// ── POST /generate ────────────────────────────────────────────────────────
app.post('/generate', generateLimiter, authOptional, async (req, res) => {
  const { prompt } = req.body;

  if (!prompt || typeof prompt !== 'string')
    return res.status(400).json({ error: 'Prompt é obrigatório.' });

  const cleanPrompt = sanitizePrompt(prompt);
  if (!cleanPrompt)
    return res.status(400).json({ error: 'Prompt contém conteúdo não permitido.' });

  // Limite por plano
  if (req.user) {
    try {
      const result = await pool.query('SELECT * FROM users WHERE id = $1', [req.user.id]);
      const user   = result.rows[0];
      if (user && user.plan === 'free' && user.generations >= 3)
        return res.status(429).json({ error: 'Limite de gerações do plano gratuito atingido. Faça upgrade para o Pro.' });
    } catch (err) {
      console.error('DB check error:', err.message);
    }
  }

  const systemPrompt = `Você é um desenvolvedor web expert. Gere um site HTML completo, profissional e bonito com base na descrição do usuário.

REGRAS:
- Retorne APENAS o código HTML completo (do <!DOCTYPE html> ao </html>)
- Use CSS inline (no <style> dentro do <head>) — sem arquivos externos
- Design moderno, responsivo e profissional
- Use uma paleta de cores coerente com o tipo de negócio
- Inclua seções: hero, serviços/sobre, contato
- Inclua meta tags SEO básicas
- NÃO inclua JavaScript externo
- NÃO inclua comentários ou explicações fora do HTML
- Comece com <!DOCTYPE html> e termine com </html>`;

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
      if (geminiRes.status === 400) return res.status(500).json({ error: 'Chave do Gemini inválida.' });
      if (geminiRes.status === 429) return res.status(429).json({ error: 'Limite do Gemini atingido. Tente em alguns instantes.' });
      return res.status(500).json({ error: 'Erro ao chamar o Gemini. Tente novamente.' });
    }

    const geminiData = await geminiRes.json();
    let html = geminiData?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? '';

    if (!html) return res.status(500).json({ error: 'Gemini não retornou conteúdo.' });

    html = html.replace(/^```html\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/, '');

    const start = html.indexOf('<!DOCTYPE');
    const end   = html.lastIndexOf('</html>');
    if (start !== -1 && end !== -1) html = html.slice(start, end + 7);

    // Incrementa contador no banco
    if (req.user) {
      await pool.query('UPDATE users SET generations = generations + 1 WHERE id = $1', [req.user.id])
        .catch(err => console.error('Counter error:', err.message));
    }

    res.json({ html });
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

// ── 404 ───────────────────────────────────────────────────────────────────
app.use((req, res) => res.status(404).json({ error: 'Rota não encontrada.' }));

// ── Error handler ─────────────────────────────────────────────────────────
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Erro interno do servidor.' });
});

// ── Start ─────────────────────────────────────────────────────────────────
initDB().then(() => {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`\n✦ SiteGen API rodando em http://127.0.0.1:${PORT}`);
    console.log(`  Ambiente: ${process.env.NODE_ENV || 'development'}`);
    if (!process.env.GEMINI_API_KEY) console.warn('\n⚠ GEMINI_API_KEY não definida\n');
    if (!process.env.DATABASE_URL)   console.warn('\n⚠ DATABASE_URL não definida\n');
  });
}).catch(err => {
  console.error('Erro ao conectar no banco:', err.message);
  process.exit(1);
});
