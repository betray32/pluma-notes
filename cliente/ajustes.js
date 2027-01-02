import { bloquear, pin, ponerPin, quitarPin } from './bloqueo.js';
import { idiomaActual, t, traducir } from './i18n.js';
import { $, api, avisar, cerrarMenus, el, icono, intentar, sinMovimiento } from './util.js';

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
  paleta: ['Mod+K', 'buscarTodo'], nueva: ['Mod+N', 'nuevaNota'], diario: ['Mod+Shift+D', 'notaDelDia'], calendario: ['Mod+Shift+A', 'calendario'], analizar: ['Mod+Shift+E', 'analizarLibretas'], mosaico: ['Mod+Shift+O', 'mosaico'],
  buscar: ['Mod+Shift+F', 'buscarLista'], guardar: ['Mod+S', 'guardarAhora'], acceso: ['Mod+D', 'accesoDirecto'], concentrar: ['F9', 'concentracion'],
  lateral: ['Mod+\\', 'barraLateral'], markdown: ['Mod+Shift+M', 'modoMarkdown'], siguiente: ['Alt+ArrowDown', 'notaSiguiente'],
  anterior: ['Alt+ArrowUp', 'notaAnterior'], tema: ['Mod+Shift+T', 'temaSiguiente'], ajustes: ['Mod+,', 'ajustes'], bloquear: ['Mod+Shift+L', 'bloquearAhora'], archivar: ['Mod+Shift+J', 'archivarNota'],
};
const RESERVADOS = new Set(['B', 'I', 'U', 'E', 'Z', 'Y', 'A', 'C', 'V', 'X', 'Shift+S', 'Shift+H', 'Shift+Z', 'Shift+B', 'Shift+7', 'Shift+8', 'Shift+9', 'Alt+0', 'Alt+1', 'Alt+2', 'Alt+3', 'Alt+C', ',', '.'].map((k) => `Mod+${k}`));
RESERVADOS.delete('Mod+,');

const LETRA = [14, 22];
const PREDETERMINADOS = { tema: 'electrico', idioma: /^es/i.test(navigator.language) ? 'es' : 'en', letra: 17, ancho: 'normal', animar: true, buho: true, panel: true, verEtiquetas: true, orden: 'actualizado', autobloqueo: 0, atajos: {}, ignoradas: [] };
// El archivo se puede editar a mano o dañar: lo que no sirve se ignora.
const uno = (...valores) => (x) => valores.includes(x);
const siONo = uno(true, false);
const VALIDOS = {
  tema: (x) => TEMAS.some(([id]) => id === x), idioma: uno('es', 'en'), letra: (x) => Number.isInteger(x) && x >= LETRA[0] && x <= LETRA[1],
  ancho: uno('normal', 'amplio'), animar: siONo, buho: siONo, panel: siONo, verEtiquetas: siONo, orden: uno('actualizado', 'creado', 'titulo'), autobloqueo: uno(0, 1, 5, 15, 30, 60),
  atajos: (x) => Boolean(x) && !Array.isArray(x) && typeof x === 'object' && Object.values(x).every((v) => typeof v === 'string'),
  ignoradas: (x) => Array.isArray(x) && x.every((v) => typeof v === 'string'),
};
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
  document.body.classList.toggle('sin-lateral', !ajustes.panel);
  $('plegar').setAttribute('aria-expanded', String(ajustes.panel));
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
  for (const [k, vale] of Object.entries(VALIDOS)) if (vale(guardados?.[k])) ajustes[k] = guardados[k];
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

const SECCIONES = ['general', 'apariencia', 'seguridad', 'atajos', 'acerca'];
const GRUPOS_ATAJOS = {
  gNotas: ['nueva', 'diario', 'guardar', 'acceso', 'archivar', 'siguiente', 'anterior'],
  gBuscar: ['paleta', 'buscar', 'calendario', 'mosaico', 'analizar'],
  gVista: ['concentrar', 'lateral', 'markdown', 'tema', 'ajustes', 'bloquear'],
};
let seccion = 'general';
export function abrirAjustes(cual = seccion) {
  seccion = cual;
  cerrarMenus();
  if (!$('ajustes').open) $('ajustes').showModal();
  pintarAjustes();
}

