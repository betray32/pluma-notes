// PIN opcional para abrir la app. Se guarda solo una derivación (scrypt) y solo en este equipo.
// Protege la app de quien use el equipo; no cifra los archivos de notas.
import { randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { ErrorPluma, reemplazar } from './almacen.js';

const derivar = promisify(scrypt);
const INTENTOS = 5; // después de estos fallos hay que esperar, y cada nuevo fallo duplica la espera

export function crearPin(ruta) {
  const abiertas = new Set();
  let cola = Promise.resolve();
  // Un intento a la vez: así no se pueden probar muchos en paralelo.
  const enFila = (f) => {
    const r = cola.then(f);
    cola = r.catch(() => {});
    return r;
  };
  const leer = async () => {
    // Si el archivo está dañado la app sigue bloqueada, con las instrucciones para recuperarla a la vista.
    const danado = { danado: true };
    try {
      const d = JSON.parse(await fs.readFile(ruta, 'utf8'));
      return typeof d?.sal === 'string' && typeof d.clave === 'string' ? d : danado;
    } catch (e) {
      return e.code === 'ENOENT' ? null : danado;
    }
  };
  async function escribir(datos) {
    await fs.mkdir(path.dirname(ruta), { recursive: true });
    const temporal = `${ruta}.${randomUUID()}.tmp`;
    await fs.writeFile(temporal, JSON.stringify(datos), { mode: 0o600 });
    await reemplazar(temporal, ruta);
  }
  const espera = (d) => Math.max(0, Math.ceil(((d?.hasta ?? 0) - Date.now()) / 1000));

  async function comprobar(d, pin) {
    if (d.danado) throw new ErrorPluma(500, 'No se pudo leer el archivo del PIN');
    if (espera(d)) throw new ErrorPluma(429, 'Demasiados intentos');
    // El fallo se anota antes de comprobar: cerrar la app a mitad no regala intentos.
    const fallos = (d.fallos ?? 0) + 1;
    const hasta = fallos >= INTENTOS ? Date.now() + Math.min(3600, 30 * 2 ** (fallos - INTENTOS)) * 1000 : 0;
    await escribir({ ...d, fallos, hasta });
    const clave = await derivar(String(pin ?? ''), Buffer.from(d.sal, 'hex'), 32);
    if (!timingSafeEqual(clave, Buffer.from(d.clave, 'hex'))) throw new ErrorPluma(403, 'PIN incorrecto');
    await escribir({ ...d, fallos: 0, hasta: 0 });
  }
  const nuevaSesion = () => {
    const sesion = randomBytes(24).toString('hex');
    abiertas.add(sesion);
    return sesion;
  };

  const abierto = async (sesion) => abiertas.has(sesion) || !(await leer());
  return {
    abierto,
    async ver(sesion) {
      const d = await leer();
      const libre = !d || abiertas.has(sesion);
      return { activo: Boolean(d), abierto: libre, largo: d?.largo ?? 0, espera: espera(d), ...(libre && { archivo: ruta }) };
    },
    abrir: (pin) => enFila(async () => {
      const d = await leer();
      if (d) await comprobar(d, pin);
      return nuevaSesion();
    }),
    // Crea, cambia o quita (pin vacío). Si ya había uno, pide el actual.
    poner: (pin, actual) => enFila(async () => {
      if (typeof pin !== 'string' || !/^(\d{4,8})?$/.test(pin)) throw new ErrorPluma(400, 'El PIN debe tener entre 4 y 8 números');
      const d = await leer();
      if (d) await comprobar(d, actual);
      abiertas.clear();
      if (!pin) {
        await fs.rm(ruta, { force: true });
        return '';
      }
      const sal = randomBytes(16);
      const clave = await derivar(pin, sal, 32);
      await escribir({ sal: sal.toString('hex'), clave: clave.toString('hex'), largo: pin.length, fallos: 0, hasta: 0 });
      return nuevaSesion();
    }),
    cerrar: () => abiertas.clear(),
  };
}
