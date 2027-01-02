import { abrirAjustes, accionDe, ajustes, ATAJOS, atajo, cambiar, cargarAjustes, cuandoCambie, temaSiguiente, verAtajo } from './ajustes.js';
import { pintarAnalisis, prepararAnalisis } from './analisis.js';
import { pintarArmario } from './armario.js';
import { bloqueada, bloquear, desbloquear, mirarPin, pin, vigilar } from './bloqueo.js';
import { animarBuho, crearBuho } from './buho.js';
import { abrirEditor, cambiarId, cerrarEditor, enfocar, enMarkdown, leerCuerpo, marcarGuardado, pintarBarra, sinCambios } from './editor.js';
import { fechaLarga, fechaMedia, fechaMes, t } from './i18n.js';
import { pintarMosaico } from './mosaico.js';
import { $, api, avisar, avisarNube, cerrarMenus, dialogo, el, icono, intentar, menu, normalizar, opcionMenu, ponerIconos, resaltar, sinMovimiento } from './util.js';

const estado = {
  vista: { tipo: 'todas' }, todas: [], libretas: [], etiquetas: [], visibles: [], archivo: [], libretasArchivadas: [], // `todas` y `libretas` no incluyen lo archivado
  nota: null, teniaTitulo: false, conflicto: false, apertura: 0, pedido: 0, mes: new Date(), dia: '',
};
const rutaNota = (id) => `/api/nota?id=${encodeURIComponent(id)}`;
const diaDe = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fechaDe = (dia) => { const [a, m, d] = dia.split('-').map(Number); return new Date(a, m - 1, d); };
// Color según el lugar en la lista, para que dos libretas vecinas nunca se confundan.
const matiz = (nombre) => Math.max(0, [estado.libretas, estado.libretasArchivadas].map((lista) => lista.findIndex((l) => l.nombre === nombre)).find((i) => i >= 0) ?? 0) % 6;
const conArchivo = () => [...estado.todas, ...estado.archivo];
const esArchivada = (libreta) => estado.libretasArchivadas.some((l) => l.nombre === libreta);

/* ---------- Lista y navegación ---------- */

let firmaNav = '';
async function refrescar({ animar = false } = {}) {
  const pedido = ++estado.pedido;
  const q = $('buscar').value.trim();
  const { tipo } = estado.vista;
  let { valor } = estado.vista;
  const todo = await api('/api/notas');
  // En el otro equipo se pudo cambiar solo mayúsculas del nombre de la libreta que se está mirando.
  if (tipo === 'libreta' && !todo.libretas.some((l) => l.nombre === valor)) {
    const ahora = todo.libretas.find((l) => l.nombre.toLowerCase() === valor.toLowerCase())?.nombre;
    if (ahora && estado.vista.valor === valor) {
      valor = ahora;
      estado.vista = { tipo, valor };
      $('titulo-vista').textContent = $('titulo-vista').title = valor;
    }
  }
  let visibles = todo.notas;
  if (tipo === 'papelera') visibles = await api('/api/papelera');
  else if (q) visibles = (await api(`/api/notas?${new URLSearchParams({ q })}`)).notas;
  if (pedido !== estado.pedido) return;
  Object.assign(estado, {
    todas: todo.notas.filter((n) => !n.archivada), archivo: todo.notas.filter((n) => n.archivada), etiquetas: todo.etiquetas,
    libretas: todo.libretas.filter((l) => !l.archivada), libretasArchivadas: todo.libretas.filter((l) => l.archivada),
  });
  // La libreta de la nota abierta se pudo archivar o devolver sin que la nota cambie.
  const abierta = estado.nota && todo.notas.find((n) => n.id === estado.nota.id);
  if (abierta && abierta.archivada !== estado.nota.archivada) {
    estado.nota.archivada = abierta.archivada;
    pintarDatos();
  }
  // Lo archivado solo se ve en su sección, en su libreta y al buscar.
  if (tipo === 'archivo') visibles = visibles.filter((n) => (q ? n.archivada : n.archivada === 'nota'));
  else if (tipo !== 'papelera' && !q && !(tipo === 'libreta' && esArchivada(valor))) visibles = visibles.filter((n) => !n.archivada);
  if (tipo === 'libreta') visibles = visibles.filter((n) => n.libreta === valor);
  if (tipo === 'etiqueta') visibles = visibles.filter((n) => n.etiquetas.includes(valor));
  if (tipo === 'accesos') visibles = visibles.filter((n) => n.acceso);
  if (tipo === 'papelera' && q) visibles = visibles.filter((n) => normalizar(n.titulo).includes(normalizar(q)));
  if (tipo !== 'papelera') {
    if (ajustes.orden === 'titulo') visibles.sort((a, b) => a.titulo.localeCompare(b.titulo, ajustes.idioma, { numeric: true }));
    if (ajustes.orden === 'creado') visibles.sort((a, b) => b.creado.localeCompare(a.creado));
    visibles.sort((a, b) => Boolean(a.archivada) - Boolean(b.archivada)); // al buscar, lo archivado va al final
  }
  if (tipo === 'archivo') visibles.unshift(...estado.libretasArchivadas.filter((l) => normalizar(l.nombre).includes(normalizar(q))).map((l) => ({ id: `libreta:${l.nombre}`, deLibreta: true, ...l })));
  estado.visibles = visibles;
  pintarNav();
  pintarLista(animar);
  if (tipo === 'calendario') pintarCalendario();
  if (tipo === 'mosaico') pintarMosaico(estado, accionesMosaico, { entera: animar });
  if (tipo === 'archivo') pintarArmario(estado, accionesArmario, { entera: animar });
}

function ir(vista) {
  if (vista.tipo === 'analisis') pintarAnalisis();
  estado.vista = vista;
  $('buscar').value = '';
  document.body.classList.remove('menu-abierto');
  if (vista.tipo === 'calendario') {
    estado.mes = new Date();
    estado.dia = diaDe(new Date());
  }
  mostrarZona();
  $('notas').scrollTop = 0;
  return refrescar({ animar: true });
}
const irA = intentar(async (vista) => {
  if (!(await cerrarNota())) return;
  await ir(vista);
});

