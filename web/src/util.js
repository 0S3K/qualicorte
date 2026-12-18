export const reais = v => Number(v ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const hojeISO = () => new Date().toLocaleDateString('sv-SE');

// Abre o WhatsApp com a mensagem pronta (o envio é feito por você)
export function abrirWhats(telefone, texto) {
  let fone = String(telefone ?? '').replace(/\D/g, '');
  if (fone.length === 10 || fone.length === 11) fone = '55' + fone;
  if (fone.length < 12) return alert('Cadastre o telefone do cliente com DDD');
  window.open(`https://wa.me/${fone}?text=${encodeURIComponent(texto)}`, '_blank');
}
