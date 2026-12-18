import { useEffect, useState } from 'react';
import { URL_API } from './config';

const JSON_H = { 'Content-Type': 'application/json' };
const erroDe = async res => (await res.json().catch(() => ({}))).erro || 'Não foi possível concluir';
const VERBOS = { POST: 'Cadastrou ou executou', PUT: 'Alterou', PATCH: 'Alterou', DELETE: 'Excluiu' };

function TrocarSenha() {
  const [f, setF] = useState({ atual: '', nova: '', confirmar: '' });
  const mudar = e => setF({ ...f, [e.target.name]: e.target.value });

  async function enviar(e) {
    e.preventDefault();
    if (f.nova !== f.confirmar) return alert('A confirmação não confere com a nova senha');
    const res = await fetch(`${URL_API}/minha-senha`, { method: 'POST', headers: JSON_H, body: JSON.stringify({ atual: f.atual, nova: f.nova }) });
    if (!res.ok) return alert(await erroDe(res));
    setF({ atual: '', nova: '', confirmar: '' });
    alert('Senha alterada.');
  }

  return (
    <>
      <h3>Alterar minha senha</h3>
      <form onSubmit={enviar}>
        <input name="atual" type="password" placeholder="Senha atual" autoComplete="current-password" value={f.atual} onChange={mudar} required />
        <input name="nova" type="password" placeholder="Nova senha (mínimo 8 caracteres)" autoComplete="new-password" minLength={8} value={f.nova} onChange={mudar} required />
        <input name="confirmar" type="password" placeholder="Repita a nova senha" autoComplete="new-password" value={f.confirmar} onChange={mudar} required />
        <button>Alterar senha</button>
      </form>
    </>
  );
}

function LinhaUsuario({ u, eu, aoSalvar }) {
  const [d, setD] = useState({ nome: u.nome ?? '', perfil: u.perfil, ativo: u.ativo, senha: '' });
  const mudar = e => setD({ ...d, [e.target.name]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  async function salvar() {
    const res = await fetch(`${URL_API}/usuarios/${u.id}`, { method: 'PUT', headers: JSON_H, body: JSON.stringify({ ...d, senha: d.senha || undefined }) });
    if (!res.ok) return alert(await erroDe(res));
    setD({ ...d, senha: '' });
    aoSalvar();
  }

  return (
    <li className={`sit-${u.ativo ? 'verde' : 'cinza'}`}>
      <p><b>{u.usuario}</b> {u.id === eu && <small>(você)</small>}</p>
      <div className="acoes">
        <input name="nome" placeholder="Nome" value={d.nome} onChange={mudar} />
        <select name="perfil" value={d.perfil} onChange={mudar}>
          <option value="funcionario">Funcionário</option>
          <option value="admin">Administrador</option>
        </select>
        <label><input type="checkbox" name="ativo" checked={d.ativo} onChange={mudar} /> Ativo</label>
        <input name="senha" type="password" placeholder="Nova senha (opcional)" autoComplete="new-password" value={d.senha} onChange={mudar} />
        <button onClick={salvar}>Salvar</button>
      </div>
    </li>
  );
}

function Usuarios({ eu }) {
  const [lista, setLista] = useState([]);
  const [f, setF] = useState({ usuario: '', nome: '', senha: '', perfil: 'funcionario' });
  const mudar = e => setF({ ...f, [e.target.name]: e.target.value });

  async function carregar() {
    const res = await fetch(`${URL_API}/usuarios`);
    if (res.ok) setLista(await res.json());
  }
  useEffect(() => { carregar(); }, []);

  async function criar(e) {
    e.preventDefault();
    const res = await fetch(`${URL_API}/usuarios`, { method: 'POST', headers: JSON_H, body: JSON.stringify(f) });
    if (!res.ok) return alert(await erroDe(res));
    setF({ usuario: '', nome: '', senha: '', perfil: 'funcionario' });
    carregar();
  }

  return (
    <>
      <h3>Usuários</h3>
      <p>Administrador vê tudo. Funcionário usa clientes, pedidos, orçamentos e estoque, sem acesso ao financeiro.</p>
      <form onSubmit={criar}>
        <input name="usuario" placeholder="Usuário (minúsculas)" autoComplete="off" value={f.usuario} onChange={mudar} required />
        <input name="nome" placeholder="Nome" value={f.nome} onChange={mudar} />
        <input name="senha" type="password" placeholder="Senha (mínimo 8)" autoComplete="new-password" minLength={8} value={f.senha} onChange={mudar} required />
        <select name="perfil" value={f.perfil} onChange={mudar}>
          <option value="funcionario">Funcionário</option>
          <option value="admin">Administrador</option>
        </select>
        <button>Criar usuário</button>
      </form>
      <ul>{lista.map(u => <LinhaUsuario key={`${u.id}-${u.ativo}-${u.perfil}`} u={u} eu={eu} aoSalvar={carregar} />)}</ul>
    </>
  );
}

function Historico() {
  const [lista, setLista] = useState([]);
  useEffect(() => {
    fetch(`${URL_API}/auditoria`).then(r => (r.ok ? r.json() : [])).then(setLista);
  }, []);

  return (
    <>
      <h3>Histórico de alterações</h3>
      <details>
        <summary>Ver as últimas {lista.length} ações</summary>
        <div className="rolagem">
          <table>
            <thead><tr><th>Quando</th><th>Quem</th><th>O quê</th></tr></thead>
            <tbody>
              {lista.map(a => (
                <tr key={a.id}><td>{a.quando}</td><td>{a.usuario}</td><td>{VERBOS[a.acao] ?? a.acao} {a.caminho}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}

export default function Conta({ usuario }) {
  return (
    <section>
      <h2>Conta</h2>
      <p>Você entrou como <b>{usuario.nome}</b> ({usuario.perfil === 'admin' ? 'administrador' : 'funcionário'}).</p>
      <TrocarSenha />
      {usuario.perfil === 'admin' && <><Usuarios eu={usuario.id} /><Historico /></>}
    </section>
  );
}
