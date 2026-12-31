import { ajustes, cambiar } from './ajustes.js';
import { fechaMedia, numero, t, tamano } from './i18n.js';
import { $, api, avisar, dialogo, el, icono, intentar, sinMovimiento } from './util.js';

// Vista del analizador: presentación, ejecución y resultados.
let datos = null;
let hora = null;
let pedido = 0;
let medida = 'notas';
const abiertos = new Set(); // grupos de sugerencias que se muestran completos
let app; // { crearBuho, abrir, irA, mover, refrescar, matiz }
export const prepararAnalisis = (funciones) => { app = funciones; };

const GRUPOS = { privada: 'candado', repetida: 'copiar', mover: 'mover', unir: 'libreta', vacia: 'todas', etiquetas: 'etiqueta', dividir: 'columnaMas', libretaVacia: 'libreta' };
const boton = (texto, hacer, props = {}) => el('button', { type: 'button', textContent: texto, onclick: hacer, ...props });
const pendientes = () => datos.sugerencias.filter((s) => !ajustes.ignoradas.includes(s.clave));
const cuantasNotas = (n) => (n === 1 ? t('unaNota') : t('nNotas', numero(n)));

function cabecera(conBoton) {
  return el('header', {},
    el('button', { type: 'button', className: 'icono volver-lista', 'aria-label': t('volver'), onclick: () => app.irA({ tipo: 'todas' }) }, icono('volver')),
    el('div', {}, el('h1', { textContent: t('analizador') }), conBoton ? el('p', { textContent: t('analizadoA', new Intl.DateTimeFormat(ajustes.idioma, { timeStyle: 'short' }).format(hora)) }) : null),
    conBoton ? el('button', { type: 'button', id: 'reanalizar', onclick: ejecutar }, icono('analizar'), t('analizarOtra')) : null);
}

export function pintarAnalisis() {
  if (!datos) return pintarPortada();
  pintarResultado(false);
  return repasar();
}

function pintarPortada() {
  const buho = app.crearBuho();
  $('analisis').replaceChildren(cabecera(false), el('div', { className: 'an-portada' },
    el('div', { className: 'an-lupa' }, buho),
    el('h2', { textContent: t('analisisPregunta') }), el('p', { textContent: t('analisisTexto') }),
    el('button', { type: 'button', id: 'ejecutar', className: 'an-boton', onclick: ejecutar }, icono('analizar'), el('span', { textContent: t('analizarAhora') })),
    el('small', { textContent: t('analisisPrivado') })));
}

const ejecutar = intentar(async () => {
  const mio = ++pedido;
  const teniaFoco = $('analisis').contains(document.activeElement);
  const paso = el('p', { role: 'status' });
  const pasos = ['analisisPaso1', 'analisisPaso2', 'analisisPaso3'];
  paso.textContent = t(pasos[0]);
  $('analisis').replaceChildren(cabecera(false), el('div', { className: 'an-portada corriendo' },
    el('div', { className: 'an-lupa' }, app.crearBuho()), el('h2', { textContent: t('analizando') }), paso, el('div', { className: 'an-avance' }, el('i'))));
  const relojes = sinMovimiento() ? [] : pasos.slice(1).map((p, i) => setTimeout(() => { paso.textContent = t(p); }, 550 * (i + 1)));
  try {
    // La animación dura lo justo para verse; el resultado es el real.
    const [nuevo] = await Promise.all([api('/api/analisis'), new Promise((r) => { setTimeout(r, sinMovimiento() ? 0 : 1600); })]);
    if (mio !== pedido) return;
    guardarResultado(nuevo);
    pintarResultado(true);
    if (teniaFoco) $('reanalizar').focus({ preventScroll: true });
  } catch (e) {
    if (mio === pedido) {
      if (datos) pintarResultado(false);
      else pintarPortada();
    }
    throw e;
  } finally {
    relojes.forEach(clearTimeout);
  }
});

function guardarResultado(nuevo) {
  datos = nuevo;
  hora = new Date();
}
// Vuelve a calcular sin animación, después de aplicar una sugerencia o al volver a la vista.
const repasar = intentar(async () => {
  const mio = ++pedido;
  const nuevo = await api('/api/analisis');
  if (mio !== pedido) return;
  const igual = JSON.stringify(nuevo) === JSON.stringify(datos);
  guardarResultado(nuevo);
  if (!igual) pintarResultado(false);
});