function pintarNav() {
  const { vista } = estado;
  const accesos = estado.todas.filter((n) => n.acceso);
  const enArchivo = estado.libretasArchivadas.length + estado.archivo.filter((n) => n.archivada === 'nota').length;
  const firma = JSON.stringify([vista, estado.libretas, estado.etiquetas, accesos.map((n) => [n.id, n.titulo]), estado.todas.length, enArchivo, vista.tipo === 'libreta' && esArchivada(vista.valor), ajustes.idioma, estado.nota?.id]);
  if (firma === firmaNav) return;
  firmaNav = firma;
  const foco = document.activeElement?.dataset?.clave;
  const enlace = (tipo, valor, texto, dibujo, cantidad) => {
    const activo = tipo === 'archivo' && vista.tipo === 'libreta' ? esArchivada(vista.valor) : vista.tipo === tipo && vista.valor === valor;
    const b = el('button', { type: 'button', 'data-clave': `${tipo}:${valor ?? ''}`, 'aria-current': activo ? 'page' : undefined, title: valor ?? texto, onclick: () => irA({ tipo, valor }) },
      icono(dibujo), el('span', { textContent: texto }), cantidad === undefined ? null : el('small', { textContent: cantidad }));
    if (tipo === 'libreta') {
      b.classList.add(`matiz-${matiz(valor)}`);
      b.oncontextmenu = (e) => { e.preventDefault(); menuLibreta(b, valor); };
      b.ondragover = (e) => { if (e.dataTransfer.types.includes('text/pluma')) { e.preventDefault(); b.classList.add('soltar'); } };
      b.ondragleave = () => b.classList.remove('soltar');
      b.ondrop = (e) => { e.preventDefault(); b.classList.remove('soltar'); mover(e.dataTransfer.getData('text/pluma'), valor); };
    }
    return b;
  };
  const titulo = (texto, boton) => el('h3', {}, el('span', { textContent: texto }), boton);
  $('navegacion').replaceChildren(
    enlace('todas', undefined, t('todas'), 'todas', estado.todas.length),
    enlace('mosaico', undefined, t('mosaico'), 'mosaico', estado.libretas.length),
    enlace('accesos', undefined, t('accesos'), 'estrella', accesos.length),
    ...accesos.slice(0, 8).map((n) => el('button', {
      type: 'button', className: 'sub', 'data-clave': `nota:${n.id}`, 'aria-current': n.id === estado.nota?.id ? 'true' : undefined, onclick: () => abrir(n.id),
    }, el('span', { textContent: n.titulo }))),
    enlace('calendario', undefined, t('calendario'), 'calendario'),
    enlace('archivo', undefined, t('archivo'), 'archivo', enArchivo || undefined),
    enlace('papelera', undefined, t('papelera'), 'papelera'),
    titulo(t('libretas'), el('button', { type: 'button', className: 'icono', 'aria-label': t('nuevaLibreta'), title: t('nuevaLibreta'), onclick: nuevaLibreta }, icono('agregar'))),
    ...estado.libretas.map((l) => enlace('libreta', l.nombre, l.nombre, 'libreta', l.cantidad)),
    ...(estado.etiquetas.length ? grupoEtiquetas(estado.etiquetas.map((e) => enlace('etiqueta', e.nombre, e.nombre, 'etiqueta', e.cantidad))) : []),
  );
  if (foco) [...$('navegacion').querySelectorAll('button')].find((b) => b.dataset.clave === foco)?.focus();
}

// El título pliega y despliega las etiquetas; plegado, muestra cuántas hay.
function grupoEtiquetas(enlaces) {
  const grupo = el('div', { id: 'grupo-etiquetas' }, el('div', {}, ...enlaces));
  const b = el('button', { type: 'button', className: 'plegable', 'data-clave': 'plegar:etiquetas', 'aria-controls': 'grupo-etiquetas' },
    icono('siguiente'), el('span', { textContent: t('etiquetas') }), el('small', { textContent: enlaces.length }));
  const poner = () => {
    b.setAttribute('aria-expanded', String(ajustes.verEtiquetas));
    b.title = t(ajustes.verEtiquetas ? 'plegarEtiquetas' : 'verEtiquetas');
    grupo.inert = !ajustes.verEtiquetas;
  };
  b.onclick = () => { cambiar('verEtiquetas', !ajustes.verEtiquetas); poner(); };
  poner();
  return [el('h3', {}, b), grupo];
}

// Las tarjetas se dibujan por tandas al bajar: con miles de notas, todas a la vez trabarían la búsqueda.
const TANDA = 150;
function tarjetas(desde, hasta) {
  const q = $('buscar').value.trim();
  const dibujar = { papelera: tarjetaBorrada, archivo: tarjetaArchivada }[estado.vista.tipo] ?? tarjeta;
  return estado.visibles.slice(desde, hasta).map((n, i) => dibujar(n, desde + i, q));
}
function dibujarHasta(hasta) {
  const hay = $('notas').children.length;
  if (hay < Math.min(hasta, estado.visibles.length)) $('notas').append(...tarjetas(hay, hasta));
}
$('notas').addEventListener('scroll', () => {
  const { scrollTop, clientHeight, scrollHeight, children } = $('notas');
  if (scrollTop + clientHeight * 3 > scrollHeight) dibujarHasta(children.length + TANDA);
}, { passive: true });

function pintarLista(animar) {
  const { vista, visibles } = estado;
  const q = $('buscar').value.trim();
  $('titulo-vista').textContent = $('titulo-vista').title = vista.valor ?? t(vista.tipo);
  $('opciones-vista').hidden = vista.tipo !== 'libreta';
  $('orden').hidden = vista.tipo === 'papelera';
  const vacio = { accesos: 'accesosVacio', papelera: 'papeleraVacia', archivo: 'archivoVacio' }[vista.tipo]
    ?? (vista.tipo === 'libreta' && estado.archivo.some((n) => n.libreta === vista.valor) ? 'todasArchivadas' : 'vistaVacia');
  const libretas = visibles.filter((n) => n.deLibreta).length;
  const notas = visibles.length - libretas;
  $('resumen').textContent = [
    libretas && (libretas === 1 ? t('moUna') : t('moVarias', libretas)), notas && (notas === 1 ? t('unaNota') : t('nNotas', notas)),
    !visibles.length && (q ? t('sinResultados', q) : t(vacio)), vista.tipo === 'libreta' && esArchivada(vista.valor) && t('libretaArchivada'),
  ].filter(Boolean).join(' · ');
  const conFoco = $('notas').contains(document.activeElement) ? document.activeElement : null;
  const foco = conFoco?.closest('[data-id]')?.dataset.id;
  const lugar = [...$('notas').children].findIndex((b) => b.contains(conFoco));
  $('notas').classList.toggle('entra', animar);
  const abierta = visibles.findIndex((n) => n.id === estado.nota?.id);
  const hasta = Math.max(animar ? TANDA : $('notas').children.length, abierta + 20, TANDA);
  $('notas').replaceChildren(...tarjetas(0, hasta));
  if (foco) {
    const b = [...$('notas').children].find((x) => x.dataset.id === foco);
    // Al sacar una del archivo, el foco pasa a la que queda en su lugar.
    const queda = b ?? (vista.tipo === 'archivo' ? $('notas').children[Math.min(lugar, visibles.length - 1)] ?? $('buscar') : null);
    (queda?.querySelector(conFoco.matches('.sacar') ? '.sacar' : '.estirado') ?? queda)?.focus({ preventScroll: true });
  }
}

