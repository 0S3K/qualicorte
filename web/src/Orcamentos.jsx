import { useEffect, useState } from 'react';
import { URL_API } from './config';
import { reais, hojeISO, abrirWhats } from './util';
import { imprimirOrcamento } from './imprimir';

const API = `${URL_API}/orcamentos`;
const VAZIO = { descricao: '', detalhes: '', valor: '', prazo: '', validade: '' };
const JSON_H = { 'Content-Type': 'application/json' };

function situacao(o) {
  if (o.status === 'aprovado') return { cor: 'verde', texto: `Aprovado (pedido nº ${o.pedido ?? '-'})` };
  if (o.status === 'recusado') return { cor: 'cinza', texto: 'Recusado' };
  if (o.validade_iso && o.validade_iso < hojeISO()) return { cor: 'laranja', texto: 'Validade vencida' };
  return { cor: 'amarelo', texto: 'Aberto' };
}

export default function Orcamentos({ clienteId, aoAprovar }) {
  const [lista, setLista] = useState([]);
  const [form, setForm] = useState(VAZIO);
  const [editando, setEditando] = useState(null);

  async function carregar() {
    const res = await fetch(`${API}?cliente_id=${clienteId}`);
    if (res.ok) setLista(await res.json());
  }
  useEffect(() => { carregar(); }, [clienteId]);

  const limpar = () => { setEditando(null); setForm(VAZIO); };
  const mudar = e => setForm({ ...form, [e.target.name]: e.target.value });

  async function enviar(url, method, dados) {
    const res = await fetch(url, { method, headers: JSON_H, body: dados && JSON.stringify(dados) });
    if (!res.ok) return alert((await res.json().catch(() => ({}))).erro || 'Não foi possível concluir');
    await carregar();
    return res;
  }

  async function salvar(e) {
    e.preventDefault();
    const ok = await enviar(editando ? `${API}/${editando}` : API, editando ? 'PUT' : 'POST', { ...form, cliente_id: clienteId });
    if (ok) limpar();
  }

  async function aprovar(o) {
    if (!confirm(`Aprovar o orçamento nº ${o.numero}? Ele vira um pedido deste cliente.`)) return;
    const res = await enviar(`${API}/${o.id}/aprovar`, 'POST');
    if (!res) return;
    const { pedido } = await res.json();
    alert(`Pedido nº ${pedido} criado.`);
    aoAprovar?.();
  }

  function whats(o) {
    const linhas = [`Olá, ${o.cliente}! Segue o orçamento nº ${o.numero} da Qualicorte:`, `Serviço: ${o.descricao}`,
      `Valor: ${o.valor ? reais(o.valor) : 'a combinar'}`];
    if (o.prazo) linhas.push(`Prazo de entrega: ${o.prazo}`);
    if (o.validade) linhas.push(`Válido até: ${o.validade}`);
    abrirWhats(o.telefone, linhas.join('\n'));
  }

  function imprimir(o) {
    const janela = window.open('', '_blank');
    if (!janela) return alert('Libere os pop-ups para imprimir');
    imprimirOrcamento(janela, o);
  }

  return (
    <section>
      <h3>Orçamentos</h3>
      <form onSubmit={salvar}>
        <input name="descricao" placeholder="Serviço do orçamento" value={form.descricao} onChange={mudar} required />
        <input name="valor" type="number" step="0.01" min="0" placeholder="Valor" value={form.valor} onChange={mudar} />
        <label>Prazo de entrega: <input name="prazo" type="date" value={form.prazo} onChange={mudar} /></label>
        <label>Válido até: <input name="validade" type="date" value={form.validade} onChange={mudar} /></label>
        <textarea name="detalhes" placeholder="Detalhes" rows="3" value={form.detalhes} onChange={mudar} />
        <button>{editando ? 'Salvar orçamento' : 'Criar orçamento'}</button>
        {editando && <button type="button" className="suave" onClick={limpar}>Cancelar</button>}
      </form>

      {lista.length === 0 && <p>Nenhum orçamento para este cliente.</p>}
      <ul>
        {lista.map(o => {
          const s = situacao(o);
          return (
            <li key={o.id} className={`linha sit-${s.cor}`}>
              <details>
                <summary>Orçamento nº {o.numero}: {o.descricao} <span className={`selo ${s.cor}`}>{s.texto}</span></summary>
                <p>Valor: {o.valor ? reais(o.valor) : 'a combinar'} | Criado em {o.criado}
                  {o.prazo && ` | Entrega: ${o.prazo}`}{o.validade && ` | Válido até ${o.validade}`}</p>
                {o.detalhes && <p style={{ whiteSpace: 'pre-wrap' }}>{o.detalhes}</p>}
                <div className="acoes">
                  {o.status === 'aberto' && <>
                    <button onClick={() => aprovar(o)}>Aprovar e criar pedido</button>
                    <button className="suave" onClick={() => confirm('Marcar como recusado?') && enviar(`${API}/${o.id}/recusar`, 'POST')}>Recusar</button>
                    <button className="suave" onClick={() => {
                      setEditando(o.id);
                      setForm({ descricao: o.descricao, detalhes: o.detalhes ?? '', valor: o.valor ?? '', prazo: o.prazo_iso ?? '', validade: o.validade_iso ?? '' });
                    }}>Editar</button>
                  </>}
                  <button className="zap" onClick={() => whats(o)}>WhatsApp</button>
                  <button className="suave" onClick={() => imprimir(o)}>Imprimir</button>
                  <button className="perigo" onClick={() => confirm('Excluir este orçamento?') && enviar(`${API}/${o.id}`, 'DELETE')}>Excluir</button>
                </div>
              </details>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
