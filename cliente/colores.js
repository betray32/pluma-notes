// Colores del código. Solo se cargan los lenguajes habituales.
import apache from 'highlight.js/lib/languages/apache';
import bash from 'highlight.js/lib/languages/bash';
import css from 'highlight.js/lib/languages/css';
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import http from 'highlight.js/lib/languages/http';
import ini from 'highlight.js/lib/languages/ini';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import powershell from 'highlight.js/lib/languages/powershell';
import properties from 'highlight.js/lib/languages/properties';
import python from 'highlight.js/lib/languages/python';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';
import { createLowlight } from 'lowlight';

const LIMITE = 200_000; // un bloque más largo se muestra sin colores para no frenar la escritura
const base = createLowlight({ apache, bash, css, dockerfile, http, ini, java, javascript, json, powershell, properties, python, sql, typescript, xml, yaml });
const nada = { type: 'root', children: [] };

export const colores = {
  ...base,
  highlight: (lenguaje, texto) => (texto.length > LIMITE ? nada : base.highlight(lenguaje, texto)),
  // Sin lenguaje indicado solo se reconocen los casos evidentes.
  highlightAuto(texto) {
    const lenguaje = /^\s*[{[]/.test(texto) ? 'json' : /^\s*<[?!a-z]/i.test(texto) ? 'xml' : '';
    return lenguaje ? colores.highlight(lenguaje, texto) : nada;
  },
};
