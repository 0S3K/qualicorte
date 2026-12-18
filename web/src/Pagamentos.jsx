import { useEffect, useState } from 'react';
import { URL_API } from './config';
import { useSelecao, Caixa, BarraExcluir } from './Selecao';

const API = `${URL_API}/pagamentos`;
const GRUPOS = ['Funcionários', 'Materiais', 'Água', 'Luz', 'Aluguel', 'Internet', 'Pessoal', 'Outros'];
const VAZIO = { categoria: '', nome: '', descricao: '', valor: '', vencimento: '' };
const reais = v => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const JSON_H = { 'Content-Type': 'application/json' };

function situacao(p) {
  if (p.pago) return { cor: 'verde', texto: `Pago em ${p.pago_data}` };
  if (!p.venc_iso) return { cor: 'cinza', texto: 'Sem vencimento' };
  const hoje = new Date().toLocaleDateString('sv-SE');
  const dias = Math.round((Date.parse(p.venc_iso) - Date.parse(hoje)) / 86400000);
  if (dias < 0) return { cor: 'vermelho', texto: `Vencido há ${-dias} dia(s)` };
  if (dias <= 2) return { cor: 'laranja', texto: dias === 0 ? 'Vence hoje' : `Vence em ${dias} dia(s)` };
  return { cor: 'amarelo', texto: `Vence em ${p.venc}` };
}

