# SiteGen — Crie sites com IA

Site + API completos. Design preto e branco minimalista.

## Estrutura

```
sitegen/
├── frontend/          ← Abrir index.html no navegador
│   ├── index.html
│   ├── css/style.css
│   └── js/app.js
└── api/               ← Servidor Node.js
    ├── server.js
    ├── package.json
    └── .env.example
```

## Requisitos

- [Node.js 18+](https://nodejs.org) — baixe e instale
- Chave da OpenAI — crie em https://platform.openai.com/api-keys

## Como rodar

### 1. API

```bash
cd api
npm install
cp .env.example .env
# Edite .env e coloque sua OPENAI_API_KEY e JWT_SECRET
node server.js
```

API roda em `http://localhost:3001`

### 2. Frontend

Abra `frontend/index.html` no navegador.

> Recomendado: use a extensão **Live Server** do VS Code para evitar erros de CORS com `file://`.

## Segurança implementada

| Proteção | Como |
|---|---|
| Senhas | bcrypt (salt 12) |
| Autenticação | JWT (expira em 7 dias) |
| Brute force | Rate limit: 10 tentativas/15min |
| Geração | Rate limit: 10/hora por IP |
| Headers | Helmet.js |
| Prompt injection | Filtro de padrões maliciosos |
| Body size | Máx 10kb |
| Input | validator.js (email, escape) |
| Timing attack | bcrypt em tempo constante |

## Endpoints

| Método | Rota | Auth | Descrição |
|---|---|---|---|
| GET | /health | — | Status da API |
| POST | /auth/register | — | Criar conta |
| POST | /auth/login | — | Login |
| GET | /me | ✓ | Dados do usuário |
| POST | /generate | Opcional | Gerar site com IA |

## Variáveis de ambiente

| Variável | Obrigatória | Descrição |
|---|---|---|
| OPENAI_API_KEY | ✓ | Chave da OpenAI |
| JWT_SECRET | ✓ | Segredo para tokens (mín. 32 chars) |
| PORT | — | Porta da API (padrão: 3001) |
| NODE_ENV | — | development / production |