// Cada ajuste es una fila (nombre, explicación y control) dentro de un grupo con título.
const grupo = (titulo, ...filas) => el('section', { className: 'grupo-ajuste' }, titulo ? el('h3', { textContent: titulo }) : null, el('div', { className: 'tarjetas-ajuste' }, ...filas.filter(Boolean)));
const textoFila = (texto, detalle) => el('span', { className: 'texto-fila' }, el('span', { textContent: texto }), detalle ? el('small', { textContent: detalle }) : null);
const fila = (texto, detalle, control) => el('div', { className: 'fila' }, textoFila(texto, detalle), control);
const interruptor = (clave, texto, detalle) => el('label', { className: 'fila' }, textoFila(texto, detalle),
  el('input', { type: 'checkbox', id: `aj-${clave}`, className: 'interruptor', checked: ajustes[clave], onchange: (e) => cambiar(clave, e.target.checked) }));
const boton = (texto, hacer, extra = {}) => el('button', { type: 'button', textContent: texto, onclick: hacer, ...extra });
function opciones(clave, texto, lista) {
  return el('div', { className: 'segmentos', role: 'group', 'aria-label': texto }, ...lista.map(([v, n]) => el('button', {
    type: 'button', id: `aj-${clave}-${v}`, textContent: n, 'aria-pressed': String(ajustes[clave] === v), onclick: (e) => cambiar(clave, v, e),
  })));
}
const hacerYPintar = (f) => intentar(async () => {
  await f();
  pintarAjustes();
});

