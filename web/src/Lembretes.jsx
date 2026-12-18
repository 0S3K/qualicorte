import { useEffect, useState } from 'react';
import { URL_API } from './config';

const API = `${URL_API}/lembretes`;
const JSON_H = { 'Content-Type': 'application/json' };

export default function Lembretes() {
  const [aberto, setAberto] = useState(false);
  const [lista, setLista] = useState([]);
  const [novo, setNovo] = useState('');
  const [editando, setEditando] = useState(null);
  const [texto, setTexto] = useState('');

  async function carregar() {
    const res = await fetch(API);
    if (res.ok) setLista(await res.json());
  }
  useEffect(() => { carregar(); }, []);

  async function enviar(url, method, dados) {
    const res = await fetch(url, { method, headers: JSON_H, body: JSON.stringify(dados) });
    if (!res.ok) return alert('Não foi possível salvar o lembrete');
    await carregar();
  }

  async function adicionar(e) {
    e.preventDefault();
    if (!novo.trim()) return;
    await enviar(API, 'POST', { texto: novo.trim() });
    setNovo('');
  }

  async function salvarEdicao(l) {
    setEditando(null);
    if (texto.trim() && texto.trim() !== l.texto) await enviar(`${API}/${l.id}`, 'PUT', { texto: texto.trim(), feito: l.feito });
  }

  const pendentes = lista.filter(l => !l.feito).length;

  return (
    <div className="lembretes">
      <button className="suave" aria-expanded={aberto} onClick={() => setAberto(!aberto)}>
        Lembretes{pendentes > 0 && <span className="contador">{pendentes}</span>}
      </button>

      {aberto && (
        <div className="bloco">
          <form onSubmit={adicionar}>
            <input placeholder="Novo lembrete..." value={novo} onChange={e => setNovo(e.target.value)} />
            <button>Adicionar</button>
          </form>

          {lista.length === 0 && <p className="vazio">Nenhum lembrete.</p>}
          <ul>
            {lista.map(l => (
              <li key={l.id} className={l.feito ? 'feito' : ''}>
                <input type="checkbox" aria-label="Concluído" checked={l.feito}
                  onChange={() => enviar(`${API}/${l.id}`, 'PUT', { texto: l.texto, feito: !l.feito })} />
                {editando === l.id
                  ? <textarea autoFocus value={texto} onChange={e => setTexto(e.target.value)}
                      onBlur={() => salvarEdicao(l)}
                      onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.target.blur(); } }} />
                  : <span title="Clique para editar" onClick={() => { setEditando(l.id); setTexto(l.texto); }}>{l.texto}</span>}
                <button className="perigo" aria-label="Excluir lembrete"
                  onClick={() => confirm('Excluir este lembrete?') && enviar(`${API}/${l.id}`, 'DELETE')}>×</button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
