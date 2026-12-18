const esc = t => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function imprimir(janela, s, fotos) {
  const valor = s.valor ? Number(s.valor).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : 'a combinar';
  janela.document.write(`<!doctype html><meta charset="utf-8"><title>Pedido ${s.numero}</title>
  <style>
    body{font-family:Arial,sans-serif;margin:24px;white-space:normal}
    .foto{display:flex;gap:16px;margin-bottom:12px;break-inside:avoid}
    img{width:220px;max-height:220px;object-fit:contain}
    p,.foto div{white-space:pre-wrap}
    .assina{margin-top:48px;break-inside:avoid}
  </style>
  <body onload="print()">
  <h1>Qualicorte - Folha do pedido nº ${s.numero}</h1>
  <p><b>Cliente:</b> ${esc(s.cliente)}  <b>Telefone:</b> ${esc(s.telefone)}</p>
  <p><b>Entrada:</b> ${s.entrada}  <b>Prazo:</b> ${s.prazo || '-'}  <b>Entrega:</b> ${s.entregue || '___/___/______ ___:___'}</p>
  <p><b>Serviço:</b> ${esc(s.descricao)}<br><b>Valor:</b> ${valor}</p>
  <p><b>Detalhes do pedido:</b><br>${esc(s.detalhes) || '-'}</p>
  ${fotos.map(f => `<div class="foto"><img src="${esc(f.imagem)}"><div>${esc(f.legenda)}</div></div>`).join('')}
  <div class="assina">
    <h3>Termo de recebimento</h3>
    <p>Declaro que o serviço descrito acima foi realizado e que o recebi nesta data.</p>
    <br><p>Assinatura: ________________________________________</p>
    <p>Nome: ____________________________  CPF: __________________</p>
    <p>Data: ___/___/______  Hora: ___:___</p>
  </div>`);
  janela.document.close();
}

export function imprimirOrcamento(janela, o) {
  const valor = o.valor ? Number(o.valor).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : 'a combinar';
  janela.document.write(`<!doctype html><meta charset="utf-8"><title>Orçamento ${o.numero}</title>
  <style>body{font-family:Arial,sans-serif;margin:24px} p{white-space:pre-wrap}</style>
  <body onload="print()">
  <h1>Qualicorte - Orçamento nº ${o.numero}</h1>
  <p><b>Cliente:</b> ${esc(o.cliente)}  <b>Telefone:</b> ${esc(o.telefone)}</p>
  <p><b>Data:</b> ${o.criado}  <b>Válido até:</b> ${o.validade || '-'}</p>
  <p><b>Serviço:</b> ${esc(o.descricao)}</p>
  <p><b>Detalhes:</b><br>${esc(o.detalhes) || '-'}</p>
  <p><b>Prazo de entrega:</b> ${o.prazo || 'a combinar'}</p>
  <h2>Valor: ${valor}</h2>
  <div style="margin-top:48px"><p>De acordo: ________________________________________  Data: ___/___/______</p></div>`);
  janela.document.close();
}

export function imprimirTabela(janela, titulo, subtitulo, colunas, linhas) {
  janela.document.write(`<!doctype html><meta charset="utf-8"><title>${esc(titulo)}</title>
  <style>body{font-family:Arial,sans-serif;margin:24px} table{border-collapse:collapse;width:100%}
  th,td{border:1px solid #999;padding:6px 8px;text-align:left;font-size:13px} th{background:#eee}</style>
  <body onload="print()"><h1>Qualicorte - ${esc(titulo)}</h1><p>${esc(subtitulo)}</p>
  <table><thead><tr>${colunas.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead>
  <tbody>${linhas.map(l => `<tr>${l.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
  janela.document.close();
}
