require('dotenv').config();
const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
const { Pool } = require('pg');

const { LOGIN_USUARIO, LOGIN_SENHA, SEGREDO, ALLOWED_ORIGIN, NODE_ENV, DATABASE_SSL } = process.env;
const PROD = NODE_ENV === 'production';
const PORT = process.env.PORT || 3000;

if (!SEGREDO) { console.error('Preencha SEGREDO no .env'); process.exit(1); }
if (PROD && SEGREDO.length < 24) { console.error('Em produção, o SEGREDO precisa ter 24 caracteres ou mais'); process.exit(1); }
if (PROD && !ALLOWED_ORIGIN) { console.error('Em produção, preencha ALLOWED_ORIGIN com o endereço do site'); process.exit(1); }

const app = express();
const db = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
});

if (process.env.TRUST_PROXY) app.set('trust proxy', 1);
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' });
  if (PROD) res.set('Strict-Transport-Security', 'max-age=31536000');
  next();
});
app.use(cors({ origin: ALLOWED_ORIGIN ? ALLOWED_ORIGIN.split(',').map(s => s.trim()) : true }));
app.use(express.json({ limit: '15mb' }));

const falha = (res, msg, cod = 400) => res.status(cod).json({ erro: msg });

async function transacao(fn) {
  const c = await db.connect();
  try {
    await c.query('BEGIN');
    const r = await fn(c);
    await c.query('COMMIT');
    return r;
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

// ---------- Banco: cria o que faltar (pode rodar quantas vezes quiser) ----------
const MIGRACAO = `
CREATE TABLE IF NOT EXISTS clientes (id SERIAL PRIMARY KEY, nome TEXT NOT NULL, telefone TEXT);
CREATE TABLE IF NOT EXISTS servicos (
  id SERIAL PRIMARY KEY, cliente_id INT NOT NULL REFERENCES clientes(id), descricao TEXT NOT NULL,
  valor NUMERIC(10,2), status TEXT NOT NULL DEFAULT 'aguardando',
  data_entrada DATE NOT NULL DEFAULT CURRENT_DATE, data_saida DATE);
ALTER TABLE servicos ADD COLUMN IF NOT EXISTS detalhes TEXT;
ALTER TABLE servicos ADD COLUMN IF NOT EXISTS entregue_em TIMESTAMP;
ALTER TABLE servicos ADD COLUMN IF NOT EXISTS prazo DATE;
ALTER TABLE servicos ADD COLUMN IF NOT EXISTS numero INT;
UPDATE servicos s SET numero = x.n
  FROM (SELECT id, ROW_NUMBER() OVER (PARTITION BY cliente_id ORDER BY id) AS n FROM servicos) x
  WHERE x.id = s.id AND s.numero IS NULL;

CREATE TABLE IF NOT EXISTS contas_fixas (
  id SERIAL PRIMARY KEY, categoria TEXT NOT NULL, nome TEXT, descricao TEXT NOT NULL,
  valor NUMERIC(10,2) NOT NULL, dia INT NOT NULL CHECK (dia BETWEEN 1 AND 31), ativo BOOLEAN NOT NULL DEFAULT TRUE);
CREATE TABLE IF NOT EXISTS pagamentos (
  id SERIAL PRIMARY KEY, categoria TEXT NOT NULL, nome TEXT, descricao TEXT NOT NULL,
  valor NUMERIC(10,2) NOT NULL, vencimento DATE, pago BOOLEAN NOT NULL DEFAULT FALSE,
  pago_em TIMESTAMP, forma TEXT);
ALTER TABLE pagamentos ADD COLUMN IF NOT EXISTS fixa_id INT REFERENCES contas_fixas(id) ON DELETE SET NULL;
ALTER TABLE pagamentos ADD COLUMN IF NOT EXISTS competencia DATE;
CREATE UNIQUE INDEX IF NOT EXISTS pagamentos_fixa_mes ON pagamentos (fixa_id, competencia);
CREATE TABLE IF NOT EXISTS fixas_puladas (
  fixa_id INT NOT NULL REFERENCES contas_fixas(id) ON DELETE CASCADE, competencia DATE NOT NULL,
  PRIMARY KEY (fixa_id, competencia));

CREATE TABLE IF NOT EXISTS movimentacoes (
  id SERIAL PRIMARY KEY, servico_id INT REFERENCES servicos(id),
  tipo TEXT NOT NULL CHECK (tipo IN ('entrada', 'saida')), descricao TEXT,
  valor NUMERIC(10,2) NOT NULL, data DATE NOT NULL DEFAULT CURRENT_DATE);
ALTER TABLE movimentacoes ADD COLUMN IF NOT EXISTS forma_pagamento TEXT;
ALTER TABLE movimentacoes ADD COLUMN IF NOT EXISTS criado_em TIMESTAMP;
ALTER TABLE movimentacoes ALTER COLUMN criado_em SET DEFAULT LOCALTIMESTAMP;
ALTER TABLE movimentacoes ADD COLUMN IF NOT EXISTS categoria TEXT;
ALTER TABLE movimentacoes ADD COLUMN IF NOT EXISTS detalhes TEXT;
ALTER TABLE movimentacoes ADD COLUMN IF NOT EXISTS nome TEXT;
ALTER TABLE movimentacoes ADD COLUMN IF NOT EXISTS pagamento_id INT REFERENCES pagamentos(id) ON DELETE CASCADE;

CREATE TABLE IF NOT EXISTS fotos (
  id SERIAL PRIMARY KEY, servico_id INT NOT NULL REFERENCES servicos(id) ON DELETE CASCADE,
  imagem TEXT NOT NULL, legenda TEXT);
CREATE TABLE IF NOT EXISTS lembretes (
  id SERIAL PRIMARY KEY, texto TEXT NOT NULL, feito BOOLEAN NOT NULL DEFAULT FALSE);

CREATE TABLE IF NOT EXISTS orcamentos (
  id SERIAL PRIMARY KEY, cliente_id INT NOT NULL REFERENCES clientes(id), numero INT,
  descricao TEXT NOT NULL, detalhes TEXT, valor NUMERIC(10,2), prazo DATE, validade DATE,
  status TEXT NOT NULL DEFAULT 'aberto', servico_id INT REFERENCES servicos(id) ON DELETE SET NULL,
  criado_em DATE NOT NULL DEFAULT CURRENT_DATE);
CREATE TABLE IF NOT EXISTS estoque (
  id SERIAL PRIMARY KEY, nome TEXT NOT NULL, unidade TEXT NOT NULL DEFAULT 'un',
  quantidade NUMERIC(10,2) NOT NULL DEFAULT 0, minimo NUMERIC(10,2) NOT NULL DEFAULT 0);

CREATE TABLE IF NOT EXISTS usuarios (
  id SERIAL PRIMARY KEY, usuario TEXT UNIQUE NOT NULL, nome TEXT, senha_hash TEXT NOT NULL,
  perfil TEXT NOT NULL DEFAULT 'funcionario' CHECK (perfil IN ('admin', 'funcionario')),
  ativo BOOLEAN NOT NULL DEFAULT TRUE);
CREATE TABLE IF NOT EXISTS auditoria (
  id SERIAL PRIMARY KEY, quando TIMESTAMP NOT NULL DEFAULT LOCALTIMESTAMP,
  usuario TEXT, acao TEXT, caminho TEXT);
DELETE FROM auditoria WHERE quando < LOCALTIMESTAMP - INTERVAL '180 days';
`;

// ---------- Senhas, token e login ----------
const hashSenha = s => {
  const sal = crypto.randomBytes(16).toString('hex');
  return `${sal}:${crypto.scryptSync(s, sal, 64).toString('hex')}`;
};
const confereSenha = (s, h) => {
  const [sal, chave] = String(h).split(':');
  const a = Buffer.from(chave || '', 'hex');
  const b = crypto.scryptSync(String(s), sal || '', 64);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};
const assinar = t => crypto.createHmac('sha256', SEGREDO).update(t).digest('base64url');

function gerarToken(u) {
  const corpo = Buffer.from(JSON.stringify({ id: u.id, exp: Date.now() + 12 * 60 * 60 * 1000 })).toString('base64url');
  return `${corpo}.${assinar(corpo)}`;
}
function lerToken(token) {
  const [corpo, sig] = String(token || '').split('.');
  if (!corpo || !sig) return null;
  const esperado = assinar(corpo);
  if (sig.length !== esperado.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(esperado))) return null;
  try {
    const d = JSON.parse(Buffer.from(corpo, 'base64url').toString());
    return d.exp > Date.now() ? d : null;
  } catch { return null; }
}

const tentativas = new Map();
const bloqueado = k => (tentativas.get(k)?.ate ?? 0) > Date.now();
function registrarFalha(k) {
  const t = tentativas.get(k) ?? { n: 0, ate: 0 };
  if (++t.n >= 5) { t.ate = Date.now() + 15 * 60 * 1000; t.n = 0; }
  tentativas.set(k, t);
}

app.post('/login', async (req, res) => {
  const usuario = String(req.body?.usuario ?? '').trim().toLowerCase();
  const senha = String(req.body?.senha ?? '');
  const chaves = [`ip:${req.ip}`, `u:${usuario}`];
  if (chaves.some(bloqueado)) return falha(res, 'Muitas tentativas. Tente de novo em 15 minutos.', 429);

  const { rows: [u] } = await db.query('SELECT * FROM usuarios WHERE usuario=$1 AND ativo', [usuario]);
  const ok = confereSenha(senha, u?.senha_hash ?? 'x:00');
  if (!u || !ok) {
    chaves.forEach(registrarFalha);
    return falha(res, 'Usuário ou senha incorretos', 401);
  }
  chaves.forEach(k => tentativas.delete(k));
  res.json({ token: gerarToken(u), usuario: { id: u.id, nome: u.nome || u.usuario, perfil: u.perfil } });
});

// Tudo abaixo exige login
app.use(async (req, res, next) => {
  const d = lerToken((req.headers.authorization || '').replace('Bearer ', ''));
  if (!d) return falha(res, 'Faça login', 401);
  const { rows: [u] } = await db.query('SELECT id, usuario, nome, perfil FROM usuarios WHERE id=$1 AND ativo', [d.id]);
  if (!u) return falha(res, 'Faça login', 401);
  req.user = u;
  next();
});

// Histórico de quem mexeu em quê
app.use((req, res, next) => {
  if (req.method !== 'GET') {
    res.on('finish', () => {
      if (res.statusCode < 400)
        db.query('INSERT INTO auditoria (usuario, acao, caminho) VALUES ($1,$2,$3)',
          [req.user.usuario, req.method, req.originalUrl.split('?')[0]]).catch(() => {});
    });
  }
  next();
});

app.get('/eu', (req, res) => res.json({ id: req.user.id, nome: req.user.nome || req.user.usuario, perfil: req.user.perfil }));

app.post('/minha-senha', async (req, res) => {
  const { atual, nova } = req.body || {};
  if (String(nova ?? '').length < 8) return falha(res, 'A nova senha precisa ter 8 caracteres ou mais');
  const { rows: [u] } = await db.query('SELECT senha_hash FROM usuarios WHERE id=$1', [req.user.id]);
  if (!confereSenha(atual ?? '', u.senha_hash)) return falha(res, 'Senha atual incorreta', 403);
  await db.query('UPDATE usuarios SET senha_hash=$1 WHERE id=$2', [hashSenha(nova), req.user.id]);
  res.sendStatus(204);
});

// Somente administrador
const soAdmin = (req, res, next) =>
  req.user.perfil === 'admin' ? next() : falha(res, 'Você não tem permissão para isso', 403);
app.use(['/movimentacoes', '/pagamentos', '/contas-fixas', '/usuarios', '/auditoria', '/relatorios'], soAdmin);

// ---------- Usuários ----------
app.get('/usuarios', async (req, res) => {
  const { rows } = await db.query('SELECT id, usuario, nome, perfil, ativo FROM usuarios ORDER BY usuario');
  res.json(rows);
});
app.post('/usuarios', async (req, res) => {
  const usuario = String(req.body?.usuario ?? '').trim().toLowerCase();
  const { nome, senha, perfil } = req.body || {};
  if (!/^[a-z0-9._-]{3,30}$/.test(usuario)) return falha(res, 'Usuário: 3 a 30 letras minúsculas, números, ponto, traço ou sublinhado');
  if (String(senha ?? '').length < 8) return falha(res, 'A senha precisa ter 8 caracteres ou mais');
  if (!['admin', 'funcionario'].includes(perfil)) return falha(res, 'Escolha o perfil');
  try {
    await db.query('INSERT INTO usuarios (usuario, nome, senha_hash, perfil) VALUES ($1,$2,$3,$4)',
      [usuario, nome, hashSenha(senha), perfil]);
  } catch (e) {
    if (e.code === '23505') return falha(res, 'Já existe um usuário com esse nome', 409);
    throw e;
  }
  res.sendStatus(201);
});
app.put('/usuarios/:id', async (req, res) => {
  const { nome, perfil, ativo, senha } = req.body || {};
  if (!['admin', 'funcionario'].includes(perfil)) return falha(res, 'Escolha o perfil');
  if (Number(req.params.id) === req.user.id && (ativo === false || perfil !== 'admin'))
    return falha(res, 'Você não pode tirar o seu próprio acesso de administrador');
  if (senha && String(senha).length < 8) return falha(res, 'A senha precisa ter 8 caracteres ou mais');
  await db.query(`UPDATE usuarios SET nome=$1, perfil=$2, ativo=$3,
    senha_hash = COALESCE($4, senha_hash) WHERE id=$5`,
    [nome, perfil, ativo !== false, senha ? hashSenha(senha) : null, req.params.id]);
  res.sendStatus(204);
});
app.get('/auditoria', async (req, res) => {
  const { rows } = await db.query(`SELECT id, usuario, acao, caminho,
    to_char(quando, 'DD/MM/YYYY HH24:MI') AS quando FROM auditoria ORDER BY id DESC LIMIT 200`);
  res.json(rows);
});

// ---------- Clientes ----------
app.get('/clientes', async (req, res) => {
  const { rows } = await db.query('SELECT * FROM clientes ORDER BY nome');
  res.json(rows);
});
app.post('/clientes', async (req, res) => {
  const { nome, telefone } = req.body || {};
  if (!nome?.trim()) return falha(res, 'Informe o nome');
  await db.query('INSERT INTO clientes (nome, telefone) VALUES ($1, $2)', [nome.trim(), telefone]);
  res.sendStatus(201);
});
app.put('/clientes/:id', async (req, res) => {
  const { nome, telefone } = req.body || {};
  if (!nome?.trim()) return falha(res, 'Informe o nome');
  await db.query('UPDATE clientes SET nome=$1, telefone=$2 WHERE id=$3', [nome.trim(), telefone, req.params.id]);
  res.sendStatus(204);
});
app.delete('/clientes/:id', async (req, res) => {
  try {
    await db.query('DELETE FROM clientes WHERE id=$1', [req.params.id]);
    res.sendStatus(204);
  } catch (e) {
    if (e.code !== '23503') throw e;
    falha(res, 'Cliente tem pedidos ou orçamentos cadastrados', 409);
  }
});

// ---------- Pedidos (serviços) ----------
app.get('/servicos', async (req, res) => {
  const { rows } = await db.query(`
    SELECT s.id, s.numero, s.cliente_id, c.nome AS cliente, c.telefone, s.descricao, s.detalhes, s.valor, s.status,
      to_char(s.prazo, 'DD/MM/YYYY') AS prazo, to_char(s.prazo, 'YYYY-MM-DD') AS prazo_iso,
      to_char(s.data_entrada, 'DD/MM/YYYY') AS entrada,
      to_char(s.entregue_em, 'DD/MM/YYYY HH24:MI') AS entregue,
      r.recebido, (COALESCE(s.valor, 0) > 0 AND r.recebido >= s.valor) AS pago
    FROM servicos s
    JOIN clientes c ON c.id = s.cliente_id
    CROSS JOIN LATERAL (SELECT COALESCE(SUM(m.valor), 0) AS recebido FROM movimentacoes m
                        WHERE m.servico_id = s.id AND m.tipo = 'entrada') r
    ORDER BY s.id DESC`);
  res.json(rows);
});

app.get('/servicos/:id/fotos', async (req, res) => {
  const { rows } = await db.query('SELECT imagem, legenda FROM fotos WHERE servico_id=$1 ORDER BY id', [req.params.id]);
  res.json(rows);
});

const PROXIMO_NUMERO = 'SELECT COALESCE(MAX(numero), 0) + 1 FROM servicos WHERE cliente_id = $1::int';

async function salvarServico(req, res) {
  const { cliente_id, descricao, detalhes, valor, prazo, fotos = [] } = req.body || {};
  if (!cliente_id || !descricao?.trim()) return falha(res, 'Informe cliente e descrição');
  await transacao(async c => {
    let id = req.params.id;
    const dados = [cliente_id, descricao.trim(), detalhes, valor || null, prazo || null];
    if (id) {
      await c.query(`UPDATE servicos SET descricao=$2, detalhes=$3, valor=$4, prazo=$5,
        numero = CASE WHEN cliente_id = $1::int THEN numero ELSE (${PROXIMO_NUMERO}) END,
        cliente_id = $1::int WHERE id=$6`, [...dados, id]);
      await c.query('DELETE FROM fotos WHERE servico_id=$1', [id]);
    } else {
      const r = await c.query(`INSERT INTO servicos (cliente_id, descricao, detalhes, valor, prazo, numero)
        VALUES ($1::int,$2,$3,$4,$5,(${PROXIMO_NUMERO})) RETURNING id`, dados);
      id = r.rows[0].id;
    }
    for (const f of fotos)
      await c.query('INSERT INTO fotos (servico_id, imagem, legenda) VALUES ($1,$2,$3)', [id, f.imagem, f.legenda]);
  });
  res.sendStatus(req.params.id ? 204 : 201);
}
app.post('/servicos', salvarServico);
app.put('/servicos/:id', salvarServico);

app.patch('/servicos/:id', async (req, res) => {
  if (!['aguardando', 'em andamento', 'pronto'].includes(req.body?.status)) return falha(res, 'Situação inválida');
  await db.query('UPDATE servicos SET status=$1 WHERE id=$2', [req.body.status, req.params.id]);
  res.sendStatus(204);
});

const restanteDe = async (c, s) => {
  const { rows: [r] } = await c.query(
    "SELECT COALESCE(SUM(valor), 0) AS t FROM movimentacoes WHERE servico_id=$1 AND tipo='entrada'", [s.id]);
  return Number(s.valor ?? 0) - Number(r.t);
};
const reais = v => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

// Receber um valor (sinal, parcela ou o restante)
app.post('/servicos/:id/receber', async (req, res) => {
  const valor = Number(req.body?.valor);
  if (!(valor > 0)) return falha(res, 'Informe o valor recebido');
  const erro = await transacao(async c => {
    const { rows: [s] } = await c.query('SELECT * FROM servicos WHERE id=$1 FOR UPDATE', [req.params.id]);
    if (!s) return 'Pedido não encontrado';
    if (!(Number(s.valor) > 0)) return 'Informe o valor do pedido antes de receber';
    const restante = await restanteDe(c, s);
    if (valor > restante + 0.005) return `O valor é maior que o restante (${reais(restante)})`;
    await c.query(`INSERT INTO movimentacoes (servico_id, tipo, descricao, valor, forma_pagamento)
      VALUES ($1,'entrada',$2,$3,$4)`, [s.id, s.descricao, valor, req.body.forma]);
  });
  if (erro) return falha(res, erro);
  res.sendStatus(204);
});

// Dar baixa: marca como entregue e, se receber != false, recebe o que falta
app.post('/servicos/:id/baixa', async (req, res) => {
  const receber = req.body?.receber !== false;
  const erro = await transacao(async c => {
    const { rows: [s] } = await c.query('SELECT * FROM servicos WHERE id=$1 FOR UPDATE', [req.params.id]);
    if (!s) return 'Pedido não encontrado';
    if (receber) {
      if (!(Number(s.valor) > 0)) return 'Informe o valor do pedido antes de dar baixa';
      const restante = await restanteDe(c, s);
      if (restante > 0.005)
        await c.query(`INSERT INTO movimentacoes (servico_id, tipo, descricao, valor, forma_pagamento)
          VALUES ($1,'entrada',$2,$3,$4)`, [s.id, s.descricao, restante.toFixed(2), req.body?.forma]);
    }
    await c.query(`UPDATE servicos SET status='entregue', data_saida=COALESCE(data_saida, CURRENT_DATE),
      entregue_em=COALESCE(entregue_em, LOCALTIMESTAMP) WHERE id=$1`, [s.id]);
  });
  if (erro) return falha(res, erro);
  res.sendStatus(204);
});

// Excluir pedido apaga também os pagamentos dele (o saldo é recalculado)
app.delete('/servicos/:id', async (req, res) => {
  await transacao(async c => {
    await c.query('DELETE FROM movimentacoes WHERE servico_id=$1', [req.params.id]);
    await c.query('DELETE FROM servicos WHERE id=$1', [req.params.id]);
  });
  res.sendStatus(204);
});

// ---------- Orçamentos ----------
const SELECT_ORC = `
  SELECT o.id, o.numero, o.cliente_id, c.nome AS cliente, c.telefone, o.descricao, o.detalhes, o.valor, o.status,
    to_char(o.prazo, 'DD/MM/YYYY') AS prazo, to_char(o.prazo, 'YYYY-MM-DD') AS prazo_iso,
    to_char(o.validade, 'DD/MM/YYYY') AS validade, to_char(o.validade, 'YYYY-MM-DD') AS validade_iso,
    to_char(o.criado_em, 'DD/MM/YYYY') AS criado, s.numero AS pedido
  FROM orcamentos o JOIN clientes c ON c.id = o.cliente_id LEFT JOIN servicos s ON s.id = o.servico_id`;

app.get('/orcamentos', async (req, res) => {
  const { rows } = await db.query(`${SELECT_ORC} WHERE ($1::int IS NULL OR o.cliente_id = $1::int) ORDER BY o.id DESC`,
    [req.query.cliente_id || null]);
  res.json(rows);
});

async function salvarOrcamento(req, res) {
  const { cliente_id, descricao, detalhes, valor, prazo, validade } = req.body || {};
  if (!cliente_id || !descricao?.trim()) return falha(res, 'Informe cliente e descrição');
  const dados = [cliente_id, descricao.trim(), detalhes, valor || null, prazo || null, validade || null];
  if (req.params.id) {
    await db.query(`UPDATE orcamentos SET descricao=$2, detalhes=$3, valor=$4, prazo=$5, validade=$6
      WHERE id=$7 AND status='aberto' AND cliente_id=$1::int`, [...dados, req.params.id]);
    return res.sendStatus(204);
  }
  await db.query(`INSERT INTO orcamentos (cliente_id, descricao, detalhes, valor, prazo, validade, numero)
    VALUES ($1::int,$2,$3,$4,$5,$6,(SELECT COALESCE(MAX(numero), 0) + 1 FROM orcamentos WHERE cliente_id = $1::int))`, dados);
  res.sendStatus(201);
}
app.post('/orcamentos', salvarOrcamento);
app.put('/orcamentos/:id', salvarOrcamento);

app.post('/orcamentos/:id/aprovar', async (req, res) => {
  const r = await transacao(async c => {
    const { rows: [o] } = await c.query('SELECT * FROM orcamentos WHERE id=$1 FOR UPDATE', [req.params.id]);
    if (!o) return { erro: 'Orçamento não encontrado' };
    if (o.status !== 'aberto') return { erro: 'Este orçamento já foi respondido' };
    const { rows: [s] } = await c.query(`INSERT INTO servicos (cliente_id, descricao, detalhes, valor, prazo, numero)
      VALUES ($1::int,$2,$3,$4,$5,(${PROXIMO_NUMERO})) RETURNING id, numero`,
      [o.cliente_id, o.descricao, o.detalhes, o.valor, o.prazo]);
    await c.query("UPDATE orcamentos SET status='aprovado', servico_id=$1 WHERE id=$2", [s.id, o.id]);
    return { pedido: s.numero };
  });
  if (r.erro) return falha(res, r.erro);
  res.json(r);
});
app.post('/orcamentos/:id/recusar', async (req, res) => {
  await db.query("UPDATE orcamentos SET status='recusado' WHERE id=$1 AND status='aberto'", [req.params.id]);
  res.sendStatus(204);
});
app.delete('/orcamentos/:id', async (req, res) => {
  await db.query('DELETE FROM orcamentos WHERE id=$1', [req.params.id]);
  res.sendStatus(204);
});

// ---------- Estoque ----------
app.get('/estoque', async (req, res) => {
  const { rows } = await db.query('SELECT * FROM estoque ORDER BY nome');
  res.json(rows);
});
async function salvarEstoque(req, res) {
  const { nome, unidade, quantidade, minimo } = req.body || {};
  if (!nome?.trim()) return falha(res, 'Informe o nome do item');
  if (Number(minimo ?? 0) < 0 || Number(quantidade ?? 0) < 0) return falha(res, 'Os valores não podem ser negativos');
  if (req.params.id) {
    await db.query('UPDATE estoque SET nome=$1, unidade=$2, minimo=$3 WHERE id=$4',
      [nome.trim(), unidade || 'un', minimo || 0, req.params.id]);
    return res.sendStatus(204);
  }
  await db.query('INSERT INTO estoque (nome, unidade, quantidade, minimo) VALUES ($1,$2,$3,$4)',
    [nome.trim(), unidade || 'un', quantidade || 0, minimo || 0]);
  res.sendStatus(201);
}
app.post('/estoque', salvarEstoque);
app.put('/estoque/:id', salvarEstoque);
app.post('/estoque/:id/ajuste', async (req, res) => {
  const delta = Number(req.body?.delta);
  if (!delta) return falha(res, 'Informe a quantidade');
  const { rowCount } = await db.query(
    'UPDATE estoque SET quantidade = quantidade + $1 WHERE id=$2 AND quantidade + $1 >= 0', [delta, req.params.id]);
  if (!rowCount) return falha(res, 'Não há essa quantidade em estoque');
  res.sendStatus(204);
});
app.delete('/estoque/:id', async (req, res) => {
  await db.query('DELETE FROM estoque WHERE id=$1', [req.params.id]);
  res.sendStatus(204);
});

// ---------- Financeiro ----------
app.get('/movimentacoes', async (req, res) => {
  const mes = /^\d{4}-\d{2}$/.test(req.query.mes ?? '') ? req.query.mes : null;
  const { rows } = await db.query(`
    SELECT m.id, m.tipo, m.descricao, m.valor, m.forma_pagamento, m.categoria, m.detalhes, m.nome,
      c.id AS cliente_id, c.nome AS cliente,
      COALESCE(to_char(m.criado_em, 'DD/MM/YYYY HH24:MI'), to_char(m.data, 'DD/MM/YYYY')) AS dia
    FROM movimentacoes m
    LEFT JOIN servicos s ON s.id = m.servico_id
    LEFT JOIN clientes c ON c.id = s.cliente_id
    WHERE ($1::text IS NULL OR to_char(m.data, 'YYYY-MM') = $1)
    ORDER BY m.id DESC`, [mes]);
  res.json(rows);
});
async function salvarMov(req, res) {
  const { tipo, categoria, nome, descricao, detalhes, valor } = req.body || {};
  if (!['entrada', 'saida'].includes(tipo) || !categoria?.trim() || !descricao?.trim() || !(Number(valor) > 0))
    return falha(res, 'Informe tipo, grupo, item e valor');
  const dados = [tipo, categoria.trim(), descricao.trim(), detalhes, valor, nome];
  if (req.params.id)
    await db.query(`UPDATE movimentacoes SET tipo=$1, categoria=$2, descricao=$3, detalhes=$4, valor=$5, nome=$6
      WHERE id=$7`, [...dados, req.params.id]);
  else
    await db.query(`INSERT INTO movimentacoes (tipo, categoria, descricao, detalhes, valor, nome)
      VALUES ($1,$2,$3,$4,$5,$6)`, dados);
  res.sendStatus(req.params.id ? 204 : 201);
}
app.post('/movimentacoes', salvarMov);
app.put('/movimentacoes/:id', salvarMov);
// Excluir uma saída que veio de um pagamento faz o pagamento voltar a "a pagar"
app.delete('/movimentacoes/:id', async (req, res) => {
  await transacao(async c => {
    await c.query(`UPDATE pagamentos SET pago=FALSE, pago_em=NULL, forma=NULL
      WHERE id = (SELECT pagamento_id FROM movimentacoes WHERE id=$1)`, [req.params.id]);
    await c.query('DELETE FROM movimentacoes WHERE id=$1', [req.params.id]);
  });
  res.sendStatus(204);
});

// ---------- Pagamentos (contas a pagar) e contas fixas ----------
async function gerarFixas() {
  await db.query(`
    INSERT INTO pagamentos (categoria, nome, descricao, valor, vencimento, fixa_id, competencia)
    SELECT f.categoria, f.nome, f.descricao, f.valor,
      date_trunc('month', CURRENT_DATE)::date + (LEAST(f.dia,
        EXTRACT(day FROM date_trunc('month', CURRENT_DATE) + INTERVAL '1 month' - INTERVAL '1 day')::int) - 1),
      f.id, date_trunc('month', CURRENT_DATE)::date
    FROM contas_fixas f
    WHERE f.ativo AND NOT EXISTS (SELECT 1 FROM fixas_puladas p
      WHERE p.fixa_id = f.id AND p.competencia = date_trunc('month', CURRENT_DATE)::date)
    ON CONFLICT (fixa_id, competencia) DO NOTHING`);
}

app.get('/pagamentos', async (req, res) => {
  await gerarFixas();
  const { rows } = await db.query(`
    SELECT id, categoria, nome, descricao, valor, pago, forma, fixa_id,
      to_char(vencimento, 'DD/MM/YYYY') AS venc, to_char(vencimento, 'YYYY-MM-DD') AS venc_iso,
      to_char(pago_em, 'DD/MM/YYYY HH24:MI') AS pago_data
    FROM pagamentos ORDER BY pago, vencimento NULLS LAST, id DESC`);
  res.json(rows);
});

async function salvarPagamento(req, res) {
  const { categoria, nome, descricao, valor, vencimento } = req.body || {};
  if (!categoria?.trim() || !descricao?.trim() || !(Number(valor) > 0)) return falha(res, 'Informe grupo, descrição e valor');
  const dados = [categoria.trim(), nome, descricao.trim(), valor, vencimento || null];
  await transacao(async c => {
    if (req.params.id) {
      await c.query('UPDATE pagamentos SET categoria=$1, nome=$2, descricao=$3, valor=$4, vencimento=$5 WHERE id=$6', [...dados, req.params.id]);
      await c.query('UPDATE movimentacoes SET categoria=$1, nome=$2, descricao=$3, valor=$4 WHERE pagamento_id=$5',
        [dados[0], dados[1], dados[2], dados[3], req.params.id]);
    } else {
      await c.query('INSERT INTO pagamentos (categoria, nome, descricao, valor, vencimento) VALUES ($1,$2,$3,$4,$5)', dados);
    }
  });
  res.sendStatus(req.params.id ? 204 : 201);
}
app.post('/pagamentos', salvarPagamento);
app.put('/pagamentos/:id', salvarPagamento);

app.post('/pagamentos/:id/pagar', async (req, res) => {
  const erro = await transacao(async c => {
    const { rows: [p] } = await c.query('SELECT * FROM pagamentos WHERE id=$1 FOR UPDATE', [req.params.id]);
    if (!p) return 'Pagamento não encontrado';
    if (p.pago) return 'Este pagamento já foi feito';
    await c.query('UPDATE pagamentos SET pago=TRUE, pago_em=LOCALTIMESTAMP, forma=$2 WHERE id=$1', [p.id, req.body?.forma]);
    await c.query(`INSERT INTO movimentacoes (tipo, categoria, nome, descricao, valor, forma_pagamento, pagamento_id)
      VALUES ('saida',$1,$2,$3,$4,$5,$6)`, [p.categoria, p.nome, p.descricao, p.valor, req.body?.forma, p.id]);
  });
  if (erro) return falha(res, erro);
  res.sendStatus(204);
});
app.post('/pagamentos/:id/desfazer', async (req, res) => {
  await transacao(async c => {
    await c.query('DELETE FROM movimentacoes WHERE pagamento_id=$1', [req.params.id]);
    await c.query('UPDATE pagamentos SET pago=FALSE, pago_em=NULL, forma=NULL WHERE id=$1', [req.params.id]);
  });
  res.sendStatus(204);
});
app.delete('/pagamentos/:id', async (req, res) => {
  await transacao(async c => {
    // uma conta fixa excluída neste mês não é criada de novo
    await c.query(`INSERT INTO fixas_puladas SELECT fixa_id, competencia FROM pagamentos
      WHERE id=$1 AND fixa_id IS NOT NULL ON CONFLICT DO NOTHING`, [req.params.id]);
    await c.query('DELETE FROM pagamentos WHERE id=$1', [req.params.id]);
  });
  res.sendStatus(204);
});

app.get('/contas-fixas', async (req, res) => {
  const { rows } = await db.query('SELECT * FROM contas_fixas ORDER BY ativo DESC, dia, descricao');
  res.json(rows);
});
async function salvarFixa(req, res) {
  const { categoria, nome, descricao, valor, dia } = req.body || {};
  if (!categoria?.trim() || !descricao?.trim() || !(Number(valor) > 0) || !(dia >= 1 && dia <= 31))
    return falha(res, 'Informe grupo, descrição, valor e dia do vencimento (1 a 31)');
  const dados = [categoria.trim(), nome, descricao.trim(), valor, dia];
  if (req.params.id)
    await db.query('UPDATE contas_fixas SET categoria=$1, nome=$2, descricao=$3, valor=$4, dia=$5 WHERE id=$6', [...dados, req.params.id]);
  else
    await db.query('INSERT INTO contas_fixas (categoria, nome, descricao, valor, dia) VALUES ($1,$2,$3,$4,$5)', dados);
  res.sendStatus(req.params.id ? 204 : 201);
}
app.post('/contas-fixas', salvarFixa);
app.put('/contas-fixas/:id', salvarFixa);
app.patch('/contas-fixas/:id', async (req, res) => {
  await db.query('UPDATE contas_fixas SET ativo=$1 WHERE id=$2', [!!req.body?.ativo, req.params.id]);
  res.sendStatus(204);
});
app.delete('/contas-fixas/:id', async (req, res) => {
  await db.query('DELETE FROM contas_fixas WHERE id=$1', [req.params.id]);
  res.sendStatus(204);
});

// ---------- Painel inicial ----------
app.get('/painel', async (req, res) => {
  await gerarFixas();
  const admin = req.user.perfil === 'admin';
  const um = async (sql) => (await db.query(sql)).rows;

  const [pedidos, [contagem], estoque] = await Promise.all([
    um(`SELECT s.id, s.numero, s.cliente_id, c.nome AS cliente, s.descricao, s.status,
          to_char(s.prazo, 'DD/MM/YYYY') AS prazo, (s.prazo - CURRENT_DATE) AS dias
        FROM servicos s JOIN clientes c ON c.id = s.cliente_id
        WHERE s.status NOT IN ('pronto', 'entregue') AND s.prazo IS NOT NULL AND s.prazo <= CURRENT_DATE + 7
        ORDER BY s.prazo, s.id LIMIT 30`),
    um(`SELECT COUNT(*) FILTER (WHERE status NOT IN ('pronto', 'entregue')) AS abertos,
               COUNT(*) FILTER (WHERE status = 'pronto') AS prontos FROM servicos`),
    um('SELECT id, nome, unidade, quantidade, minimo FROM estoque WHERE quantidade <= minimo ORDER BY nome'),
  ]);
  const painel = { pedidos, abertos: Number(contagem.abertos), prontos: Number(contagem.prontos), estoque };

  if (admin) {
    const [contas, [mes], [receber]] = await Promise.all([
      um(`SELECT id, categoria, nome, descricao, valor, to_char(vencimento, 'DD/MM/YYYY') AS venc,
            (vencimento - CURRENT_DATE) AS dias
          FROM pagamentos WHERE NOT pago AND vencimento IS NOT NULL AND vencimento <= CURRENT_DATE + 7
          ORDER BY vencimento, id LIMIT 30`),
      um(`SELECT COALESCE(SUM(valor) FILTER (WHERE tipo = 'entrada'), 0) AS entradas,
                 COALESCE(SUM(valor) FILTER (WHERE tipo = 'saida'), 0) AS saidas
          FROM movimentacoes WHERE date_trunc('month', data) = date_trunc('month', CURRENT_DATE)`),
      um(`SELECT COALESCE(SUM(s.valor - r.recebido), 0) AS total
          FROM servicos s CROSS JOIN LATERAL (SELECT COALESCE(SUM(m.valor), 0) AS recebido FROM movimentacoes m
            WHERE m.servico_id = s.id AND m.tipo = 'entrada') r
          WHERE s.valor > 0 AND r.recebido < s.valor`),
    ]);
    Object.assign(painel, { contas, mes, aReceber: receber.total });
  }
  res.json(painel);
});

// ---------- Busca geral ----------
app.get('/busca', async (req, res) => {
  const q = String(req.query.q ?? '').trim().slice(0, 60);
  if (q.length < 2 && !/^\d+$/.test(q)) return res.json({ clientes: [], pedidos: [], pagamentos: [] });
  const digitos = q.replace(/\D/g, '');
  const [clientes, pedidos, pagamentos] = await Promise.all([
    db.query(`SELECT id, nome, telefone FROM clientes
      WHERE nome ILIKE '%' || $1 || '%' OR ($2 <> '' AND regexp_replace(COALESCE(telefone, ''), '\\D', '', 'g') LIKE '%' || $2 || '%')
      ORDER BY nome LIMIT 8`, [q, digitos]),
    db.query(`SELECT s.id, s.numero, s.cliente_id, c.nome AS cliente, s.descricao FROM servicos s
      JOIN clientes c ON c.id = s.cliente_id
      WHERE s.descricao ILIKE '%' || $1 || '%' OR COALESCE(s.detalhes, '') ILIKE '%' || $1 || '%' OR c.nome ILIKE '%' || $1 || '%'
        OR ($2 <> '' AND s.numero::text = $2)
      ORDER BY s.id DESC LIMIT 8`, [q, digitos]),
    req.user.perfil === 'admin'
      ? db.query(`SELECT id, categoria, nome, descricao, valor, pago FROM pagamentos
          WHERE descricao ILIKE '%' || $1 || '%' OR COALESCE(nome, '') ILIKE '%' || $1 || '%'
            OR categoria ILIKE '%' || $1 || '%' ORDER BY id DESC LIMIT 8`, [q])
      : { rows: [] },
  ]);
  res.json({ clientes: clientes.rows, pedidos: pedidos.rows, pagamentos: pagamentos.rows });
});

// ---------- Relatórios ----------
app.get('/relatorios', async (req, res) => {
  const mes = /^\d{4}-\d{2}$/.test(req.query.mes ?? '') ? req.query.mes : new Date().toLocaleDateString('sv-SE').slice(0, 7);
  const [meses, porCliente, porGrupo] = await Promise.all([
    db.query(`SELECT to_char(date_trunc('month', data), 'YYYY-MM') AS mes,
        COALESCE(SUM(valor) FILTER (WHERE tipo = 'entrada'), 0) AS entradas,
        COALESCE(SUM(valor) FILTER (WHERE tipo = 'saida'), 0) AS saidas
      FROM movimentacoes WHERE data >= date_trunc('month', CURRENT_DATE) - INTERVAL '5 months'
      GROUP BY 1 ORDER BY 1`),
    // custo do cliente = saídas lançadas com o nome dele no campo "Nome"
    db.query(`SELECT c.nome,
        COALESCE(e.total, 0) AS receita, COALESCE(s.total, 0) AS custo
      FROM clientes c
      LEFT JOIN (SELECT sv.cliente_id, SUM(m.valor) AS total FROM movimentacoes m
                 JOIN servicos sv ON sv.id = m.servico_id
                 WHERE m.tipo = 'entrada' AND to_char(m.data, 'YYYY-MM') = $1 GROUP BY 1) e ON e.cliente_id = c.id
      LEFT JOIN (SELECT lower(trim(nome)) AS nome, SUM(valor) AS total FROM movimentacoes
                 WHERE tipo = 'saida' AND nome IS NOT NULL AND to_char(data, 'YYYY-MM') = $1 GROUP BY 1) s
        ON s.nome = lower(trim(c.nome))
      WHERE COALESCE(e.total, 0) > 0 OR COALESCE(s.total, 0) > 0
      ORDER BY COALESCE(e.total, 0) - COALESCE(s.total, 0) DESC`, [mes]),
    db.query(`SELECT COALESCE(categoria, 'Sem grupo') AS grupo, SUM(valor) AS total FROM movimentacoes
      WHERE tipo = 'saida' AND to_char(data, 'YYYY-MM') = $1 GROUP BY 1 ORDER BY 2 DESC`, [mes]),
  ]);
  res.json({ mes, meses: meses.rows, porCliente: porCliente.rows, porGrupo: porGrupo.rows });
});

// ---------- Lembretes ----------
app.get('/lembretes', async (req, res) => {
  const { rows } = await db.query('SELECT id, texto, feito FROM lembretes ORDER BY feito, id DESC');
  res.json(rows);
});
app.post('/lembretes', async (req, res) => {
  const texto = String(req.body?.texto ?? '').trim();
  if (!texto) return falha(res, 'Escreva o lembrete');
  await db.query('INSERT INTO lembretes (texto) VALUES ($1)', [texto]);
  res.sendStatus(201);
});
app.put('/lembretes/:id', async (req, res) => {
  const texto = String(req.body?.texto ?? '').trim();
  if (!texto) return falha(res, 'Escreva o lembrete');
  await db.query('UPDATE lembretes SET texto=$1, feito=$2 WHERE id=$3', [texto, !!req.body.feito, req.params.id]);
  res.sendStatus(204);
});
app.delete('/lembretes/:id', async (req, res) => {
  await db.query('DELETE FROM lembretes WHERE id=$1', [req.params.id]);
  res.sendStatus(204);
});

app.use((err, req, res, next) => {
  console.error(err);
  if (res.headersSent) return next(err);
  falha(res, 'Erro interno. Tente de novo.', 500);
});

async function iniciar() {
  await db.query(MIGRACAO);
  const { rows: [n] } = await db.query('SELECT COUNT(*)::int AS n FROM usuarios');
  if (!n.n) {
    if (!LOGIN_USUARIO || !LOGIN_SENHA) {
      console.error('Nenhum usuário cadastrado. Preencha LOGIN_USUARIO e LOGIN_SENHA no .env para criar o administrador.');
      process.exit(1);
    }
    await db.query("INSERT INTO usuarios (usuario, nome, senha_hash, perfil) VALUES ($1,$2,$3,'admin')",
      [LOGIN_USUARIO.trim().toLowerCase(), LOGIN_USUARIO, hashSenha(LOGIN_SENHA)]);
    console.log('Administrador criado. Depois do primeiro login, troque a senha na aba Conta.');
  }
  app.listen(PORT, err => {
    if (err) { console.error('Não foi possível iniciar a API:', err.message); process.exit(1); }
    console.log(`API v4 em http://localhost:${PORT}`);
  });
}
iniciar().catch(e => { console.error('Falha ao iniciar:', e.message); process.exit(1); });