function capturar(tecla, accion) {
  tecla.textContent = t('pulsaAtajo');
  tecla.classList.add('capturando');
  const fin = () => {
    tecla.onkeydown = tecla.onblur = null;
    pintarAjustes(`atajo-${accion}`);
  };
  tecla.onblur = fin;
  tecla.onkeydown = (e) => {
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

const PARTES = {
  general: () => [grupo('',
    fila(t('idioma'), t('idiomaDetalle'), opciones('idioma', t('idioma'), [['es', 'Español'], ['en', 'English']])),
    window.pluma ? fila(t('carpeta'), t('carpetaDetalle'), boton(t('cambiarCarpeta'), () => window.pluma.elegirCarpeta(), { id: 'aj-carpeta' })) : null)],
  apariencia: () => {
    const valor = el('output', { textContent: `${ajustes.letra} px` });
    return [
      grupo(t('tema'), el('div', { className: 'temas' }, ...TEMAS.map(([id, es, en, fondo, uno, dos]) => el('button', {
        type: 'button', id: `tema-${id}`, 'aria-pressed': String(ajustes.tema === id), style: `--f:${fondo};--a:${uno};--b:${dos}`, onclick: (e) => cambiar('tema', id, e),
      }, el('span', { className: 'muestra', 'aria-hidden': 'true' }, el('i'), el('i'), el('i'), el('i')), el('span', { textContent: idiomaActual() === 'en' ? en : es }))))),
      grupo(t('lectura'),
        fila(t('tamanoTexto'), '', el('span', { className: 'deslizador' }, el('input', {
          type: 'range', id: 'aj-letra', min: LETRA[0], max: LETRA[1], 'aria-label': t('tamanoTexto'), value: ajustes.letra, oninput: (e) => {
            ajustes.letra = Number(e.target.value);
            valor.textContent = `${ajustes.letra} px`;
            aplicar();
            persistir();
          },
        }), valor)),
        fila(t('anchoHoja'), '', opciones('ancho', t('anchoHoja'), [['normal', t('angosta')], ['amplio', t('amplia')]]))),
      grupo(t('movimiento'), interruptor('animar', t('animaciones'), t('animacionesDetalle')), interruptor('buho', t('mostrarBuho'), t('buhoDetalle'))),
    ];
  },
  seguridad: () => [
    el('div', { className: `estado-pin${pin.activo ? ' puesto' : ''}` }, icono(pin.activo ? 'seguridad' : 'candado'),
      el('div', {}, el('strong', { textContent: t(pin.activo ? 'pinPuesto' : 'pinSinPoner') }), el('p', { textContent: t(pin.activo ? 'pinPuestoTexto' : 'pinSinPonerTexto') })),
      pin.activo ? null : boton(t('crearPin'), hacerYPintar(ponerPin), { id: 'aj-crear-pin', className: 'principal' })),
    ...(pin.activo ? [
      grupo(t('bloqueo'),
        fila(t('autobloqueo'), t('autobloqueoDetalle'), el('select', { id: 'aj-autobloqueo', 'aria-label': t('autobloqueo'), onchange: (e) => cambiar('autobloqueo', Number(e.target.value)) },
          ...[0, 1, 5, 15, 30, 60].map((m) => el('option', { value: m, textContent: m ? t('nMinutos', m) : t('nunca'), selected: ajustes.autobloqueo === m })))),
        fila(t('bloquearAhora'), verAtajo(atajo('bloquear')), boton(t('bloquear'), intentar(bloquear), { id: 'aj-bloquear' }))),
      grupo('PIN',
        fila(t('cambiarPin'), '', boton(t('cambiar'), hacerYPintar(ponerPin), { id: 'aj-cambiar-pin', 'aria-label': t('cambiarPin') })),
        fila(t('quitarPin'), '', boton(t('quitar'), hacerYPintar(quitarPin), { id: 'aj-quitar-pin', 'aria-label': t('quitarPin') }))),
      el('details', { className: 'nota-ajuste' }, el('summary', { textContent: t('pinOlvidado') }), el('p', { textContent: t('pinRecuperar') }), el('code', { textContent: pin.archivo })),
    ] : []),
    el('p', { className: 'nota-ajuste', textContent: t('pinAlcance') }),
  ],
  atajos: () => [
    ...Object.entries(GRUPOS_ATAJOS).map(([titulo, acciones]) => grupo(t(titulo), ...acciones.map((accion) => fila(t(ATAJOS[accion][1]), '', el('button', {
      type: 'button', id: `atajo-${accion}`, className: 'tecla', textContent: verAtajo(atajo(accion)), 'aria-label': `${t('cambiarAtajo', t(ATAJOS[accion][1]))}: ${verAtajo(atajo(accion))}`,
      onclick: (e) => capturar(e.currentTarget, accion),
    }))))),
    boton(t('restablecer'), () => { ajustes.atajos = {}; aplicar(); persistir(); pintarAjustes(); }, { id: 'aj-restablecer', disabled: !Object.keys(ajustes.atajos).length }),
  ],
  acerca: () => [
    el('div', { className: 'acerca' }, el('img', { src: '/buho.webp', alt: '', width: 128, height: 128 }), el('h3', { textContent: 'Pluma Notes' }), el('p', { textContent: t('acercaTexto') })),
    grupo('', fila(t('version'), '', el('span', { textContent: VERSION })), fila(t('licencia'), '', el('span', { textContent: 'MIT' })),
      fila(t('codigoFuente'), '', el('a', { href: 'https://github.com/betray32/pluma-notes', target: '_blank', rel: 'noreferrer', textContent: 'GitHub' }))),
  ],
};

let pintada = '';
function pintarAjustes(foco) {
  const d = $('ajustes');
  if (!d.open) return;
  const previo = foco ?? document.activeElement?.id;
  const altura = pintada === seccion ? d.querySelector('.cuerpo-ajustes')?.scrollTop ?? 0 : 0;
  const cuerpo = el('div', { className: `cuerpo-ajustes${pintada === seccion ? '' : ' entra'}` }, el('h2', { textContent: t(seccion) }), ...PARTES[seccion]());
  pintada = seccion;
  d.setAttribute('aria-label', t('ajustes'));
  d.replaceChildren(
    el('nav', { 'aria-label': t('ajustes') }, el('strong', { textContent: t('ajustes') }), ...SECCIONES.map((p) => el('button', {
      type: 'button', id: `aj-${p}`, 'aria-current': seccion === p ? 'true' : undefined, onclick: () => { seccion = p; pintarAjustes(); },
    }, icono(p), el('span', { textContent: t(p) })))),
    cuerpo,
    el('button', { type: 'button', id: 'aj-cerrar', className: 'icono', 'aria-label': t('cerrar'), onclick: () => d.close() }, icono('cerrar')),
  );
  cuerpo.scrollTop = altura;
  if (previo) $(previo)?.focus({ preventScroll: true });
}
