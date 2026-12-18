import { useEffect, useState } from 'react';
import { URL_API } from './config';
import { useSelecao, Caixa, BarraExcluir } from './Selecao';
import { hojeISO } from './util';
import { imprimirTabela } from './imprimir';

const API = `${URL_API}/movimentacoes`;
const VAZIO = { tipo: 'saida', categoria: '', nome: '', descricao: '', detalhes: '', valor: '' };
const reais = v => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

// Grupo - Nome - Item
const rotulo = m => [m.categoria || (m.cliente ? 'Clientes' : 'Sem grupo'), m.cliente || m.nome, m.descricao]
  .filter(Boolean).join(' - ');

export default function Financeiro() {
  const [lista, setLista] = useState([]);
  const [form, setForm] = useState(VAZIO);
  const [editando, setEditando] = useState(null);
  const [vista, setVista] = useState('Lançamentos');
  const [clientes, setClientes] = useState([]);
  const [pedidos, setPedidos] = useState([]);
  const [mes, setMes] = useState(hojeISO().slice(0, 7));
  const [todos, setTodos] = useState(false);
  const sel = useSelecao();
  const limpar = () => { setEditando(null); setForm(VAZIO); };

  async function carregar() {
    const res = await fetch(todos || !mes ? API : `${API}?mes=${mes}`);
    if (res.ok) setLista(await res.json());
    const base = API.replace('/movimentacoes', '');
    const [c, p] = await Promise.all([fetch(`${base}/clientes`), fetch(`${base}/servicos`)]);
    if (c.ok) setClientes(await c.json());
    if (p.ok) setPedidos(await p.json());
  }
  useEffect(() => { carregar(); }, [mes, todos]);

  async function salvar(e) {
    e.preventDefault();
    const res = await fetch(editando ? `${API}/${editando}` : API, {
      method: editando ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(form),
    });
    if (!res.ok) return alert((await res.json().catch(() => ({}))).erro || 'Não foi possível salvar');
    limpar();
    carregar();
  }

  async function excluir(id) {
    if (!confirm('Excluir lançamento?')) return;
    const res = await fetch(`${API}/${id}`, { method: 'DELETE' });
    if (!res.ok) return alert('Não foi possível excluir');
    if (editando === id) limpar();
    carregar();
  }

  const mudar = e => setForm({ ...form, [e.target.name]: e.target.value });
  const manuais = lista.filter(m => !m.cliente && (m.tipo === 'saida' || m.categoria));
  const grupos = [...new Set(manuais.map(m => m.categoria || 'Sem grupo'))].sort();
  const avulsas = lista.filter(m => m.tipo === 'entrada' && !m.cliente && !m.categoria);
  const total = tipo => lista.filter(m => m.tipo === tipo).reduce((s, m) => s + Number(m.valor), 0);

  const periodo = todos || !mes ? 'todos os meses' : `${mes.slice(5)}/${mes.slice(0, 4)}`;
  const linhasRelatorio = () => lista.map(m => [
    m.dia, m.tipo === 'entrada' ? 'Entrada' : 'Saída', m.categoria || (m.cliente ? 'Clientes' : 'Sem grupo'),
    m.cliente || m.nome || '', m.descricao || '', Number(m.valor).toFixed(2).replace('.', ','), m.forma_pagamento || '']);
  const COLUNAS = ['Data', 'Tipo', 'Grupo', 'Nome', 'Item', 'Valor (R$)', 'Forma'];

  function exportarCSV() {
    const celula = v => `"${String(v).replace(/"/g, '""')}"`;
    const texto = [COLUNAS, ...linhasRelatorio()].map(l => l.map(celula).join(';')).join('\r\n');
    const url = URL.createObjectURL(new Blob(['\ufeff' + texto], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `financeiro-${todos ? 'todos' : mes}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function imprimirRelatorio() {
    const janela = window.open('', '_blank');
    if (!janela) return alert('Libere os pop-ups para imprimir');
    imprimirTabela(janela, 'Financeiro', `Período: ${periodo} | Entradas ${reais(total('entrada'))} | Saídas ${reais(total('saida'))} | Saldo ${reais(total('entrada') - total('saida'))}`,
      COLUNAS, linhasRelatorio());
  }

  const filtro = { Entradas: 'entrada', 'Saídas': 'saida' }[vista];
  const filtrados = lista.filter(m => m.tipo === filtro);

  return (
    <section>
      <h2>Financeiro</h2>
      <div className="filtros">
        <label>Mês: <input type="month" value={mes} disabled={todos} onChange={e => setMes(e.target.value)} /></label>
        <label><input type="checkbox" checked={todos} onChange={e => setTodos(e.target.checked)} /> Todos os meses</label>
        <button className="suave" onClick={exportarCSV}>Exportar para Excel (CSV)</button>
        <button className="suave" onClick={imprimirRelatorio}>Imprimir relatório</button>
      </div>
      <div className="resumo">
        <div className="entrada">Entradas<b>{reais(total('entrada'))}</b></div>
        <div className="saida">Saídas<b>{reais(total('saida'))}</b></div>
        <div>Saldo<b>{reais(total('entrada') - total('saida'))}</b></div>
      </div>
      <nav>
        {['Lançamentos', 'Entradas', 'Saídas', 'Clientes', ...grupos].map(v => (
          <button key={v} className={vista === v ? 'ativo' : ''} onClick={() => { setVista(v); limpar(); sel.setMarcados([]); }}>{v}</button>
        ))}
      </nav>
      <BarraExcluir sel={sel} url={API} depois={async () => { limpar(); await carregar(); }}
        ids={(filtro ? filtrados : vista === 'Clientes' ? avulsas
          : manuais.filter(m => vista === 'Lançamentos' || (m.categoria || 'Sem grupo') === vista)).map(m => m.id)} />
      {filtro ? <>
        <p>{filtrados.length} registro(s), total {reais(total(filtro))}</p>
        <ul>
          {filtrados.map(m => (
            <li key={m.id} className={`item ${m.tipo}`}>
              <Caixa sel={sel} id={m.id} />{' '}
              <b>{rotulo(m)} - {reais(m.valor)}</b> ({m.dia}) {m.forma_pagamento}
            </li>
          ))}
        </ul>
      </> : vista === 'Clientes' ? (
        <ul>
          {clientes.map(c => {
            const dele = pedidos.filter(p => p.cliente_id === c.id);
            const recebidoTotal = dele.reduce((t, p) => t + Number(p.recebido), 0);
            const faltaTotal = dele.reduce((t, p) => t + Math.max(0, Number(p.valor ?? 0) - Number(p.recebido)), 0);
            return (
              <li key={c.id}>
                <details>
                  <summary>{c.nome} ({dele.length} pedido(s))</summary>
                  <p>Pago: {reais(recebidoTotal)} | A receber: {reais(faltaTotal)}</p>
                  {dele.map(p => (
                    <p key={p.id} style={{ whiteSpace: 'pre-wrap' }}>
                      <b>Pedido nº {p.numero}: {p.descricao}</b><br />
                      {p.detalhes && <>{p.detalhes}<br /></>}
                      Valor: {p.valor ? reais(p.valor) : 'não informado'} (recebido {reais(p.recebido)}{!p.pago && p.valor ? `, falta ${reais(Number(p.valor) - Number(p.recebido))}` : ''})<br />
                      Situação: {p.status}{p.entregue && ` em ${p.entregue}`}
                    </p>
                  ))}
                </details>
              </li>
            );
          })}
          {avulsas.map(m => (
            <li key={`a${m.id}`}>
              <Caixa sel={sel} id={m.id} /> {rotulo(m)} - {reais(m.valor)} ({m.dia})
              <button className="perigo" onClick={() => excluir(m.id)}>Excluir</button>
            </li>
          ))}
        </ul>
      ) : <>
      {vista === 'Lançamentos' && <form onSubmit={salvar}>
        <div className="tipos">
          {[['saida', 'Saída'], ['entrada', 'Entrada']].map(([v, rotulo]) => (
            <button type="button" key={v} aria-pressed={form.tipo === v}
              className={`${v} ${form.tipo === v ? 'marcado' : ''}`}
              onClick={() => setForm({ ...form, tipo: v })}>{rotulo}</button>
          ))}
        </div>
        <input name="categoria" list="grupos" placeholder="Grupo (ex.: Gráfica)" value={form.categoria} onChange={mudar} required />
        <datalist id="grupos">{grupos.map(g => <option key={g} value={g} />)}</datalist>
        <input name="nome" placeholder="Nome (ex.: Adriana)" value={form.nome} onChange={mudar} />
        <input name="descricao" placeholder="Item (ex.: Lâmina, Papel, Fita)" value={form.descricao} onChange={mudar} required />
        <input name="valor" type="number" step="0.01" min="0.01" placeholder="Valor" value={form.valor} onChange={mudar} required />
        <textarea name="detalhes" placeholder="Detalhes" value={form.detalhes} onChange={mudar} />
        <button>{editando ? 'Salvar' : 'Adicionar'}</button>
        {editando && <button className="suave" type="button" onClick={limpar}>Cancelar</button>}
      </form>}
      <ul>
        {grupos.filter(g => vista === 'Lançamentos' || g === vista).map(g => {
          const itens = manuais.filter(m => (m.categoria || 'Sem grupo') === g);
          return (
            <li key={g}>
              <details key={vista} open={vista === g || undefined}>
                <summary>{g}: entradas {reais(itens.filter(m => m.tipo === 'entrada').reduce((t, m) => t + Number(m.valor), 0))},
                  saídas {reais(itens.filter(m => m.tipo === 'saida').reduce((t, m) => t + Number(m.valor), 0))}</summary>
                {itens.map(m => (
                  <p key={m.id} className={`item ${m.tipo}`} style={{ whiteSpace: 'pre-wrap' }}>
                    <Caixa sel={sel} id={m.id} />{' '}
                    {m.tipo === 'entrada' ? 'Entrada' : 'Saída'} - <b>{rotulo(m)} - {reais(m.valor)}</b> ({m.dia})
                    {m.detalhes && <><br />{m.detalhes}</>}
                    <button className="suave" onClick={() => {
                      setEditando(m.id);
                      setForm({ tipo: m.tipo, categoria: m.categoria ?? '', nome: m.nome ?? '', descricao: m.descricao ?? '', detalhes: m.detalhes ?? '', valor: m.valor });
                      setVista('Lançamentos');
                      window.scrollTo(0, 0);
                    }}>Editar</button>{' '}
                    <button className="perigo" onClick={() => excluir(m.id)}>Excluir</button>
                  </p>
                ))}
              </details>
            </li>
          );
        })}
      </ul>
      </>}
    </section>
  );
}
