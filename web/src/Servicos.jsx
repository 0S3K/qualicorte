import { useEffect, useState } from 'react';
import { URL_API } from './config';
import { imprimir } from './imprimir';
import { reais } from './util';
import { useSelecao, Caixa, BarraExcluir } from './Selecao';

const API = `${URL_API}/servicos`;
const STATUS = ['aguardando', 'em andamento', 'pronto'];
const VAZIO = { cliente_id: '', descricao: '', detalhes: '', valor: '', prazo: '', fotos: [] };

function situacao(s) {
  const resta = Number(s.valor ?? 0) - Number(s.recebido ?? 0);
  if (s.status === 'entregue')
    return resta > 0.005 ? { cor: 'laranja', texto: 'Entregue, falta receber' } : { cor: 'verde', texto: 'Entregue' };
  if (s.status === 'pronto') return { cor: 'verde', texto: 'Pronto' };
  if (!s.prazo_iso) return { cor: 'cinza', texto: 'Sem prazo' };
  const hoje = new Date().toLocaleDateString('sv-SE');
  const dias = Math.round((Date.parse(s.prazo_iso) - Date.parse(hoje)) / 86400000);
  if (dias < 0) return { cor: 'vermelho', texto: `Atrasado ${-dias} dia(s)` };
  if (dias <= 2) return { cor: 'laranja', texto: dias === 0 ? 'Vence hoje' : `Quase em atraso: vence em ${dias} dia(s)` };
  return { cor: 'amarelo', texto: 'No prazo' };
}

// Reduz a foto antes de salvar
async function reduzir(arquivo) {
  const img = await createImageBitmap(arquivo);
  const escala = Math.min(1, 1000 / Math.max(img.width, img.height));
  const tela = document.createElement('canvas');
  tela.width = img.width * escala;
  tela.height = img.height * escala;
  tela.getContext('2d').drawImage(img, 0, 0, tela.width, tela.height);
  return tela.toDataURL('image/jpeg', 0.7);
}

