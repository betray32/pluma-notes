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
  servidor = crearServidor(carpeta, { rutaPin: path.join(carpeta, '.pin.json') });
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

test('con PIN no se entrega nada hasta escribirlo, y varios fallos obligan a esperar', async () => {
  const mandar = (method, datos, cookie = '') => pedir('/api/pin', { method, headers: { 'X-Pluma': '1', cookie }, body: datos && JSON.stringify(datos) });
  const galleta = (r) => r.cabeceras['set-cookie'][0].split(';')[0];
  assert.equal((await mandar('PUT', { pin: '12a4' })).estado, 400);
  const creado = await mandar('PUT', { pin: '2468' });
  assert.equal(creado.estado, 200);
  assert.doesNotMatch(await fs.readFile(path.join(carpeta, '.pin.json'), 'utf8'), /2468/);
  for (const ruta of ['/api/notas', '/api/nota?id=A/uno.md', '/api/papelera', '/archivos/A/uno.md']) assert.equal((await pedir(ruta)).estado, 423, ruta);
  assert.equal((await mandar('PUT', { pin: '' })).estado, 423);
  assert.deepEqual(JSON.parse((await pedir('/api/pin')).texto), { activo: true, abierto: false, largo: 4, espera: 0 });
  assert.equal((await pedir('/api/notas', { headers: { cookie: galleta(creado) } })).estado, 200);

  const abierto = await mandar('POST', { pin: '2468' });
  const cookie = galleta(abierto);
  assert.equal((await mandar('PUT', { pin: '', actual: '0000' }, cookie)).estado, 403);
  await mandar('DELETE', null, cookie);
  assert.equal((await pedir('/api/notas', { headers: { cookie } })).estado, 423);

  // Aunque se manden juntos, solo se prueban los permitidos; después ni el correcto sirve.
  assert.equal((await mandar('POST', { pin: '2468' })).estado, 200);
  const fallos = await Promise.all(Array.from({ length: 8 }, () => mandar('POST', { pin: '1111' })));
  assert.deepEqual(fallos.map((r) => r.estado).sort(), [403, 403, 403, 403, 403, 429, 429, 429]);
  assert.equal((await mandar('POST', { pin: '2468' })).estado, 429);
  await fs.unlink(path.join(carpeta, '.pin.json'));
  assert.equal((await pedir('/api/notas')).estado, 200);
});

/* ---------- Errores de la 1.1.0 ---------- */

async function almacenNuevo(t) {
  const raiz = await fs.mkdtemp(path.join(os.tmpdir(), 'pluma-'));
  t.after(() => fs.rm(raiz, { recursive: true, force: true }));
  return [crearAlmacen(raiz), raiz];
}

test('la papelera ordena por fecha de borrado', async (t) => {
  const [a, raiz] = await almacenNuevo(t);
  const vieja = new Date('2020-01-01');
  for (const cuerpo of ['primera', 'segunda']) {
    const n = await a.crear({ libreta: 'A', titulo: 'T', cuerpo });
    if (cuerpo === 'segunda') await fs.utimes(path.join(raiz, n.id), vieja, vieja);
    await a.borrar(n.id);
    await new Promise((r) => { setTimeout(r, 5); });
  }
  const borradas = await a.papelera();
  assert.ok(borradas.every((n) => Date.now() - new Date(n.borrada) < 60_000));
  assert.match((await a.restaurar(borradas[0].id)).cuerpo, /segunda/);
});

test('nombres con paréntesis: miniatura, mover notas y renombrar libretas', async (t) => {
  const [a, raiz] = await almacenNuevo(t);
  await a.crearLibreta('B (x)');
  await a.crear({ libreta: 'A', titulo: 'Y' });
  const y = await a.crear({ libreta: 'A', titulo: 'Y' });
  await a.crear({ libreta: 'A', titulo: 'Z', cuerpo: '[Y](Y%20(2).md) ![x](adjuntos/Z/foto%20(2).png)' });
  assert.equal((await a.listar({ q: 'foto' })).notas[0].imagen, 'adjuntos/Z/foto%20(2).png');
  const movida = await a.cambiar(y.id, { libreta: 'B (x)' });
  await a.renombrarLibreta('B (x)', 'C');
  const archivo = movida.id.split('/')[1];
  const enlace = /\]\((\.\.\/C\/[^ ]+\.md)\)/.exec((await a.leer('A/Z.md')).cuerpo)[1];
  assert.equal(decodeURIComponent(enlace), `../C/${archivo}`);
  assert.match(await fs.readFile(path.join(raiz, 'C', archivo), 'utf8'), /^libreta: "C"$/m);
});

