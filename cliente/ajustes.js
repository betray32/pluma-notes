import { idiomaActual, t, traducir } from './i18n.js';
import { $, api, avisar, el, icono, intentar, sinMovimiento } from './util.js';

// Los colores están en estilo.css; aquí van los nombres y la muestra.
export const TEMAS = [
  ['electrico', 'Azul eléctrico', 'Electric blue', '#04062a', '#0a5cff', '#14dcff'],
  ['buho', 'Búho', 'Owl', '#fff8ec', '#9a4f2e', '#f7a81b'],
  ['nebula-oscuro', 'Nebula oscuro', 'Nebula dark', '#1c1939', '#a88cf0', '#df7fca'],
  ['nebula-claro', 'Nebula claro', 'Nebula light', '#f3f0ff', '#7a3cf0', '#d63fc0'],
  ['grafito', 'Grafito', 'Graphite', '#1b1c1f', '#9fb4c7', '#d7b07a'],
  ['codigo', 'Código', 'Code', '#14191c', '#5fd38d', '#3fb6a8'],
  ['niebla', 'Niebla gris', 'Grey mist', '#eef0f4', '#5a55d6', '#c2449f'],
  ['limpio', 'Limpio', 'Clean', '#ffffff', '#4f46e5', '#db2777'],
  ['bosque', 'Bosque', 'Forest', '#f1f6f5', '#002828', '#0f7b6c'],
  ['oceano', 'Océano', 'Ocean', '#f0f5fb', '#11386b', '#2f80c9'],
  ['vino', 'Vino', 'Wine', '#faf3f2', '#280000', '#b3261e'],
];

export const ATAJOS = {
  paleta: ['Mod+K', 'buscarTodo'], nueva: ['Mod+N', 'nuevaNota'], diario: ['Mod+Shift+D', 'notaDelDia'], calendario: ['Mod+Shift+A', 'calendario'],
  buscar: ['Mod+Shift+F', 'buscarLista'], guardar: ['Mod+S', 'guardarAhora'], acceso: ['Mod+D', 'accesoDirecto'], concentrar: ['F9', 'concentracion'],
  lateral: ['Mod+\\', 'barraLateral'], markdown: ['Mod+Shift+M', 'modoMarkdown'], siguiente: ['Alt+ArrowDown', 'notaSiguiente'],
  anterior: ['Alt+ArrowUp', 'notaAnterior'], tema: ['Mod+Shift+T', 'temaSiguiente'], ajustes: ['Mod+,', 'ajustes'],
};
const RESERVADOS = new Set(['B', 'I', 'U', 'E', 'Z', 'Y', 'A', 'C', 'V', 'X', 'Shift+S', 'Shift+H', 'Shift+Z', 'Shift+B', 'Shift+7', 'Shift+8', 'Shift+9', 'Alt+0', 'Alt+1', 'Alt+2', 'Alt+3', 'Alt+C', ',', '.'].map((k) => `Mod+${k}`));
RESERVADOS.delete('Mod+,');

const PREDETERMINADOS = { tema: 'electrico', idioma: /^es/i.test(navigator.language) ? 'es' : 'en', letra: 17, ancho: 'normal', animar: true, buho: true, orden: 'actualizado', atajos: {} };
export const ajustes = { ...PREDETERMINADOS };
export const mac = /Mac/.test(navigator.platform);

