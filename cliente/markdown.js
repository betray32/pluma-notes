// Convierte entre el Markdown del disco y el HTML del editor, sin perder contenido.
import { getSchema } from '@tiptap/core';
import { CodeBlockLowlight } from '@tiptap/extension-code-block-lowlight';
import Highlight from '@tiptap/extension-highlight';
import Image from '@tiptap/extension-image';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import Subscript from '@tiptap/extension-subscript';
import Superscript from '@tiptap/extension-superscript';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import { Color, FontSize, TextStyle } from '@tiptap/extension-text-style';
import { DOMParser as LectorPM, DOMSerializer } from '@tiptap/pm/model';
import StarterKit from '@tiptap/starter-kit';
import DOMPurify from 'dompurify';
import { marked } from 'marked';
import TurndownService from 'turndown';
import { colores } from './colores.js';

export const extensiones = [
  StarterKit.configure({ trailingNode: false, codeBlock: false, link: { openOnClick: false, HTMLAttributes: { target: null, rel: null } } }),
  CodeBlockLowlight.configure({ lowlight: colores }),
  Image.configure({ inline: true }),
  TaskList,
  TaskItem.configure({ nested: true }),
  Table.configure({ resizable: false }),
  TableRow,
  TableHeader.extend({ content: 'paragraph+' }),
  TableCell.extend({ content: 'paragraph+' }),
  Highlight.configure({ multicolor: true }),
  TextStyle, Color, FontSize, Subscript, Superscript,
];

