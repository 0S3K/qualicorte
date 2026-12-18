import { useState } from 'react';

export function useSelecao() {
  const [marcados, setMarcados] = useState([]);
  const alternar = id => setMarcados(m => m.includes(id) ? m.filter(x => x !== id) : [...m, id]);
  return { marcados, setMarcados, alternar };
}

export function Caixa({ sel, id }) {
  return <input type="checkbox" aria-label="Selecionar" checked={sel.marcados.includes(id)}
    onChange={() => sel.alternar(id)} />;
}

// Barra com "marcar todos" e "excluir selecionados"
export function BarraExcluir({ sel, ids, url, aviso = '', depois }) {
  const escolhidos = ids.filter(id => sel.marcados.includes(id));
  if (!ids.length) return null;

  async function excluir() {
    if (!confirm(`Excluir ${escolhidos.length} item(ns)? ${aviso}`)) return;
    let falhas = 0;
    for (const id of escolhidos) {
      const res = await fetch(`${url}/${id}`, { method: 'DELETE' });
      if (!res.ok) falhas++;
    }
    sel.setMarcados([]);
    await depois();
    if (falhas) alert(`${falhas} item(ns) não puderam ser excluídos. Cliente com pedidos não é apagado.`);
  }

  return (
    <div className="barra">
      <label>
        <input type="checkbox" checked={escolhidos.length === ids.length}
          onChange={e => sel.setMarcados(e.target.checked ? ids : [])} /> Marcar todos
      </label>
      {escolhidos.length > 0 &&
        <button type="button" className="perigo" onClick={excluir}>Excluir selecionados ({escolhidos.length})</button>}
    </div>
  );
}
