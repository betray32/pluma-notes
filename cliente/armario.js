import { ajustes } from './ajustes.js';
import { fechaMedia, t } from './i18n.js';
import { $, el, icono, intentar, resaltar, sinMovimiento } from './util.js';

// El archivo a ventana completa: cada libreta guardada es una caja y cada nota, una carpeta.
const TANDA = 120;
let firma = '';
let hasta = TANDA;
let vigia;

const cuantas = (n) => (n === 1 ? t('unaNota') : n ? t('nNotas', n) : t('moSinNotas'));

// La tarjeta sube y se va mientras se devuelve; si no se pudo, vuelve a su sitio.
function botonSacar(nombre, clave, caja, devolver) {
  return el('button', { type: 'button', className: 'ar-sacar', title: t(clave), 'aria-label': `${t(clave)}: ${nombre}`, onclick: intentar(async (e) => {
    const boton = e.currentTarget;
    if (boton.ariaBusy) return; // no se desactiva: perdería el foco del teclado
    boton.ariaBusy = 'true';
    const ida = sinMovimiento() ? null : caja().animate([{}, { opacity: 0, transform: 'translateY(-46px) scale(.94)' }], { duration: 260, easing: 'cubic-bezier(.5, 0, .8, .4)', fill: 'forwards' });
    await devolver();
    ida?.cancel();
    boton.ariaBusy = null;
  }) }, icono('desarchivar'), el('span', { textContent: t('arSacar') }));
}

function caja(l, i, q, { matiz, irA, menuLibreta, archivarLibreta }) {
  const sacar = botonSacar(l.nombre, 'sacarLibreta', () => e, () => archivarLibreta(l.nombre, false));
  const e = el('div', { className: `ar-caja matiz-${matiz(l.nombre)}`, 'data-id': l.id, style: `--i:${Math.min(i, 24)}`, oncontextmenu: (x) => { x.preventDefault(); menuLibreta(sacar, l.nombre); } },
    el('span', { className: 'ar-hojas', 'aria-hidden': 'true' }, ...l.notas.slice(0, 3).reverse().map((n) => el('span', { textContent: n.titulo }))),
    el('span', { className: 'ar-tapa', 'aria-hidden': 'true' }),
    el('button', { type: 'button', className: 'ar-abrir', title: l.nombre, onclick: () => irA({ tipo: 'libreta', valor: l.nombre }) },
      el('span', { className: 'ar-rotulo' }, el('strong', {}, ...resaltar(l.nombre, q)), el('small', { textContent: cuantas(l.cantidad) }))),
    sacar);
  return e;
}

function carpeta(n, i, q, { matiz, abrir, archivarLibreta, devolverNota }) {
  const enCaja = n.archivada === 'libreta';
  const e = el('div', { className: `ar-carpeta matiz-${matiz(n.libreta)}`, 'data-id': n.id, style: `--i:${Math.min(i, 24)}` },
    el('span', { className: 'ar-hoja', 'aria-hidden': 'true' }),
    el('button', { type: 'button', className: 'ar-abrir', title: n.titulo, onclick: () => abrir(n.id) },
      el('span', { className: 'ar-lengueta' }, icono('libreta'), el('span', {}, ...resaltar(n.libreta, q))),
      el('strong', {}, ...resaltar(n.titulo, q)),
      n.privada ? el('span', { className: 'ar-extracto' }, icono('candado'), t('contenidoOculto')) : el('span', { className: 'ar-extracto' }, ...resaltar(n.extracto ?? '', q)),
      el('small', { textContent: fechaMedia(new Date(ajustes.orden === 'creado' ? n.creado || n.actualizado : n.actualizado)) })),
    botonSacar(enCaja ? n.libreta : n.titulo, enCaja ? 'sacarLibreta' : 'sacar', () => e, () => (enCaja ? archivarLibreta(n.libreta, false) : devolverNota(n))));
  return e;
}

const seccion = (clave, dibujo, cantidad, clase, piezas) => el('section', { className: 'ar-seccion' },
  el('h2', {}, icono(dibujo), t(clave), el('small', { textContent: cantidad })), el('div', { className: clase }, ...piezas));