function tarjeta(n, i, q) {
  const b = el('button', {
    type: 'button', className: `tarjeta matiz-${matiz(n.libreta)}`, 'data-id': n.id, draggable: true, style: `--i:${Math.min(i, 14)}`,
    'aria-current': n.id === estado.nota?.id ? 'true' : undefined, onclick: () => abrir(n.id),
  },
  el('strong', {}, ...resaltar(n.titulo, q)),
  n.privada ? el('span', { className: 'extracto oculto' }, icono('candado'), t('contenidoOculto')) : n.extracto ? el('span', { className: 'extracto' }, ...resaltar(n.extracto, q)) : null,
  n.imagen ? el('img', { src: `/archivos/${encodeURIComponent(n.libreta)}/${n.imagen}`, alt: '', loading: 'lazy', draggable: false, onerror: (e) => e.target.remove() }) : null,
  el('small', {}, el('span', { className: 'punto' }), el('span', {}, ...resaltar(n.libreta, q)), el('span', { textContent: fechaMedia(new Date(ajustes.orden === 'creado' ? n.creado || n.actualizado : n.actualizado)) }),
    n.tareas.total ? el('span', { className: 'progreso', textContent: `${n.tareas.hechas}/${n.tareas.total}` }) : null,
    n.archivada && !(estado.vista.tipo === 'libreta' && esArchivada(estado.vista.valor)) ? el('span', { className: 'marca-archivo' }, icono('archivo'), t('marcaArchivada')) : null,
    n.acceso ? icono('estrella') : null, n.recordatorio ? icono('campana') : null));
  b.ondragstart = (e) => e.dataTransfer.setData('text/pluma', n.id);
  return b;
}
// En el archivo cada tarjeta se abre al tocarla y trae su botón para volver a la lista.
function tarjetaArchivada(n, i, q) {
  const deLibreta = n.deLibreta || n.archivada === 'libreta';
  const titulo = n.deLibreta ? n.nombre : n.titulo;
  const nombre = n.deLibreta ? n.nombre : n.libreta;
  return el('div', { className: `tarjeta guardada matiz-${matiz(nombre)}`, 'data-id': n.id, style: `--i:${Math.min(i, 14)}`, 'aria-current': n.id === estado.nota?.id ? 'true' : undefined },
    el('button', { type: 'button', className: 'estirado', onclick: () => (n.deLibreta ? irA({ tipo: 'libreta', valor: n.nombre }) : abrir(n.id)) }, n.deLibreta ? icono('libreta') : null, el('strong', {}, ...resaltar(titulo, q))),
    el('small', {}, ...(n.deLibreta ? [el('span', { textContent: n.cantidad === 1 ? t('unaNota') : n.cantidad ? t('nNotas', n.cantidad) : t('moSinNotas') })]
      : [el('span', { className: 'punto' }), el('span', {}, ...resaltar(n.libreta, q)), el('span', { textContent: fechaMedia(new Date(n.actualizado)) })])),
    el('button', { type: 'button', className: 'sacar icono', title: t(deLibreta ? 'sacarLibreta' : 'sacar'), 'aria-label': `${t(deLibreta ? 'sacarLibreta' : 'sacar')}: ${deLibreta ? nombre : titulo}`, onclick: () => (deLibreta ? archivarLibreta(nombre, false) : devolverNota(n)) },
      icono('desarchivar')));
}
const tarjetaBorrada = (n, i) => el('div', { className: 'tarjeta', style: `--i:${Math.min(i, 14)}` },
  el('strong', { textContent: n.titulo }), el('small', {}, el('span', { textContent: n.libreta }), el('span', { textContent: fechaMedia(new Date(n.borrada)) })),
  el('button', {
    type: 'button', textContent: t('restaurar'), onclick: intentar(async () => {
      await api(`/api/papelera?id=${encodeURIComponent(n.id)}`, { method: 'POST' });
      avisar(t('restaurada'));
      await refrescar();
    }),
  }));

/* ---------- Libretas ---------- */

const nuevaLibreta = intentar(async () => {
  const r = await dialogo({ titulo: t('nuevaLibreta'), boton: t('crear'), campos: [{ id: 'nombre', texto: t('nombre') }] });
  if (!r) return;
  const { nombre } = await api('/api/libretas', { method: 'POST', json: r });
  if (await cerrarNota()) await ir({ tipo: 'libreta', valor: nombre });
});
function menuLibreta(ancla, nombre) {
  menu(ancla, [
    opcionMenu('nueva', t('renombrar'), intentar(async () => {
      const r = await dialogo({ titulo: t('renombrar'), boton: t('guardar'), campos: [{ id: 'nuevo', texto: t('nombre'), valor: nombre }] });
      if (!r || !(await cerrarNota())) return;
      const nueva = await api('/api/libretas', { method: 'PATCH', json: { nombre, nuevo: r.nuevo } });
      await ir({ tipo: 'libreta', valor: nueva.nombre });
    })),
    esArchivada(nombre) ? opcionMenu('desarchivar', t('sacar'), () => archivarLibreta(nombre, false)) : opcionMenu('archivo', t('archivarLibreta'), () => archivarLibreta(nombre, true)),
    opcionMenu('papelera', t('borrarLibreta'), intentar(async () => {
      if (!(await dialogo({ titulo: t('borrarLibretaPregunta', nombre), boton: t('borrar'), peligro: true }))) return;
      await api(`/api/libretas?nombre=${encodeURIComponent(nombre)}`, { method: 'DELETE' });
      await irA({ tipo: 'todas' });
    })),
  ]);
}

/* ---------- Archivo ---------- */

const ponerArchivada = (id, archivada) => api(rutaNota(id), { method: 'PATCH', json: { archivada } });
const ponerLibretaArchivada = (nombre, archivada) => api('/api/libretas', { method: 'PATCH', json: { nombre, archivada } });
const archivarLibreta = intentar(async (nombre, archivada) => {
  if (archivada && estado.nota?.libreta === nombre && !(await cerrarNota())) return;
  await ponerLibretaArchivada(nombre, archivada);
  if (archivada && estado.vista.tipo === 'libreta' && estado.vista.valor === nombre) await irA({ tipo: 'todas' });
  else await refrescar();
  if (!archivada) return void avisar(t('libretaDevuelta', nombre), { texto: t('ver'), hacer: () => irA({ tipo: 'libreta', valor: nombre }) });
  avisar(t('libretaArchivada'), { texto: t('deshacer'), hacer: intentar(async () => { await ponerLibretaArchivada(nombre, false); await refrescar(); }) });
});
const devolverNota = intentar(async ({ id, libreta }) => {
  if (id === estado.nota?.id) {
    if (!(await ponerDatos({ archivada: false }))) return;
  } else {
    await ponerArchivada(id, false);
    await refrescar();
  }
  avisar(t('notaDevuelta', libreta), id === estado.nota?.id ? undefined : { texto: t('ver'), hacer: () => abrir(id) });
});
const alternarArchivo = intentar(async () => {
  const { nota } = estado;
  if (!nota) return;
  if (nota.archivada === 'libreta') return void archivarLibreta(nota.libreta, false);
  if (nota.archivada) return void devolverNota(nota);
  if (!(await cerrarNota())) return;
  await ponerArchivada(nota.id, true);
  await refrescar();
  avisar(t('notaArchivada'), { texto: t('deshacer'), hacer: intentar(async () => { await ponerArchivada(nota.id, false); await refrescar(); await abrir(nota.id); }) });
});

const accionesMosaico = { matiz, irA, menuLibreta, nuevaLibreta };
const accionesArmario = { matiz, irA, abrir: (id) => abrir(id), menuLibreta, archivarLibreta, devolverNota, crearBuho };

/* ---------- Nota abierta y guardado automático ---------- */

