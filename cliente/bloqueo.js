import { crearBuho } from './buho.js';
import { ajustes } from './ajustes.js';
import { t } from './i18n.js';
import { $, api, avisar, cerrarMenus, cuandoSeBloquee, el, icono, sinMovimiento } from './util.js';

export const MAXIMO = 8;
export const pin = { activo: false, largo: 0, archivo: '' };
let abriendo = null; // promesa mientras la app está bloqueada
export const bloqueada = () => Boolean(abriendo);

export async function mirarPin() {
  const e = await api('/api/pin');
  Object.assign(pin, e);
  $('bloquear').hidden = !pin.activo;
  return e;
}

/*
  Teclado de PIN. `enviar(pin)` puede lanzar un error: se muestra y se vuelve a pedir.
  Con `largo` se envía solo al completar; sin él se usa el botón Continuar.
*/
export function pedirPin({ titulo, texto, largo = 0, cancelar = true, espera = 0, ayuda = '', enviar }) {
  const d = $('bloqueo');
  return new Promise((resolver) => {
    let ocupado = false;
    let reloj;
    const fin = new AbortController();
    const buho = crearBuho();
    const mensaje = el('p', { className: 'pin-mensaje', role: 'status', textContent: texto });
    const puntos = el('div', { className: 'pin-puntos', 'aria-hidden': 'true' });
    const entrada = el('input', { type: 'password', inputMode: 'numeric', autocomplete: 'off', maxLength: largo || MAXIMO, 'aria-label': titulo, className: 'pin-entrada' });
    const seguir = el('button', { type: 'submit', className: 'principal', textContent: t('continuar'), disabled: true });
    const tecla = (contenido, hacer, extra = {}) => el('button', { type: 'button', className: 'pin-tecla', onclick: () => { hacer(); entrada.focus(); }, ...extra }, contenido);
    const numero = (n) => tecla(String(n), () => { if (!ocupado && entrada.value.length < entrada.maxLength) { entrada.value += n; alCambiar(); } });
    const borrar = tecla(icono('borrarNumero'), () => { if (!ocupado) { entrada.value = entrada.value.slice(0, -1); alCambiar(); } }, { 'aria-label': t('borrarNumero') });
    const teclado = el('div', { className: 'pin-teclado' }, ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(numero), el('span'), numero(0), borrar);
    const caja = el('form', { className: 'pin-caja', onsubmit: (e) => { e.preventDefault(); mandar(); } },
      el('div', { className: 'pin-buho' }, buho), el('h1', { textContent: titulo }), mensaje, puntos, entrada, teclado,
      el('div', { className: 'pin-pie' },
        cancelar ? el('button', { type: 'button', textContent: t('cancelar'), onclick: () => terminar(null) }) : null, largo ? null : seguir),
      ayuda ? el('details', { className: 'pin-ayuda' }, el('summary', { textContent: t('pinOlvidado') }), el('p', { textContent: ayuda })) : null);

    function pintar() {
      const n = entrada.value.length;
      puntos.replaceChildren(...Array.from({ length: largo || Math.max(4, n) }, (_, i) => el('i', { className: i < n ? 'lleno' : '' })));
      seguir.disabled = ocupado || n < 4;
      buho.classList.toggle('dormido', n > 0); // cierra los ojos para no mirar
    }
    function alCambiar() {
      entrada.value = entrada.value.replace(/\D/g, '');
      caja.classList.remove('mal');
      if (entrada.value) mensaje.textContent = texto;
      pintar();
      if (largo && entrada.value.length === largo) mandar();
    }
    function trabar(si) {
      ocupado = si;
      entrada.readOnly = si;
      for (const b of teclado.querySelectorAll('button')) b.disabled = si;
      pintar();
    }
    function contar(segundos) {
      clearInterval(reloj);
      const limite = Date.now() + segundos * 1000;
      const paso = () => {
        const quedan = Math.ceil((limite - Date.now()) / 1000);
        if (quedan > 0) mensaje.textContent = t('pinEspera', quedan > 90 ? t('nMinutos', Math.ceil(quedan / 60)) : t('nSegundos', quedan));
        else {
          clearInterval(reloj);
          mensaje.textContent = texto;
          trabar(false);
          entrada.focus();
        }
      };
      trabar(true);
      paso();
      reloj = setInterval(paso, 1000);
    }
    async function mandar() {
      const valor = entrada.value;
      if (ocupado || valor.length < 4) return;
      trabar(true);
      try {
        await enviar(valor);
        terminar(valor);
      } catch (e) {
        entrada.value = '';
        trabar(false);
        mensaje.textContent = e.estado || e.propio ? e.message : t('sinConexion');
        caja.classList.remove('mal');
        void caja.offsetWidth;
        caja.classList.add('mal');
        const quedan = e.estado ? (await api('/api/pin').catch(() => ({}))).espera : 0;
        if (quedan) contar(quedan);
        entrada.focus();
      }
    }
    function terminar(valor) {
      if (caja.inert) return;
      fin.abort();
      clearInterval(reloj);
      caja.inert = true;
      buho.classList.remove('dormido');
      if (valor !== null) {
        caja.classList.add('bien');
        buho.classList.add('salta');
      }
      d.classList.add('sale');
      // Al desbloquear, las notas cargan mientras la pantalla se abre; entre pasos se espera el cierre.
      if (!cancelar) resolver(valor);
      setTimeout(() => {
        if (d.firstChild === caja) {
          d.classList.remove('sale');
          d.close();
          d.replaceChildren();
        }
        resolver(valor);
      }, sinMovimiento() ? 0 : cancelar ? 170 : 620);
    }

    entrada.oninput = alCambiar;
    d.setAttribute('aria-label', titulo);
    d.oncancel = (e) => {
      e.preventDefault();
      if (cancelar && !ocupado) terminar(null);
    };
    // Chromium cierra el diálogo con un segundo Escape aunque se cancele el primero.
    d.onkeydown = (e) => { if (e.key === 'Escape' && !cancelar) e.preventDefault(); };
    // Las teclas llegan al PIN aunque el foco se haya perdido al minimizar o al pulsar el fondo.
    d.onclick = (e) => { if (!e.target.closest('button, summary')) entrada.focus(); };
    const alCampo = (e) => {
      if (d.firstChild !== caja || caja.inert || document.activeElement === entrada) return;
      if (e.type === 'focus' || /^(\d|Backspace)$/.test(e.key)) entrada.focus();
    };
    addEventListener('focus', alCampo, { signal: fin.signal });
    addEventListener('keydown', alCampo, { signal: fin.signal, capture: true });
    d.classList.remove('sale');
    d.classList.toggle('total', !cancelar);
    d.replaceChildren(caja);
    pintar();
    if (!d.open) d.showModal();
    entrada.focus();
    if (espera) contar(espera);
  });
}

