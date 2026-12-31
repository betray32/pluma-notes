import { app, BrowserWindow, dialog, ipcMain, Menu, screen, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { crearServidor, prepararSincronizador } from '../src/servidor.js';

const base = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ABRIBLES = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.pdf', '.txt', '.csv', '.docx', '.xlsx', '.pptx', '.odt', '.ods', '.odp']);
const argumento = (nombre) => process.argv.find((a) => a.startsWith(`--${nombre}=`))?.slice(nombre.length + 3);

const rutaConfig = () => path.join(app.getPath('userData'), 'pluma.json');
function leerConfig() {
  try {
    return JSON.parse(fs.readFileSync(rutaConfig(), 'utf8'));
  } catch {
    return {};
  }
}
const guardarConfig = (cambios) => fs.writeFileSync(rutaConfig(), JSON.stringify({ ...leerConfig(), ...cambios }, null, 2));
const enEspanol = () => /^es/i.test(app.getLocale());

function copiar(origen, destino) {
  fs.mkdirSync(destino, { recursive: true });
  for (const e of fs.readdirSync(origen, { withFileTypes: true })) {
    const [de, a] = [path.join(origen, e.name), path.join(destino, e.name)];
    if (e.isDirectory()) copiar(de, a);
    else fs.writeFileSync(a, fs.readFileSync(de));
  }
}

async function carpetaDeNotas() {
  const elegida = argumento('notas') ?? process.env.PLUMA_NOTAS ?? leerConfig().carpeta;
  if (elegida && fs.existsSync(elegida)) return elegida;
  if (elegida) {
    // Si el disco no está conectado, no se crea una carpeta vacía en su lugar.
    const nueva = await elegirCarpeta(enEspanol() ? `No se encuentra la carpeta ${elegida}` : `Folder not found: ${elegida}`);
    if (!nueva) return null;
    return nueva;
  }
  const carpeta = path.join(app.getPath('documents'), 'Pluma');
  if (!fs.existsSync(carpeta)) copiar(path.join(base, 'ejemplos', enEspanol() ? 'es' : 'en'), carpeta);
  guardarConfig({ carpeta });
  return carpeta;
}

async function elegirCarpeta(titulo) {
  const { filePaths: [carpeta] } = await dialog.showOpenDialog({
    title: titulo ?? (enEspanol() ? 'Carpeta de notas' : 'Notes folder'), properties: ['openDirectory', 'createDirectory'],
  });
  if (carpeta) guardarConfig({ carpeta });
  return carpeta;
}

// Vuelve a la última posición, si esa pantalla sigue conectada. --pantalla=nombre elige un monitor.
function posicion() {
  const pedida = argumento('pantalla')?.toLowerCase();
  const monitor = pedida && screen.getAllDisplays().find((d) => d.label.toLowerCase().includes(pedida));
  if (monitor) {
    const { x, y, width, height } = monitor.workArea;
    const [w, h] = [Math.min(1480, width - 60), Math.min(920, height - 60)];
    return { x: Math.round(x + (width - w) / 2), y: Math.round(y + (height - h) / 2), width: w, height: h };
  }
  const { ventana } = leerConfig();
  if (ventana) {
    const { x, y, width, height } = screen.getDisplayMatching(ventana).workArea;
    if (ventana.x < x + width - 80 && ventana.x + ventana.width > x + 80 && ventana.y >= y - 10 && ventana.y < y + height - 80) return ventana;
  }
  return { width: 1480, height: 920 };
}

let ventana;
let sincronizador;

// Clic derecho: ortografía, cortar, copiar y pegar, en el idioma de la app.
async function menuContextual(webContents, p) {
  const es = await webContents.executeJavaScript('document.documentElement.lang').catch(() => '') === 'es';
  const filas = [];
  if (p.isEditable && p.misspelledWord) {
    for (const x of p.dictionarySuggestions.slice(0, 5)) filas.push({ label: x, click: () => webContents.replaceMisspelling(x) });
    if (!p.dictionarySuggestions.length) filas.push({ label: es ? 'Sin sugerencias' : 'No suggestions', enabled: false });
    filas.push({ label: es ? 'Agregar al diccionario' : 'Add to dictionary', click: () => webContents.session.addWordToSpellCheckerDictionary(p.misspelledWord) }, { type: 'separator' });
  }
  if (p.isEditable) filas.push({ role: 'cut', label: es ? 'Cortar' : 'Cut', enabled: p.editFlags.canCut });
  if (p.isEditable || p.selectionText.trim()) filas.push({ role: 'copy', label: es ? 'Copiar' : 'Copy', enabled: p.editFlags.canCopy });
  if (p.isEditable) {
    filas.push({ role: 'paste', label: es ? 'Pegar' : 'Paste', enabled: p.editFlags.canPaste },
      { role: 'pasteAndMatchStyle', label: es ? 'Pegar sin formato' : 'Paste without formatting', enabled: p.editFlags.canPaste });
  }
  if (filas.length) Menu.buildFromTemplate(filas).popup({ window: ventana });
}

async function abrir() {
  const carpeta = await carpetaDeNotas();
  if (!carpeta) return app.quit();
  sincronizador = process.env.PLUMA_SIN_SUBIR ? null : await prepararSincronizador(carpeta);
  const servidor = crearServidor(carpeta, { sincronizador, rutaPin: path.join(app.getPath('userData'), 'pin.json') });
  // Con un puerto fijo el navegador recuerda el tema entre sesiones. Si está ocupado, sirve cualquiera.
  const escuchar = (puerto) => new Promise((listo, fallo) => servidor.once('error', fallo).listen(puerto, '127.0.0.1', listo));
  await escuchar(43917).catch(() => escuchar(0));
  const origen = `http://127.0.0.1:${servidor.address().port}`;

  ventana = new BrowserWindow({
    ...posicion(), minWidth: 420, minHeight: 480, show: false, backgroundColor: '#04062a', title: 'Pluma Notes',
    icon: path.join(base, 'public', 'icono.png'), titleBarStyle: 'hidden', trafficLightPosition: { x: 16, y: 16 },
    ...(process.platform === 'darwin' ? {} : { titleBarOverlay: { color: '#00000000', symbolColor: '#a0abdf', height: 38 } }),
    webPreferences: { preload: path.join(base, 'electron', 'puente.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true },
  });
  ventana.once('ready-to-show', () => {
    if (argumento('pantalla')) return ventana.showInactive();
    if (leerConfig().maximizada) ventana.maximize();
    return ventana.show();
  });

  const { webContents } = ventana;
  webContents.on('did-change-theme-color', (_, color) => {
    if (!color || process.platform === 'darwin') return;
    const claro = parseInt(color.slice(1, 3), 16) + parseInt(color.slice(3, 5), 16) + parseInt(color.slice(5, 7), 16) > 380;
    ventana.setTitleBarOverlay({ color: '#00000000', symbolColor: claro ? '#33302c' : '#c9d2f5', height: 38 });
  });
  webContents.session.setPermissionRequestHandler((_, permiso, responder) => responder(['clipboard-sanitized-write', 'notifications'].includes(permiso)));
  // Sin efecto en macOS, que usa su propio corrector.
  const idiomas = ['es', 'en-US'].filter((i) => webContents.session.availableSpellCheckerLanguages.includes(i));
  if (idiomas.length) webContents.session.setSpellCheckerLanguages(idiomas);
  webContents.on('context-menu', (_, p) => menuContextual(webContents, p));
  webContents.on('will-navigate', (e, url) => { if (new URL(url).origin !== origen) e.preventDefault(); });
  webContents.setWindowOpenHandler(({ url }) => {
    const { protocol, origin, pathname } = new URL(url);
    if (origin === origen && pathname.startsWith('/archivos/')) {
      const ruta = pathname.slice('/archivos/'.length);
      let partes = ruta;
      try { partes = decodeURIComponent(ruta); } catch { /* un % suelto: la ruta no estaba codificada */ }
      const archivo = path.resolve(carpeta, ...partes.split('/'));
      const relativa = path.relative(carpeta, archivo);
      if (!relativa.startsWith('..') && !path.isAbsolute(relativa) && fs.existsSync(archivo)) {
        // Los programas y scripts adjuntos no se ejecutan: se muestran en su carpeta.
        if (ABRIBLES.has(path.extname(archivo).toLowerCase())) shell.openPath(archivo);
        else shell.showItemInFolder(archivo);
      }
    } else if (origin !== origen && ['https:', 'http:', 'mailto:'].includes(protocol)) shell.openExternal(url);
    return { action: 'deny' };
  });
  // Si se cae el proceso que dibuja la ventana, se vuelve a cargar. Tras varias caídas seguidas, se avisa y se cierra.
  let caidas = [];
  webContents.on('render-process-gone', (_, { reason }) => {
    if (cerrando || reason === 'clean-exit') return;
    caidas = [...caidas.filter((t) => Date.now() - t < 60_000), Date.now()];
    if (caidas.length <= 3) return void setImmediate(() => webContents.reload());
    dialog.showErrorBox('Pluma Notes', enEspanol() ? 'La ventana dejó de funcionar varias veces. Vuelve a abrir la app.' : 'The window stopped working several times. Please open the app again.');
    cerrando = true;
    ventana.destroy();
  });
  ventana.on('close', cerrar);
  await ventana.loadURL(origen);
  return undefined;
}

let cerrando = false;
let reiniciar = false;
async function cerrar(e) {
  e.preventDefault();
  if (cerrando) return;
  cerrando = true;
  const limite = (ms) => new Promise((r) => { setTimeout(() => r(false), ms); });
  const guardado = await Promise.race([ventana.webContents.executeJavaScript('window.plumaGuardar ? window.plumaGuardar() : true').catch(() => false), limite(5000)]);
  if (!guardado) {
    const es = enEspanol();
    const { response } = await dialog.showMessageBox(ventana, {
      type: 'warning', cancelId: 0, defaultId: 0, buttons: es ? ['Volver', 'Salir sin guardar'] : ['Go back', 'Quit without saving'],
      message: es ? 'Hay cambios que no se pudieron guardar.' : 'Some changes could not be saved.',
    });
    if (response === 0) {
      cerrando = reiniciar = false;
      return;
    }
  }
  if (!argumento('pantalla') && !ventana.isMinimized()) guardarConfig({ ventana: ventana.getNormalBounds(), maximizada: ventana.isMaximized() });
  ventana.hide();
  // Alcanza a subir lo último antes de salir; si no hay red, se sube la próxima vez.
  if (sincronizador) await Promise.race([sincronizador.terminar(), limite(15_000)]);
  if (reiniciar) app.relaunch();
  ventana.destroy();
  app.quit();
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (ventana?.isMinimized()) ventana.restore();
    ventana?.focus();
  });
  app.on('window-all-closed', () => app.quit());
  ipcMain.handle('elegir-carpeta', async () => {
    if (await elegirCarpeta()) {
      reiniciar = true;
      ventana.close();
    }
  });
  app.setAppUserModelId('com.betray32.pluma');
  app.whenReady().then(() => {
    Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null);
    return abrir();
  }).catch((e) => {
    dialog.showErrorBox('Pluma Notes', e.message);
    app.exit(1);
  });
}