const PRIMER_TITULO = /^\s*# (.*)(?:\r?\n)*/;
const simple = (x) => x.replace(/[\\\s]+/g, '').toLowerCase();
// Las notas de Evernote repiten el título como primer encabezado: se muestra una sola vez.
function sinTituloRepetido({ cuerpo, titulo }) {
  const m = PRIMER_TITULO.exec(cuerpo);
  estado.teniaTitulo = Boolean(m) && simple(m[1]) === simple(titulo);
  return estado.teniaTitulo ? cuerpo.slice(m[0].length) : cuerpo;
}
const escaparTitulo = (x) => x.replace(/([\\`*_[\]<])/g, '\\$1');

// Si se borra el título, la nota conserva el que tenía.
const tituloActual = () => $('titulo').value.replace(/\s+/g, ' ').trim() || estado.nota.titulo;
const hayCambios = () => Boolean(estado.nota) && (tituloActual() !== estado.nota.titulo || !sinCambios());
function ponerEstado(clave) {
  $('estado').textContent = clave ? t(clave) : '';
  $('estado').dataset.clave = clave;
}

let reloj;
function alEditar() {
  ponerEstado('guardando');
  animarBuho(buhoChico, 'escribe');
  clearTimeout(reloj);
  reloj = setTimeout(() => guardar(), 900);
}

let cola = Promise.resolve();
// Todo lo que cambia la nota abierta pasa por esta fila, para no usar una versión vieja.
function enFila(tarea) {
  const turno = cola.then(tarea);
  cola = turno.catch(() => {});
  return turno;
}
function guardar({ forzar = false } = {}) {
  clearTimeout(reloj);
  return enFila(async () => {
    const { nota } = estado;
    if (!nota) return true;
    if (!hayCambios()) {
      ponerEstado($('estado').dataset.clave ? 'guardada' : '');
      return true;
    }
    if (estado.conflicto && !forzar) return false;
    const cuerpo = leerCuerpo();
    const titulo = tituloActual();
    try {
      if (forzar) nota.version = (await api(rutaNota(nota.id))).version;
      const guardada = await api(rutaNota(nota.id), {
        method: 'PUT', json: { titulo, version: nota.version, cuerpo: estado.teniaTitulo ? `# ${escaparTitulo(titulo)}\n\n${cuerpo}` : cuerpo },
      }).catch(async (e) => {
        if (e.estado !== 404) throw e;
        // La borraron desde otro lugar mientras se escribía: lo escrito no se pierde.
        const nueva = await api('/api/notas', { method: 'POST', json: { libreta: nota.libreta, titulo, cuerpo, etiquetas: nota.etiquetas, creado: nota.creado } });
        const { acceso, recordatorio } = nota;
        const completa = acceso || recordatorio || nota.archivada === 'nota'
          ? await api(rutaNota(nueva.id), { method: 'PATCH', json: { acceso, recordatorio, archivada: nota.archivada === 'nota' } }).catch(() => nueva) : nueva;
        estado.teniaTitulo = true;
        cambiarId(nueva.id);
        history.replaceState(null, '', `#${encodeURIComponent(nueva.id)}`);
        avisar(t('notaRecuperada'));
        return completa;
      });
      Object.assign(nota, guardada);
      marcarGuardado(cuerpo);
      estado.conflicto = false;
      $('conflicto').hidden = true;
      ponerEstado(hayCambios() ? 'guardando' : 'guardada');
      if (!hayCambios()) animarBuho(buhoChico, 'salta');
      pintarDatos();
    } catch (e) {
      ponerEstado('sinGuardar');
      if (e.estado === 409) {
        estado.conflicto = true;
        $('conflicto').hidden = false;
      } else {
        avisar(e.estado ? e.message : t('sinConexion'));
        if (!e.estado || e.estado >= 500) reloj = setTimeout(() => guardar(), 5000);
      }
      return false;
    }
    refrescar().catch(() => {});
    return true;
  });
}

async function cerrarNota() {
  if (!(await guardar())) return false;
  estado.apertura++;
  if (estado.nota) cerrarEditor();
  estado.nota = null;
  mostrarZona();
  return true;
}

function mostrarZona() {
  cerrarMenus();
  const calendario = !estado.nota && estado.vista.tipo === 'calendario';
  const analisis = !estado.nota && estado.vista.tipo === 'analisis';
  const mosaico = !estado.nota && estado.vista.tipo === 'mosaico';
  const armario = !estado.nota && estado.vista.tipo === 'archivo';
  document.body.classList.toggle('en-mosaico', mosaico || armario);
  $('armario').hidden = !armario;
  $('mosaico').hidden = !mosaico;
  document.body.classList.toggle('con-nota', Boolean(estado.nota) || calendario || analisis || mosaico || armario);
  $('analisis').hidden = !analisis;
  $('analizar').setAttribute('aria-current', estado.vista.tipo === 'analisis' ? 'page' : 'false');
  $('nota').hidden = !estado.nota;
  $('calendario').hidden = !calendario;
  $('vacio').hidden = Boolean(estado.nota) || calendario || analisis || mosaico || armario;
  if (!estado.nota) document.body.classList.remove('concentrado');
}

const abrir = intentar(async (id, { foco = false } = {}) => {
  document.body.classList.remove('menu-abierto');
  if (estado.nota?.id === id) return;
  const apertura = ++estado.apertura;
  const [nota, guardada] = await Promise.all([api(rutaNota(id)), guardar()]);
  if (apertura !== estado.apertura || !guardada) return;
  mostrarNota(nota);
  if (foco) enfocar();
});

function mostrarNota(nota, { markdown = false } = {}) {
  clearTimeout(reloj);
  Object.assign(estado, { nota, conflicto: false });
  $('conflicto').hidden = true;
  $('titulo').value = nota.titulo;
  nota.titulo = $('titulo').value.replace(/\s+/g, ' ').trim();
  mostrarZona();
  abrirEditor(nota, sinTituloRepetido(nota), { alEditar, abrirNota: abrir, markdown });
  ajustarAltura();
  ponerEstado('');
  $('etiquetas').replaceChildren(); // una etiqueta a medio escribir era de la nota anterior
  pintarDatos();
  $('principal').scrollTop = 0;
  $('hoja').classList.remove('entra');
  void $('hoja').offsetWidth;
  $('hoja').classList.add('entra');
  history.replaceState(null, '', `#${encodeURIComponent(nota.id)}`);
  dibujarHasta(estado.visibles.findIndex((n) => n.id === nota.id) + 20);
  for (const b of $('notas').children) {
    if (b.dataset.id === nota.id) {
      b.setAttribute('aria-current', 'true');
      b.scrollIntoView({ block: 'nearest' });
    } else b.removeAttribute('aria-current');
  }
  pintarNav();
}

function ajustarAltura() {
  $('titulo').style.height = 'auto';
  $('titulo').style.height = `${$('titulo').scrollHeight}px`;
}

