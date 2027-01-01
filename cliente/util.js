import {
  Archive, ArchiveRestore, Baseline, Bell, Bold, Calendar, CalendarHeart, ChevronLeft, ChevronRight, CloudCheck, CloudDownload, CloudUpload, Code, Copy, Delete, Folder, Info, Keyboard, LockKeyhole, ShieldCheck, SlidersHorizontal, Columns3, createElement, Ellipsis, Eraser, FileCode, Focus,
  Heading1, Heading2, Heading3, Highlighter, Image, Italic, Link, List, ListChecks, ListOrdered, LayoutGrid, Menu, Minus, PanelLeft, Notebook, NotebookText, Palette,
  Pilcrow, Plus, Quote, Redo2, Rows3, Search, Settings, SquareCode, SquarePen, Star, Strikethrough, Subscript, Superscript, Table, TableColumnsSplit, TableRowsSplit, Tag, Trash2, ScanSearch, FolderInput,
  Underline, Undo2, X,
} from 'lucide';
import { t } from './i18n.js';

const ICONOS = {
  archivo: Archive, desarchivar: ArchiveRestore,
  nubeSube: CloudUpload, nubeBaja: CloudDownload, nubeLista: CloudCheck, panel: PanelLeft, mosaico: LayoutGrid, analizar: ScanSearch, mover: FolderInput, copiar: Copy, candado: LockKeyhole, borrarNumero: Delete, carpeta: Folder, general: SlidersHorizontal, apariencia: Palette, seguridad: ShieldCheck, atajos: Keyboard, acerca: Info,
  color: Baseline, campana: Bell, negrita: Bold, calendario: Calendar, diario: CalendarHeart, volver: ChevronLeft, siguiente: ChevronRight, codigo: Code,
  columnaMas: Columns3, mas: Ellipsis, limpiar: Eraser, markdown: FileCode, concentrar: Focus, titulo1: Heading1, titulo2: Heading2, titulo3: Heading3,
  resaltar: Highlighter, imagen: Image, cursiva: Italic, enlace: Link, vinetas: List, tareas: ListChecks, numeros: ListOrdered, menu: Menu,
  separador: Minus, libreta: Notebook, todas: NotebookText, tema: Palette, texto: Pilcrow, agregar: Plus, cita: Quote, rehacer: Redo2, filaMas: Rows3,
  buscar: Search, ajustes: Settings, bloqueCodigo: SquareCode, nueva: SquarePen, estrella: Star, tachado: Strikethrough, subindice: Subscript,
  superindice: Superscript, tabla: Table, columnaMenos: TableColumnsSplit, filaMenos: TableRowsSplit, etiqueta: Tag, papelera: Trash2, subrayado: Underline, deshacer: Undo2, cerrar: X,
};

export const $ = (id) => document.getElementById(id);
export function el(etiqueta, props = {}, ...hijos) {
  const e = document.createElement(etiqueta);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === false) continue;
    if (k in e && !k.includes('-')) e[k] = v;
    else e.setAttribute(k, v);
  }
  e.append(...hijos.filter((h) => h !== null && h !== undefined));
  return e;
}
export function icono(nombre) {
  const i = createElement(ICONOS[nombre]);
  i.setAttribute('aria-hidden', 'true');
  return i;
}
export function ponerIconos() {
  for (const e of document.querySelectorAll('i[data-icono]')) e.replaceWith(icono(e.dataset.icono));
}

let desbloquear = null;
export const cuandoSeBloquee = (f) => { desbloquear = f; };

export async function api(ruta, { json, ...opciones } = {}) {
  const r = await fetch(ruta, {
    ...opciones,
    headers: { 'X-Pluma': '1' },
    body: json === undefined ? opciones.body : JSON.stringify(json),
  });
  const datos = await r.json();
  // La app se bloqueó mientras tanto: se pide el PIN y se repite la operación, sin perder nada.
  if (r.status === 423 && desbloquear) {
    await desbloquear();
    return api(ruta, { json, ...opciones });
  }
  if (r.ok && opciones.method && !/ajustes|sincronizar|pin/.test(ruta)) document.dispatchEvent(new Event('pluma-cambio'));
  if (!r.ok) throw Object.assign(new Error(t(datos.error)), { estado: r.status });
  return datos;
}

let relojAviso;
export function avisar(texto, accion) {
  $('aviso').replaceChildren(texto, ...(accion ? [el('button', { textContent: accion.texto, onclick: () => { $('aviso').replaceChildren(); accion.hacer(); } })] : []));
  // Se vuelve a mostrar para quedar encima de cualquier ventana abierta.
  if ($('aviso').matches(':popover-open')) $('aviso').hidePopover();
  $('aviso').showPopover();
  clearTimeout(relojAviso);
  relojAviso = setTimeout(() => { $('aviso').replaceChildren(); $('aviso').hidePopover(); }, accion ? 8000 : 4000);
}
// Tarjeta chica de la sincronización: 'nubeSube', 'nubeBaja' o 'nubeLista'. No tapa los avisos con botón Deshacer.
let relojTarjeta;
export function avisarNube(tipo, texto, accion) {
  const cerrar = () => { if ($('aviso-nube').matches(':popover-open')) $('aviso-nube').hidePopover(); };
  cerrar();
  $('aviso-nube').className = tipo;
  $('aviso-nube').replaceChildren(el('span', { className: 'insignia' }, icono(tipo)), el('span', { className: 'dicho', textContent: texto }),
    ...(accion ? [el('button', { type: 'button', textContent: accion.texto, onclick: () => { cerrar(); accion.hacer(); } })] : []));
  $('aviso-nube').showPopover();
  clearTimeout(relojTarjeta);
  relojTarjeta = setTimeout(cerrar, accion ? 9000 : 2600);
}
export const intentar = (f) => async (...a) => {
  try {
    return await f(...a);
  } catch (e) {
    if (!e.estado) console.error(e);
    avisar(e instanceof TypeError && /fetch/i.test(e.message) ? t('sinConexion') : e.message);
    return undefined;
  }
};

