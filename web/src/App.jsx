import { useEffect, useState } from 'react';
import { URL_API } from './config';
import Servicos from './Servicos';
import Orcamentos from './Orcamentos';
import Financeiro from './Financeiro';
import Pagamentos from './Pagamentos';
import Estoque from './Estoque';
import Relatorios from './Relatorios';
import Conta from './Conta';
import Inicio from './Inicio';
import Busca from './Busca';
import Lembretes from './Lembretes';
import { useSelecao, Caixa, BarraExcluir } from './Selecao';

const API = URL_API;

// Envia o token em todas as chamadas à API
const original = window.fetch.bind(window);
window.fetch = async (url, opcoes = {}) => {
  const token = sessionStorage.getItem('token');
  const daApi = String(url).startsWith(API);
  const res = await original(url, daApi && token
    ? { ...opcoes, headers: { ...opcoes.headers, Authorization: `Bearer ${token}` } }
    : opcoes);
  if (daApi && token && res.status === 401 && !String(url).endsWith('/login')) sair();
  return res;
};

function sair() {
  sessionStorage.removeItem('token');
  window.location.reload();
}

export default function App() {
  const [logado, setLogado] = useState(!!sessionStorage.getItem('token'));
  return logado ? <Painel /> : <Login entrar={() => setLogado(true)} />;
}