test('los títulos quedan en una línea y siempre dan un nombre de archivo', async (t) => {
  const [a] = await almacenNuevo(t);
  assert.equal((await a.crear({ libreta: 'A', titulo: 'uno\ndos', cuerpo: 'z' })).cuerpo, '# uno dos\n\nz');
  assert.equal((await a.crear({ libreta: 'A', titulo: '???' })).id, 'A/Nota.md');
});

/* ---------- Analizador ---------- */

test('el analizador cuenta, compara y sugiere sin mostrar contenido', async (t) => {
  const [a, raiz] = await almacenNuevo(t);
  const java = (n) => `spring servidor clase metodo compilar maven dependencia interfaz paquete hilo ${n}`;
  const cocina = (n) => `harina horno levadura masa azucar mantequilla receta batir hornear molde ${n}`;
  for (let i = 0; i < 4; i++) await a.crear({ libreta: 'Java', titulo: `J${i}`, cuerpo: java(`uno${i} dos${i}`), etiquetas: ['código'] });
  for (let i = 0; i < 4; i++) await a.crear({ libreta: 'Cocina', titulo: `C${i}`, cuerpo: cocina(`uno${i} dos${i}`), etiquetas: ['receta'] });
  await a.crear({ libreta: 'Java', titulo: 'Pan', cuerpo: cocina('perdida'), etiquetas: ['recetas'] });
  await a.crear({ libreta: 'Tortas', titulo: 'Torta', cuerpo: cocina('torta') });
  for (const l of ['Java', 'Varias']) await a.crear({ libreta: l, titulo: 'Igual', cuerpo: 'Este texto está repetido en dos libretas distintas' });
  await a.crear({ libreta: 'Varias', titulo: 'Nada' });
  await a.crear({ libreta: 'Varias', titulo: 'Solo enlace', cuerpo: '<https://ejemplo.test/ruta>' });
  await a.crear({ libreta: 'Varias', titulo: 'Banco', cuerpo: '**Clave:** secreto-9876' });
  await a.crearLibreta('Sin notas');
  await a.adjuntar('Java/J0.md', 'x.txt', '12345');
  const r = await a.analisis();
  const de = (tipo) => r.sugerencias.filter((s) => s.tipo === tipo);
  assert.deepEqual([r.totales.notas, r.totales.libretas, r.totales.adjuntos, r.totales.bytes], [15, 5, 1, 5]);
  assert.equal(r.libretas.reduce((s, l) => s + l.notas, 0), 15);
  assert.equal(r.destacados.mayor.nombre, 'Java');
  assert.deepEqual([r.destacados.menor.nombre, r.destacados.menor.iguales], ['Tortas', 1]);
  assert.deepEqual(de('mover').map((s) => [s.notas[0].id, s.a]), [['Java/Pan.md', 'Cocina']]);
  assert.deepEqual(de('unir').map((s) => [s.de, s.a]), [['Tortas', 'Cocina']]);
  assert.deepEqual(de('repetida').map((s) => s.notas.length), [2]);
  assert.deepEqual(de('vacia').map((s) => s.notas[0].titulo), ['Nada']);
  assert.deepEqual(de('privada').map((s) => s.notas[0].titulo), ['Banco']);
  assert.deepEqual(de('etiquetas').map((s) => [s.a, s.otras]), [['receta', ['recetas']]]);
  assert.deepEqual(de('libretaVacia').map((s) => s.de), ['Sin notas']);
  assert.doesNotMatch(JSON.stringify(r), /secreto-9876|levadura/);
  assert.equal((await a.listar({ q: 'enlace' })).notas[0].extracto, 'https://ejemplo.test/ruta');

  const vacio = crearAlmacen(await fs.mkdtemp(path.join(raiz, '.vacio-')));
  const nada = await vacio.analisis();
  assert.deepEqual([nada.totales.notas, nada.sugerencias.length, nada.destacados.mayor, nada.tendencia.tramos.length], [0, 0, null, 0]);
});

/* ---------- Errores de la 1.2.0 ---------- */

test('lee notas escritas con otros programas', async (t) => {
  const [a, raiz] = await almacenNuevo(t);
  await fs.mkdir(path.join(raiz, 'A'));
  await fs.writeFile(path.join(raiz, 'A', 'bom.md'), '\uFEFF---\ntitulo: "Hola"\n---\n\ncuerpo\n');
  const bom = await a.leer('A/bom.md');
  assert.deepEqual([bom.titulo, bom.cuerpo], ['Hola', 'cuerpo\n']);
  const ruta = path.join(raiz, 'A', 'yaml.md');
  await fs.writeFile(ruta, '---\ntitulo: X\netiquetas:\n  - uno\n  - "dos"\ncreado: 2020-01-01\n---\n\nz\n');
  assert.deepEqual((await a.leer('A/yaml.md')).etiquetas, ['uno', 'dos']);
  await a.cambiar('A/yaml.md', { etiquetas: ['uno', 'tres'] });
  assert.equal(await fs.readFile(ruta, 'utf8'), '---\ntitulo: X\netiquetas: ["uno","tres"]\ncreado: 2020-01-01\n---\n\nz\n');
});

