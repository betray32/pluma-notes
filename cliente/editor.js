import { Editor } from '@tiptap/core';
import { Placeholder } from '@tiptap/extensions';
import { t } from './i18n.js';
import { aHtml, aMarkdown, esFiel, extensiones } from './markdown.js';
import { $, api, avisar, dialogo, el, icono, intentar, menu, normalizar, opcionMenu } from './util.js';

const COLORES = ['#e5484d', '#d9730d', '#2f9e44', '#0d8bd9', '#8e4ec6', '#d6409f', '#7d8590'];
const FONDOS = ['#fff3a3', '#ffd8a8', '#b2f2bb', '#a5d8ff', '#d0bfff', '#ffc9de'];
const TAMANOS = ['13px', '20px', '26px', '34px'];

let editor = null;
let actual = null; // { id, libreta, inicial, alEditar, abrirNota }
let modoMd = false;
let tocado = false; // las herramientas de tabla esperan a que se empiece a editar

export const enMarkdown = () => modoMd;
export const leerCuerpo = () => (modoMd ? $('markdown').value : aMarkdown(editor.getHTML(), actual.libreta));
// Lo que había al abrir, pasado por el mismo conversor: abrir una nota no cuenta como cambio.
export const sinCambios = () => leerCuerpo() === actual.inicial;
export const marcarGuardado = (cuerpo) => { actual.inicial = cuerpo; };
export const cambiarId = (id) => { actual.id = id; };
export const enfocar = () => (modoMd ? $('markdown').focus() : editor?.commands.focus('start'));

export function cerrarEditor() {
  cerrarBarra();
  $('copiar-codigo').hidden = $('barra-tabla').hidden = true;
  editor?.destroy();
  editor = null;
  actual = null;
}

export function abrirEditor(nota, cuerpo, { alEditar, abrirNota, markdown = false }) {
  cerrarEditor();
  const fiel = esFiel(cuerpo, nota.libreta);
  modoMd = markdown || !fiel;
  actual = { id: nota.id, libreta: nota.libreta, alEditar, abrirNota };
  $('solo-md').hidden = fiel;
  $('modo-md').disabled = !fiel;
  $('modo-md').setAttribute('aria-pressed', String(modoMd));
  $('barra').hidden = $('contenido').hidden = modoMd;
  $('markdown').hidden = !modoMd;
  if (modoMd) {
    $('markdown').value = cuerpo;
    actual.inicial = $('markdown').value;
    return;
  }
  tocado = false;
  editor = new Editor({
    element: $('contenido'),
    extensions: [...extensiones, Placeholder.configure({ placeholder: () => t('pistaBarra') })],
    content: aHtml(cuerpo, nota.libreta),
    editorProps: {
      attributes: { 'aria-label': t('notas'), role: 'textbox', 'aria-multiline': 'true' },
      handleKeyDown: (_, e) => teclaBarra(e),
      handlePaste: (_, e) => !traeTexto(e.clipboardData) && recibirArchivos(e.clipboardData?.files, e),
      handleDrop: (_, e) => recibirArchivos(e.dataTransfer?.files, e),
      handleDOMEvents: { click: (_, e) => abrirEnlace(e) },
    },
    onUpdate: () => { alEditar(); revisarBarra(); },
    onFocus: () => { tocado = true; pintarEstado(); },
    onSelectionUpdate: () => revisarBarra(),
    onTransaction: () => pintarEstado(),
  });
  actual.inicial = leerCuerpo();
  pintarEstado();
}

// Botón para copiar el bloque de código que está bajo el puntero.
let bloque = null;
$('contenido').addEventListener('pointerover', (e) => {
  bloque = e.target.closest('pre') ?? bloque;
  const b = $('copiar-codigo');
  b.hidden = !bloque?.isConnected;
  if (b.hidden) return;
  const hoja = $('hoja').getBoundingClientRect();
  const caja = bloque.getBoundingClientRect();
  b.style.top = `${caja.top - hoja.top + 8}px`;
  b.style.right = `${hoja.right - caja.right + 8}px`;
});
$('hoja').addEventListener('pointerleave', () => { $('copiar-codigo').hidden = true; });
$('copiar-codigo').onclick = intentar(async () => {
  await navigator.clipboard.writeText(bloque.textContent);
  avisar(t('copiado'));
});

