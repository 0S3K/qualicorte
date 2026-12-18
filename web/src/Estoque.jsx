import { useEffect, useState } from 'react';
import { URL_API } from './config';
import { useSelecao, Caixa, BarraExcluir } from './Selecao';

const API = `${URL_API}/estoque`;
const VAZIO = { nome: '', unidade: 'un', quantidade: '', minimo: '' };
const JSON_H = { 'Content-Type': 'application/json' };
const UNIDADES = ['un', 'folha', 'metro', 'rolo', 'caixa', 'pacote', 'kg', 'litro'];

export default function Estoque() {
  const [lista, setLista] = useState([]);
  const [form, setForm] = useState(VAZIO);
  const [editando, setEditando] = useState(null);
  const [qtd, setQtd] = useState({});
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

  async function ajustar(i, sinal) {
    const n = Number(qtd[i.id]);
    if (!(n > 0)) return alert('Digite a quantidade');
    if (await enviar(`${API}/${i.id}/ajuste`, 'POST', { delta: sinal * n })) setQtd({ ...qtd, [i.id]: '' });
  }

  const baixos = lista.filter(i => Number(i.quantidade) <= Number(i.minimo)).length;

  return (
    <section>
      <h2>Estoque</h2>
      <div className="resumo">
        <div>Itens<b>{lista.length}</b></div>
        <div className={baixos ? 'saida' : ''}>Abaixo do mínimo<b>{baixos}</b></div>
      </div>

      <form onSubmit={salvar}>
        <input name="nome" placeholder="Item (ex.: Papel A4, Lâmina)" value={form.nome} onChange={mudar} required />
        <input name="unidade" list="unidades" placeholder="Unidade" value={form.unidade} onChange={mudar} />
        <datalist id="unidades">{UNIDADES.map(u => <option key={u} value={u} />)}</datalist>
        {!editando && <input name="quantidade" type="number" step="0.01" min="0" placeholder="Quantidade atual" value={form.quantidade} onChange={mudar} />}
        <input name="minimo" type="number" step="0.01" min="0" placeholder="Avisar quando chegar a..." value={form.minimo} onChange={mudar} />
        <button>{editando ? 'Salvar' : 'Adicionar item'}</button>
        {editando && <button type="button" className="suave" onClick={limpar}>Cancelar</button>}
      </form>

      <BarraExcluir sel={sel} url={API} ids={lista.map(i => i.id)} depois={async () => { limpar(); await carregar(); }} />
      {lista.length === 0 && <p>Nenhum item cadastrado.</p>}
      <ul>
        {lista.map(i => {
          const baixo = Number(i.quantidade) <= Number(i.minimo);
          return (
            <li key={i.id} className={`linha sit-${baixo ? 'vermelho' : 'verde'}`}>
              <Caixa sel={sel} id={i.id} />
              <div style={{ flex: 1 }}>
                <p><b>{i.nome}</b>: {Number(i.quantidade)} {i.unidade}
                  <span className={`selo ${baixo ? 'vermelho' : 'verde'}`}>{baixo ? 'Repor' : 'Ok'}</span>
                  <small> mínimo {Number(i.minimo)}</small></p>
                <div className="acoes">
                  <input className="curto" type="number" step="0.01" min="0.01" placeholder="Quantidade"
                    value={qtd[i.id] ?? ''} onChange={e => setQtd({ ...qtd, [i.id]: e.target.value })} />
                  <button onClick={() => ajustar(i, 1)}>Entrada</button>
                  <button className="suave" onClick={() => ajustar(i, -1)}>Saída</button>
                  <button className="suave" onClick={() => {
                    setEditando(i.id);
                    setForm({ nome: i.nome, unidade: i.unidade, quantidade: '', minimo: i.minimo });
                    window.scrollTo(0, 0);
                  }}>Editar</button>
                  <button className="perigo" onClick={async () => {
                    if (confirm(`Excluir ${i.nome}?`) && (await enviar(`${API}/${i.id}`, 'DELETE')) && editando === i.id) limpar();
                  }}>Excluir</button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