test('un título largo no parte un emoji', async (t) => {
  const [a] = await almacenNuevo(t);
  const n = await a.crear({ libreta: 'A', titulo: `${'x'.repeat(99)}😀 fin` });
  assert.equal((await a.listar()).notas[0].id, n.id);
  assert.equal(n.id, `A/${'x'.repeat(99)}.md`);
});

test('un archivo de PIN dañado deja la app bloqueada, no abierta', async (t) => {
  const { crearPin } = await import('../src/pin.js');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pluma-pin-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const ruta = path.join(dir, 'pin.json');
  for (const malo of ['{"pin":', 'null', '{}', '[]']) {
    await fs.writeFile(ruta, malo);
    const pin = crearPin(ruta);
    const v = await pin.ver('');
    assert.deepEqual([v.activo, v.abierto, await pin.abierto('')], [true, false, false]);
    await assert.rejects(pin.abrir('1234'), /archivo del PIN/);
    await assert.rejects(pin.poner('', '1234'), /archivo del PIN/);
  }
});

test('busca también por el nombre de la libreta', async (t) => {
  const [a] = await almacenNuevo(t);
  const una = await a.crear({ libreta: 'Música y Arte', titulo: 'Piano', cuerpo: 'escalas' });
  await a.crear({ libreta: 'Cocina', titulo: 'Pan', cuerpo: 'harina' });
  for (const q of ['musica', 'ARTE', 'musica escalas', 'piano arte']) {
    assert.deepEqual((await a.listar({ q })).notas.map((n) => n.id), [una.id], q);
  }
  assert.equal((await a.listar({ q: 'musica harina' })).notas.length, 0);
});

test('un adjunto de nombre largo conserva su extensión', async (t) => {
  const [a] = await almacenNuevo(t);
  const { id } = await a.crear({ libreta: 'A', titulo: 'x' });
  const { nombre } = await a.adjuntar(id, `${'f'.repeat(120)}.png`, Buffer.from('1'));
  assert.equal(nombre, `${'f'.repeat(96)}.png`);
  assert.equal((await a.adjuntar(id, 'a: b.tar.gz', Buffer.from('1'))).nombre, 'a b.tar.gz');
  assert.equal((await a.adjuntar(id, 'LICENSE', Buffer.from('1'))).nombre, 'LICENSE');
  assert.equal((await a.adjuntar(id, '.png', Buffer.from('1'))).nombre, 'archivo.png');
});

test('una libreta que solo tiene archivos del sistema se puede borrar', async (t) => {
  const [a, raiz] = await almacenNuevo(t);
  await a.crearLibreta('V');
  await fs.writeFile(path.join(raiz, 'V', '.DS_Store'), 'x');
  await a.borrarLibreta('V');
  await assert.rejects(fs.stat(path.join(raiz, 'V')));
  await a.crear({ libreta: 'B', titulo: 'x' });
  await assert.rejects(a.borrarLibreta('B'), /tiene notas/);
});

test('archivar una nota la saca de las cuentas sin cambiar su fecha ni su lugar', async (t) => {
  const [a, raiz] = await almacenNuevo(t);
  const uno = await a.crear({ libreta: 'A', titulo: 'Uno', cuerpo: 'perro', etiquetas: ['x'] });
  await a.crear({ libreta: 'A', titulo: 'Dos', cuerpo: 'perro' });
  const ver = async (q) => (await a.listar({ q })).notas.find((n) => n.id === uno.id);
  assert.equal((await ver()).archivada, '');
  const archivada = await a.cambiar(uno.id, { archivada: true });
  assert.equal(archivada.archivada, 'nota');
  assert.equal(archivada.actualizado, uno.actualizado);
  assert.equal(archivada.id, uno.id);
  const lista = await a.listar();
  assert.deepEqual(lista.libretas, [{ nombre: 'A', cantidad: 1, archivada: false }]);
  assert.deepEqual(lista.etiquetas, []);
  assert.equal((await ver('perro')).archivada, 'nota'); // se sigue encontrando
  assert.equal((await a.analisis()).totales.notas, 1);
  // Editarla no la saca del archivo.
  assert.equal((await a.guardar(uno.id, { titulo: 'Uno', cuerpo: 'gato', version: archivada.version })).archivada, 'nota');
  assert.equal((await a.cambiar(uno.id, { archivada: false })).archivada, '');
  assert.doesNotMatch(await fs.readFile(path.join(raiz, uno.id), 'utf8'), /archivada/);
});