export const atajo = (accion) => ajustes.atajos[accion] ?? ATAJOS[accion][0];
export const verAtajo = (combo) => combo.split('+').map((p) => ({
  Mod: mac ? '⌘' : 'Ctrl', Shift: mac ? '⇧' : 'Shift', Alt: mac ? '⌥' : 'Alt', ArrowDown: '↓', ArrowUp: '↑', ArrowLeft: '←', ArrowRight: '→',
})[p] ?? p).join(mac ? '' : '+');
export function comboDe(e) {
  if (['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'Dead'].includes(e.key) || e.getModifierState?.('AltGraph')) return '';
  const letra = /^Key[A-Z]$/.test(e.code) ? e.code.slice(3) : /^Digit\d$/.test(e.code) ? e.code.slice(5) : e.key.length === 1 ? e.key.toUpperCase() : e.key;
  return [(mac ? e.metaKey : e.ctrlKey) && 'Mod', e.altKey && 'Alt', e.shiftKey && 'Shift', letra].filter(Boolean).join('+');
}
export const accionDe = (e) => {
  const combo = comboDe(e);
  return combo && Object.keys(ATAJOS).find((a) => atajo(a) === combo);
};

let alCambiar = () => {};
export const cuandoCambie = (f) => { alCambiar = f; };

function aplicar() {
  const r = document.documentElement;
  Object.assign(r.dataset, { tema: ajustes.tema, animar: ajustes.animar ? 'si' : 'no', ancho: ajustes.ancho, buho: ajustes.buho ? 'si' : 'no' });
  r.style.setProperty('--letra', `${ajustes.letra}px`);
  document.querySelector('meta[name=theme-color]').content = getComputedStyle(r).getPropertyValue('--fondo').trim();
  traducir(ajustes.idioma);
  $('tecla-buscar').textContent = verAtajo(atajo('paleta'));
}

let reloj;
function persistir() {
  localStorage.setItem('pluma', JSON.stringify(ajustes));
  clearTimeout(reloj);
  reloj = setTimeout(intentar(() => api('/api/ajustes', { method: 'PUT', json: ajustes })), 300);
}

export async function cargarAjustes() {
  const guardados = await api('/api/ajustes').catch(() => ({}));
  for (const k of Object.keys(PREDETERMINADOS)) if (typeof guardados[k] === typeof PREDETERMINADOS[k]) ajustes[k] = guardados[k];
  if (!TEMAS.some(([id]) => id === ajustes.tema)) ajustes.tema = PREDETERMINADOS.tema;
  localStorage.setItem('pluma', JSON.stringify(ajustes));
  aplicar();
}

// El tema se abre en círculo desde donde se pulsó; el idioma pasa como una página.
export function cambiar(clave, valor, evento) {
  if (ajustes[clave] === valor) return;
  const hacer = () => {
    ajustes[clave] = valor;
    aplicar();
    alCambiar(clave);
    pintarAjustes();
  };
  persistirDespues();
  if (!['tema', 'idioma'].includes(clave) || !document.startViewTransition || sinMovimiento()) return void hacer();
  document.documentElement.dataset.transicion = clave;
  const transicion = document.startViewTransition(hacer);
  if (clave === 'tema') {
    const caja = evento?.currentTarget?.getBoundingClientRect?.();
    const x = caja ? caja.x + caja.width / 2 : innerWidth / 2;
    const y = caja ? caja.y + caja.height / 2 : innerHeight / 2;
    const radio = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    transicion.ready.then(() => document.documentElement.animate(
      { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${radio}px at ${x}px ${y}px)`] },
      { duration: 620, easing: 'cubic-bezier(.3,.7,.2,1)', pseudoElement: '::view-transition-new(root)' },
    )).catch(() => {});
  }
  transicion.finished.finally(() => { delete document.documentElement.dataset.transicion; });
}
const persistirDespues = () => setTimeout(persistir, 50);

export function temaSiguiente() {
  const i = TEMAS.findIndex(([id]) => id === ajustes.tema);
  const [id, es, en] = TEMAS[(i + 1) % TEMAS.length];
  cambiar('tema', id);
  avisar(idiomaActual() === 'en' ? en : es);
}

let seccion = 'apariencia';
export function abrirAjustes(cual = 'apariencia') {
  seccion = cual;
  if (!$('ajustes').open) $('ajustes').showModal();
  pintarAjustes();
}

function opciones(clave, lista) {
  return el('div', { className: 'segmentos', role: 'group' }, ...lista.map(([v, n]) => el('button', {
    type: 'button', textContent: n, 'aria-pressed': String(ajustes[clave] === v), onclick: (e) => cambiar(clave, v, e),
  })));
}
const fila = (texto, control) => el('div', { className: 'fila' }, el('span', { textContent: texto }), control);
const interruptor = (clave, texto) => el('label', { className: 'fila' }, el('span', { textContent: texto }),
  el('input', { type: 'checkbox', className: 'interruptor', checked: ajustes[clave], onchange: (e) => cambiar(clave, e.target.checked) }));

function capturar(boton, accion) {
  boton.textContent = t('pulsaAtajo');
  boton.classList.add('capturando');
  const fin = () => {
    boton.onkeydown = boton.onblur = null;
    pintarAjustes(`atajo-${accion}`);
  };
  boton.onblur = fin;
  boton.onkeydown = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') return fin();
    const combo = comboDe(e);
    if (!combo) return undefined;
    const otra = Object.keys(ATAJOS).find((a) => a !== accion && atajo(a) === combo);
    if (!/^(Mod|Alt)\+/.test(combo) && !/^F\d+$/.test(combo)) avisar(t('atajoModificador'));
    else if (RESERVADOS.has(combo)) avisar(t('atajoReservado'));
    else if (otra) avisar(t('atajoUsado', t(ATAJOS[otra][1])));
    else {
      ajustes.atajos = { ...ajustes.atajos, [accion]: combo };
      aplicar();
      persistir();
      fin();
    }
    return undefined;
  };
}

function pintarAjustes(foco) {
  const d = $('ajustes');
  if (!d.open) return;
  const previo = foco ?? document.activeElement?.id;
  const partes = {
    apariencia: () => [
      el('div', { className: 'temas' }, ...TEMAS.map(([id, es, en, ...colores]) => el('button', {
        type: 'button', id: `tema-${id}`, 'aria-pressed': String(ajustes.tema === id), onclick: (e) => cambiar('tema', id, e),
      }, el('span', { className: 'muestra', style: `background:${colores[0]}` }, el('i', { style: `background:${colores[1]}` }), el('i', { style: `background:${colores[2]}` })),
      el('span', { textContent: idiomaActual() === 'en' ? en : es })))),
      fila(t('tamanoTexto'), el('input', {
        type: 'range', id: 'aj-letra', min: 14, max: 22, 'aria-label': t('tamanoTexto'), value: ajustes.letra, oninput: (e) => {
          ajustes.letra = Number(e.target.value);
          aplicar();
          persistir();
        },
      })),
      fila(t('anchoHoja'), opciones('ancho', [['normal', t('angosta')], ['amplio', t('amplia')]])),
      interruptor('animar', t('animaciones')),
      interruptor('buho', t('mostrarBuho')),
    ],
    general: () => [
      fila(t('idioma'), opciones('idioma', [['es', 'Español'], ['en', 'English']])),
      ...(window.pluma ? [fila(t('carpeta'), el('button', { type: 'button', textContent: t('cambiarCarpeta'), onclick: () => window.pluma.elegirCarpeta() }))] : []),
    ],
    atajos: () => [
      ...Object.entries(ATAJOS).map(([accion, [, clave]]) => fila(t(clave), el('button', {
        type: 'button', id: `atajo-${accion}`, className: 'tecla', textContent: verAtajo(atajo(accion)), 'aria-label': `${t('cambiarAtajo', t(clave))}: ${verAtajo(atajo(accion))}`,
        onclick: (e) => capturar(e.currentTarget, accion),
      }))),
      el('button', { type: 'button', textContent: t('restablecer'), onclick: () => { ajustes.atajos = {}; aplicar(); persistir(); pintarAjustes(); } }),
    ],
  };
  d.setAttribute('aria-label', t('ajustes'));
  d.replaceChildren(
    el('header', {}, el('h2', { textContent: t('ajustes') }), el('button', { type: 'button', className: 'icono', 'aria-label': t('cerrar'), onclick: () => d.close() }, icono('cerrar'))),
    el('nav', {}, ...Object.keys(partes).map((p) => el('button', {
      type: 'button', id: `aj-${p}`, textContent: t(p), 'aria-current': seccion === p ? 'true' : undefined, onclick: () => { seccion = p; pintarAjustes(); },
    }))),
    el('div', { className: 'cuerpo-ajustes' }, ...partes[seccion]()),
  );
  if (previo) $(previo)?.focus();
}