function Login({ entrar }) {
  const [dados, setDados] = useState({ usuario: '', senha: '' });
  const [erro, setErro] = useState('');

  async function enviar(e) {
    e.preventDefault();
    try {
      const res = await fetch(`${API}/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(dados),
      });
      if (res.status === 429) return setErro('Muitas tentativas. Aguarde 15 minutos.');
      if (!res.ok) return setErro('Usuário ou senha incorretos');
      sessionStorage.setItem('token', (await res.json()).token);
      entrar();
    } catch {
      setErro('Não foi possível conectar. A API está rodando?');
    }
  }

  const mudar = e => setDados({ ...dados, [e.target.name]: e.target.value });

  return (
    <main className="login">
      <h1>Qualicorte</h1>
      <form onSubmit={enviar}>
        <input name="usuario" placeholder="Usuário" autoComplete="username" value={dados.usuario} onChange={mudar} required />
        <input name="senha" type="password" placeholder="Senha" autoComplete="current-password" value={dados.senha} onChange={mudar} required />
        <button>Entrar</button>
      </form>
      {erro && <p>{erro}</p>}
    </main>
  );
}

function Painel() {
  const [usuario, setUsuario] = useState(null);
  const [aba, setAba] = useState('Início');
  const [clientes, setClientes] = useState([]);
  const [aberto, setAberto] = useState(null);
  const [busca, setBusca] = useState('');
  const [nome, setNome] = useState('');
  const [telefone, setTelefone] = useState('');
  const [editando, setEditando] = useState(null);
  const [versao, setVersao] = useState(0);
  const sel = useSelecao();

  async function carregar() {
    const res = await fetch(`${API}/clientes`);
    if (res.ok) setClientes(await res.json());
  }
  useEffect(() => {
    carregar();
    fetch(`${API}/eu`).then(r => (r.ok ? r.json() : null)).then(setUsuario);
  }, []);

  function limpar() {
    setEditando(null);
    setNome('');
    setTelefone('');
  }

  async function salvar(e) {
    e.preventDefault();
    const res = await fetch(`${API}/clientes${editando ? `/${editando}` : ''}`, {
      method: editando ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nome: nome.trim(), telefone }),
    });
    if (!res.ok) return alert('Não foi possível salvar');
    limpar();
    carregar();
  }

  async function excluir(c) {
    if (!confirm(`Excluir ${c.nome}?`)) return;
    const res = await fetch(`${API}/clientes/${c.id}`, { method: 'DELETE' });
    if (!res.ok) return alert('Não foi possível excluir. O cliente tem pedidos ou orçamentos?');
    setAberto(null);
    carregar();
  }

  function irPara(nova) {
    setAba(nova);
    setAberto(null);
    limpar();
    sel.setMarcados([]);
  }

  function abrirCliente(id) {
    setAba('Clientes');
    limpar();
    setAberto(id);
    window.scrollTo(0, 0);
  }

  if (!usuario) return <main><p>Carregando...</p></main>;

  const admin = usuario.perfil === 'admin';
  const abas = ['Início', 'Clientes', ...(admin ? ['Pagamentos', 'Financeiro', 'Relatórios'] : []), 'Estoque', 'Conta'];
  const visiveis = clientes.filter(c => c.nome.toLowerCase().includes(busca.toLowerCase()));
  const cliente = clientes.find(c => c.id === aberto);

  return (
    <main>
      <header className="topo">
        <div className="marca"><span className="logo">Q</span> Qualicorte</div>
        <div className="topo-dir">
          <Busca onCliente={abrirCliente} onPagamentos={() => irPara('Pagamentos')} />
          <Lembretes />
          <button className="suave" onClick={() => confirm('Deseja realmente sair?') && sair()}>Sair</button>
        </div>
      </header>

      <nav>
        {abas.map(a => (
          <button key={a} className={aba === a ? 'ativo' : ''} onClick={() => irPara(a)}>{a}</button>
        ))}
      </nav>

      {aba === 'Início' && <Inicio admin={admin} onCliente={abrirCliente} onIr={irPara} />}

      {aba === 'Clientes' && cliente && (
        <section>
          <button className="suave" onClick={() => { setAberto(null); limpar(); }}>Voltar</button>
          <h2>{cliente.nome}</h2>
          {editando === cliente.id ? (
            <form onSubmit={salvar}>
              <input value={nome} required onChange={e => setNome(e.target.value)} />
              <input placeholder="Telefone com DDD" value={telefone} onChange={e => setTelefone(e.target.value)} />
              <button>Salvar</button>
              <button className="suave" type="button" onClick={limpar}>Cancelar</button>
            </form>
          ) : (
            <p>
              <button className="suave" onClick={() => { setEditando(cliente.id); setNome(cliente.nome); setTelefone(cliente.telefone ?? ''); }}>Editar cliente</button>{' '}
              <button className="perigo" onClick={() => excluir(cliente)}>Excluir cliente</button>
            </p>
          )}
          <Servicos key={`s${cliente.id}-${versao}`} clientes={clientes} clienteId={cliente.id} />
          <Orcamentos key={`o${cliente.id}`} clienteId={cliente.id} aoAprovar={() => setVersao(v => v + 1)} />
        </section>
      )}

      {aba === 'Clientes' && !cliente && (
        <section>
          <h2>Clientes</h2>
          <form onSubmit={salvar}>
            <input placeholder="Nome" value={nome} required onChange={e => setNome(e.target.value)} />
            <input placeholder="Telefone com DDD" value={telefone} onChange={e => setTelefone(e.target.value)} />
            <button>{editando ? 'Salvar' : 'Cadastrar'}</button>
            {editando && <button className="suave" type="button" onClick={limpar}>Cancelar</button>}
          </form>
          <input placeholder="Filtrar clientes" value={busca} onChange={e => setBusca(e.target.value)} />
          <BarraExcluir sel={sel} ids={visiveis.map(c => c.id)} url={`${API}/clientes`} depois={carregar} />
          <ul>
            {visiveis.map(c => (
              <li key={c.id} className="linha">
                <Caixa sel={sel} id={c.id} />
                <button className="nome" onClick={() => { limpar(); setAberto(c.id); }}>{c.nome}</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {aba === 'Pagamentos' && admin && <Pagamentos />}
      {aba === 'Financeiro' && admin && <Financeiro />}
      {aba === 'Relatórios' && admin && <Relatorios />}
      {aba === 'Estoque' && <Estoque />}
      {aba === 'Conta' && <Conta usuario={usuario} />}
    </main>
  );
}