const ESTILOS = ['color', 'background-color', 'font-size'];
const esRelativa = (r) => Boolean(r) && !/^([a-z][a-z\d+.-]*:|\/|#)/i.test(r);
const analizar = (html) => new DOMParser().parseFromString(html, 'text/html').body;
const aMarcado = (md) => marked.parse(md, { gfm: true, breaks: true });

export function aHtml(md, libreta) {
  const limpio = DOMPurify.sanitize(aMarcado(md), {
    FORBID_TAGS: ['style', 'form', 'button', 'textarea', 'select', 'iframe', 'svg', 'math', 'video', 'audio'],
    FORBID_ATTR: ['id', 'name'],
  });
  const raiz = analizar(limpio);
  for (const e of raiz.querySelectorAll('[style]')) {
    const guardados = ESTILOS.map((p) => [p, e.style.getPropertyValue(p)]).filter(([, v]) => v);
    e.removeAttribute('style');
    for (const [p, v] of guardados) e.style.setProperty(p, v);
  }
  for (const lista of raiz.querySelectorAll('ul')) {
    const items = [...lista.children];
    const casilla = (li) => {
      const c = li.querySelector('input[type=checkbox]');
      return c?.closest('li') === li ? c : null;
    };
    if (!items.length || !items.every(casilla)) continue;
    lista.dataset.type = 'taskList';
    for (const li of items) {
      const c = casilla(li);
      li.dataset.type = 'taskItem';
      li.dataset.checked = String(c.hasAttribute('checked'));
      c.remove();
    }
  }
  // El salto final es del formato Markdown; en el editor se vería como una línea vacía.
  for (const e of raiz.querySelectorAll('pre > code')) e.textContent = e.textContent.replace(/\n$/, '');
  const base = `/archivos/${encodeURIComponent(libreta)}/`;
  for (const [selector, atributo] of [['img', 'src'], ['a', 'href']]) {
    for (const e of raiz.querySelectorAll(selector)) {
      const ruta = e.getAttribute(atributo);
      if (esRelativa(ruta)) e.setAttribute(atributo, new URL(base + ruta, 'http://x').pathname);
    }
  }
  return raiz.innerHTML;
}

function aRelativa(ruta, libreta) {
  if (!ruta?.startsWith('/archivos/')) return ruta ?? '';
  const [carpeta, ...resto] = ruta.slice('/archivos/'.length).split('/');
  return (decodeURIComponent(carpeta) === libreta ? resto : ['..', carpeta, ...resto]).join('/');
}
const rutaMd = (r) => r.replace(/[\s()<>\\]/g, (c) => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`);

function crearConversor(libreta) {
  const td = new TurndownService({ headingStyle: 'atx', hr: '---', bulletListMarker: '-', codeBlockStyle: 'fenced', emDelimiter: '*' });
  const escapar = td.escape.bind(td);
  const proteger = (t) => escapar(t).replace(/</g, '\\<').replace(/&(?=#?\w+;)/g, '\\&').replace(/~/g, '\\~').replace(/\|/g, '\\|')
    .replace(/^(\s*\d+)\)(?=\s|$)/, '$1\\)');
  // Una dirección se enlaza sola tal como está escrita: una barra adentro la rompería.
  td.escape = (t) => t.split(/((?:https?:\/\/|www\.)[^\s<>]+>?)/).map((x, i) => (i % 2 ? x.replace(/>$/, '&gt;') : x && proteger(x))).join('');

  // **texto:**pegado no se reconoce como negrita en Markdown: en ese caso se usa HTML.
  const marca = (signo, etiqueta) => (contenido, nodo) => {
    if (!contenido.trim()) return contenido;
    const antes = nodo.previousSibling?.textContent.slice(-1) ?? '';
    const despues = nodo.nextSibling?.textContent[0] ?? '';
    const signoRaro = /[^\p{L}\p{N}\s]/u;
    const roto = (/[\p{L}\p{N}]/u.test(despues) && signoRaro.test(contenido.slice(-1)))
      || (/[\p{L}\p{N}]/u.test(antes) && signoRaro.test(contenido[0]))
      || nodo.parentNode.matches('strong,em,s') || nodo.querySelector('strong,em,s');
    return roto ? `<${etiqueta}>${contenido}</${etiqueta}>` : `${signo}${contenido}${signo}`;
  };
  td.addRule('negrita', { filter: ['strong', 'b'], replacement: marca('**', 'b') });
  td.addRule('cursiva', { filter: ['em', 'i'], replacement: marca('*', 'i') });
  td.addRule('tachado', { filter: ['s', 'del'], replacement: marca('~~', 's') });
  td.addRule('html', {
    filter: ['u', 'sub', 'sup'],
    replacement: (c, n) => `<${n.localName}>${c}</${n.localName}>`,
  });
  td.addRule('resaltado', {
    filter: 'mark',
    replacement: (c, n) => {
      const color = n.dataset.color || n.style.backgroundColor;
      return color ? `<mark style="background-color: ${color}">${c}</mark>` : `<mark>${c}</mark>`;
    },
  });
  td.addRule('estilo', {
    filter: (n) => n.localName === 'span' && Boolean(n.style.color || n.style.fontSize),
    replacement: (c, n) => {
      const estilo = ['color', 'font-size'].map((p) => [p, n.style.getPropertyValue(p)]).filter(([, v]) => v).map((x) => x.join(': ')).join('; ');
      return `<span style="${estilo}">${c}</span>`;
    },
  });
  td.addRule('enlace', {
    filter: (n) => n.localName === 'a' && n.hasAttribute('href'),
    replacement: (c, n) => {
      const href = n.getAttribute('href');
      if (n.textContent === href && /^https?:\/\/[^\s<>\\]+$/.test(href) && !n.children.length) return `<${href}>`;
      return `[${c}](${rutaMd(aRelativa(href, libreta))})`;
    },
  });
  td.addRule('imagen', {
    filter: 'img',
    replacement: (_, n) => `![${(n.getAttribute('alt') ?? '').replace(/[[\]\\]/g, '\\$&')}](${rutaMd(aRelativa(n.getAttribute('src'), libreta))})`,
  });
  td.addRule('parrafoDeLista', {
    filter: (n) => n.localName === 'p' && n.parentNode.localName === 'li' && !n.previousElementSibling
      && ['UL', 'OL'].includes(n.nextElementSibling?.nodeName),
    // Una lista que no parte en 1 necesita una línea en blanco antes.
    replacement: (c, n) => `\n${c}\n${(n.nextElementSibling.getAttribute('start') ?? '1') === '1' ? '' : '\n'}`,
  });
  td.addRule('item', {
    filter: 'li',
    replacement: (contenido, nodo) => {
      const lista = nodo.parentNode;
      const numero = lista.localName === 'ol'
        ? `${Number(lista.getAttribute('start') ?? 1) + [...lista.children].indexOf(nodo)}. ` : '- ';
      const casilla = nodo.dataset.checked ? `[${nodo.dataset.checked === 'true' ? 'x' : ' '}] ` : '';
      const texto = contenido.replace(/^\n+|\s+$/g, '').replace(/\n(?!\n|$)/g, `\n${' '.repeat(numero.length)}`);
      return `${numero}${casilla}${texto}${nodo.nextElementSibling ? '\n' : ''}`;
    },
  });
  td.addRule('celda', {
    filter: ['td', 'th'],
    replacement: (c) => ` ${c.trim().replace(/(?<!\\)\|/g, '\\|').replace(/\s*\n\s*/g, '<br>')} |`,
  });
  td.addRule('fila', {
    filter: 'tr',
    replacement: (c, n) => {
      const primera = n === n.closest('table').querySelector('tr');
      return `\n|${c}${primera ? `\n|${' --- |'.repeat(n.children.length)}` : ''}`;
    },
  });
  td.addRule('tabla', { filter: ['tbody', 'thead', 'table'], replacement: (c, n) => (n.localName === 'table' ? `\n\n${c.trim()}\n\n` : c) });
  // Turndown descarta lo vacío; las celdas y los puntos de lista vacíos deben quedar.
  td.options.blankReplacement = (_, n) => {
    if (n.matches('td, th')) return '  |';
    if (n.matches('li')) {
      return `${n.parentNode.localName === 'ol' ? '1.' : '-'} ${n.dataset.checked ? `[${n.dataset.checked === 'true' ? 'x' : ' '}] ` : ''}${n.nextElementSibling ? '\n' : ''}`;
    }
    return n.isBlock ? '\n\n' : n.textContent;
  };
  return td;
}

export function aMarkdown(html, libreta) {
  const raiz = analizar(html);
  // La casilla y su etiqueta son parte del dibujo del editor, no del texto.
  for (const e of raiz.querySelectorAll('li[data-type=taskItem] > label')) e.remove();
  for (const e of raiz.querySelectorAll('li[data-type=taskItem] > div')) e.replaceWith(...e.childNodes);
  for (const e of raiz.querySelectorAll('colgroup')) e.remove();
  // Una dirección pegada a un código o a un enlace se los tragaría al reabrir: se marca dónde termina.
  for (const e of raiz.querySelectorAll('code, a[href]')) {
    const antes = e.previousSibling;
    const m = antes?.nodeType === 3 && !antes.parentNode.closest('a, code, pre') && /(?:https?:\/\/|www\.)[^\s<>]+$/.exec(antes.data);
    if (!m) continue;
    const enlace = document.createElement('a');
    enlace.href = m[0].startsWith('www.') ? `http://${m[0]}` : m[0];
    enlace.textContent = m[0];
    antes.data = antes.data.slice(0, m.index);
    e.before(enlace);
  }
  const md = crearConversor(libreta).turndown(raiz).trim();
  return md ? `${md}\n` : '';
}

