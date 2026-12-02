import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';

const APP_DIR = import.meta.dirname;
const SRC = path.join(APP_DIR, 'src');
const DIST = path.join(APP_DIR, 'dist');

async function run() {
  fs.mkdirSync(DIST, { recursive: true });
  const jsOut = await build({
    entryPoints: [path.join(SRC, 'main.js')],
    bundle: true,
    minify: true,
    format: 'esm',
    target: ['es2022'],
    write: false
  });
  const jsCode = jsOut.outputFiles[0].text;
  const cssCode = fs.readFileSync(path.join(SRC, 'styles.css'), 'utf8');

  const html = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Rocketbot Studio Inspector</title>
<style>${cssCode}</style>
</head>
<body>
<div id="app"></div>
<script type="module">${jsCode.replace(/<\/script>/gi, '<\\/script>')}</script>
</body>
</html>
`;

  const outFile = path.join(DIST, 'index.html');
  fs.writeFileSync(outFile, html, 'utf8');
  const kb = (Buffer.byteLength(html, 'utf8') / 1024).toFixed(1);
  process.stdout.write(`Visualizador compilado: ${outFile} (${kb} KB)\n`);
}

run().catch((err) => {
  process.stderr.write(`${err.stack || err.message}\n`);
  process.exit(1);
});
