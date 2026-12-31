// Analiza las notas: totales, reparto por libreta y sugerencias de orden.
// Todo ocurre en este equipo y el resultado solo lleva títulos y números, nunca el contenido.

const VACIAS = new Set(`a al algo ante antes aqui asi aun cada como con contra cual cuando de del desde donde dos el ella ellos en entre era eres es esa ese eso esta estan este esto estos
 fue ha hace hacer hacia han hasta hay la las le les lo los luego mas me mi mis mismo muy nada ni no nos nosotros o otra otro para pero por porque pues que quien se sea ser si sin sobre solo son
 su sus tal tambien tan te tiene tienen todo todos tu tus un una uno unos usar va vamos ver y ya yo about after all also an and any are as at be been but by can do does for from get had has have
 he her here his how if in into is it its just like may more my new not now of on one only or our out over she so some than that the their them then there these they this to up us use was we were
 what when where which who will with you your http https www com html`.split(/\s+/));

const CLAVE = /\b(contrasenas?|passwords?|passwd|pwd|claves?)\b[*_`\s]*[:=][*_`\s]*[^\s*_`]{4,}/;
const normal = (t) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const tituloBase = (t) => normal(t).replace(/\s*\((\d+|otro equipo[ \d]*)\)\s*$/, '').trim();
const etiquetaBase = (t) => normal(t).replace(/[\s_.-]+/g, '').replace(/(?<=[a-z]{3})s$/, '');
const producto = (a, b) => {
  const [corto, largo] = a.size < b.size ? [a, b] : [b, a];
  let s = 0;
  for (const [p, x] of corto) s += x * (largo.get(p) ?? 0);
  return s;
};
const largoDe = (v) => Math.sqrt([...v.values()].reduce((s, x) => s + x * x, 0));

// Peso de cada palabra en cada nota (TF-IDF): cuentan más las que aparecen en pocas notas.
function pesar(notas) {
  const frecuencias = notas.map((n) => {
    const f = new Map();
    const sumar = (texto, peso) => {
      for (const [p] of texto.matchAll(/[a-z][a-z0-9]{2,23}/g)) if (!VACIAS.has(p)) f.set(p, (f.get(p) ?? 0) + peso);
    };
    sumar(normal(n.plano).slice(0, 20_000), 1);
    sumar(normal(`${n.titulo} ${n.etiquetas.join(' ')}`), 3);
    return f;
  });
  const en = new Map();
  for (const f of frecuencias) for (const p of f.keys()) en.set(p, (en.get(p) ?? 0) + 1);
  return frecuencias.map((f) => {
    const v = new Map();
    for (const [p, x] of f) if (en.get(p) > 1) v.set(p, (1 + Math.log(x)) * Math.log(notas.length / en.get(p)));
    const largo = largoDe(v) || 1;
    for (const [p, x] of v) v.set(p, x / largo);
    return v;
  });
}

function agrupar(lista, clave) {
  const grupos = new Map();
  for (const x of lista) {
    const k = clave(x);
    if (k) grupos.set(k, [...(grupos.get(k) ?? []), x]);
  }
  return grupos;
}

export function analizar(notas, nombres, adjuntos = {}) {
  const palabrasDe = new Map(notas.map((n) => [n.id, (n.plano.match(/[\p{L}\p{N}]+/gu) ?? []).length]));
  const ver = (n) => ({ id: n.id, titulo: n.titulo, libreta: n.libreta });
  const vectores = pesar(notas);
  const vector = new Map(notas.map((n, i) => [n.id, vectores[i]]));
  const porLibreta = agrupar(notas, (n) => n.libreta);

  const libretas = nombres.map((nombre) => {
    const suyas = porLibreta.get(nombre) ?? [];
    return {
      nombre, notas: suyas.length, palabras: suyas.reduce((s, n) => s + palabrasDe.get(n.id), 0),
      ultima: suyas.reduce((m, n) => (n.actualizado > m ? n.actualizado : m), ''),
    };
  }).sort((a, b) => b.notas - a.notas || a.nombre.localeCompare(b.nombre, 'es'));
  const conNotas = libretas.filter((l) => l.notas);

  const centro = new Map();
  for (const [nombre, suyas] of porLibreta) {
    const suma = new Map();
    for (const n of suyas) for (const [p, x] of vector.get(n.id)) suma.set(p, (suma.get(p) ?? 0) + x);
    centro.set(nombre, suma);
  }

  const sugerencias = [];
  const sugerir = (tipo, clave, suyas, extra = {}) => sugerencias.push({ tipo, clave: `${tipo}:${clave}`, notas: suyas.map(ver), ...extra });

  // Posibles claves a la vista: la lista mostraría parte del contenido.
  for (const n of notas) if (!n.privada && CLAVE.test(n.indice)) sugerir('privada', n.id, [n]);

  // Copias: mismo contenido, o mismo título con contenido casi igual.
  const repetidas = new Set();
  const copias = (grupo) => {
    const nuevas = grupo.filter((n) => !repetidas.has(n.id));
    if (nuevas.length < 2) return;
    for (const n of nuevas) repetidas.add(n.id);
    sugerir('repetida', nuevas.map((n) => n.id).join('|'), nuevas);
  };
  for (const grupo of agrupar(notas, (n) => n.plano.length >= 30 && normal(n.plano)).values()) copias(grupo);
  for (const grupo of agrupar(notas, (n) => tituloBase(n.titulo)).values()) {
    // Un título que se repite tanto («Sin título») no dice nada.
    if (grupo.length > 1 && grupo.length <= 30) copias(grupo.filter((n) => grupo.some((o) => o !== n && producto(vector.get(n.id), vector.get(o.id)) > 0.9)));
  }

  for (const n of notas) if (!n.plano && !n.indice.includes('](')) sugerir('vacia', n.id, [n]);

  // Libretas con una o dos notas: la más parecida puede recibirlas.
  const chicas = new Set(nombres.length > 4 ? conNotas.filter((l) => l.notas <= 2).map((l) => l.nombre) : []);
  for (const nombre of chicas) {
    const mejor = conNotas.filter((l) => !chicas.has(l.nombre))
      .map((l) => ({ a: l.nombre, parecido: producto(centro.get(nombre), centro.get(l.nombre)) / (largoDe(centro.get(nombre)) * largoDe(centro.get(l.nombre)) || 1) }))
      .sort((x, y) => y.parecido - x.parecido)[0];
    if (mejor?.parecido > 0.2) sugerir('unir', `${nombre}>${mejor.a}`, porLibreta.get(nombre), { de: nombre, a: mejor.a });
  }

  // Notas que se parecen mucho más a otra libreta que a la suya.
  const largos = new Map([...centro].map(([l, v]) => [l, largoDe(v) || 1]));
  const mudanzas = [];
  for (const n of notas) {
    const v = vector.get(n.id);
    const suyas = porLibreta.get(n.libreta);
    if (chicas.has(n.libreta) || suyas.length < 3 || v.size < 8 || repetidas.has(n.id)) continue;
    // Su propia libreta se mide sin contarla a ella: |c - v|² = |c|² - 2c·v + |v|²
    const conElla = producto(v, centro.get(n.libreta));
    const propio = (conElla - 1) / Math.sqrt(Math.max(1e-9, largos.get(n.libreta) ** 2 - 2 * conElla + 1));
    let mejor = { parecido: 0 };
    for (const { nombre, notas: cuantas } of conNotas) {
      if (nombre === n.libreta || cuantas < 3) continue;
      const parecido = producto(v, centro.get(nombre)) / largos.get(nombre);
      if (parecido > mejor.parecido) mejor = { a: nombre, parecido };
    }
    if (mejor.parecido > 0.2 && mejor.parecido > propio * 1.8) mudanzas.push({ n, a: mejor.a, fuerza: mejor.parecido - propio });
  }
  for (const { n, a } of mudanzas.sort((x, y) => y.fuerza - x.fuerza)) sugerir('mover', `${n.id}>${a}`, [n], { a });

  const etiquetas = new Map();
  for (const n of notas) for (const e of n.etiquetas) etiquetas.set(e, (etiquetas.get(e) ?? 0) + 1);
  const porUso = [...etiquetas].map(([nombre, cantidad]) => ({ nombre, cantidad })).sort((a, b) => b.cantidad - a.cantidad || a.nombre.localeCompare(b.nombre, 'es'));
  for (const grupo of agrupar(porUso, (e) => etiquetaBase(e.nombre)).values()) {
    if (grupo.length > 1) sugerencias.push({ tipo: 'etiquetas', clave: `etiquetas:${grupo.map((e) => e.nombre).join('|')}`, notas: [], a: grupo[0].nombre, otras: grupo.slice(1).map((e) => e.nombre) });
  }
  const grande = conNotas[0];
  if (nombres.length > 2 && grande?.notas >= 40 && grande.notas > notas.length * 0.3) {
    const propias = new Map();
    for (const n of porLibreta.get(grande.nombre)) for (const e of n.etiquetas) propias.set(e, (propias.get(e) ?? 0) + 1);
    const temas = [...propias].filter(([, c]) => c >= 5 && c < grande.notas * 0.7).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([e]) => e);
    sugerencias.push({ tipo: 'dividir', clave: `dividir:${grande.nombre}`, notas: [], de: grande.nombre, cantidad: grande.notas, temas });
  }
  for (const l of libretas) if (!l.notas) sugerencias.push({ tipo: 'libretaVacia', clave: `libretaVacia:${l.nombre}`, notas: [], de: l.nombre });

  // Notas creadas por año, o por mes si todo cabe en dos años.
  const fechas = notas.map((n) => new Date(n.creado)).filter((d) => !Number.isNaN(d.getTime()) && d.getFullYear() > 1970).sort((a, b) => a - b);
  const tendencia = { por: 'anio', tramos: [] };
  if (fechas.length) {
    const mes = (d) => d.getFullYear() * 12 + d.getMonth();
    const [primera, ultima] = [fechas[0], fechas.at(-1)];
    if (mes(ultima) - mes(primera) < 24) tendencia.por = 'mes';
    const tramo = tendencia.por === 'mes' ? mes : (d) => d.getFullYear();
    const cuenta = new Map();
    for (const d of fechas) cuenta.set(tramo(d), (cuenta.get(tramo(d)) ?? 0) + 1);
    for (let x = Math.max(tramo(primera), tramo(ultima) - 23); x <= tramo(ultima); x++) {
      tendencia.tramos.push({ tramo: tendencia.por === 'mes' ? `${Math.floor(x / 12)}-${String((x % 12) + 1).padStart(2, '0')}` : String(x), cantidad: cuenta.get(x) ?? 0 });
    }
  }

  const sumar = (f) => notas.reduce((s, n) => s + f(n), 0);
  const larga = notas.reduce((m, n) => (!m || palabrasDe.get(n.id) > palabrasDe.get(m.id) ? n : m), null);
  const hace3 = new Date(Date.now() - 3 * 365.25 * 86_400_000).toISOString();
  const menor = conNotas.at(-1);
  return {
    totales: {
      notas: notas.length, libretas: nombres.length, palabras: sumar((n) => palabrasDe.get(n.id)), etiquetas: etiquetas.size,
      adjuntos: adjuntos.cantidad ?? 0, bytes: adjuntos.bytes ?? 0, pendientes: sumar((n) => n.tareas.total - n.tareas.hechas),
    },
    libretas,
    destacados: {
      mayor: conNotas[0] ?? null,
      menor: menor && menor !== conNotas[0] ? { ...menor, iguales: conNotas.filter((l) => l.notas === menor.notas).length } : null,
      olvidada: conNotas.length > 1 ? conNotas.reduce((m, l) => (l.ultima < m.ultima ? l : m)) : null,
      larga: larga && { ...ver(larga), palabras: palabrasDe.get(larga.id) },
      etiqueta: porUso[0] ?? null,
      sinEtiqueta: notas.filter((n) => !n.etiquetas.length).length,
      antiguas: notas.filter((n) => n.actualizado < hace3).length,
    },
    tendencia, sugerencias,
  };
}
