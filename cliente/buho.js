import { el, sinMovimiento } from './util.js';

const NS = 'http://www.w3.org/2000/svg';
// El dibujo es una imagen; los párpados se superponen dentro de los lentes.
export function crearBuho() {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 1254 1254');
  for (const [x, y, r] of [[553, 466, 92], [800, 465, 88]]) {
    const parpado = document.createElementNS(NS, 'circle');
    for (const [k, v] of Object.entries({ cx: x, cy: y, r })) parpado.setAttribute(k, v);
    svg.append(parpado);
    const linea = document.createElementNS(NS, 'path');
    linea.setAttribute('d', `M${x - r + 14} ${y + 26}q${r - 14} 46 ${2 * r - 28} 0`);
    svg.append(linea);
  }
  svg.setAttribute('aria-hidden', 'true');
  const buho = el('div', { className: 'buho' }, el('img', { src: '/buho.webp', alt: '', draggable: false }), svg);
  const pestanear = () => {
    if (!buho.isConnected) return;
    if (!sinMovimiento() && !document.hidden && !buho.classList.contains('dormido')) {
      buho.classList.add('parpadea');
      setTimeout(() => buho.classList.remove('parpadea'), 150);
    }
    setTimeout(pestanear, 2500 + Math.random() * 4000);
  };
  setTimeout(pestanear, 1500);
  return buho;
}

let relojes = [];
// Escribe mientras escribes, salta al guardar y se duerme si no pasa nada.
export function animarBuho(buho, gesto) {
  relojes.forEach(clearTimeout);
  buho.classList.remove('escribe', 'salta', 'dormido');
  if (gesto === 'salta') void buho.offsetWidth;
  buho.classList.add(gesto);
  relojes = [
    setTimeout(() => buho.classList.remove(gesto), gesto === 'salta' ? 700 : 900),
    setTimeout(() => buho.classList.add('dormido'), 60_000),
  ];
}