export function pintarArmario(estado, acciones, { entera = false } = {}) {
  const raiz = $('armario');
  if (entera || !raiz.children.length) {
    firma = '';
    hasta = TANDA;
    // El filtro y el orden son los de la lista: al abrir una nota se sigue viendo lo mismo al lado.
    const pasar = (destino, evento) => (e) => { $(destino).value = e.target.value; $(destino).dispatchEvent(new Event(evento)); };
    raiz.replaceChildren(
      el('header', {}, el('button', { type: 'button', className: 'icono volver-lista', 'aria-label': t('volver'), onclick: () => acciones.irA({ tipo: 'todas' }) }, icono('volver')),
        el('div', {}, el('h1', { textContent: t('archivo') }), el('p', { id: 'ar-resumen', role: 'status' }))),
      el('div', { className: 'mo-barra' },
        el('label', { className: 'busqueda' }, icono('buscar'), el('input', { id: 'ar-filtro', type: 'search', autocomplete: 'off', placeholder: t('arBuscar'), 'aria-label': t('arBuscar'), oninput: pasar('buscar', 'input') })),
        el('select', { id: 'ar-orden', 'aria-label': t('ordenar'), onchange: pasar('orden', 'change') }, ...[...$('orden').options].map((o) => el('option', { value: o.value, textContent: o.textContent, selected: o.value === ajustes.orden })))),
      el('div', { id: 'ar-mesa' }));
  }
  const q = $('buscar').value.trim();
  if (document.activeElement !== $('ar-filtro')) $('ar-filtro').value = $('buscar').value;
  $('ar-orden').value = ajustes.orden;
  const nada = !estado.archivo.length && !estado.libretasArchivadas.length;
  raiz.querySelector('.mo-barra').hidden = nada;
  $('ar-resumen').textContent = nada ? '' : $('resumen').textContent;

  const libretas = estado.visibles.filter((x) => x.deLibreta).map((l) => ({ ...l, notas: estado.archivo.filter((n) => n.libreta === l.nombre).sort((a, b) => b.actualizado.localeCompare(a.actualizado)) }));
  const notas = estado.visibles.filter((x) => !x.deLibreta);
  const nueva = JSON.stringify([q, nada, ajustes.orden, hasta, libretas.map((l) => [l.nombre, l.cantidad, acciones.matiz(l.nombre), l.notas.slice(0, 3).map((n) => n.titulo)]),
    notas.length, notas.slice(0, hasta).map((n) => [n.id, n.titulo, n.extracto, n.actualizado, n.archivada, n.privada, acciones.matiz(n.libreta)])]);
  if (nueva === firma) return;
  firma = nueva;

  const mesa = $('ar-mesa');
  const conFoco = mesa.contains(document.activeElement) ? document.activeElement : null;
  const piezas = () => [...mesa.querySelectorAll('[data-id]')];
  const lugar = conFoco ? piezas().findIndex((x) => x.contains(conFoco)) : -1;
  const id = piezas()[lugar]?.dataset.id;
  mesa.classList.toggle('entra', entera);
  vigia?.disconnect();
  if (nada) {
    mesa.replaceChildren(el('div', { className: 'ar-vacio' }, el('div', { className: 'ar-caja', 'aria-hidden': 'true' }, acciones.crearBuho(), el('span', { className: 'ar-tapa' }), el('span', { className: 'ar-abrir' })),
      el('h2', { textContent: t('archivoVacio') }), el('p', { textContent: t('arPista') })));
  } else {
    mesa.replaceChildren(...[
      libretas.length && seccion('libretas', 'libreta', libretas.length, 'ar-cajas', libretas.map((l, i) => caja(l, i, q, acciones))),
      notas.length && seccion('notas', 'todas', notas.length, 'ar-carpetas', notas.slice(0, hasta).map((n, i) => carpeta(n, libretas.length + i, q, acciones))),
    ].filter(Boolean));
    if (notas.length > hasta) {
      const fin = el('div', { className: 'ar-fin' });
      mesa.append(fin);
      vigia = new IntersectionObserver(([x]) => { if (x.isIntersecting) { hasta += TANDA; pintarArmario(estado, acciones); } }, { rootMargin: '600px' });
      vigia.observe(fin);
    }
  }
  if (conFoco) {
    // Al sacar una, el foco pasa a la que queda en su lugar.
    const queda = piezas().find((x) => x.dataset.id === id) ?? piezas()[Math.min(lugar, piezas().length - 1)];
    (queda?.querySelector(conFoco.matches('.ar-sacar') ? '.ar-sacar' : '.ar-abrir') ?? $('ar-filtro')).focus({ preventScroll: true });
  }
}
