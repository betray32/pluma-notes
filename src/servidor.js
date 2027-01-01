import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { crearAlmacen, ErrorPluma } from './almacen.js';
import { crearPin } from './pin.js';

const base = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const ESTATICOS = {
  '/': 'public/index.html',
  '/tema.js': 'public/tema.js',
  '/estilo.css': 'public/estilo.css',
  '/buho.webp': 'public/buho.webp',
  '/icono.png': 'public/icono.png',
};

const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.woff2': 'font/woff2', '.css': 'text/css; charset=utf-8',
  '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.pdf': 'application/pdf',
};
// Los demás adjuntos se descargan: nunca se ejecutan dentro de la app.
const ADJUNTOS_VISIBLES = new Set(['.webp', '.png', '.jpg', '.jpeg', '.gif', '.pdf']);

const CSP = "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

async function leerCuerpo(req, limite) {
  const partes = [];
  let largo = 0;
  for await (const parte of req) {
    largo += parte.length;
    if (largo > limite) throw new ErrorPluma(413, `El archivo supera los ${limite / 1_000_000} MB`);
    partes.push(parte);
  }
  return Buffer.concat(partes);
}

async function leerJson(req) {
  const cuerpo = await leerCuerpo(req, 10_000_000);
  try {
    const datos = JSON.parse(cuerpo.toString('utf8'));
    if (datos && typeof datos === 'object') return datos;
  } catch { /* cae al error de abajo */ }
  throw new ErrorPluma(400, 'Datos no válidos');
}

