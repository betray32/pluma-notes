import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { crearAlmacen, nombreSeguro } from '../src/almacen.js';
import { crearServidor } from '../src/servidor.js';

let carpeta, almacen, servidor, puerto;
const NOTA = '---\ntitulo: "Canción"\nlibreta: "A"\nautor: "Ana"\nactualizado: 2020-01-01T00:00:00Z\n---\n\n# Canción\n\nUn café cargado\n';

before(async () => {
  carpeta = await fs.mkdtemp(path.join(os.tmpdir(), 'pluma-'));
  await fs.mkdir(path.join(carpeta, 'A', 'adjuntos'), { recursive: true });
  await fs.writeFile(path.join(carpeta, 'A', 'uno.md'), NOTA);
  await fs.writeFile(path.join(carpeta, 'A', 'adjuntos', 'x.svg'), '<svg/>');
  await fs.writeFile(path.join(carpeta, 'INDICE.md'), '# fuera');
  almacen = crearAlmacen(carpeta);
  servidor = crearServidor(carpeta);
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  puerto = servidor.address().port;
});
after(async () => {
  servidor.close();
  await fs.rm(carpeta, { recursive: true, force: true });
});

function pedir(ruta, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolver, fallar) => {
    const r = http.request({ host: '127.0.0.1', port: puerto, path: ruta, method, headers, agent: false }, (res) => {
      let texto = '';
      res.on('data', (d) => { texto += d; });
      res.on('end', () => resolver({ estado: res.statusCode, cabeceras: res.headers, texto }));
    });
    r.on('error', fallar);
    r.end(body);
  });
}

test('busca sin distinguir tildes y omite archivos sueltos', async () => {
  const r = await almacen.listar({ q: 'cancion CAFE' });
  assert.equal(r.total, 1);
  assert.equal(r.notas[0].id, 'A/uno.md');
  assert.equal((await almacen.listar({ q: 'nada' })).notas.length, 0);
});