$('markdown').addEventListener('input', () => actual?.alEditar());
$('markdown').addEventListener('paste', (e) => { if (!traeTexto(e.clipboardData)) recibirArchivos(e.clipboardData?.files, e); });
$('markdown').addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); });
$('markdown').addEventListener('drop', (e) => recibirArchivos(e.dataTransfer?.files, e));

function abrirEnlace(e) {
  const a = e.target.closest('a[href]');
  if (!a) return false;
  e.preventDefault();
  const href = a.getAttribute('href');
  if (/^\/archivos\/[^/]+\/[^/]+\.md$/i.test(href)) {
    // Un % suelto no es una ruta codificada: se usa tal cual.
    const ruta = href.slice('/archivos/'.length);
    let id = ruta;
    try { id = decodeURIComponent(ruta); } catch { /* queda como está */ }
    actual.abrirNota(id);
  }
  else if (/^(https?:|mailto:|\/archivos\/)/i.test(href)) window.open(href, '_blank', 'noopener');
  return true;
}

// Excel y Word copian el texto y además una foto de él: se pega el texto.
const traeTexto = (d) => Boolean(d && new DOMParser().parseFromString(d.getData('text/html'), 'text/html').body.textContent.trim());

function recibirArchivos(archivos, e) {
  if (!archivos?.length) return false;
  e.preventDefault();
  subir([...archivos]);
  return true;
}

const MAXIMO = 50_000_000; // el mismo límite del servidor, que corta la conexión si se pasa
const subir = intentar(async (archivos) => {
  const { id, libreta } = actual;
  const caben = archivos.filter((a) => a.size <= MAXIMO);
  if (caben.length) avisar(t('subiendo'));
  for (const archivo of caben) {
    const { ruta, nombre } = await api(`/api/adjuntos?${new URLSearchParams({ id, nombre: archivo.name || 'imagen.png' })}`, { method: 'POST', body: archivo });
    if (actual?.id !== id) return; // se cambió de nota mientras subía
    if (modoMd) {
      const m = $('markdown');
      const enlace = `[${nombre.replace(/[\\[\]]/g, '\\$&')}](${ruta.replace(/[()]/g, (x) => `%${x.charCodeAt(0).toString(16)}`)})`;
      m.setRangeText(`${/\.(png|jpe?g|webp|gif)$/i.test(nombre) ? '!' : ''}${enlace}`, m.selectionStart, m.selectionEnd, 'end');
      m.dispatchEvent(new Event('input'));
      continue;
    }
    const src = `/archivos/${encodeURIComponent(libreta)}/${ruta}`;
    if (/\.(png|jpe?g|webp|gif)$/i.test(nombre)) editor.chain().focus().setImage({ src, alt: nombre }).run();
    else editor.chain().focus().insertContent([{ type: 'text', text: nombre, marks: [{ type: 'link', attrs: { href: src } }] }, { type: 'text', text: ' ' }]).run();
  }
  avisar(caben.length < archivos.length ? t('El archivo supera los 50 MB') : '');
});

function elegirArchivo() {
  const i = el('input', { type: 'file', multiple: true });
  i.onchange = () => subir([...i.files]);
  i.click();
}