export function crearServidor(carpeta, { sincronizador = null, rutaPin = path.join(os.homedir(), '.pluma', 'pin.json') } = {}) {
  const almacen = crearAlmacen(carpeta);
  sincronizador?.usarTurno(almacen.enExclusiva);
  const pin = crearPin(rutaPin);

  async function atender(req, res) {
    // Solo se acepta este equipo, y las escrituras deben venir de la propia app.
    const anfitrion = (req.headers.host ?? '').replace(/:\d+$/, '');
    if (!['localhost', '127.0.0.1'].includes(anfitrion)) throw new ErrorPluma(403, 'Acceso no permitido');
    if (req.method !== 'GET' && req.headers['x-pluma'] !== '1') throw new ErrorPluma(403, 'Acceso no permitido');

    const url = new URL(req.url, 'http://localhost');
    const json = (datos, estado = 200) => {
      res.writeHead(estado, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(datos));
    };
    const id = url.searchParams.get('id') ?? '';
    const operacion = `${req.method} ${url.pathname}`;

    const sesion = /(?:^|;\s*)pluma=([0-9a-f]+)/.exec(req.headers.cookie ?? '')?.[1];
    const conSesion = (nueva) => {
      res.setHeader('Set-Cookie', `pluma=${nueva}; HttpOnly; SameSite=Strict; Path=/`);
      return json({ ok: true });
    };
    if (operacion === 'GET /api/pin') return json(await pin.ver(sesion));
    if (operacion === 'POST /api/pin') return conSesion(await pin.abrir((await leerJson(req)).pin));
    // Con el PIN puesto y sin desbloquear solo se entregan los archivos de la app y las preferencias (tema e idioma).
    if (/^\/(api|archivos)\//.test(url.pathname) && operacion !== 'GET /api/ajustes' && !(await pin.abierto(sesion))) {
      throw new ErrorPluma(423, 'Pluma está bloqueada');
    }
    if (operacion === 'PUT /api/pin') {
      const { pin: nuevo, actual } = await leerJson(req);
      return conSesion(await pin.poner(nuevo, actual));
    }
    if (operacion === 'DELETE /api/pin') {
      pin.cerrar();
      return json({ ok: true });
    }

    if (sincronizador && req.method !== 'GET' && /^\/api\/(nota|notas|adjuntos|libretas|papelera)$/.test(url.pathname)) {
      res.on('finish', () => { if (res.statusCode < 400) sincronizador.avisarCambio(); });
    }
    if (operacion === 'GET /api/sincronizar') return json(sincronizador?.ver() ?? { disponible: false });
    if (operacion === 'POST /api/sincronizar') {
      if (url.searchParams.has('mirar')) sincronizador?.mirar();
      else sincronizador?.ahora();
      return json(sincronizador?.ver() ?? { disponible: false });
    }

    if (operacion === 'GET /api/notas') {
      return json(await almacen.listar({
        q: url.searchParams.get('q') ?? '', libreta: url.searchParams.get('libreta') ?? '',
        etiqueta: url.searchParams.get('etiqueta') ?? '',
      }));
    }
    if (operacion === 'GET /api/analisis') return json(await almacen.analisis());
    if (operacion === 'POST /api/notas') return json(await almacen.crear(await leerJson(req)), 201);
    if (operacion === 'GET /api/nota') return json(await almacen.leer(id));
    if (operacion === 'PUT /api/nota') return json(await almacen.guardar(id, await leerJson(req)));
    if (operacion === 'PATCH /api/nota') return json(await almacen.cambiar(id, await leerJson(req)));
    if (operacion === 'POST /api/adjuntos') {
      return json(await almacen.adjuntar(id, url.searchParams.get('nombre') ?? '', await leerCuerpo(req, 50_000_000)), 201);
    }
    if (operacion === 'POST /api/libretas') return json(await almacen.crearLibreta((await leerJson(req)).nombre), 201);
    if (operacion === 'PATCH /api/libretas') {
      const { nombre, nuevo, archivada } = await leerJson(req);
      return json(await (archivada === undefined ? almacen.renombrarLibreta(nombre, nuevo) : almacen.archivarLibreta(nombre, archivada)));
    }
    if (operacion === 'DELETE /api/libretas') {
      await almacen.borrarLibreta(url.searchParams.get('nombre') ?? '');
      return json({ ok: true });
    }
    if (operacion === 'GET /api/ajustes') return json(await almacen.leerAjustes());
    if (operacion === 'PUT /api/ajustes') return json(await almacen.guardarAjustes(await leerJson(req)));
    if (operacion === 'GET /api/papelera') return json(await almacen.papelera());
    if (operacion === 'POST /api/papelera') return json(await almacen.restaurar(id));
    if (operacion === 'DELETE /api/nota') {
      await almacen.borrar(id);
      return json({ ok: true });
    }

    if (req.method === 'GET' && url.pathname.startsWith('/archivos/')) {
      let relativa;
      try {
        relativa = decodeURIComponent(url.pathname.slice('/archivos/'.length));
      } catch {
        throw new ErrorPluma(400, 'Ruta no válida');
      }
      const ruta = await almacen.resolver(relativa);
      if (!(await fs.stat(ruta)).isFile()) throw new ErrorPluma(404, 'No encontrado');
      const extension = path.extname(ruta).toLowerCase();
      const visible = ADJUNTOS_VISIBLES.has(extension);
      res.writeHead(200, {
        'Content-Type': visible ? TIPOS[extension] : 'application/octet-stream',
        'Content-Disposition': `${visible ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(path.basename(ruta)).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`,
      });
      return res.end(await fs.readFile(ruta));
    }

    const compilado = /^\/dist\/[\w-]+\.(js|woff2)$/.test(url.pathname) && `public${url.pathname}`;
    const estatico = req.method === 'GET'
      && (compilado || (Object.hasOwn(ESTATICOS, url.pathname) && ESTATICOS[url.pathname]));
    if (!estatico) throw new ErrorPluma(404, 'No encontrado');
    const contenido = await fs.readFile(path.join(base, estatico)).catch(() => {
      throw new ErrorPluma(404, 'No encontrado');
    });
    res.writeHead(200, { 'Content-Type': TIPOS[path.extname(estatico)], 'Cache-Control': 'no-cache' });
    res.end(contenido);
  }

  return http.createServer((req, res) => {
    res.setHeader('Content-Security-Policy', CSP);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    atender(req, res).catch((e) => {
      if (!(e instanceof ErrorPluma)) console.error(e);
      if (res.headersSent) return res.destroy();
      res.writeHead(e.estado ?? 500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: e instanceof ErrorPluma ? e.message : 'Error interno' }));
    });
  });
}

// El módulo de sincronización no viene en la versión pública.
export async function prepararSincronizador(carpeta) {
  const modulo = path.join(base, 'src', 'sincronizar.js');
  if (!existsSync(modulo)) return null;
  const { crearSincronizador } = await import(pathToFileURL(modulo).href);
  const s = crearSincronizador(carpeta);
  if (!(await s.disponible())) return null;
  s.ahora();
  return s;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await (await import('./construir.js')).construir();
  const propias = path.join(base, 'notas');
  const carpeta = process.env.PLUMA_NOTAS || (existsSync(propias) ? propias : path.join(base, 'ejemplos', /^es/i.test(Intl.DateTimeFormat().resolvedOptions().locale) ? 'es' : 'en'));
  const puerto = Number(process.env.PORT) || 4321;
  const sincronizador = process.env.PLUMA_SIN_SUBIR ? null : await prepararSincronizador(carpeta);
  crearServidor(carpeta, { sincronizador }).listen(puerto, '127.0.0.1', () => {
    console.log(`Pluma Notes: http://localhost:${puerto}\nNotas: ${carpeta}`);
  });
}