test('guardar conserva los demás campos, deja copia y actualiza el encabezado', async () => {
  const n = await almacen.leer('A/uno.md');
  await almacen.guardar(n.id, { titulo: 'Tema: "nuevo"', cuerpo: n.cuerpo, version: n.version });
  const texto = await fs.readFile(path.join(carpeta, 'A', 'uno.md'), 'utf8');
  assert.match(texto, /autor: "Ana"/);
  assert.match(texto, /# Tema: "nuevo"\n\nUn café cargado\n$/);
  assert.equal((await almacen.leer(n.id)).titulo, 'Tema: "nuevo"');
  const [copia] = await fs.readdir(path.join(carpeta, '.historial', 'A'));
  assert.equal(await fs.readFile(path.join(carpeta, '.historial', 'A', copia), 'utf8'), NOTA);
});

test('no pisa una nota que cambió en el disco', async () => {
  const n = await almacen.leer('A/uno.md');
  const datos = { titulo: 'X', cuerpo: 'x', version: n.version };
  const r = await Promise.allSettled([almacen.guardar(n.id, datos), almacen.guardar(n.id, datos)]);
  assert.deepEqual(r.map((x) => x.status), ['fulfilled', 'rejected']);
  assert.equal(r[1].reason.estado, 409);
});

test('crear no reemplaza notas con el mismo nombre; borrar las manda a la papelera', async () => {
  const a = await almacen.crear({ libreta: 'B', titulo: 'Hola?' });
  const b = await almacen.crear({ libreta: 'B', titulo: 'Hola?' });
  assert.equal(a.id, 'B/Hola.md');
  assert.equal(b.id, 'B/Hola (2).md');
  await almacen.borrar(a.id);
  await assert.rejects(almacen.leer(a.id), { estado: 404 });
  assert.equal((await fs.readdir(path.join(carpeta, '.papelera', 'B'))).length, 1);
});

test('limpia nombres que Windows no acepta', () => {
  assert.equal(nombreSeguro('../../a:b'), 'a b');
  assert.equal(nombreSeguro('CON'), '_CON');
  assert.equal(nombreSeguro('...'), '');
});

test('rechaza rutas fuera de la carpeta de notas', async () => {
  for (const id of ['../x.md', 'A/../../x.md', 'A\\..\\x.md', '.historial/A.md', 'C:/x.md', 'A/adjuntos/x.md']) {
    await assert.rejects(almacen.leer(id), { estado: 400 }, id);
  }
  assert.equal((await pedir('/archivos/A%2F..%2F..%2Fx')).estado, 400);
});

test('solo atiende a este equipo y a la propia app', async () => {
  assert.equal((await pedir('/api/notas')).estado, 200);
  assert.equal((await pedir('/api/notas', { headers: { Host: 'ajeno.example' } })).estado, 403);
  assert.equal((await pedir('/api/notas', { method: 'POST', body: '{}' })).estado, 403);
  assert.equal((await pedir('/api/notas', { method: 'POST', body: 'x', headers: { 'X-Pluma': '1' } })).estado, 400);
});

test('descarga los adjuntos que podrían ejecutar código', async () => {
  const r = await pedir('/archivos/A/adjuntos/x.svg');
  assert.equal(r.cabeceras['content-type'], 'application/octet-stream');
  assert.match(r.cabeceras['content-disposition'], /^attachment/);
});

test('etiquetas, acceso y recordatorio no cambian la fecha de edición', async () => {
  const n = await almacen.crear({ libreta: 'C', titulo: 'Datos' });
  const r = await almacen.cambiar(n.id, { etiquetas: ['uno', ' uno ', 'dos'], acceso: true, recordatorio: '2027-01-02', version: n.version });
  assert.deepEqual([r.etiquetas, r.acceso, r.recordatorio, r.actualizado], [['uno', 'dos'], true, '2027-01-02', n.actualizado]);
  assert.equal((await almacen.listar({ etiqueta: 'dos' })).notas.length, 1);
  const s = await almacen.cambiar(n.id, { etiquetas: [], acceso: false, recordatorio: '' });
  assert.deepEqual([s.etiquetas, s.acceso, s.recordatorio], [[], false, '']);
  await assert.rejects(almacen.cambiar(n.id, { acceso: true, version: 'vieja' }), { estado: 409 });
});

test('mover una nota lleva sus adjuntos y la papelera la devuelve', async () => {
  const n = await almacen.crear({ libreta: 'D', titulo: 'Con foto' });
  await almacen.crearLibreta('E');
  const { ruta } = await almacen.adjuntar(n.id, 'mi foto (1).png', Buffer.from('png'));
  const g = await almacen.guardar(n.id, { titulo: n.titulo, cuerpo: `![x](${ruta})\n`, version: n.version });
  const m = await almacen.cambiar(g.id, { libreta: 'E' });
  assert.equal(m.id, 'E/Con foto.md');
  const enlace = /\((.*)\)$/m.exec(m.cuerpo)[1];
  assert.equal(await fs.readFile(await almacen.resolver(`E/${decodeURIComponent(enlace)}`), 'utf8'), 'png');
  await assert.rejects(almacen.borrarLibreta('E'), { estado: 409 });
  await almacen.borrar(m.id);
  await almacen.borrarLibreta('E');
  const [borrada] = (await almacen.papelera()).filter((x) => x.libreta === 'E');
  const v = await almacen.restaurar(borrada.id);
  assert.equal(await fs.readFile(await almacen.resolver(`E/${decodeURIComponent(enlace)}`), 'utf8'), 'png');
  assert.equal(v.cuerpo, m.cuerpo);
});

test('cambiar el nombre de una libreta corrige los enlaces', async () => {
  await almacen.crear({ libreta: 'Mi libreta', titulo: 'Destino' });
  const n = await almacen.crear({ libreta: 'F', titulo: 'Enlaza', cuerpo: '[ver](../Mi%20libreta/Destino.md)' });
  await almacen.renombrarLibreta('Mi libreta', 'Otra');
  assert.match((await almacen.leer(n.id)).cuerpo, /\.\.\/Otra\/Destino\.md/);
  await assert.rejects(almacen.renombrarLibreta('Otra', 'F'), { estado: 409 });
});

test('mover una nota conserva los enlaces que salen de ella y los que llegan', async () => {
  const carpeta = await fs.mkdtemp(path.join(os.tmpdir(), 'pluma-'));
  try {
    const a = crearAlmacen(carpeta);
    await a.crearLibreta('Otra parte');
    const x = await a.crear({ libreta: 'A', titulo: 'X', cuerpo: '[Y](Y.md) [yo](X.md) [web](https://x.cl/a.md)' });
    await a.crear({ libreta: 'A', titulo: 'Y', cuerpo: 'dato_con_guion [X](X.md)' });
    const m = await a.cambiar(x.id, { libreta: 'Otra parte' });
    assert.equal(m.cuerpo, '# X\n\n[Y](../A/Y.md) [yo](X.md) [web](https://x.cl/a.md)');
    assert.match((await a.leer('A/Y.md')).cuerpo, /\[X\]\(\.\.\/Otra%20parte\/X\.md\)/);
    assert.match((await a.listar({ libreta: 'A' })).notas.find((n) => n.titulo === 'Y').extracto, /dato_con_guion/);
  } finally {
    await fs.rm(carpeta, { recursive: true, force: true });
  }
});

test('una nota con credenciales no muestra su contenido en la lista', async () => {
  const carpeta = await fs.mkdtemp(path.join(os.tmpdir(), 'pluma-'));
  try {
    const a = crearAlmacen(carpeta);
    await a.crear({ libreta: 'A', titulo: 'Wifi', cuerpo: 'secreto', etiquetas: ['credenciales'] });
    const { notas: [n] } = await a.listar({ q: 'secreto' });
    assert.deepEqual([n.privada, n.extracto], [true, '']);
  } finally {
    await fs.rm(carpeta, { recursive: true, force: true });
  }
});