export default function Servicos({ clientes, clienteId }) {
  const novo = { ...VAZIO, cliente_id: clienteId ?? '' };
  const [servicos, setServicos] = useState([]);
  const [form, setForm] = useState(novo);
  const [editando, setEditando] = useState(null);
  const [formas, setFormas] = useState({});
  const [recibos, setRecibos] = useState({});
  const [parcial, setParcial] = useState({});

  const sel = useSelecao();

  async function carregar() {
    const res = await fetch(API);
    if (res.ok) setServicos(await res.json());
  }
  useEffect(() => { carregar(); }, []);

  async function enviar(url, method, dados) {
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(dados),
    });
    if (!res.ok) {
      const r = await res.json().catch(() => ({}));
      return alert(r.erro || 'Não foi possível salvar');
    }
    carregar();
    return true;
  }

  const limpar = () => { setEditando(null); setForm(novo); };
  const mudar = e => setForm({ ...form, [e.target.name]: e.target.value });
  const buscarFotos = async id => {
    const res = await fetch(`${API}/${id}/fotos`);
    if (!res.ok) throw new Error('fotos');
    return res.json();
  };

  async function salvar(e) {
    e.preventDefault();
    const url = editando ? `${API}/${editando}` : API;
    if (await enviar(url, editando ? 'PUT' : 'POST', form)) limpar();
  }

  async function adicionarFotos(e) {
    const campo = e.target;
    const novas = await Promise.all([...campo.files].map(async a => ({ imagem: await reduzir(a), legenda: '' })));
    setForm(f => ({ ...f, fotos: [...f.fotos, ...novas] }));
    campo.value = '';
  }

  async function editar(s) {
    const fotos = await buscarFotos(s.id);
    setEditando(s.id);
    setForm({ cliente_id: s.cliente_id, descricao: s.descricao, detalhes: s.detalhes ?? '', valor: s.valor ?? '', prazo: s.prazo_iso ?? '', fotos });
    window.scrollTo(0, 0);
  }

  function avisar(s) {
    let fone = String(s.telefone ?? '').replace(/\D/g, '');
    if (fone.length === 10 || fone.length === 11) fone = '55' + fone;
    if (fone.length < 12) return alert('Cadastre o telefone do cliente com DDD');

    let texto = s.status === 'entregue'
      ? `Olá, ${s.cliente}! Obrigado por escolher a Qualicorte.`
      : `Olá, ${s.cliente}! Seu serviço "${s.descricao}" está pronto.`;

    if (recibos[s.id]) {
      const valor = s.valor ? Number(s.valor).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : 'a combinar';
      texto += `\n\n*Recibo - pedido nº ${s.numero}*\nServiço: ${s.descricao}\nValor: ${valor}` +
        `\nSituação: ${s.pago ? 'pago' : `recebido ${reais(s.recebido)}, falta ${reais(Math.max(0, Number(s.valor ?? 0) - Number(s.recebido)))}`}` +
        (s.entregue ? `\nEntregue em: ${s.entregue}` : '');
    }
    window.open(`https://wa.me/${fone}?text=${encodeURIComponent(texto)}`, '_blank');
  }

  const forma = s => formas[s.id] ?? 'Dinheiro';

  async function receber(s, restante) {
    const valor = Number(parcial[s.id] || restante);
    if (!(valor > 0)) return alert('Informe um valor');
    if (await enviar(`${API}/${s.id}/receber`, 'POST', { valor, forma: forma(s) }))
      setParcial(p => ({ ...p, [s.id]: '' }));
  }

  function darBaixa(s, restante) {
    const msg = restante > 0
      ? `Entregar e receber ${reais(restante)} de ${s.cliente} (${forma(s)})?`
      : `Marcar o pedido nº ${s.numero} como entregue?`;
    if (confirm(msg)) enviar(`${API}/${s.id}/baixa`, 'POST', { forma: forma(s), receber: Number(s.valor) > 0 });
  }

  function entregarAReceber(s, restante) {
    if (confirm(`Entregar com ${reais(restante)} ainda a receber?`))
      enviar(`${API}/${s.id}/baixa`, 'POST', { receber: false });
  }

  async function folha(s) {
    const janela = window.open('', '_blank');
    if (!janela) return alert('Libere os pop-ups para imprimir');
    imprimir(janela, s, await buscarFotos(s.id));
  }

  return (
    <section>
      <h3>Pedidos</h3>
      <form onSubmit={salvar}>
        {!clienteId && <select name="cliente_id" value={form.cliente_id} onChange={mudar} required>
          <option value="">Cliente...</option>
          {clientes.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
        </select>}
        <input name="descricao" placeholder="Descrição" value={form.descricao} onChange={mudar} required />
        <label>Prazo: <input name="prazo" type="date" value={form.prazo} onChange={mudar} /></label>
        <input name="valor" type="number" step="0.01" min="0" placeholder="Valor" value={form.valor} onChange={mudar} />
        <textarea name="detalhes" placeholder="Detalhes do pedido" rows="4" value={form.detalhes} onChange={mudar} />

        <label className="largo">Fotos: <input type="file" accept="image/*" multiple onChange={adicionarFotos} /></label>
        {form.fotos.map((f, i) => (
          <div className="foto" key={i}>
            <img src={f.imagem} alt={`Foto ${i + 1}`} />
            <textarea placeholder="O que realizar nesta peça" value={f.legenda ?? ''}
              onChange={e => setForm({ ...form, fotos: form.fotos.map((x, j) => j === i ? { ...x, legenda: e.target.value } : x) })} />
            <button type="button" onClick={() => setForm({ ...form, fotos: form.fotos.filter((_, j) => j !== i) })}>Remover</button>
          </div>
        ))}

        <button>{editando ? 'Salvar' : 'Cadastrar'}</button>
        {editando && <button className="suave" type="button" onClick={limpar}>Cancelar</button>}
      </form>

      <BarraExcluir sel={sel} url={API} aviso="Os pagamentos deles também saem do saldo."
        ids={servicos.filter(s => !clienteId || s.cliente_id === clienteId).map(s => s.id)}
        depois={async () => { limpar(); await carregar(); }} />
      <ul>
        {servicos.filter(s => !clienteId || s.cliente_id === clienteId).map(s => {
          const sit = situacao(s);
          const recebido = Number(s.recebido);
          const restante = Math.max(0, Number(s.valor ?? 0) - recebido);
          const entregue = s.status === 'entregue';
          return (
            <li key={s.id} className={`linha sit-${sit.cor}`}>
              <Caixa sel={sel} id={s.id} />
              <details>
                <summary>Pedido nº {s.numero}: {s.descricao} <span className={`selo ${sit.cor}`}>{sit.texto}</span></summary>
                <p>Valor: {s.valor ? reais(s.valor) : 'não informado'} | Recebido: {reais(recebido)}{restante > 0 && ` | Falta: ${reais(restante)}`}</p>
                <p>Entrada: {s.entrada} | Prazo: {s.prazo ?? 'não definido'}</p>
                <div className="acoes">
                  {entregue
                    ? <b>Entregue {s.entregue}</b>
                    : <select value={s.status} onChange={e => enviar(`${API}/${s.id}`, 'PATCH', { status: e.target.value })}>
                        {STATUS.map(st => <option key={st}>{st}</option>)}
                      </select>}
                  {restante > 0 && <>
                    <select value={forma(s)} onChange={e => setFormas({ ...formas, [s.id]: e.target.value })}>
                      {['Dinheiro', 'Pix', 'Cartão'].map(f => <option key={f}>{f}</option>)}
                    </select>
                    <input className="curto" type="number" step="0.01" min="0.01" max={restante}
                      placeholder={`Receber (falta ${restante.toFixed(2)})`} value={parcial[s.id] ?? ''}
                      onChange={e => setParcial({ ...parcial, [s.id]: e.target.value })} />
                    <button onClick={() => receber(s, restante)}>Receber</button>
                  </>}
                  {s.pago && <b>Pago</b>}
                  {!entregue && <button onClick={() => darBaixa(s, restante)}>{restante > 0 ? 'Dar baixa' : 'Marcar entregue'}</button>}
                  {!entregue && restante > 0 && <button className="suave" onClick={() => entregarAReceber(s, restante)}>Entregar (a receber)</button>}
                  {(s.status === 'pronto' || entregue) && <>
                    <label> <input type="checkbox" checked={recibos[s.id] ?? false}
                      onChange={e => setRecibos({ ...recibos, [s.id]: e.target.checked })} /> Enviar recibo</label>
                    <button className="zap" onClick={() => avisar(s)}>WhatsApp</button>
                  </>}
                  <button className="suave" onClick={() => folha(s)}>Imprimir folha</button>
                  <button className="suave" onClick={() => editar(s)}>Editar</button>
                  <button className="perigo" onClick={async () => {
                    const aviso = recebido > 0 ? ' Os pagamentos recebidos também serão removidos do saldo.' : '';
                    if (!confirm(`Excluir o pedido nº ${s.numero}?${aviso}`)) return;
                    if (await enviar(`${API}/${s.id}`, 'DELETE') && editando === s.id) limpar();
                  }}>Excluir</button>
                </div>
              </details>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