function contar(e, valor) {
  e.textContent = numero(valor);
  if (sinMovimiento() || document.hidden || valor < 2) return;
  const inicio = performance.now();
  const paso = (ahora) => {
    const x = Math.min(1, (ahora - inicio) / 900);
    e.textContent = numero(Math.round(valor * (1 - (1 - x) ** 3)));
    if (x < 1) requestAnimationFrame(paso);
  };
  requestAnimationFrame(paso);
}

function pintarResultado(animar) {
  const { totales } = datos;
  const lista = pendientes();
  const tocadas = new Set(lista.flatMap((s) => s.notas.map((n) => n.id))).size;
  const orden = totales.notas ? Math.round(((totales.notas - tocadas) / totales.notas) * 100) : 100;
  const zona = $('principal');
  const arriba = zona.scrollTop;
  const foco = document.activeElement?.dataset?.foco;
  const cifra = (clave, valor, detalle) => {
    const n = el('strong');
    if (animar) contar(n, valor); else n.textContent = numero(valor);
    return el('div', { className: 'an-cifra' }, n, el('span', { textContent: t(clave) }), detalle ? el('small', { textContent: detalle }) : null);
  };
  $('analisis').classList.toggle('entra', animar);
  $('analisis').replaceChildren(cabecera(true),
    el('div', { className: 'an-resumen' },
      el('div', { className: 'an-orden' },
        el('div', { className: 'an-aro', style: `--v:${orden}`, role: 'img', 'aria-label': t('ordenDetalle', orden) }, el('strong', { textContent: `${orden}%` })),
        el('div', {}, el('h2', { textContent: t(orden >= 95 ? 'ordenAlto' : orden >= 75 ? 'ordenMedio' : 'ordenBajo') }), el('p', { textContent: t('ordenDetalle', orden) }),
          lista.length ? boton(lista.length === 1 ? t('verSugerencia') : t('verSugerencias', numero(lista.length)), () => $('an-sugerencias').scrollIntoView({ behavior: sinMovimiento() ? 'auto' : 'smooth' }), { className: 'principal' }) : null)),
      el('div', { className: 'an-cifras' },
        cifra('notas', totales.notas), cifra('libretas', totales.libretas), cifra('cifraPalabras', totales.palabras), cifra('etiquetas', totales.etiquetas),
        cifra('cifraAdjuntos', totales.adjuntos, totales.bytes ? tamano(totales.bytes) : ''), cifra('cifraPendientes', totales.pendientes))),
    destacados(), reparto(), tendencia(), sugerencias(lista));
  zona.scrollTop = animar ? 0 : arriba;
  if (foco) [...$('analisis').querySelectorAll('[data-foco]')].find((b) => b.dataset.foco === foco)?.focus({ preventScroll: true });
}

function destacados() {
  const d = datos.destacados;
  const abrirLibreta = (l) => () => app.irA({ tipo: 'libreta', valor: l.nombre });
  const ficha = (clave, valor, detalle, hacer) => el('button', { type: 'button', onclick: hacer }, el('small', { textContent: t(clave) }), el('strong', { textContent: valor }), el('span', { textContent: detalle }));
  const fichas = [
    d.mayor && ficha('loMas', d.mayor.nombre, cuantasNotas(d.mayor.notas), abrirLibreta(d.mayor)),
    d.menor && ficha('loMenos', d.menor.nombre, d.menor.iguales > 1 ? t('igualQue', cuantasNotas(d.menor.notas), d.menor.iguales - 1) : cuantasNotas(d.menor.notas), abrirLibreta(d.menor)),
    d.olvidada && ficha('masOlvidada', d.olvidada.nombre, t('ultimoCambio', fechaMedia(new Date(d.olvidada.ultima))), abrirLibreta(d.olvidada)),
    d.larga?.palabras && ficha('masLarga', d.larga.titulo, t('palabras', numero(d.larga.palabras)), () => app.abrir(d.larga.id)),
    d.etiqueta && ficha('masUsada', d.etiqueta.nombre, cuantasNotas(d.etiqueta.cantidad), () => app.irA({ tipo: 'etiqueta', valor: d.etiqueta.nombre })),
  ].filter(Boolean);
  if (!fichas.length) return null;
  const extras = [d.sinEtiqueta && t('notasSinEtiqueta', numero(d.sinEtiqueta)), d.antiguas && t('notasAntiguas', numero(d.antiguas))].filter(Boolean);
  return el('section', { className: 'an-destacados' }, el('h2', { textContent: t('masYMenos') }), el('div', {}, ...fichas), extras.length ? el('p', { textContent: extras.join(' · ') }) : null);
}