function pintarDatos() {
  const { nota } = estado;
  if (!nota) return;
  $('libreta-nota').lastElementChild.textContent = nota.libreta;
  $('libreta-nota').title = `${nota.libreta}\n${t('moverNota')}`;
  $('libreta-nota').className = `ficha matiz-${matiz(nota.libreta)}`;
  $('acceso').setAttribute('aria-pressed', String(nota.acceso));
  const sacar = t(nota.archivada === 'libreta' ? 'sacarLibreta' : nota.archivada ? 'sacar' : 'archivarNota');
  $('archivar').replaceChildren(icono(nota.archivada ? 'desarchivar' : 'archivo'));
  $('archivar').title = sacar;
  $('archivar').setAttribute('aria-label', sacar);
  $('archivada').hidden = !nota.archivada;
  $('archivada').firstElementChild.textContent = t(nota.archivada === 'libreta' ? 'avisoLibreta' : 'avisoNota');
  $('archivada').lastElementChild.textContent = sacar;
  $('recordatorio').setAttribute('aria-pressed', String(Boolean(nota.recordatorio)));
  $('recordatorio').title = nota.recordatorio ? `${t('recordatorio')}: ${fechaMedia(fechaDe(nota.recordatorio))}` : t('recordatorio');
  const entrada = el('input', { type: 'text', 'aria-label': t('agregarEtiqueta'), placeholder: t('agregarEtiqueta'), autocomplete: 'off' });
  entrada.setAttribute('list', 'todas-etiquetas');
  const agregar = () => {
    const nueva = entrada.value.replace(/[,#]/g, ' ').trim();
    entrada.value = '';
    if (estado.nota !== nota) return;
    if (nueva && !nota.etiquetas.includes(nueva)) ponerDatos({ etiquetas: [...nota.etiquetas, nueva] }).then(() => $('etiquetas').querySelector('input')?.focus());
  };
  entrada.onkeydown = (e) => {
    if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); agregar(); }
    if (e.key === 'Backspace' && !entrada.value && nota.etiquetas.length) ponerDatos({ etiquetas: nota.etiquetas.slice(0, -1) });
  };
  entrada.onchange = agregar;
  // Un guardado automático no debe borrar la etiqueta que se está escribiendo.
  if (!$('etiquetas').contains(document.activeElement) || !document.activeElement.value) {
    $('etiquetas').replaceChildren(
      ...nota.etiquetas.map((e) => el('span', { className: 'etiqueta' }, e, el('button', {
        type: 'button', 'aria-label': t('quitarEtiqueta', e), onclick: () => ponerDatos({ etiquetas: nota.etiquetas.filter((x) => x !== e) }),
      }, icono('cerrar')))), entrada,
      el('datalist', { id: 'todas-etiquetas' }, ...estado.etiquetas.map((e) => el('option', { value: e.nombre }))),
    );
  }
  const palabras = (nota.cuerpo.match(/[\p{L}\p{N}]+/gu) ?? []).length;
  $('datos').textContent = [
    nota.creado && t('creada', fechaMedia(new Date(nota.creado))), nota.actualizado && t('actualizada', fechaMedia(new Date(nota.actualizado))), palabras === 1 ? t('unaPalabra') : t('palabras', palabras),
  ].filter(Boolean).join(' · ');
}

// Cambia datos de la nota abierta (etiquetas, acceso, recordatorio, libreta).
const ponerDatos = intentar(async (cambios) => {
  const { nota } = estado;
  if (!nota || !(await guardar())) return false;
  await enFila(async () => {
    const nueva = await api(rutaNota(nota.id), { method: 'PATCH', json: { ...cambios, version: nota.version } });
    if (estado.nota !== nota) return; // ya se abrió otra
    if (nueva.id !== nota.id) mostrarNota(nueva);
    else {
      Object.assign(nota, nueva);
      pintarDatos();
    }
  });
  await refrescar();
  return true;
});
const mover = intentar(async (id, libreta) => {
  if (id.split('/')[0] === libreta) return;
  if (id === estado.nota?.id) {
    if (!(await ponerDatos({ libreta }))) return;
  } else {
    await api(rutaNota(id), { method: 'PATCH', json: { libreta } });
    await recargarAbierta(); // la nota abierta puede enlazar a la que se movió
  }
  avisar(t('movidaA', libreta));
});

const alternarAcceso = () => estado.nota && ponerDatos({ acceso: !estado.nota.acceso });
const alternarMarkdown = intentar(async () => {
  if (!estado.nota || $('modo-md').disabled || !(await guardar())) return;
  mostrarNota(await api(rutaNota(estado.nota.id)), { markdown: !enMarkdown() });
});

const borrarNota = intentar(async () => {
  const { nota } = estado;
  if (!nota || !(await dialogo({ titulo: t('aPapelera', nota.titulo), boton: t('borrar'), peligro: true }))) return;
  if (!(await cerrarNota())) return;
  await api(rutaNota(nota.id), { method: 'DELETE' });
  await refrescar();
  avisar(t('movida'), {
    texto: t('deshacer'), hacer: intentar(async () => {
      const borrada = (await api('/api/papelera')).find((n) => n.libreta === nota.libreta && n.titulo === nota.titulo);
      if (!borrada) return;
      const vuelta = await api(`/api/papelera?id=${encodeURIComponent(borrada.id)}`, { method: 'POST' });
      await refrescar();
      await abrir(vuelta.id);
    }),
  });
});

/* ---------- Crear notas ---------- */

const nuevaNota = intentar(async () => {
  const PLANTILLAS = ['Vacia', 'Reunion', 'Tareas', 'Proyecto', 'Receta'];
  const r = await dialogo({
    titulo: t('nuevaNota'), boton: t('crear'), campos: [
      { id: 'titulo', texto: t('titulo') },
      { id: 'libreta', texto: t('libreta'), valor: [estado.vista.tipo === 'libreta' && estado.vista.valor, estado.nota?.libreta].find((l) => l && !esArchivada(l)) ?? estado.libretas[0]?.nombre ?? t('primeraLibreta'), lista: estado.libretas.map((l) => l.nombre) },
      { id: 'plantilla', texto: t('plantilla'), opciones: PLANTILLAS.map((p) => [p, t(`p${p}`)]) },
    ],
  });
  if (!r) return;
  const nota = await api('/api/notas', { method: 'POST', json: { ...r, cuerpo: r.plantilla === 'Vacia' ? '' : t(`c${r.plantilla}`) } });
  await refrescar();
  await abrir(nota.id, { foco: true });
});

const abrirDiario = intentar(async (dia = diaDe(new Date())) => {
  const id = conArchivo().find((n) => n.etiquetas.includes(`diario ${dia}`) || (['Diario', 'Diary'].includes(n.libreta) && n.id.endsWith(`/${dia}.md`)))?.id
    ?? (await api('/api/notas', { method: 'POST', json: { titulo: dia, libreta: t('diario'), cuerpo: t('cDiario') } })).id;
  await refrescar();
  await abrir(id, { foco: true });
});

/* ---------- Calendario ---------- */