const base = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
export const normalizar = base;
// Devuelve el texto con las coincidencias en <mark>, sin distinguir tildes.
export function resaltar(texto, busqueda) {
  const palabras = base(busqueda).split(/\s+/).filter(Boolean);
  if (!palabras.length) return [texto];
  const letras = [...texto];
  const plano = letras.map((c) => base(c)[0] ?? ' ');
  const junto = plano.join('');
  if (junto.length !== letras.length) return [texto];
  const dentro = new Uint8Array(letras.length);
  for (const p of palabras) for (let i = junto.indexOf(p); i >= 0; i = junto.indexOf(p, i + p.length)) dentro.fill(1, i, i + p.length);
  const partes = [];
  for (let i = 0; i < letras.length;) {
    let j = i;
    while (j < letras.length && dentro[j] === dentro[i]) j++;
    const trozo = letras.slice(i, j).join('');
    partes.push(dentro[i] ? el('mark', { textContent: trozo }) : trozo);
    i = j;
  }
  return partes;
}

// Muestra un formulario y devuelve sus valores, o null si se cancela.
export function dialogo({ titulo, campos = [], boton, peligro }) {
  cerrarMenus();
  const d = $('dialogo');
  return new Promise((resolver) => {
    let valor = null;
    const entradas = {};
    const form = el('form', {
      onsubmit: (e) => {
        e.preventDefault();
        valor = Object.fromEntries(Object.entries(entradas).map(([k, i]) => [k, i.value]));
        d.close();
      },
    }, el('h2', { textContent: titulo, id: 'dialogo-titulo' }));
    for (const c of campos) {
      const i = c.opciones
        ? el('select', {}, ...c.opciones.map(([v, n]) => el('option', { value: v, textContent: n })))
        : el('input', { type: c.tipo ?? 'text', autocomplete: 'off', required: c.requerido !== false });
      i.value = c.valor ?? (c.opciones ? c.opciones[0]?.[0] : '') ?? '';
      if (c.lista) {
        i.setAttribute('list', 'dialogo-lista');
        form.append(el('datalist', { id: 'dialogo-lista' }, ...c.lista.map((v) => el('option', { value: v }))));
      }
      entradas[c.id] = i;
      form.append(el('label', {}, c.texto, i));
    }
    form.append(el('p', { className: 'botones' },
      el('button', { type: 'button', textContent: t('cancelar'), onclick: () => d.close() }),
      el('button', { className: peligro ? 'peligro' : 'principal', textContent: boton })));
    d.setAttribute('aria-labelledby', 'dialogo-titulo');
    d.replaceChildren(form);
    d.onclose = () => resolver(valor);
    d.showModal();
  });
}

let cerrarMenu = null;
export const cerrarMenus = () => cerrarMenu?.();
// Menú flotante junto a un elemento o un punto. Se cierra con Escape o al pulsar fuera.
export function menu(ancla, contenido, { enfocar = true, clase = '' } = {}) {
  cerrarMenu?.();
  const m = $('menu-flotante');
  const caja = ancla.getBoundingClientRect?.() ?? ancla;
  m.className = clase;
  m.replaceChildren(...contenido);
  m.hidden = false;
  const { offsetWidth: w, offsetHeight: h } = m;
  m.style.left = `${Math.max(8, Math.min(caja.left, innerWidth - w - 8))}px`;
  m.style.top = `${caja.bottom + 6 + h > innerHeight - 8 ? Math.max(8, caja.top - h - 6) : caja.bottom + 6}px`;
  if (enfocar) m.querySelector('button, input')?.focus();
  const fuera = (e) => { if (!m.contains(e.target)) cerrarMenu?.(); };
  const teclas = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      cerrarMenu?.();
      if (enfocar) ancla.focus?.();
    } else if (enfocar && ['ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault();
      const b = [...m.querySelectorAll('button')];
      b.at((b.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1)) % b.length)?.focus();
    }
  };
  document.addEventListener('pointerdown', fuera, true);
  document.addEventListener('keydown', teclas, true);
  cerrarMenu = () => {
    m.hidden = true;
    document.removeEventListener('pointerdown', fuera, true);
    document.removeEventListener('keydown', teclas, true);
    cerrarMenu = null;
  };
  return cerrarMenu;
}
export const opcionMenu = (nombreIcono, texto, hacer, extra = {}) => el('button', {
  type: 'button', role: 'menuitem', ...extra, onclick: () => { cerrarMenu?.(); hacer(); },
}, nombreIcono ? icono(nombreIcono) : null, el('span', { textContent: texto }));

export const sinMovimiento = () => document.documentElement.dataset.animar === 'no' || matchMedia('(prefers-reduced-motion: reduce)').matches;