function reparto() {
  const lista = [...datos.libretas].sort((a, b) => b[medida] - a[medida]);
  if (!lista.length) return null;
  const total = lista.reduce((s, l) => s + l[medida], 0) || 1;
  const maximo = lista[0][medida] || 1;
  return el('section', { className: 'an-reparto' },
    el('div', { className: 'an-titulo' }, el('h2', { textContent: t('reparto') }),
      el('div', { className: 'an-medida', role: 'group', 'aria-label': t('medirPor') }, ...[['notas', 'notas'], ['palabras', 'cifraPalabras']].map(([m, clave]) => boton(t(clave), () => { medida = m; pintarResultado(false); }, { 'aria-pressed': String(medida === m), 'data-foco': `medida-${m}` })))),
    el('div', {}, ...lista.map((l, i) => el('button', { type: 'button', className: 'an-barra', style: `--largo:${(l[medida] / maximo) * 100}%;--i:${Math.min(i, 14)}`, onclick: () => app.irA({ tipo: 'libreta', valor: l.nombre }) },
      el('span', { textContent: l.nombre }), el('i', { 'aria-hidden': 'true' }), el('strong', { textContent: numero(l[medida]) }), el('small', { textContent: `${Math.round((l[medida] / total) * 100)}%` })))));
}

function tendencia() {
  const { por, tramos } = datos.tendencia;
  if (tramos.length < 2) return null;
  const maximo = Math.max(...tramos.map((x) => x.cantidad)) || 1;
  const nombre = (x) => (por === 'anio' ? x : new Intl.DateTimeFormat(ajustes.idioma, { month: 'short', year: '2-digit' }).format(new Date(Number(x.slice(0, 4)), Number(x.slice(5)) - 1, 1)));
  return el('section', { className: 'an-tendencia' }, el('h2', { textContent: t(por === 'anio' ? 'notasPorAnio' : 'notasPorMes') }),
    el('ol', {}, ...tramos.map((x, i) => el('li', { style: `--largo:${(x.cantidad / maximo) * 100}%;--i:${i}`, title: `${nombre(x.tramo)}: ${cuantasNotas(x.cantidad)}` },
      el('strong', { textContent: x.cantidad ? numero(x.cantidad) : '' }), el('i', { 'aria-hidden': 'true' }), el('span', { textContent: nombre(x.tramo) })))));
}

/* ---------- Sugerencias ---------- */

const enlaceNota = (n, conLibreta) => el('button', { type: 'button', className: 'an-enlace', onclick: () => app.abrir(n.id) }, n.titulo, conLibreta ? el('small', { textContent: n.libreta }) : null);
const enlaceLibreta = (nombre) => el('button', { type: 'button', className: 'an-enlace', onclick: () => app.irA({ tipo: 'libreta', valor: nombre }) }, nombre);

const aplicar = (hacer) => intentar(async (e) => {
  const b = e.currentTarget;
  b.disabled = true;
  try {
    if (await hacer() === false) return;
    await app.refrescar();
    await repasar();
  } finally {
    b.disabled = false;
  }
});
const cambiarNota = (id, json) => api(`/api/nota?id=${encodeURIComponent(id)}`, { method: 'PATCH', json });
const etiquetasDe = async (id) => (await api(`/api/nota?id=${encodeURIComponent(id)}`)).etiquetas;

