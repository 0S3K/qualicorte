import { useEffect, useState } from 'react';
import { URL_API } from './config';
import { reais, hojeISO } from './util';

const rotuloMes = m => `${m.slice(5)}/${m.slice(0, 4)}`;

export default function Relatorios() {
  const [mes, setMes] = useState(hojeISO().slice(0, 7));
  const [d, setD] = useState(null);
  const [erro, setErro] = useState('');

  useEffect(() => {
    if (!mes) return;
    setErro('');
    fetch(`${URL_API}/relatorios?mes=${mes}`)
      .then(r => (r.ok ? r.json() : Promise.reject()))
      .then(setD)
      .catch(() => setErro('Não foi possível carregar o relatório.'));
  }, [mes]);

  const atual = d?.meses.find(m => m.mes === mes);
  const entradas = Number(atual?.entradas ?? 0);
  const saidas = Number(atual?.saidas ?? 0);
  const maior = Math.max(1, ...(d?.meses ?? []).flatMap(m => [Number(m.entradas), Number(m.saidas)]));
  const maiorGrupo = Math.max(1, ...(d?.porGrupo ?? []).map(g => Number(g.total)));

  return (
    <section>
      <h2>Relatórios</h2>
      <div className="filtros">
        <label>Mês: <input type="month" value={mes} onChange={e => setMes(e.target.value)} /></label>
        <button className="suave" onClick={() => window.print()}>Imprimir / salvar em PDF</button>
      </div>
      {erro && <p>{erro}</p>}

      <div className="resumo">
        <div className="entrada">Entradas<b>{reais(entradas)}</b></div>
        <div className="saida">Saídas<b>{reais(saidas)}</b></div>
        <div className={entradas - saidas >= 0 ? 'entrada' : 'saida'}>Lucro do mês<b>{reais(entradas - saidas)}</b></div>
      </div>

      {d && <>
        <h3>Últimos meses</h3>
        <div className="grafico" role="img" aria-label="Entradas e saídas dos últimos meses">
          {d.meses.map(m => (
            <div key={m.mes} className="coluna">
              <div className="barras">
                <span className="b-entrada" style={{ height: `${(Number(m.entradas) / maior) * 100}%` }} title={`Entradas ${reais(m.entradas)}`} />
                <span className="b-saida" style={{ height: `${(Number(m.saidas) / maior) * 100}%` }} title={`Saídas ${reais(m.saidas)}`} />
              </div>
              <small>{rotuloMes(m.mes)}</small>
              <small className={Number(m.entradas) - Number(m.saidas) >= 0 ? 'positivo' : 'negativo'}>
                {reais(Number(m.entradas) - Number(m.saidas))}
              </small>
            </div>
          ))}
        </div>
        <p><span className="legenda entrada" /> Entradas <span className="legenda saida" /> Saídas</p>

        <h3>Lucro por cliente em {rotuloMes(mes)}</h3>
        {d.porCliente.length === 0 ? <p>Sem movimentação de clientes neste mês.</p> : (
          <div className="rolagem">
            <table>
              <thead><tr><th>Cliente</th><th>Receita</th><th>Custo</th><th>Lucro</th></tr></thead>
              <tbody>
                {d.porCliente.map(c => {
                  const lucro = Number(c.receita) - Number(c.custo);
                  return (
                    <tr key={c.nome}>
                      <td>{c.nome}</td><td>{reais(c.receita)}</td><td>{reais(c.custo)}</td>
                      <td className={lucro >= 0 ? 'positivo' : 'negativo'}>{reais(lucro)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p><small>Receita: o que o cliente pagou no mês. Custo: saídas lançadas com o nome dele no campo "Nome".</small></p>

        <h3>Gastos por grupo em {rotuloMes(mes)}</h3>
        {d.porGrupo.length === 0 && <p>Nenhuma saída neste mês.</p>}
        <ul>
          {d.porGrupo.map(g => (
            <li key={g.grupo} className="sit-vermelho">
              <b>{g.grupo}</b>: {reais(g.total)}
              <div className="barra-grupo"><span style={{ width: `${(Number(g.total) / maiorGrupo) * 100}%` }} /></div>
            </li>
          ))}
        </ul>
      </>}
    </section>
  );
}