let esquema;
export function idaYVuelta(md, libreta) {
  esquema ??= getSchema(extensiones);
  const doc = LectorPM.fromSchema(esquema).parse(analizar(aHtml(md, libreta)));
  const caja = document.createElement('div');
  caja.append(DOMSerializer.fromSchema(esquema).serializeFragment(doc.content));
  return aMarkdown(caja.innerHTML, libreta);
}

// Resumen de lo que no se puede perder. Se calcula sin limpiar el HTML, para notar también lo que la limpieza quita.
export function firma(md, libreta = '') {
  const raiz = analizar(aMarcado(md));
  // Los enlaces sin texto y los puntos de lista vacíos no se ven: no cuentan como pérdida.
  for (const e of raiz.querySelectorAll('a, li')) if (!e.textContent.trim() && !e.querySelector('img, input, hr')) e.remove();
  const contar = (s) => raiz.querySelectorAll(s).length;
  const rutas = (s, a) => [...raiz.querySelectorAll(s)].map((e) => {
    const ruta = e.getAttribute(a) ?? '';
    try {
      return decodeURIComponent(esRelativa(ruta) ? new URL(`/${encodeURIComponent(libreta)}/${ruta}`, 'http://x').pathname : ruta);
    } catch {
      return ruta;
    }
  });
  return {
    texto: raiz.textContent.replace(/\s+/g, ''),
    codigo: [...raiz.querySelectorAll('pre')].map((e) => e.textContent.trimEnd()),
    enlaces: rutas('a', 'href'),
    imagenes: rutas('img', 'src'),
    casillas: [...raiz.querySelectorAll('input')].map((e) => e.hasAttribute('checked')),
    formas: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'td', 'th', 'li', 'blockquote', 'hr', 'u', 'mark', 'iframe', 'video'].map(contar),
  };
}

export const esFiel = (md, libreta) => JSON.stringify(firma(md, libreta)) === JSON.stringify(firma(idaYVuelta(md, libreta), libreta));