test('archivar una libreta archiva sus notas, sigue a sus cambios de nombre y se puede deshacer', async (t) => {
  const [a] = await almacenNuevo(t);
  const { id } = await a.crear({ libreta: 'A', titulo: 'Uno' });
  const sola = await a.crear({ libreta: 'A', titulo: 'Dos' });
  await a.cambiar(sola.id, { archivada: true });
  await assert.rejects(a.archivarLibreta('No existe', true), /no existe/);
  await a.archivarLibreta('A', true);
  assert.equal((await a.leer(id)).archivada, 'libreta');
  await a.renombrarLibreta('A', 'B');
  const lista = await a.listar();
  assert.deepEqual(lista.libretas, [{ nombre: 'B', cantidad: 2, archivada: true }]);
  assert.ok(lista.notas.every((n) => n.archivada === 'libreta'));
  assert.deepEqual([(await a.analisis()).totales.notas, (await a.analisis()).totales.libretas], [0, 0]);
  await a.archivarLibreta('B', false);
  assert.equal((await a.leer('B/Uno.md')).archivada, '');
  assert.equal((await a.leer('B/Dos.md')).archivada, 'nota'); // la que se archivó sola sigue archivada
  // Con todo en el archivo no se sugiere borrarla, y borrarla explica por qué no se puede.
  await a.cambiar('B/Uno.md', { archivada: true });
  assert.deepEqual((await a.analisis()).sugerencias, []);
  await assert.rejects(a.borrarLibreta('B'), /en el archivo/);
  await a.crearLibreta('Vacía');
  await a.archivarLibreta('Vacía', true);
  await a.borrarLibreta('Vacía');
  assert.equal((await a.listar()).libretas.length, 1);
});

test('una nota que se recupera conserva su fecha de creación', async (t) => {
  const [a] = await almacenNuevo(t);
  assert.equal((await a.crear({ libreta: 'A', titulo: 'x', creado: '2019-03-04T05:06:07Z' })).creado, '2019-03-04T05:06:07Z');
  assert.notEqual((await a.crear({ libreta: 'A', titulo: 'y', creado: 'ayer\nacceso_directo: true' })).creado, '');
  assert.equal((await a.listar()).notas.filter((n) => n.acceso).length, 0);
});

test('una nota restaurada vuelve con sus propias imágenes', async (t) => {
  const [a, raiz] = await almacenNuevo(t);
  const crear = async (titulo, contenido) => {
    const n = await a.crear({ libreta: 'A', titulo });
    const { ruta } = await a.adjuntar(n.id, 'imagen.png', Buffer.from(contenido));
    return a.guardar(n.id, { titulo, cuerpo: `![](${ruta})`, version: n.version });
  };
  const imagen = (n) => fs.readFile(path.join(raiz, 'A', decodeURIComponent(/\]\((\S+)\)/.exec(n.cuerpo)[1])), 'utf8');
  const restaurar = async (titulo) => a.restaurar((await a.papelera()).findLast((n) => n.titulo === titulo).id);
  for (const [titulo, contenido] of [['Uno', 'primera'], ['Dos', 'segunda']]) {
    await a.borrar((await crear(titulo, contenido)).id);
    await a.borrarLibreta('A');
  }
  assert.equal(await imagen(await restaurar('Dos')), 'segunda');
  // La libreta ya existe, con otra «Uno» que usa el mismo nombre de archivo.
  const nueva = await crear('Uno', 'tercera');
  const vuelta = await restaurar('Uno');
  assert.equal(await imagen(vuelta), 'primera');
  assert.equal(await imagen(nueva), 'tercera');
  // Si la libreta no se borró, la imagen nunca se movió.
  await a.borrar(nueva.id);
  assert.equal(await imagen(await restaurar('Uno')), 'tercera');
});

test('una nota con fechas ilegibles no rompe la lista ni pierde lo escrito', async (t) => {
  const [a, raiz] = await almacenNuevo(t);
  await fs.mkdir(path.join(raiz, 'A'));
  const ruta = path.join(raiz, 'A', 'x.md');
  await fs.writeFile(ruta, '---\ntitulo: X\ncreado: pronto\nactualizado: ayer\nrecordatorio: 2026-99-99\n---\n\nz\n');
  const { notas: [n] } = await a.listar();
  assert.deepEqual([n.creado, n.recordatorio, Number.isNaN(Date.parse(n.actualizado))], ['', '', false]);
  const leida = await a.leer('A/x.md');
  assert.deepEqual([leida.creado, leida.actualizado], ['', '']);
  await a.cambiar('A/x.md', { acceso: true });
  assert.match(await fs.readFile(ruta, 'utf8'), /creado: pronto/);
});
