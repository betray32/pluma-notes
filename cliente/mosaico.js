import { ajustes } from './ajustes.js';
import { fechaMedia, t } from './i18n.js';
import { $, el, icono, normalizar } from './util.js';

// Todas las libretas a la vista, como cuadernos sobre una mesa.
let orden = 'nombre';
let firma = '';

const ORDENES = {
  nombre: (a, b) => a.nombre.localeCompare(b.nombre, ajustes.idioma, { numeric: true }),
  cantidad: (a, b) => b.cantidad - a.cantidad || ORDENES.nombre(a, b),
  reciente: (a, b) => (b.notas[0]?.actualizado ?? '').localeCompare(a.notas[0]?.actualizado ?? '') || ORDENES.nombre(a, b),
};
const cuantas = (n) => (n === 1 ? t('unaNota') : n ? t('nNotas', n) : t('moSinNotas'));

function tapa(l, i, { matiz, irA, menuLibreta }) {
  const mas = el('button', { type: 'button', className: 'icono', 'aria-label': `${t('opcionesLibreta')}: ${l.nombre}`, title: t('opcionesLibreta'), onclick: () => menuLibreta(mas, l.nombre) }, icono('mas'));
  const abrir = el('button', { type: 'button', className: 'mo-abrir', 'data-libreta': l.nombre, title: l.nombre, onclick: async (e) => {
    await irA({ tipo: 'libreta', valor: l.nombre });
    if (!e.detail) document.querySelector('#notas .tarjeta')?.focus(); // con el teclado se sigue en sus notas
  } },
    el('strong', { textContent: l.nombre }), el('small', { textContent: cuantas(l.cantidad) }),
    el('span', { className: 'mo-notas' }, ...l.notas.slice(0, 3).map((n) => el('span', { textContent: n.titulo }))),
    l.notas.length ? el('small', { className: 'mo-fecha', textContent: t('moEditada', fechaMedia(new Date(l.notas[0].actualizado))) }) : null);
  const caja = el('div', { className: `mo-libreta matiz-${matiz(l.nombre)}`, style: `--i:${Math.min(i, 24)}`, oncontextmenu: (e) => { e.preventDefault(); menuLibreta(mas, l.nombre); } }, abrir, mas);
  return caja;
}

export function pintarMosaico(estado, acciones, { entera = false } = {}) {
  const raiz = $('mosaico');
  if (entera || !raiz.children.length) {
    firma = '';
    const filtro = el('input', { id: 'mo-filtro', type: 'search', autocomplete: 'off', placeholder: t('moFiltrar'), 'aria-label': t('moFiltrar'), oninput: () => pintarMosaico(estado, acciones) });
    const selector = el('select', { id: 'mo-orden', 'aria-label': t('ordenar'), onchange: (e) => { orden = e.target.value; pintarMosaico(estado, acciones); } },
      ...[['nombre', 'moPorNombre'], ['cantidad', 'moPorCantidad'], ['reciente', 'moPorReciente']].map(([v, c]) => el('option', { value: v, textContent: t(c), selected: v === orden })));
    raiz.replaceChildren(
      el('header', {}, el('button', { type: 'button', className: 'icono volver-lista', 'aria-label': t('volver'), onclick: () => acciones.irA({ tipo: 'todas' }) }, icono('volver')),
        el('div', {}, el('h1', { textContent: t('mosaico') }), el('p', { id: 'mo-resumen', role: 'status' }))),
      el('div', { className: 'mo-barra' }, el('label', { className: 'busqueda' }, icono('buscar'), filtro), selector),
      el('div', { id: 'mo-mesa' }));
  }
  const porLibreta = new Map(estado.libretas.map((l) => [l.nombre, { ...l, notas: [] }]));
  for (const n of estado.todas) porLibreta.get(n.libreta)?.notas.push(n);
  for (const l of porLibreta.values()) l.notas.sort((a, b) => (b.actualizado ?? '').localeCompare(a.actualizado ?? ''));
  const q = normalizar($('mo-filtro').value.trim());
  const libretas = [...porLibreta.values()].filter((l) => normalizar(l.nombre).includes(q)).sort(ORDENES[orden]);
  const nueva = JSON.stringify([orden, q, libretas.map((l) => [l.nombre, l.cantidad, ...l.notas.slice(0, 3).map((n) => [n.titulo, n.actualizado])])]);
  if (nueva === firma) return;
  firma = nueva;
  $('mo-resumen').textContent = libretas.length || !q ? `${libretas.length === 1 ? t('moUna') : t('moVarias', libretas.length)} · ${cuantas(libretas.reduce((s, l) => s + l.cantidad, 0))}` : t('sinResultados', $('mo-filtro').value.trim());
  const foco = document.activeElement?.dataset?.libreta;
  $('mo-mesa').classList.toggle('entra', entera);
  $('mo-mesa').replaceChildren(...libretas.map((l, i) => tapa(l, i, acciones)),
    ...(q ? [] : [el('button', { type: 'button', className: 'mo-nueva', style: `--i:${Math.min(libretas.length, 24)}`, onclick: acciones.nuevaLibreta }, icono('agregar'), el('span', { textContent: t('nuevaLibreta') }))]));
  if (foco) [...$('mo-mesa').querySelectorAll('.mo-abrir')].find((b) => b.dataset.libreta === foco)?.focus();
}