export default function Pagamentos() {
  const [lista, setLista] = useState([]);
  const [form, setForm] = useState(VAZIO);
  const [editando, setEditando] = useState(null);
  const [vista, setVista] = useState('A pagar');
  const [formas, setFormas] = useState({});
  const sel = useSelecao();

  async function carregar() {
    const res = await fetch(API);
    if (res.ok) setLista(await res.json());
  }
  useEffect(() => { carregar(); }, []);

  const limpar = () => { setEditando(null); setForm(VAZIO); };
  const mudar = e => setForm({ ...form, [e.target.name]: e.target.value });

  async function enviar(url, method, dados) {
    const res = await fetch(url, { method, headers: JSON_H, body: dados && JSON.stringify(dados) });
    if (!res.ok) return alert((await res.json().catch(() => ({}))).erro || 'Não foi possível concluir');
    await carregar();
    return true;
  }

  async function salvar(e) {
    e.preventDefault();
    if (await enviar(editando ? `${API}/${editando}` : API, editando ? 'PUT' : 'POST', form)) limpar();
  }

  const aPagar = lista.filter(p => !p.pago);
  const pagos = lista.filter(p => p.pago);
  const soma = l => l.reduce((t, p) => t + Number(p.valor), 0);
  const vencidos = aPagar.filter(p => situacao(p).cor === 'vermelho');
  const mostrados = vista === 'A pagar' ? aPagar : pagos;

  return (
    <section>
      <h2>Pagamentos</h2>

      <div className="resumo">
        <div className="saida">A pagar<b>{reais(soma(aPagar))}</b></div>
        <div>Vencidos<b>{vencidos.length}</b></div>
        <div className="entrada">Já pagos<b>{reais(soma(pagos))}</b></div>
      </div>

      <nav>
        {['A pagar', 'Pagos', 'Contas fixas'].map(v => (
          <button key={v} className={vista === v ? 'ativo' : ''} onClick={() => { setVista(v); sel.setMarcados([]); }}>
            {v}{v !== 'Contas fixas' && ` (${v === 'A pagar' ? aPagar.length : pagos.length})`}
          </button>
        ))}
      </nav>

      {vista === 'Contas fixas' ? <ContasFixas /> : <>
      <form onSubmit={salvar}>
        <input name="categoria" list="grupos-pag" placeholder="Grupo (ex.: Funcionários)" value={form.categoria} onChange={mudar} required />
        <datalist id="grupos-pag">{GRUPOS.map(g => <option key={g} value={g} />)}</datalist>
        <input name="nome" placeholder="Nome (ex.: Maria, Sabesp)" value={form.nome} onChange={mudar} />
        <input name="descricao" placeholder="Descrição (ex.: salário de dezembro)" value={form.descricao} onChange={mudar} required />
        <input name="valor" type="number" step="0.01" min="0.01" placeholder="Valor" value={form.valor} onChange={mudar} required />
        <label>Vencimento: <input name="vencimento" type="date" value={form.vencimento} onChange={mudar} /></label>
        <button>{editando ? 'Salvar' : 'Adicionar pagamento'}</button>
        {editando && <button type="button" className="suave" onClick={limpar}>Cancelar</button>}
      </form>


      <BarraExcluir sel={sel} url={API} aviso="Pagamentos já feitos também saem do financeiro."
        ids={mostrados.map(p => p.id)} depois={async () => { limpar(); await carregar(); }} />

      {mostrados.length === 0 && <p>Nenhum pagamento aqui.</p>}
      <ul>
        {mostrados.map(p => {
          const sit = situacao(p);
          return (
            <li key={p.id} className={`linha sit-${sit.cor}`}>
              <Caixa sel={sel} id={p.id} />
              <div style={{ flex: 1 }}>
                <p><b>{[p.categoria, p.nome, p.descricao].filter(Boolean).join(' - ')} - {reais(p.valor)}</b>
                  <span className={`selo ${sit.cor}`}>{sit.texto}</span>
                  {p.fixa_id && <span className="selo cinza">Conta fixa</span>}</p>
                <div className="acoes">
                  {p.pago ? <>
                    {p.forma && <span>Forma: {p.forma}</span>}
                    <button className="suave" onClick={() => confirm('Desfazer o pagamento? A saída sai do financeiro.') && enviar(`${API}/${p.id}/desfazer`, 'POST')}>Desfazer</button>
                  </> : <>
                    <select value={formas[p.id] ?? 'Dinheiro'} onChange={e => setFormas({ ...formas, [p.id]: e.target.value })}>
                      {['Dinheiro', 'Pix', 'Cartão', 'Boleto', 'Transferência'].map(f => <option key={f}>{f}</option>)}
                    </select>
                    <button onClick={() => confirm(`Confirmar o pagamento de ${reais(p.valor)}?`) &&
                      enviar(`${API}/${p.id}/pagar`, 'POST', { forma: formas[p.id] ?? 'Dinheiro' })}>Pagar</button>
                  </>}
                  <button className="suave" onClick={() => {
                    setEditando(p.id);
                    setForm({ categoria: p.categoria, nome: p.nome ?? '', descricao: p.descricao, valor: p.valor, vencimento: p.venc_iso ?? '' });
                    window.scrollTo(0, 0);
                  }}>Editar</button>
                  <button className="perigo" onClick={async () => {
                    if (!confirm('Excluir este pagamento?' + (p.pago ? ' A saída também sai do financeiro.' : ''))) return;
                    if (await enviar(`${API}/${p.id}`, 'DELETE') && editando === p.id) limpar();
                  }}>Excluir</button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      </>}
    </section>
  );
}

function ContasFixas() {
  const URL = `${URL_API}/contas-fixas`;
  const VAZIA = { categoria: '', nome: '', descricao: '', valor: '', dia: '' };
  const [lista, setLista] = useState([]);
  const [form, setForm] = useState(VAZIA);
  const [editando, setEditando] = useState(null);
  const mudar = e => setForm({ ...form, [e.target.name]: e.target.value });
  const limpar = () => { setEditando(null); setForm(VAZIA); };

  async function carregar() {
    const res = await fetch(URL);
    if (res.ok) setLista(await res.json());
  }
  useEffect(() => { carregar(); }, []);

  async function enviar(url, method, dados) {
    const res = await fetch(url, { method, headers: JSON_H, body: dados && JSON.stringify(dados) });
    if (!res.ok) return alert((await res.json().catch(() => ({}))).erro || 'Não foi possível concluir');
    await carregar();
    return true;
  }

  async function salvar(e) {
    e.preventDefault();
    if (await enviar(editando ? `${URL}/${editando}` : URL, editando ? 'PUT' : 'POST', { ...form, dia: Number(form.dia) })) limpar();
  }

  return (
    <>
      <p>Contas que se repetem todo mês (aluguel, água, salário). Elas aparecem sozinhas em "A pagar" no início de cada mês. Mudanças valem a partir do próximo mês.</p>
      <form onSubmit={salvar}>
        <input name="categoria" list="grupos-pag" placeholder="Grupo (ex.: Aluguel)" value={form.categoria} onChange={mudar} required />
        <input name="nome" placeholder="Nome" value={form.nome} onChange={mudar} />
        <input name="descricao" placeholder="Descrição" value={form.descricao} onChange={mudar} required />
        <input name="valor" type="number" step="0.01" min="0.01" placeholder="Valor" value={form.valor} onChange={mudar} required />
        <input name="dia" type="number" min="1" max="31" placeholder="Dia do vencimento" value={form.dia} onChange={mudar} required />
        <button>{editando ? 'Salvar' : 'Adicionar conta fixa'}</button>
        {editando && <button type="button" className="suave" onClick={limpar}>Cancelar</button>}
      </form>
      {lista.length === 0 && <p>Nenhuma conta fixa cadastrada.</p>}
      <ul>
        {lista.map(f => (
          <li key={f.id} className={`sit-${f.ativo ? 'verde' : 'cinza'}`}>
            <p><b>{[f.categoria, f.nome, f.descricao].filter(Boolean).join(' - ')} - {reais(f.valor)}</b>
              <span className={`selo ${f.ativo ? 'verde' : 'cinza'}`}>{f.ativo ? `Todo dia ${f.dia}` : 'Pausada'}</span></p>
            <div className="acoes">
              <button className="suave" onClick={() => enviar(`${URL}/${f.id}`, 'PATCH', { ativo: !f.ativo })}>{f.ativo ? 'Pausar' : 'Reativar'}</button>
              <button className="suave" onClick={() => {
                setEditando(f.id);
                setForm({ categoria: f.categoria, nome: f.nome ?? '', descricao: f.descricao, valor: f.valor, dia: f.dia });
                window.scrollTo(0, 0);
              }}>Editar</button>
              <button className="perigo" onClick={async () => {
                if (confirm('Excluir esta conta fixa? As contas já criadas continuam em "A pagar".') && (await enviar(`${URL}/${f.id}`, 'DELETE')) && editando === f.id) limpar();
              }}>Excluir</button>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