// Tapa la app hasta que se escriba el PIN. Todos los que la piden esperan el mismo desbloqueo.
export function desbloquear() {
  abriendo ??= (async () => {
    document.body.classList.add('bloqueada');
    cerrarMenus();
    avisar(''); // un aviso podría mostrar el título de una nota
    for (const d of document.querySelectorAll('dialog[open]')) if (d.id !== 'bloqueo') d.close();
    try {
      const e = await mirarPin();
      if (!e.abierto) {
        await pedirPin({
          titulo: t('pinTitulo'), texto: t('pinTexto'), largo: e.largo, espera: e.espera, cancelar: false, ayuda: t('pinOlvidadoTexto'),
          enviar: (valor) => api('/api/pin', { method: 'POST', json: { pin: valor } }),
        });
      }
      await mirarPin();
    } finally {
      abriendo = null;
      document.body.classList.remove('bloqueada');
    }
  })();
  return abriendo;
}
cuandoSeBloquee(desbloquear);

let guardarAntes = async () => {};
export async function bloquear() {
  if (!pin.activo || abriendo) return;
  await guardarAntes();
  await api('/api/pin', { method: 'DELETE' });
  await desbloquear();
}

// Bloqueo por inactividad. Se mide con la hora para que cuente también el equipo suspendido.
let ultimo = Date.now();
export function vigilar(guardar) {
  guardarAntes = guardar;
  for (const e of ['pointermove', 'pointerdown', 'keydown', 'wheel']) addEventListener(e, () => { if (!vencido()) ultimo = Date.now(); }, { passive: true, capture: true });
  const revisar = () => {
    if (abriendo) ultimo = Date.now();
    else if (vencido()) bloquear().catch(() => {});
  };
  setInterval(revisar, 5000);
  addEventListener('focus', revisar);
}
const vencido = () => pin.activo && ajustes.autobloqueo > 0 && Date.now() - ultimo > ajustes.autobloqueo * 60_000;

/* ---------- Crear, cambiar y quitar ---------- */

const error = (clave) => Object.assign(new Error(t(clave)), { propio: true });
async function pedirActual() {
  return pin.activo ? pedirPin({
    titulo: t('pinActual'), texto: t('pinActualTexto'), largo: pin.largo,
    enviar: (valor) => api('/api/pin', { method: 'POST', json: { pin: valor } }),
  }) : '';
}
export async function ponerPin() {
  const actual = await pedirActual();
  if (actual === null) return;
  const nuevo = await pedirPin({ titulo: t('pinNuevo'), texto: t('pinNuevoTexto'), enviar: async () => {} });
  if (nuevo === null) return;
  const habia = pin.activo;
  const ok = await pedirPin({
    titulo: t('pinRepite'), texto: t('pinRepiteTexto'), largo: nuevo.length,
    enviar: async (valor) => {
      if (valor !== nuevo) throw error('pinDistinto');
      await api('/api/pin', { method: 'PUT', json: { pin: nuevo, actual } });
    },
  });
  if (ok === null) return;
  await mirarPin();
  avisar(t(habia ? 'pinCambiado' : 'pinActivado'));
}
export async function quitarPin() {
  const actual = await pedirActual();
  if (actual === null) return;
  await api('/api/pin', { method: 'PUT', json: { pin: '', actual } });
  await mirarPin();
  avisar(t('pinQuitado'));
}