function pintarCalendario() {
  const { mes, dia } = estado;
  const [a, m] = [mes.getFullYear(), mes.getMonth()];
  const inicio = new Date(a, m, 1 - ((new Date(a, m, 1).getDay() + 6) % 7));
  const porDia = new Map();
  const sumar = (d, tipo, n) => {
    if (!porDia.has(d)) porDia.set(d, { recordatorios: [], escritas: [] });
    porDia.get(d)[tipo].push(n);
  };
  for (const n of estado.todas) {
    if (n.recordatorio) sumar(n.recordatorio, 'recordatorios', n);
    if (n.creado) sumar(diaDe(new Date(n.creado)), 'escritas', n);
  }
  // De lo archivado solo quedan los recordatorios, que siguen avisando.
  for (const n of estado.archivo) if (n.recordatorio) sumar(n.recordatorio, 'recordatorios', n);
  const saltar = (meses) => { estado.mes = new Date(a, m + meses, 1); pintarCalendario(); };
  const semana = [...Array(7)].map((_, i) => new Intl.DateTimeFormat(ajustes.idioma, { weekday: 'short' }).format(new Date(2024, 0, 1 + i)));
  const foco = document.activeElement?.id;
  const casillas = [...Array(42)].map((_, i) => {
    const fecha = new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate() + i);
    const clave = diaDe(fecha);
    const cosas = porDia.get(clave);
    return el('button', {
      type: 'button', id: `dia-${clave}`, className: [fecha.getMonth() !== m && 'otro', clave === diaDe(new Date()) && 'hoy'].filter(Boolean).join(' '),
      'aria-pressed': String(clave === dia), 'aria-label': `${fechaLarga(fecha)}${cosas ? `, ${t('nNotas', cosas.escritas.length + cosas.recordatorios.length)}` : ''}`,
      onclick: () => { estado.dia = clave; pintarCalendario(); }, ondblclick: () => abrirDiario(clave),
    }, el('span', { textContent: fecha.getDate() }), el('span', { className: 'puntos' },
      ...(cosas?.recordatorios ?? []).slice(0, 2).map(() => el('i', { className: 'aviso' })), ...(cosas?.escritas ?? []).slice(0, 4).map((n) => el('i', { className: `matiz-${matiz(n.libreta)}` }))));
  });
  const elegidas = porDia.get(dia);
  const grupo = (tipo) => (elegidas?.[tipo].length ? [el('h3', { textContent: t(tipo) }), ...elegidas[tipo].map((n) => el('button', { type: 'button', className: `fila-nota matiz-${matiz(n.libreta)}`, onclick: () => abrir(n.id) },
    el('span', { className: 'punto' }), el('strong', { textContent: n.titulo }), el('small', { textContent: n.libreta })))] : []);
  $('calendario').replaceChildren(
    el('header', {}, el('button', { type: 'button', className: 'icono volver-lista', 'aria-label': t('volver'), onclick: () => irA({ tipo: 'todas' }) }, icono('volver')),
      el('h1', { textContent: fechaMes(mes) }),
      el('button', { type: 'button', id: 'cal-hoy', textContent: t('hoy'), onclick: () => { estado.mes = new Date(); estado.dia = diaDe(new Date()); pintarCalendario(); } }),
      el('button', { type: 'button', id: 'cal-antes', className: 'icono', 'aria-label': t('mesAnterior'), onclick: () => saltar(-1) }, icono('volver')),
      el('button', { type: 'button', id: 'cal-luego', className: 'icono', 'aria-label': t('mesSiguiente'), onclick: () => saltar(1) }, icono('siguiente'))),
    el('div', { className: 'semana' }, ...semana.map((d) => el('span', { textContent: d }))),
    el('div', { className: 'mes' }, ...casillas),
    el('div', { className: 'dia' }, el('h2', { textContent: fechaLarga(fechaDe(dia)) }), ...grupo('recordatorios'), ...grupo('escritas'),
      elegidas ? null : el('p', { textContent: t('sinNotasDia') }), el('button', { type: 'button', className: 'principal', textContent: t('escribirDia'), onclick: () => abrirDiario(dia) })),
  );
  if (foco) $(foco)?.focus();
}

/* ---------- Paleta ---------- */

const ACCIONES = {
  paleta: () => abrirPaleta(), nueva: () => nuevaNota(), diario: () => abrirDiario(), calendario: () => irA({ tipo: 'calendario' }), mosaico: () => irA({ tipo: 'mosaico' }), analizar: () => irA({ tipo: 'analisis' }),
  buscar: intentar(async () => {
    document.body.classList.remove('concentrado');
    if (!estado.nota && estado.vista.tipo === 'mosaico') return void $('mo-filtro').focus();
    if (!estado.nota && estado.vista.tipo === 'archivo') return void $('ar-filtro').focus();
    // En ventanas angostas la lista queda detrás de lo que esté abierto.
    if (!$('lista').checkVisibility()) await irA({ tipo: 'todas' });
    $('buscar').focus();
    $('buscar').select();
  }),
  guardar: () => guardar(), acceso: alternarAcceso, archivar: alternarArchivo, concentrar: () => estado.nota && document.body.classList.toggle('concentrado'),
  lateral: () => (matchMedia('(max-width: 960px)').matches ? document.body.classList.toggle('menu-abierto') : cambiar('panel', !ajustes.panel)),
  markdown: alternarMarkdown, siguiente: () => vecina(1), anterior: () => vecina(-1), tema: temaSiguiente, ajustes: () => abrirAjustes(),
  bloquear: intentar(() => (pin.activo ? bloquear() : abrirAjustes('seguridad'))),
};
function vecina(paso) {
  if (estado.vista.tipo === 'papelera') return;
  const notas = estado.visibles.filter((x) => !x.deLibreta);
  const i = notas.findIndex((n) => n.id === estado.nota?.id);
  const n = notas[i < 0 ? 0 : i + paso];
  if (n) abrir(n.id);
}

let paleta = { indice: 0, filas: [], pedido: 0 };
function abrirPaleta() {
  $('paleta-texto').value = '';
  if (!$('paleta').open) $('paleta').showModal();
  buscarPaleta();
}
const buscarPaleta = intentar(async () => {
  const pedido = ++paleta.pedido;
  const q = $('paleta-texto').value.trim();
  const notas = q ? (await api(`/api/notas?${new URLSearchParams({ q })}`)).notas : estado.todas.slice();
  if (pedido !== paleta.pedido) return;
  // Primero las que coinciden en el título, y al final lo archivado.
  if (q) notas.sort((a, b) => Number(normalizar(b.titulo).includes(normalizar(q))) - Number(normalizar(a.titulo).includes(normalizar(q)))).sort((a, b) => Boolean(a.archivada) - Boolean(b.archivada));
  const acciones = Object.entries(ATAJOS).filter(([a, [, clave]]) => a !== 'paleta' && normalizar(t(clave)).includes(normalizar(q)));
  const opcion = (hacer, ...hijos) => el('button', { type: 'button', role: 'option', tabIndex: -1, onclick: () => { $('paleta').close(); hacer(); } }, ...hijos);
  const filasNotas = notas.slice(0, q ? 20 : 6).map((n) => opcion(() => abrir(n.id), icono(n.archivada ? 'archivo' : 'todas'), el('span', {}, el('strong', {}, ...resaltar(n.titulo, q)), el('small', {}, ...(n.archivada ? [`${t('marcaArchivada')} · `] : []), ...(q && !n.privada ? resaltar(n.extracto, q) : [n.libreta])))));
  const filasAcciones = acciones.map(([a, [, clave]]) => opcion(ACCIONES[a], icono({ nueva: 'nueva', diario: 'diario', calendario: 'calendario', mosaico: 'mosaico', analizar: 'analizar', acceso: 'estrella', archivar: 'archivo', tema: 'tema', ajustes: 'ajustes', concentrar: 'concentrar', markdown: 'markdown', bloquear: 'candado' }[a] ?? 'siguiente'),
    el('span', {}, ...resaltar(t(clave), q)), el('kbd', { textContent: verAtajo(atajo(a)) })));
  paleta.filas = [...filasNotas, ...filasAcciones];
  paleta.indice = 0;
  $('paleta-lista').replaceChildren(
    ...(filasNotas.length ? [el('h3', { textContent: t('notas') }), ...filasNotas] : []), ...(filasAcciones.length ? [el('h3', { textContent: t('acciones') }), ...filasAcciones] : []),
    ...(paleta.filas.length ? [] : [el('p', { textContent: t('sinResultados', q) })]),
  );
  marcarPaleta();
});
function marcarPaleta() {
  paleta.filas.forEach((f, i) => {
    f.id = `opcion-${i}`;
    f.setAttribute('aria-selected', String(i === paleta.indice));
  });
  $('paleta-texto').setAttribute('aria-activedescendant', `opcion-${paleta.indice}`);
  paleta.filas[paleta.indice]?.scrollIntoView({ block: 'nearest' });
}

