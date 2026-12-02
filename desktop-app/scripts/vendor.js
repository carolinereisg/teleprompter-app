// Copia o reconhecimento de gestos (MediaPipe) para dentro do programa,
// para o gesto de mão aberta funcionar sem internet.
const fs = require('fs');
const path = require('path');

const src = path.join(__dirname, '..', 'node_modules', '@mediapipe', 'tasks-vision');
const dst = path.join(__dirname, '..', 'app', 'vendor', 'tasks-vision');
if (!fs.existsSync(src)) {
  console.log('MediaPipe não instalado; o gesto usará a internet.');
  process.exit(0);
}
fs.mkdirSync(path.join(dst, 'wasm'), { recursive: true });
fs.copyFileSync(path.join(src, 'vision_bundle.mjs'), path.join(dst, 'vision_bundle.mjs'));
for (const f of fs.readdirSync(path.join(src, 'wasm'))) {
  fs.copyFileSync(path.join(src, 'wasm', f), path.join(dst, 'wasm', f));
}
console.log('MediaPipe copiado para app/vendor.');
