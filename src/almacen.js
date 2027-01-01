// Lee y escribe notas: cada carpeta es una libreta y cada .md es una nota.
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { analizar } from './analizar.js';

export class ErrorPluma extends Error {
  constructor(estado, mensaje) {
    super(mensaje);
    this.estado = estado;
  }
}

const normalizar = (t) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const hash = (t) => createHash('sha256').update(t).digest('hex').slice(0, 16);
const ahora = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');
const sello = () => new Date().toISOString().replace(/[:.]/g, '-');

export function separar(original) {
  const texto = original.replace(/^\uFEFF/, ''); // el Bloc de notas puede agregar esta marca
  const m = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(texto);
  if (!m) return { campos: [], cuerpo: texto };
  return { campos: m[1].split(/\r?\n/), cuerpo: texto.slice(m[0].length).replace(/^\r?\n/, '') };
}

export function leerCampo(campos, nombre) {
  const linea = campos.find((c) => c.startsWith(`${nombre}:`));
  if (!linea) return '';
  const valor = linea.slice(nombre.length + 1).trim();
  try {
    return String(JSON.parse(valor));
  } catch {
    return valor;
  }
}

// Cuántas líneas siguen a un campo como parte de su valor (listas YAML de otros programas).
const lineasDe = (campos, i) => {
  let n = 0;
  while (/^(\s+\S|- )/.test(campos[i + 1 + n] ?? '')) n++;
  return n;
};
const sinComillas = (x) => x.trim().replace(/^(["'])(.*)\1$/, '$2');
function leerLista(campos, nombre) {
  const i = campos.findIndex((c) => c.startsWith(`${nombre}:`));
  if (i < 0) return [];
  const valor = campos[i].slice(nombre.length + 1).trim();
  if (!valor) return campos.slice(i + 1, i + 1 + lineasDe(campos, i)).map((c) => sinComillas(c.replace(/^\s*-\s*/, ''))).filter(Boolean);
  try {
    const lista = JSON.parse(valor);
    return Array.isArray(lista) ? lista.map(String) : [];
  } catch {
    return /^\[.*\]$/.test(valor) ? valor.slice(1, -1).split(',').map(sinComillas).filter(Boolean) : [];
  }
}

// Un valor null quita el campo.
function ponerCampo(campos, nombre, valor) {
  const i = campos.findIndex((c) => c.startsWith(`${nombre}:`));
  if (i >= 0) campos.splice(i + 1, lineasDe(campos, i));
  if (valor === null) {
    if (i >= 0) campos.splice(i, 1);
  } else if (i < 0) campos[nombre === 'archivada' ? 'unshift' : 'push'](`${nombre}: ${valor}`); // lejos de «actualizado», para que git una archivar aquí y editar en el otro equipo
  else campos[i] = `${nombre}: ${valor}`;
}

// Una fecha que no se entiende cuenta como vacía: así una nota mal escrita no afecta a las demás.
function leerFecha(campos, nombre) {
  const valor = leerCampo(campos, nombre);
  const fecha = new Date(valor);
  if (!valor || Number.isNaN(fecha.getTime())) return '';
  return /^\d{4}-\d\d-\d\d/.test(valor) ? valor : fecha.toISOString();
}
const datosDe = (campos) => ({
  creado: leerFecha(campos, 'creado'),
  etiquetas: leerLista(campos, 'etiquetas'),
  acceso: leerCampo(campos, 'acceso_directo') === 'true',
  recordatorio: leerFecha(campos, 'recordatorio').slice(0, 10),
  archivada: leerCampo(campos, 'archivada') === 'true',
});

// Las notas con estas etiquetas no muestran su contenido en las listas.
const PRIVADAS = /^(credencial(es)?|contraseñas?|claves?|credentials?|passwords?)$/i;

const codificar = (ruta) => ruta.split('/').map((p) => encodeURIComponent(p).replace(/[()]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)).join('/');
// Reescribe los enlaces a otras notas. `nueva` recibe "Libreta/nota.md" y devuelve el enlace nuevo, o nada para dejarlo.
function cambiarEnlaces(cuerpo, libreta, nueva) {
  return cuerpo.replace(/\]\(((?:[^()\s:#]|\([^()\s:#]*\))+\.md)\)/g, (todo, enlace) => {
    try {
      const enlazada = path.posix.join(libreta, decodeURIComponent(enlace));
      const ruta = nueva(enlazada);
      return ruta ? `](${codificar(ruta)})` : todo;
    } catch {
      return todo; // no es una ruta válida: queda como estaba
    }
  });
}

const adjuntosDe = (cuerpo) => new Set([...cuerpo.matchAll(/\]\((adjuntos\/(?:[^()\s]|\([^()\s]*\))+)\)/g)].map((m) => m[1]));

const SELLO = /\.(\d{4}-\d\d-\d\dT)(\d\d)-(\d\d)-(\d\d)-(\d+Z)-[0-9a-f]{4}\.md$/;
// Archivos que dejan Finder, Windows o la sincronización: no cuentan como contenido de una libreta.
const ARCHIVADA = '.archivada'; // este archivo vacío marca una libreta archivada, y viaja con ella
const DEL_SISTEMA = /^(\.DS_Store|\._.*|Thumbs\.db|desktop\.ini|\.gitkeep|\.archivada)$/i;
const enUnaLinea = (t) => t.replace(/\s+/g, ' ').trim();

// En Windows, un antivirus o git pueden tener el archivo tomado un instante.
export async function reemplazar(de, a) {
  for (let n = 1; ; n++) {
    try {
      return await fs.rename(de, a);
    } catch (e) {
      if (n === 6 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) {
        await fs.rm(de, { force: true }).catch(() => {});
        throw e;
      }
      await new Promise((r) => { setTimeout(r, 30 * n); });
    }
  }
}
const unir = (campos, cuerpo) => `---\n${campos.join('\n')}\n---\n\n${cuerpo}`;

export function nombreSeguro(texto) {
  const limpio = texto
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[. ]+/, '')
    .slice(0, 100)
    .toWellFormed() // el corte puede partir un emoji
    .replace(/\uFFFD+$/, '')
    .replace(/[. ]+$/, '');
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(limpio) ? `_${limpio}` : limpio;
}

export function crearAlmacen(carpeta) {
  const raiz = path.resolve(carpeta);
  const cache = new Map();

  // Rechaza rutas que salgan de la carpeta de notas, también por enlaces simbólicos.
  async function resolver(id) {
    const partes = String(id).split('/');
    if (partes.length < 2 || partes.some((p) => !p || p.startsWith('.') || /[\\:\u0000]/.test(p))) {
      throw new ErrorPluma(400, 'Ruta no válida');
    }
    try {
      const real = await fs.realpath(path.join(raiz, ...partes));
      const base = await fs.realpath(raiz);
      if (!real.startsWith(base + path.sep)) throw new ErrorPluma(400, 'Ruta no válida');
      return real;
    } catch (e) {
      if (e.code === 'ENOENT' || e.code === 'ENOTDIR') throw new ErrorPluma(404, 'No encontrado');
      throw e;
    }
  }

  async function rutaNota(id) {
    if (String(id).split('/').length !== 2 || !id.endsWith('.md')) {
      throw new ErrorPluma(400, 'Nota no válida');
    }
    return resolver(id);
  }

  async function cargar(libreta, archivo) {
    const ruta = path.join(raiz, libreta, archivo);
    const { mtimeMs, size } = await fs.stat(ruta);
    const id = `${libreta}/${archivo}`;
    const previa = cache.get(id);
    if (previa?.mtimeMs === mtimeMs && previa.size === size) return previa;
    const { campos, cuerpo } = separar(await fs.readFile(ruta, 'utf8'));
    const titulo = leerCampo(campos, 'titulo') || archivo.slice(0, -3);
    const plano = cuerpo
      .replace(/^# .*\r?\n?/, '')
      .replace(/^\s*(```.*|\|?[\s:|-]*-{3,}[\s:|-]*)$/gm, '')
      .replace(/^\s*(?:[-*+]|\d+\.) (?:\[[ xX]\] )?/gm, '')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/<((?:https?:\/\/|mailto:)[^>\s]+)>/gi, '$1')
      .replace(/<[^>]+>/g, '')
      .replace(/[\\*`#>|]/g, '')
      .replace(/(?<![\p{L}\p{N}])_+|_+(?![\p{L}\p{N}])/gu, '')
      .replace(/\s+/g, ' ')
      .trim();
    const nota = {
      id, libreta, titulo, plano, mtimeMs, size,
      actualizado: leerFecha(campos, 'actualizado') || new Date(mtimeMs).toISOString(),
      ...datosDe(campos),
      privada: leerLista(campos, 'etiquetas').some((e) => PRIVADAS.test(e)),
      imagen: /!\[[^\]]*\]\((adjuntos\/(?:[^()\s]|\([^()\s]*\))+\.(?:png|jpe?g|webp|gif))\)/i.exec(cuerpo)?.[1] ?? '',
      tareas: {
        hechas: (cuerpo.match(/^\s*[-*+] \[[xX]\] /gm) ?? []).length,
        total: (cuerpo.match(/^\s*[-*+] \[[ xX]\] /gm) ?? []).length,
      },
      indice: normalizar(`${titulo} ${leerLista(campos, 'etiquetas').join(' ')} ${cuerpo}`),
    };
    cache.set(id, nota);
    return nota;
  }

  async function libretas() {
    const entradas = await fs.readdir(raiz, { withFileTypes: true });
    return entradas.filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => e.name);
  }

  const libretaArchivada = (nombre) => fs.stat(path.join(raiz, nombre, ARCHIVADA)).then(() => true, () => false);
  async function libretasArchivadas() {
    const nombres = await libretas();
    const marcas = await Promise.all(nombres.map(libretaArchivada));
    return new Set(nombres.filter((_, i) => marcas[i]));
  }
  // Por qué está en el archivo: 'libreta' si lo está toda su libreta, 'nota' si solo ella, '' si no lo está.
  const motivo = (propia, deLibreta) => (deLibreta ? 'libreta' : propia ? 'nota' : '');

  async function todas() {
    await mezcla;
    const grupos = await Promise.all((await libretas()).map(async (libreta) => {
      const entradas = await fs.readdir(path.join(raiz, libreta), { withFileTypes: true });
      const archivos = entradas.filter((e) => e.isFile() && e.name.endsWith('.md') && !e.name.startsWith('.'));
      return Promise.all(archivos.map((e) => cargar(libreta, e.name)));
    }));
    return grupos.flat();
  }

  async function analisis() {
    // Lo archivado ya está ordenado: no se cuenta ni recibe sugerencias.
    const notas = await todas();
    const archivadas = await libretasArchivadas();
    const activas = notas.filter((n) => !n.archivada && !archivadas.has(n.libreta));
    const nombres = (await libretas()).filter((l) => !archivadas.has(l) && (activas.some((n) => n.libreta === l) || !notas.some((n) => n.libreta === l)));
    const pesos = await Promise.all(nombres.map(async (l) => {
      const archivos = await fs.readdir(path.join(raiz, l, 'adjuntos'), { withFileTypes: true, recursive: true }).catch(() => []);
      return Promise.all(archivos.filter((a) => a.isFile()).map((a) => fs.stat(path.join(a.parentPath ?? a.path, a.name)).then((x) => x.size, () => 0)));
    }));
    const tamanos = pesos.flat();
    return analizar(activas, nombres, { cantidad: tamanos.length, bytes: tamanos.reduce((s, x) => s + x, 0) });
  }

  function extracto(nota, palabra) {
    if (nota.privada) return '';
    const i = palabra ? normalizar(nota.plano).indexOf(palabra) : -1;
    const inicio = Math.max(0, i - 40);
    return (inicio ? '…' : '') + nota.plano.slice(inicio, inicio + 140);
  }

  async function listar({ q = '', libreta = '', etiqueta = '' } = {}) {
    const notas = await todas();
    const archivadas = await libretasArchivadas();
    const archivo = (n) => motivo(n.archivada, archivadas.has(n.libreta));
    const conteo = Object.fromEntries((await libretas()).map((l) => [l, 0]));
    // Una libreta activa cuenta sus notas activas; una archivada, todas.
    for (const n of notas) if (archivo(n) !== 'nota') conteo[n.libreta]++;
    const porEtiqueta = Object.create(null); // sin esto, «constructor» no se cuenta bien
    for (const n of notas) if (!archivo(n)) for (const e of n.etiquetas) porEtiqueta[e] = (porEtiqueta[e] ?? 0) + 1;
    const ordenar = (conteos) => Object.entries(conteos)
      .map(([nombre, cantidad]) => ({ nombre, cantidad }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    const palabras = normalizar(q).split(/\s+/).filter(Boolean);
    return {
      total: notas.length,
      libretas: ordenar(conteo).map((l) => ({ ...l, archivada: archivadas.has(l.nombre) })),
      etiquetas: ordenar(porEtiqueta),
      notas: notas
        .filter((n) => (!libreta || n.libreta === libreta)
          && (!etiqueta || n.etiquetas.includes(etiqueta)) && palabras.every((p) => n.indice.includes(p) || normalizar(n.libreta).includes(p)))
        .sort((a, b) => b.actualizado.localeCompare(a.actualizado))
        .map((n) => ({
          id: n.id, libreta: n.libreta, titulo: n.titulo, creado: n.creado, etiquetas: n.etiquetas,
          archivada: archivo(n), acceso: n.acceso, recordatorio: n.recordatorio, privada: n.privada, imagen: n.privada ? '' : n.imagen, tareas: n.tareas,
          actualizado: n.actualizado, extracto: extracto(n, palabras[0]),
        })),
    };
  }

  async function leer(id) {
    await mezcla;
    const texto = await fs.readFile(await rutaNota(id), 'utf8');
    const { campos, cuerpo } = separar(texto);
    const datos = datosDe(campos);
    return {
      id, cuerpo, version: hash(texto),
      libreta: id.split('/')[0],
      titulo: leerCampo(campos, 'titulo') || id.split('/')[1].slice(0, -3),
      ...datos,
      archivada: motivo(datos.archivada, await libretaArchivada(id.split('/')[0])),
      actualizado: leerFecha(campos, 'actualizado'),
    };
  }

  // Copia una nota a .historial o .papelera antes de cambiarla.
  async function resguardar(ruta, id, destino) {
    const [libreta, archivo] = id.split('/');
    const carpetaDestino = path.join(raiz, destino, libreta);
    await fs.mkdir(carpetaDestino, { recursive: true });
    const copia = path.join(carpetaDestino, `${archivo.slice(0, -3)}.${sello()}-${randomUUID().slice(0, 4)}.md`);
    await fs.copyFile(ruta, copia);
  }

  // El guardado automático escribe seguido: basta una copia cada diez minutos por nota,
  // salvo que otro programa la haya cambiado entre medio.
  const recientes = new Map();
  async function escribir(ruta, id, actual, nuevo) {
    const previa = recientes.get(id);
    const vigente = previa?.hash === hash(actual) && Date.now() - previa.hora < 600_000;
    if (!vigente) await resguardar(ruta, id, '.historial');
    const temporal = `${ruta}.${randomUUID()}.tmp`;
    await fs.writeFile(temporal, nuevo);
    await reemplazar(temporal, ruta);
    cache.delete(id);
    recientes.set(id, { hash: hash(nuevo), hora: vigente ? previa.hora : Date.now() });
  }

  // Escribe sin reemplazar: si el nombre existe, prueba con (2), (3)...
  async function escribirNueva(libreta, base, texto) {
    await fs.mkdir(path.join(raiz, libreta), { recursive: true });
    for (let n = 1; ; n++) {
      const id = `${libreta}/${n === 1 ? base : `${base} (${n})`}.md`;
      try {
        await fs.writeFile(path.join(raiz, id), texto, { flag: 'wx' });
        return id;
      } catch (e) {
        if (e.code !== 'EEXIST') throw e;
      }
    }
  }

  async function rutaLibreta(nombre) {
    if (!(await libretas()).includes(nombre)) throw new ErrorPluma(404, 'Esa libreta no existe');
    return path.join(raiz, nombre);
  }

  // Las escrituras van de a una para que dos guardados no se pisen.
  let cola = Promise.resolve();
  const enFila = (tarea) => {
    const turno = cola.then(tarea);
    cola = turno.catch(() => {});
    return turno;
  };

  // Para mezclar lo del otro equipo: nadie guarda ni lee notas mientras git cambia los archivos.
  let mezcla = null;
  const enExclusiva = (tarea) => enFila(async () => {
    const turno = tarea();
    mezcla = turno.catch(() => {});
    try {
      return await turno;
    } finally {
      mezcla = null;
    }
  });

  const guardar = (id, { titulo, cuerpo, version }) => enFila(async () => {
    if (typeof titulo !== 'string' || !titulo.trim() || typeof cuerpo !== 'string') {
      throw new ErrorPluma(400, 'La nota necesita un título');
    }
    titulo = enUnaLinea(titulo);
    const ruta = await rutaNota(id);
    const actual = await fs.readFile(ruta, 'utf8');
    if (hash(actual) !== version) {
      throw new ErrorPluma(409, 'La nota cambió en el disco desde que la abriste');
    }
    const { campos } = separar(actual);
    // Si el primer encabezado repetía el título anterior, sigue al nuevo.
    const simple = (t) => t.replace(/[\\\s]+/g, '').toLowerCase();
    const anterior = leerCampo(campos, 'titulo');
    const encabezado = /^# (.*)/.exec(cuerpo);
    if (encabezado && anterior && simple(encabezado[1]) === simple(anterior) && titulo !== anterior) {
      cuerpo = `# ${titulo}${cuerpo.slice(encabezado[0].length)}`;
    }
    ponerCampo(campos, 'titulo', JSON.stringify(titulo));
    ponerCampo(campos, 'actualizado', ahora());
    await escribir(ruta, id, actual, unir(campos, cuerpo));
    return leer(id);
  });

  const crear = ({ libreta, titulo, cuerpo = '', etiquetas = [], creado = '' }) => enFila(async () => {
    const carpetaLibreta = nombreSeguro(String(libreta ?? ''));
    const limpio = enUnaLinea(String(titulo ?? ''));
    const base = nombreSeguro(limpio) || (limpio && 'Nota'); // un título como «???» no sirve de nombre de archivo
    if (!carpetaLibreta || !base) throw new ErrorPluma(400, 'Faltan el título o la libreta');
    if (typeof cuerpo !== 'string' || !Array.isArray(etiquetas)) throw new ErrorPluma(400, 'Datos no válidos');
    const fecha = ahora();
    const campos = [
      `titulo: ${JSON.stringify(limpio)}`,
      `libreta: ${JSON.stringify(carpetaLibreta)}`,
      `creado: ${/^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(creado) ? creado : fecha}`, // una nota que se recupera conserva su fecha
      `actualizado: ${fecha}`,
    ];
    if (etiquetas.length) campos.push(`etiquetas: ${JSON.stringify(etiquetas.map(String))}`);
    return leer(await escribirNueva(carpetaLibreta, base, unir(campos, `# ${limpio}\n\n${cuerpo}`)));
  });

  // Cambia etiquetas, acceso directo, archivo, recordatorio o libreta sin tocar la fecha de actualización.
  const cambiar = (id, cambios) => enFila(async () => {
    const ruta = await rutaNota(id);
    const actual = await fs.readFile(ruta, 'utf8');
    if (cambios.version && cambios.version !== hash(actual)) {
      throw new ErrorPluma(409, 'La nota cambió en el disco desde que la abriste');
    }
    let { campos, cuerpo } = separar(actual);
    if (!leerCampo(campos, 'titulo')) ponerCampo(campos, 'titulo', JSON.stringify(id.split('/')[1].slice(0, -3)));
    if ('etiquetas' in cambios) {
      if (!Array.isArray(cambios.etiquetas)) throw new ErrorPluma(400, 'Etiquetas no válidas');
      const lista = [...new Set(cambios.etiquetas.map((e) => String(e).replace(/\s+/g, ' ').trim()).filter(Boolean))];
      ponerCampo(campos, 'etiquetas', lista.length ? JSON.stringify(lista) : null);
    }
    if ('acceso' in cambios) ponerCampo(campos, 'acceso_directo', cambios.acceso ? 'true' : null);
    if ('archivada' in cambios) ponerCampo(campos, 'archivada', cambios.archivada ? 'true' : null);
    if ('recordatorio' in cambios) {
      if (cambios.recordatorio && !/^\d{4}-\d\d-\d\d$/.test(cambios.recordatorio)) throw new ErrorPluma(400, 'Fecha no válida');
      ponerCampo(campos, 'recordatorio', cambios.recordatorio || null);
    }
    const [origen, archivo] = id.split('/');
    if (!('libreta' in cambios) || cambios.libreta === origen) {
      const nuevo = unir(campos, cuerpo);
      if (nuevo !== actual) await escribir(ruta, id, actual, nuevo);
      return leer(id);
    }

    await rutaLibreta(cambios.libreta);
    ponerCampo(campos, 'libreta', JSON.stringify(cambios.libreta));
    // Los adjuntos se copian a una carpeta propia en la libreta nueva; los originales no se borran.
    const base = archivo.slice(0, -3);
    const carpetaNueva = `${base}-${randomUUID().slice(0, 6)}`;
    for (const enlace of adjuntosDe(cuerpo)) {
      try {
        const real = await resolver(`${origen}/${decodeURIComponent(enlace)}`);
        const destino = ['adjuntos', carpetaNueva, ...decodeURIComponent(enlace).split('/').slice(1)];
        const rutaDestino = path.join(raiz, cambios.libreta, ...destino);
        await fs.mkdir(path.dirname(rutaDestino), { recursive: true });
        await fs.copyFile(real, rutaDestino);
        cuerpo = cuerpo.replaceAll(`](${enlace})`, `](${codificar(destino.join('/'))})`);
      } catch (e) {
        if (!(e instanceof ErrorPluma || e instanceof URIError)) throw e; // el adjunto ya faltaba
      }
    }
    // Los enlaces a notas de la libreta anterior ahora salen desde otra carpeta.
    cuerpo = cambiarEnlaces(cuerpo, origen, (nota) => (nota.startsWith(`${origen}/`) ? `../${nota}` : ''));
    const nuevoId = await escribirNueva(cambios.libreta, base, unir(campos, cuerpo));
    await resguardar(ruta, id, '.historial');
    await fs.unlink(ruta);
    cache.delete(id);
    // Y los que apuntaban a esta nota la siguen a su nuevo lugar.
    for (const otra of (await todas()).filter((n) => n.indice.includes('.md)'))) {
      const rutaOtra = path.join(raiz, otra.id);
      const texto = await fs.readFile(rutaOtra, 'utf8');
      const corregido = cambiarEnlaces(texto, otra.libreta, (nota) => (nota === id ? (otra.libreta === cambios.libreta ? nuevoId.split('/')[1] : `../${nuevoId}`) : ''));
      if (corregido !== texto) await escribir(rutaOtra, otra.id, texto, corregido);
    }
    return leer(nuevoId);
  });

  const adjuntar = (id, nombre, contenido) => enFila(async () => {
    await rutaNota(id);
    const [libreta, archivo] = id.split('/');
    // Un nombre largo se recorta antes de la extensión: sin ella el archivo no se podría abrir.
    const fin = /\.[a-z\d]{1,10}$/i.exec(String(nombre))?.[0] ?? '';
    const limpio = (nombreSeguro(String(nombre).slice(0, -fin.length || undefined)).slice(0, 100 - fin.length).toWellFormed().replace(/\uFFFD$/, '') || 'archivo') + fin;
    const { name, ext } = path.parse(limpio);
    const carpetaNota = path.join('adjuntos', archivo.slice(0, -3));
    await fs.mkdir(path.join(raiz, libreta, carpetaNota), { recursive: true });
    for (let n = 1; ; n++) {
      const final = n === 1 ? limpio : `${name} (${n})${ext}`;
      try {
        await fs.writeFile(path.join(raiz, libreta, carpetaNota, final), contenido, { flag: 'wx' });
        return { ruta: ['adjuntos', archivo.slice(0, -3), final].map(encodeURIComponent).join('/'), nombre: final };
      } catch (e) {
        if (e.code !== 'EEXIST') throw e;
      }
    }
  });

  const crearLibreta = (nombre) => enFila(async () => {
    const limpio = nombreSeguro(String(nombre ?? ''));
    if (!limpio) throw new ErrorPluma(400, 'La libreta necesita un nombre');
    try {
      await fs.mkdir(path.join(raiz, limpio));
    } catch (e) {
      throw e.code === 'EEXIST' ? new ErrorPluma(409, 'Ya existe una libreta con ese nombre') : e;
    }
    return { nombre: limpio };
  });

  const renombrarLibreta = (nombre, nuevo) => enFila(async () => {
    const origen = await rutaLibreta(nombre);
    const limpio = nombreSeguro(String(nuevo ?? ''));
    if (!limpio) throw new ErrorPluma(400, 'La libreta necesita un nombre');
    if (limpio === nombre) return { nombre };
    const destino = path.join(raiz, limpio);
    const existe = await fs.stat(destino).then(() => true, () => false);
    if (existe && limpio.toLowerCase() !== nombre.toLowerCase()) {
      throw new ErrorPluma(409, 'Ya existe una libreta con ese nombre');
    }
    await fs.rename(origen, destino);
    cache.clear();
    // Actualiza los enlaces de otras notas que apuntaban a la libreta.
    for (const { id, libreta } of await todas()) {
      const ruta = path.join(raiz, id);
      const texto = await fs.readFile(ruta, 'utf8');
      const { campos, cuerpo } = separar(texto);
      const corregido = cuerpo.replace(/\]\(\.\.\/((?:[^()\s/]|\([^()\s/]*\))+)\//g, (todo, otra) => {
        try {
          return decodeURIComponent(otra) === nombre ? `](../${codificar(limpio)}/` : todo;
        } catch {
          return todo;
        }
      });
      const mudada = libreta === limpio && leerCampo(campos, 'libreta') === nombre;
      if (mudada) ponerCampo(campos, 'libreta', JSON.stringify(limpio));
      if (mudada || corregido !== cuerpo) await escribir(ruta, id, texto, campos.length ? unir(campos, corregido) : corregido);
    }
    return { nombre: limpio };
  });

  const archivarLibreta = (nombre, archivada) => enFila(async () => {
    const marca = path.join(await rutaLibreta(nombre), ARCHIVADA);
    if (archivada) await fs.writeFile(marca, '');
    else await fs.rm(marca, { force: true });
    return { nombre, archivada: Boolean(archivada) };
  });

  const borrarLibreta = (nombre) => enFila(async () => {
    const ruta = await rutaLibreta(nombre);
    const quedan = (await fs.readdir(ruta)).filter((n) => !DEL_SISTEMA.test(n));
    if (quedan.some((n) => n !== 'adjuntos')) {
      const suyas = (await todas()).filter((n) => n.libreta === nombre);
      // Con todas sus notas en el archivo la libreta se ve vacía: se explica por qué no se borra.
      throw new ErrorPluma(409, suyas.length && suyas.every((n) => n.archivada) ? 'La libreta tiene notas en el archivo. Muévelas o bórralas primero' : 'La libreta tiene notas. Muévelas o bórralas primero');
    }
    if (quedan.length) {
      const papelera = path.join(raiz, '.papelera', nombre);
      await fs.mkdir(papelera, { recursive: true });
      await fs.rename(path.join(ruta, 'adjuntos'), path.join(papelera, `adjuntos.${sello()}`)); // la hora dice de qué notas eran
    }
    for (let intento = 1; ; intento++) {
      for (const n of await fs.readdir(ruta)) if (DEL_SISTEMA.test(n)) await fs.rm(path.join(ruta, n), { force: true });
      try {
        return await fs.rmdir(ruta);
      } catch (e) {
        if (e.code !== 'ENOTEMPTY' || intento === 3) throw e; // la sincronización pudo dejar su marca justo ahora
      }
    }
  });

  async function papelera() {
    const base = path.join(raiz, '.papelera');
    const carpetas = await fs.readdir(base, { withFileTypes: true }).catch(() => []);
    const grupos = await Promise.all(carpetas.filter((c) => c.isDirectory()).map(async ({ name: libreta }) => {
      const archivos = (await fs.readdir(path.join(base, libreta))).filter((a) => SELLO.test(a));
      return Promise.all(archivos.map(async (archivo) => {
        const { campos } = separar(await fs.readFile(path.join(base, libreta, archivo), 'utf8'));
        const [, dia, h, m, s, ms] = SELLO.exec(archivo);
        return {
          id: `${libreta}/${archivo}`, libreta, borrada: `${dia}${h}:${m}:${s}.${ms}`,
          titulo: leerCampo(campos, 'titulo') || archivo.replace(SELLO, ''),
        };
      }));
    }));
    return grupos.flat().sort((a, b) => b.borrada.localeCompare(a.borrada));
  }

  // Si la libreta se borró, los adjuntos de sus notas están en la papelera: trae los de la nota que vuelve.
  async function recuperarAdjuntos(id, borrada) {
    const libreta = id.split('/')[0];
    const base = path.join(raiz, '.papelera', libreta);
    const carpetas = (await fs.readdir(base)).filter((n) => /^adjuntos(\.|$)/.test(n)).sort();
    if (!carpetas.length) return;
    // La libreta se pudo borrar varias veces: sus adjuntos se guardaron la primera vez después de borrar la nota.
    const despues = carpetas.filter((c) => c.slice('adjuntos.'.length) >= borrada);
    const antes = carpetas.filter((c) => !despues.includes(c)).reverse();
    const leerDe = async (lista, partes) => {
      for (const c of lista) {
        const datos = await fs.readFile(path.join(base, c, ...partes)).catch(() => null);
        if (datos) return datos;
      }
      return null;
    };
    const original = await fs.readFile(path.join(raiz, id), 'utf8');
    let texto = original;
    for (const enlace of adjuntosDe(original)) {
      let partes = [];
      try {
        partes = decodeURIComponent(enlace).split('/').slice(1);
      } catch { /* no es una ruta válida */ }
      if (!partes.length || partes.some((p) => !p || p.startsWith('.') || /[\\:\u0000]/.test(p))) continue;
      const hay = await fs.readFile(path.join(raiz, libreta, 'adjuntos', ...partes)).catch(() => null);
      const suyo = await leerDe(despues, partes) ?? (hay ? null : await leerDe(antes, partes));
      if (!suyo || hay?.equals(suyo)) continue;
      // Otra nota ya usa ese nombre para un archivo distinto: el de esta va en su propia carpeta.
      const destino = hay ? [`${partes[0]}-${randomUUID().slice(0, 6)}`, ...partes.slice(1)] : partes;
      if (hay && partes.length === 1) destino.push(partes[0]);
      const ruta = path.join(raiz, libreta, 'adjuntos', ...destino);
      await fs.mkdir(path.dirname(ruta), { recursive: true });
      await fs.writeFile(ruta, suyo);
      if (hay) texto = texto.replaceAll(`](${enlace})`, `](${codificar(['adjuntos', ...destino].join('/'))})`);
    }
    if (texto !== original) await fs.writeFile(path.join(raiz, id), texto);
  }

  const restaurar = (id) => enFila(async () => {
    if (!(await papelera()).some((n) => n.id === id)) throw new ErrorPluma(404, 'No está en la papelera');
    const [libreta, archivo] = id.split('/');
    const guardada = path.join(raiz, '.papelera', libreta, archivo);
    const nuevoId = await escribirNueva(libreta, archivo.replace(SELLO, ''), await fs.readFile(guardada, 'utf8'));
    await fs.unlink(guardada);
    await recuperarAdjuntos(nuevoId, /([\dTZ-]+)-[0-9a-f]{4}\.md$/.exec(archivo)[1]);
    return leer(nuevoId);
  });

  const borrar = (id) => enFila(async () => {
    const ruta = await rutaNota(id);
    await resguardar(ruta, id, '.papelera');
    await fs.unlink(ruta);
    cache.delete(id);
  });

  // Las preferencias viven junto a las notas para que viajen con ellas.
  const rutaAjustes = path.join(raiz, '.pluma.json');
  const leerAjustes = () => fs.readFile(rutaAjustes, 'utf8').then(JSON.parse).catch(() => ({}));
  const guardarAjustes = (datos) => enFila(async () => {
    const temporal = `${rutaAjustes}.${randomUUID()}.tmp`;
    await fs.writeFile(temporal, `${JSON.stringify(datos, null, 2)}\n`);
    await reemplazar(temporal, rutaAjustes);
    return datos;
  });

  return {
    leerAjustes, guardarAjustes, raiz, listar, leer, guardar, crear, cambiar, borrar, resolver, adjuntar,
    crearLibreta, renombrarLibreta, archivarLibreta, borrarLibreta, papelera, restaurar, analisis, enExclusiva,
  };
}