/* ---------- Sincronización ---------- */

let relojNube;
let nube = {};
let recibidos = 0;
let enviados = 0;
let ultimaSubida = -Infinity; // cuándo se avisó, para no repetirlo mientras se escribe
let pedida = false; // se tocó la nube para sincronizar ahora
const avisadas = new Map(); // nota -> cuándo se avisó, para no repetir mientras se escribe en el otro equipo
async function mirarNube() {
  clearTimeout(relojNube);
  if (bloqueada()) {
    relojNube = setTimeout(mirarNube, 2000);
    return;
  }
  const antes = nube.estado;
  nube = await api('/api/sincronizar').catch(() => nube);
  if (!nube.disponible) return;
  pintarNube();
  if (nube.recibidos !== recibidos) {
    const lotes = (nube.llegadas ?? []).filter((l) => l.n > recibidos);
    recibidos = nube.recibidos;
    (async () => {
      await recargarAbierta();
      // Si se bloqueó mientras cargaba, se avisa al desbloquear.
      while (bloqueada()) {
        await desbloquear();
        await recargarAbierta();
      }
      avisarLlegadas(lotes);
    })().catch(() => {});
  }
  const subio = nube.enviados !== enviados;
  enviados = nube.enviados;
  if (subio && !$('aviso-nube').matches('.nubeBaja:popover-open') && (pedida || Date.now() - ultimaSubida > 60_000)) {
    ultimaSubida = Date.now();
    avisarNube('nubeSube', t('nubeSubido'));
  } else if (pedida && !subio && nube.estado === 'al-dia' && !$('aviso-nube').matches(':popover-open')) avisarNube('nubeLista', t('nubeNadaNuevo'));
  if (['al-dia', 'error'].includes(nube.estado)) pedida = false;
  if (nube.estado === 'al-dia' && antes && antes !== 'al-dia') {
    $('nube').classList.add('lista');
    animarBuho(buhoChico, 'salta');
  }
  relojNube = setTimeout(mirarNube, nube.estado === 'al-dia' ? 5000 : nube.estado === 'error' ? 5000 : 500);
}
// Cuenta qué notas llegaron del otro equipo. Las nuevas también avisan fuera de la ventana.
function avisarLlegadas(lotes) {
  // Git puede recordar otras mayúsculas en el nombre de la libreta.
  const existe = (id) => conArchivo().find((n) => n.id.toLowerCase() === id.toLowerCase());
  const sinAvisar = (id) => !(Date.now() - avisadas.get(id) < 600_000);
  const nuevas = [...new Set(lotes.flatMap((l) => l.nuevas))].filter((id) => existe(id) && sinAvisar(id));
  const todas = [...new Set([...nuevas, ...lotes.flatMap((l) => l.cambiadas)])].filter((id) => existe(id) && sinAvisar(id));
  if (!todas.length) return;
  for (const id of todas) avisadas.set(id, Date.now());
  const texto = todas.length > 1 ? t(nuevas.length === todas.length ? 'llegaronNotas' : 'cambiaronNotas', todas.length)
    : t(nuevas.length ? 'llegoNota' : 'cambioNota', existe(todas[0]).titulo);
  const ver = () => (todas.length === 1 ? abrir(existe(todas[0])?.id ?? todas[0]) : irA({ tipo: 'todas' }));
  avisarNube('nubeBaja', texto, { texto: t('ver'), hacer: ver });
  if (nuevas.length && !document.hasFocus()) notificar(todas.length === 1 && pin.activo ? t('llegoUna') : texto, ver);
}
function pintarNube() {
  if (!nube.disponible) return;
  $('nube').hidden = false;
  if (nube.estado !== 'al-dia') $('nube').classList.remove('lista');
  $('nube').dataset.estado = nube.estado;
  $('nube-texto').textContent = t({ 'al-dia': 'nubeAlDia', subiendo: 'nubeSubiendo', pendiente: 'nubePendiente' }[nube.estado] ?? (nube.detalle === 'conflicto' ? 'nubeConflicto' : 'nubeConexion'));
  $('nube').title = `${$('nube-texto').textContent}\n${t('nubeTocar')}`; // con el panel plegado solo se ve el ícono
}
document.addEventListener('pluma-cambio', () => { if (nube.disponible) mirarNube(); });
$('nube').onclick = intentar(async () => {
  if (nube.estado === 'error') avisar(t(nube.detalle === 'conflicto' ? 'nubeAyudaConflicto' : 'nubeAyuda'));
  pedida = nube.estado !== 'error';
  await api('/api/sincronizar', { method: 'POST' });
  await mirarNube();
});

/* ---------- Recordatorios ---------- */

// Queda a la vista en el sistema aunque la app se bloquee: con PIN, el texto no debe llevar títulos.
function notificar(texto, ver) {
  if (window.pluma) new Notification('Pluma Notes', { body: texto, icon: '/icono.png' }).onclick = () => { window.focus(); ver(); };
}
// Avisa una vez por día y nota: dentro de la app y con una notificación del sistema.
function revisarRecordatorios() {
  if (bloqueada()) return; // no se muestran títulos con la app bloqueada
  const hoy = diaDe(new Date());
  const [dia, ...vistas] = JSON.parse(localStorage.getItem('pluma-avisos') ?? '[]');
  const ya = new Set(dia === hoy ? vistas : []);
  const pendientes = conArchivo().filter((n) => n.recordatorio && n.recordatorio <= hoy && !ya.has(n.id));
  if (!pendientes.length) return;
  localStorage.setItem('pluma-avisos', JSON.stringify([hoy, ...ya, ...pendientes.map((n) => n.id)]));
  const texto = pendientes.length === 1 ? t('recordatorioHoy', pendientes[0].titulo) : t('recordatoriosHoy', pendientes.length);
  const ver = () => (pendientes.length === 1 ? abrir(pendientes[0].id) : irA({ tipo: 'calendario' }));
  avisar(texto, { texto: t('ver'), hacer: ver });
  notificar(pendientes.length === 1 && pin.activo ? t('recordatorioUno') : texto, ver);
}

/* ---------- Arranque ---------- */

ponerIconos();
if (window.pluma) document.body.classList.add('electron', window.pluma.plataforma);
const buhoChico = crearBuho();
const buhoGrande = crearBuho();
$('buho-chico').append(buhoChico);
$('buho-grande').append(buhoGrande);
buhoGrande.onpointermove = (e) => {
  const c = buhoGrande.getBoundingClientRect();
  buhoGrande.style.setProperty('--gira', `${((e.clientX - c.x) / c.width - 0.5) * 14}deg`);
};
buhoGrande.onpointerleave = () => buhoGrande.style.setProperty('--gira', '0deg');

