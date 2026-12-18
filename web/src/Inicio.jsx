import { useEffect, useState } from 'react';
import { URL_API } from './config';
import { reais } from './util';

function prazo(dias, rotuloAtraso, rotuloFuturo) {
  if (dias < 0) return { cor: 'vermelho', texto: `${rotuloAtraso} ${-dias} dia(s)` };
  if (dias === 0) return { cor: 'laranja', texto: 'Vence hoje' };
  if (dias <= 2) return { cor: 'laranja', texto: `${rotuloFuturo} ${dias} dia(s)` };
  return { cor: 'amarelo', texto: `${rotuloFuturo} ${dias} dia(s)` };
}

export default function Inicio({ admin, onCliente, onIr }) {
  const [p, setP] = useState(null);
  const [erro, setErro] = useState('');

  useEffect(() => {
    fetch(`${URL_API}/painel`)
      .then(r => (r.ok ? r.json() : Promise.reject()))
      .then(setP)
      .catch(() => setErro('Não foi possível carregar o painel.'));
  }, []);

  if (erro) return <p>{erro}</p>;
  if (!p) return <p>Carregando...</p>;

  const atrasados = p.pedidos.filter(x => x.dias < 0).length;

  return (
    <section>
      <h2>Início</h2>

      <div className="resumo">
        <div>Pedidos em andamento<b>{p.abertos}</b></div>
        <div>Prontos para retirar<b>{p.prontos}</b></div>
        <div className={atrasados ? 'saida' : ''}>Pedidos atrasados<b>{atrasados}</b></div>
        {admin && <>
          <div>A receber de clientes<b>{reais(p.aReceber)}</b></div>
          <div className="entrada">Entradas do mês<b>{reais(p.mes.entradas)}</b></div>
          <div className="saida">Saídas do mês<b>{reais(p.mes.saidas)}</b></div>
          <div>Saldo do mês<b>{reais(Number(p.mes.entradas) - Number(p.mes.saidas))}</b></div>
        </>}
      </div>

      <h3>Pedidos atrasados ou que vencem em até 7 dias</h3>
      {p.pedidos.length === 0 && <p>Tudo em dia.</p>}
      <ul>
        {p.pedidos.map(x => {
          const s = prazo(x.dias, 'Atrasado', 'Vence em');
          return (
            <li key={x.id} className={`linha sit-${s.cor}`}>
              <div style={{ flex: 1 }}>
                <button className="nome" onClick={() => onCliente(x.cliente_id)}>
                  {x.cliente}: pedido nº {x.numero}, {x.descricao}
                </button>
                <span className={`selo ${s.cor}`}>{s.texto}</span> <small>prazo {x.prazo}</small>
              </div>
            </li>
          );
        })}
      </ul>

      {admin && <>
        <h3>Contas vencidas ou que vencem em até 7 dias</h3>
        {p.contas.length === 0 && <p>Nenhuma conta pendente nesse período.</p>}
        <ul>
          {p.contas.map(c => {
            const s = prazo(c.dias, 'Vencida há', 'Vence em');
            return (
              <li key={c.id} className={`linha sit-${s.cor}`}>
                <div style={{ flex: 1 }}>
                  <button className="nome" onClick={() => onIr('Pagamentos')}>
                    {[c.categoria, c.nome, c.descricao].filter(Boolean).join(' - ')} - {reais(c.valor)}
                  </button>
                  <span className={`selo ${s.cor}`}>{s.texto}</span> <small>vencimento {c.venc}</small>
                </div>
              </li>
            );
          })}
        </ul>
      </>}

      <h3>Estoque baixo</h3>
      {p.estoque.length === 0 && <p>Nenhum item abaixo do mínimo.</p>}
      <ul>
        {p.estoque.map(i => (
          <li key={i.id} className="linha sit-vermelho">
            <button className="nome" onClick={() => onIr('Estoque')}>
              {i.nome}: {Number(i.quantidade)} {i.unidade} (mínimo {Number(i.minimo)})
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
