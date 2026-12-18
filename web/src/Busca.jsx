import { useEffect, useRef, useState } from 'react';
import { URL_API } from './config';

export default function Busca({ onCliente, onPagamentos }) {
  const [q, setQ] = useState('');
  const [r, setR] = useState(null);
  const caixa = useRef(null);

  useEffect(() => {
    const termo = q.trim();
    if (!termo) return setR(null);
    const t = setTimeout(async () => {
      const res = await fetch(`${URL_API}/busca?q=${encodeURIComponent(termo)}`);
      if (res.ok) setR(await res.json());
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    const fora = e => { if (caixa.current && !caixa.current.contains(e.target)) setR(null); };
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, []);

  const fechar = () => { setQ(''); setR(null); };
  const vazio = r && !r.clientes.length && !r.pedidos.length && !r.pagamentos.length;

  return (
    <div className="busca" ref={caixa}>
      <input type="search" placeholder="Buscar cliente, pedido ou conta..." aria-label="Busca geral"
        value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => e.key === 'Escape' && fechar()} />
      {r && (
        <div className="resultados">
          {vazio && <p>Nada encontrado.</p>}
          {r.clientes.length > 0 && <h4>Clientes</h4>}
          {r.clientes.map(c => (
            <button key={`c${c.id}`} onClick={() => { onCliente(c.id); fechar(); }}>{c.nome} <small>{c.telefone}</small></button>
          ))}
          {r.pedidos.length > 0 && <h4>Pedidos</h4>}
          {r.pedidos.map(p => (
            <button key={`p${p.id}`} onClick={() => { onCliente(p.cliente_id); fechar(); }}>
              {p.cliente}: pedido nº {p.numero}, {p.descricao}
            </button>
          ))}
          {r.pagamentos.length > 0 && <h4>Pagamentos</h4>}
          {r.pagamentos.map(p => (
            <button key={`g${p.id}`} onClick={() => { onPagamentos(); fechar(); }}>
              {[p.categoria, p.nome, p.descricao].filter(Boolean).join(' - ')} <small>{p.pago ? 'pago' : 'a pagar'}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
