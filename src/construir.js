// Empaqueta la interfaz (cliente/) en public/dist. Tarda menos de un segundo.
import { build } from 'esbuild';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const base = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export async function construir() {
  const { version } = JSON.parse(await fs.readFile(path.join(base, 'package.json'), 'utf8'));
  const salida = path.join(base, 'public', 'dist');
  await fs.rm(salida, { recursive: true, force: true });
  await build({
    entryPoints: ['app', 'markdown'].map((n) => path.join(base, 'cliente', `${n}.js`)),
    outdir: salida, bundle: true, splitting: true, format: 'esm', minify: true, define: { VERSION: JSON.stringify(version) }, target: 'es2022', logLevel: 'warning',
  });
  await fs.copyFile(
    path.join(base, 'node_modules/@fontsource-variable/mona-sans/files/mona-sans-latin-wdth-normal.woff2'),
    path.join(salida, 'mona.woff2'),
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await construir();