const HACER = {
  privada: (s) => [enlaceNota(s.notas[0], true), boton(t('ocultarVista'), aplicar(async () => {
    const { id } = s.notas[0];
    await cambiarNota(id, { etiquetas: [...await etiquetasDe(id), t('etiquetaClaves')] });
    avisar(t('vistaOculta'));
  }))],
  repetida: (s) => [el('span', { className: 'an-varias' }, ...s.notas.map((n) => enlaceNota(n, true)))],
  vacia: (s) => [enlaceNota(s.notas[0], true)],
  mover: (s) => [enlaceNota(s.notas[0], true), boton(t('moverA', s.a), aplicar(async () => {
    await cambiarNota(s.notas[0].id, { libreta: s.a });
    avisar(t('movidaA', s.a));
  }))],
  unir: (s) => [el('span', { className: 'an-varias' }, enlaceLibreta(s.de), el('small', { textContent: cuantasNotas(s.notas.length) })), boton(t('unirCon', s.a), aplicar(async () => {
    if (!(await dialogo({ titulo: t('unirPregunta', s.de, s.a), boton: t('mover') }))) return false;
    for (const n of s.notas) await cambiarNota(n.id, { libreta: s.a });
    avisar(t('unidas', s.a));
    return true;
  }))],
  etiquetas: (s) => [el('span', { className: 'an-varias' }, ...[s.a, ...s.otras].map((e) => el('span', { className: 'etiqueta', textContent: e }))), boton(t('unificarEn', s.a), aplicar(async () => {
    const { notas } = await api('/api/notas');
    for (const n of notas.filter((x) => x.etiquetas.some((e) => s.otras.includes(e)))) {
      await cambiarNota(n.id, { etiquetas: n.etiquetas.map((e) => (s.otras.includes(e) ? s.a : e)) });
    }
    avisar(t('unificadas', s.a));
  }))],
  dividir: (s) => [el('span', { className: 'an-varias' }, enlaceLibreta(s.de), el('small', { textContent: s.temas.length ? t('dividirPor', cuantasNotas(s.cantidad), s.temas.join(', ')) : cuantasNotas(s.cantidad) }))],
  libretaVacia: (s) => [enlaceLibreta(s.de), boton(t('borrar'), aplicar(async () => {
    if (!(await dialogo({ titulo: t('borrarLibretaPregunta', s.de), boton: t('borrar'), peligro: true }))) return false;
    await api(`/api/libretas?nombre=${encodeURIComponent(s.de)}`, { method: 'DELETE' });
    return true;
  }))],
};

function sugerencias(lista) {
  const ignoradas = datos.sugerencias.length - lista.length;
  const grupos = Object.keys(GRUPOS).map((tipo) => [tipo, lista.filter((s) => s.tipo === tipo)]).filter(([, l]) => l.length);
  return el('section', { id: 'an-sugerencias' },
    el('div', { className: 'an-titulo' }, el('h2', { textContent: t('sugerencias') }),
      ignoradas ? boton(t('verOcultas', numero(ignoradas)), () => { cambiar('ignoradas', []); pintarResultado(false); }, { className: 'an-suave', 'data-foco': 'ocultas' }) : null),
    ...(grupos.length ? grupos.map(([tipo, l]) => {
      const visibles = abiertos.has(tipo) ? l : l.slice(0, 5);
      return el('article', { className: 'an-grupo' },
        el('header', {}, icono(GRUPOS[tipo]), el('div', {}, el('h3', {}, t(`s_${tipo}`), el('small', { textContent: numero(l.length) })), el('p', { textContent: t(`d_${tipo}`) }))),
        el('ul', {}, ...visibles.map((s) => el('li', {}, ...HACER[tipo](s), el('button', {
          type: 'button', className: 'icono', title: t('ignorar'), 'aria-label': t('ignorar'),
          onclick: () => { cambiar('ignoradas', [...ajustes.ignoradas, s.clave]); pintarResultado(false); },
        }, icono('cerrar'))))),
        l.length > 5 ? boton(abiertos.has(tipo) ? t('verMenos') : t('verMas', numero(l.length - 5)), () => { if (!abiertos.delete(tipo)) abiertos.add(tipo); pintarResultado(false); }, { className: 'an-suave', 'data-foco': `mas-${tipo}` }) : null);
    }) : [el('p', { className: 'an-bien', textContent: t('todoEnOrden') })]));
}