// Completa lo que se escribe como dirección. Devuelve '' si no se puede enlazar.
function direccion(url) {
  if (/^(https?:\/\/|mailto:|tel:|\/)/i.test(url)) return url;
  if (/^[^\s@/:]+@[^\s@/:]+\.[^\s@/:]+$/.test(url)) return `mailto:${url}`;
  if (/^(localhost|\d+(\.\d+){3})(:\d+)?([/?#]|$)/i.test(url)) return `http://${url}`;
  if (/^[a-z][a-z\d+.-]*:(?!\d+([/?#]|$))/i.test(url)) return '';
  return `https://${url}`;
}

async function ponerEnlace() {
  const { from, to } = editor.state.selection;
  const previo = editor.getAttributes('link').href ?? '';
  const r = await dialogo({ titulo: t('enlace'), boton: t('guardar'), campos: [{ id: 'url', texto: t('direccion'), valor: previo, requerido: false }] });
  if (!r || !editor) return;
  const cadena = editor.chain().focus().setTextSelection({ from, to }).extendMarkRange('link');
  if (!r.url.trim()) return void cadena.unsetLink().run();
  const url = direccion(r.url.trim());
  if (!url) return void avisar(t('direccionNoValida'));
  if (from === to && !previo) cadena.insertContent({ type: 'text', text: url, marks: [{ type: 'link', attrs: { href: url } }] }).run();
  else cadena.setLink({ href: url }).run();
}

const c = () => editor.chain().focus();
const BLOQUES = [
  ['texto', () => c().setParagraph().run()],
  ['titulo1', () => c().toggleHeading({ level: 1 }).run(), ['heading', { level: 1 }]],
  ['titulo2', () => c().toggleHeading({ level: 2 }).run(), ['heading', { level: 2 }]],
  ['titulo3', () => c().toggleHeading({ level: 3 }).run(), ['heading', { level: 3 }]],
];
const MARCAS = [
  ['negrita', () => c().toggleBold().run(), ['bold']], ['cursiva', () => c().toggleItalic().run(), ['italic']],
  ['subrayado', () => c().toggleUnderline().run(), ['underline']], ['tachado', () => c().toggleStrike().run(), ['strike']],
  ['codigo', () => c().toggleCode().run(), ['code']],
];
const INSERTAR = [
  ['vinetas', () => c().toggleBulletList().run(), ['bulletList']], ['numeros', () => c().toggleOrderedList().run(), ['orderedList']],
  ['tareas', () => c().toggleTaskList().run(), ['taskList']], ['cita', () => c().toggleBlockquote().run(), ['blockquote']],
  ['bloqueCodigo', () => c().toggleCodeBlock().run(), ['codeBlock']],
  ['tabla', () => c().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(), ['table']],
  ['imagen', elegirArchivo], ['enlace', ponerEnlace, ['link']], ['separador', () => c().setHorizontalRule().run()],
];
const DE_TABLA = [
  ['filaMas', () => c().addRowAfter().run()], ['columnaMas', () => c().addColumnAfter().run()],
  ['filaMenos', () => c().deleteRow().run()], ['columnaMenos', () => c().deleteColumn().run()], ['tablaMenos', () => c().deleteTable().run()],
];

const activos = [];
let elegirBloque; let elegirTamano; let grupoTabla;
function boton([nombre, hacer, activo], dibujo = nombre) {
  const b = el('button', {
    type: 'button', className: 'icono', title: t(nombre), 'aria-label': t(nombre),
    onmousedown: (e) => e.preventDefault(), onclick: (e) => editor && hacer(e.currentTarget),
  }, icono(dibujo));
  if (activo) activos.push([b, activo]);
  return b;
}
function muestras(colores, elegir, quitar) {
  return (ancla) => menu(ancla, [
    ...colores.map((color) => el('button', { type: 'button', className: 'color', style: `background:${color}`, 'aria-label': color, onclick: () => { $('menu-flotante').hidden = true; elegir(color); } })),
    opcionMenu('cerrar', t('sinColor'), quitar),
  ], { clase: 'colores' });
}

export function pintarBarra() {
  activos.length = 0;
  const grupo = (...b) => el('div', { className: 'grupo' }, ...b);
  elegirBloque = el('select', { 'aria-label': t('texto'), onchange: (e) => BLOQUES[e.target.value][1]() },
    ...BLOQUES.map(([n], i) => el('option', { value: String(i), textContent: t(n) })));
  elegirTamano = el('select', {
    'aria-label': t('tamano'), onchange: (e) => (e.target.value ? c().setFontSize(e.target.value).run() : c().unsetFontSize().run()),
  }, el('option', { value: '', textContent: t('normal') }), ...TAMANOS.map((x) => el('option', { value: x, textContent: parseInt(x, 10) })));
  grupoTabla = grupo(...DE_TABLA.map((x) => boton(x, x[0] === 'tablaMenos' ? 'papelera' : x[0])));
  $('barra').replaceChildren(
    grupo(boton(['deshacer', () => c().undo().run()]), boton(['rehacer', () => c().redo().run()])),
    grupo(elegirBloque, elegirTamano),
    grupo(...MARCAS.map((x) => boton(x)),
      boton(['color', muestras(COLORES, (x) => c().setColor(x).run(), () => c().unsetColor().run())]),
      boton(['resaltar', muestras(FONDOS, (x) => c().setHighlight({ color: x }).run(), () => c().unsetHighlight().run()), ['highlight']])),
    grupo(...INSERTAR.filter(([n]) => !['cita', 'separador'].includes(n)).map((x) => boton(x)),
      boton(['masFormato', (ancla) => menu(ancla, [
        ...INSERTAR.filter(([n]) => ['cita', 'separador'].includes(n)),
        ['superindice', () => c().toggleSuperscript().run()], ['subindice', () => c().toggleSubscript().run()],
        ['limpiar', () => c().unsetAllMarks().clearNodes().run()],
      ].map(([n, hacer]) => opcionMenu(n, t(n), hacer)))], 'mas')),
  );
  $('barra-tabla').replaceChildren(...grupoTabla.childNodes);
  grupoTabla = $('barra-tabla');
  pintarEstado();
}

function pintarEstado() {
  if (!editor || !elegirBloque) return;
  for (const [b, a] of activos) b.setAttribute('aria-pressed', String(editor.isActive(...a)));
  elegirBloque.value = String(Math.max(0, BLOQUES.findIndex(([, , a]) => a && editor.isActive(...a))));
  const tamano = editor.getAttributes('textStyle').fontSize ?? '';
  elegirTamano.value = TAMANOS.includes(tamano) ? tamano : '';
  grupoTabla.hidden = !tocado || !editor.isActive('table');
}

// Menú que aparece al escribir "/" al comienzo de una línea.
let barra = null;
function cerrarBarra() {
  barra?.cerrar();
  barra = null;
}
function revisarBarra() {
  if (!editor) return;
  const { $from, empty } = editor.state.selection;
  const texto = $from.parent.textBetween(0, $from.parentOffset, undefined, '\ufffc');
  const m = empty && editor.isFocused && $from.parent.type.name === 'paragraph' && /^\/([\p{L}\d ]{0,20})$/u.exec(texto);
  if (!m) return cerrarBarra();
  const opciones = [...BLOQUES, ...INSERTAR.filter(([n]) => n !== 'enlace')].filter(([n]) => normalizar(t(n)).includes(normalizar(m[1].trim())));
  barra?.cerrar();
  if (!opciones.length) {
    barra = null;
    return undefined;
  }
  const desde = $from.start();
  const elegir = ([, hacer]) => {
    cerrarBarra();
    editor.chain().focus().deleteRange({ from: desde, to: editor.state.selection.from }).run();
    hacer();
  };
  const punto = editor.view.coordsAtPos($from.pos);
  barra = { indice: 0, opciones, elegir };
  barra.cerrar = menu({ left: punto.left, top: punto.top, bottom: punto.bottom }, opciones.map((o) => {
    const b = opcionMenu(o[0], t(o[0]), () => elegir(o), { tabIndex: -1 });
    b.onmousedown = (e) => e.preventDefault();
    return b;
  }), { enfocar: false });
  marcarBarra();
  return undefined;
}
function marcarBarra() {
  [...$('menu-flotante').children].forEach((b, i) => {
    b.classList.toggle('marcada', i === barra.indice);
    if (i === barra.indice) b.scrollIntoView({ block: 'nearest' });
  });
}
function teclaBarra(e) {
  if (!barra || $('menu-flotante').hidden) return false;
  const n = barra.opciones.length;
  if (e.key === 'ArrowDown') barra.indice = (barra.indice + 1) % n;
  else if (e.key === 'ArrowUp') barra.indice = (barra.indice + n - 1) % n;
  else if (e.key === 'Enter' || e.key === 'Tab') {
    barra.elegir(barra.opciones[barra.indice]);
    return true;
  } else return false;
  marcarBarra();
  return true;
}