function pintarTextos() {
  const hora = new Date().getHours();
  $('saludo').textContent = t(hora < 5 || hora > 19 ? 'buenasNoches' : hora < 12 ? 'buenosDias' : 'buenasTardes');
  $('orden').replaceChildren(...[['actualizado', 'porActualizado'], ['creado', 'porCreado'], ['titulo', 'porTitulo']].map(([v, c]) => el('option', { value: v, textContent: t(c) })));
  $('orden').value = ajustes.orden;
  pintarBarra();
  pintarDatos();
  ponerEstado($('estado').dataset.clave ?? '');
}
cuandoCambie((clave) => {
  if (clave !== 'idioma') return;
  pintarTextos();
  pintarNube();
  pintarNav();
  pintarLista(false);
  if (estado.vista.tipo === 'calendario') pintarCalendario();
  if (estado.vista.tipo === 'analisis') pintarAnalisis();
  if (estado.vista.tipo === 'mosaico') pintarMosaico(estado, accionesMosaico, { entera: true });
  if (estado.vista.tipo === 'archivo') pintarArmario(estado, accionesArmario, { entera: true });
});

prepararAnalisis({ crearBuho, abrir, irA, refrescar });
$('nueva').onclick = nuevaNota;
$('analizar').onclick = ACCIONES.analizar;
$('plegar').onclick = ACCIONES.lateral;
$('ver-mosaico').onclick = ACCIONES.mosaico;
for (const b of document.querySelectorAll('[data-accion]')) b.onclick = () => ACCIONES[b.dataset.accion]();
$('abrir-temas').onclick = () => abrirAjustes('apariencia');
$('bloquear').onclick = intentar(bloquear);
$('abrir-ajustes').onclick = () => abrirAjustes();
$('menu').onclick = () => document.body.classList.toggle('menu-abierto');
$('opciones-vista').onclick = () => menuLibreta($('opciones-vista'), estado.vista.valor);
$('orden').onchange = (e) => { cambiar('orden', e.target.value); refrescar({ animar: true }).catch(() => {}); };
$('volver').onclick = async () => { if (await cerrarNota()) refrescar().catch(() => {}); };
$('acceso').onclick = alternarAcceso;
$('archivar').onclick = alternarArchivo;
$('archivada').lastElementChild.onclick = alternarArchivo;
$('modo-md').onclick = alternarMarkdown;
$('concentrar').onclick = ACCIONES.concentrar;
$('borrar').onclick = borrarNota;
$('libreta-nota').onclick = () => menu($('libreta-nota'), estado.libretas.filter((l) => l.nombre !== estado.nota.libreta).map((l) => opcionMenu('libreta', l.nombre, () => mover(estado.nota.id, l.nombre), { className: `matiz-${matiz(l.nombre)}` })));
$('recordatorio').onclick = async () => {
  const r = await dialogo({ titulo: t('recordatorio'), boton: t('guardar'), campos: [{ id: 'fecha', texto: t('fecha'), tipo: 'date', valor: estado.nota.recordatorio || diaDe(new Date()), requerido: false }] });
  if (r) ponerDatos({ recordatorio: r.fecha });
};
$('usar-disco').onclick = intentar(async () => mostrarNota(await api(rutaNota(estado.nota.id))));
$('usar-mia').onclick = () => guardar({ forzar: true });
$('titulo').onblur = () => { if (estado.nota && !$('titulo').value.trim()) { $('titulo').value = estado.nota.titulo; ajustarAltura(); } };
$('titulo').oninput = () => {
  if (/\n/.test($('titulo').value)) $('titulo').value = $('titulo').value.replace(/\s*\n\s*/g, ' ');
  ajustarAltura();
  alEditar();
};
$('titulo').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); enfocar(); } };
let relojBusqueda;
$('buscar').oninput = () => { clearTimeout(relojBusqueda); relojBusqueda = setTimeout(intentar(() => refrescar()), 120); };
$('paleta-texto').oninput = buscarPaleta;
$('paleta-texto').onkeydown = (e) => {
  const n = paleta.filas.length;
  if (!n) return;
  if (e.key === 'ArrowDown') paleta.indice = (paleta.indice + 1) % n;
  else if (e.key === 'ArrowUp') paleta.indice = (paleta.indice + n - 1) % n;
  else if (e.key === 'Enter') { e.preventDefault(); return void paleta.filas[paleta.indice].click(); } else return;
  e.preventDefault();
  marcarPaleta();
};
for (const d of document.querySelectorAll('dialog')) d.addEventListener('pointerdown', (e) => { if (e.target === d && d.id !== 'bloqueo') d.close(); });

addEventListener('keydown', (e) => {
  if (e.defaultPrevented) return;
  if (e.key === 'Escape' && !document.querySelector('dialog[open]')) return void document.body.classList.remove('concentrado', 'menu-abierto');
  const accion = accionDe(e);
  if (!accion) return;
  e.preventDefault();
  if (document.querySelector('dialog[open]')) return;
  ACCIONES[accion]();
});
addEventListener('beforeunload', (e) => { if (hayCambios()) { guardar(); e.preventDefault(); } });
document.addEventListener('visibilitychange', () => { if (document.hidden && hayCambios()) guardar(); });
// Al volver a la ventana se ven los cambios hechos por otros programas.
async function recargarAbierta() {
  if (bloqueada()) return;
  await refrescar();
  const { nota } = estado;
  if (!nota || hayCambios()) return;
  // Si solo cambiaron las mayúsculas de su libreta, es la misma nota con otra ruta.
  const todas = [...estado.todas, ...estado.archivo].map((n) => n.id);
  const id = todas.includes(nota.id) ? nota.id : todas.find((x) => x.toLowerCase() === nota.id.toLowerCase()) ?? nota.id;
  const nueva = await api(rutaNota(id)).catch((e) => {
    if (e.estado !== 404) throw e;
    return null;
  });
  if (!nueva) {
    if (estado.nota === nota && !hayCambios() && await cerrarNota()) avisar(t('notaYaNo'));
    return;
  }
  if (estado.nota === nota && (nueva.version !== nota.version || id !== nota.id) && !hayCambios()) mostrarNota(nueva, { markdown: enMarkdown() });
}
addEventListener('focus', intentar(async () => {
  await recargarAbierta();
  if (!nube.disponible || bloqueada()) return;
  await api('/api/sincronizar?mirar=1', { method: 'POST' });
  clearTimeout(relojNube);
  relojNube = setTimeout(mirarNube, 5000);
}));
window.plumaGuardar = async () => (bloqueada() || (await guardar())) && !hayCambios();

await cargarAjustes();
pintarTextos();
// Con PIN, la portada da paso al teclado y nada de las notas se pide antes.
const conPin = !(await mirarPin().catch(() => ({ abierto: true }))).abierto;
if (conPin) {
  await new Promise((r) => { setTimeout(r, sinMovimiento() ? 0 : Math.max(0, 1150 - performance.now())); });
  const abierta = desbloquear();
  $('splash').remove();
  await abierta;
}
vigilar(() => guardar());
await intentar(() => refrescar({ animar: true }))();
const inicial = decodeURIComponent(location.hash.slice(1));
if (inicial && conArchivo().some((n) => n.id === inicial)) await abrir(inicial);
mirarNube();
setTimeout(revisarRecordatorios, 1800);
setInterval(revisarRecordatorios, 600_000);
// El splash termina su dibujo aunque los datos lleguen antes; si tardan, espera.
const falta = sinMovimiento() ? 0 : Math.max(0, 1150 - performance.now());
if (!conPin) setTimeout(() => {
  $('splash').classList.add('sale');
  setTimeout(() => $('splash').remove(), sinMovimiento() ? 0 : 450);
}, falta);
