// Copia para dentro do programa as bibliotecas que rodam no computador:
// - MediaPipe (gesto de mão aberta)
// - transformers.js + ONNX Runtime (transcrição com Whisper)
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const vendor = path.join(root, 'app', 'vendor');

function copy(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
}

const mp = path.join(root, 'node_modules', '@mediapipe', 'tasks-vision');
if (fs.existsSync(mp)) {
  copy(path.join(mp, 'vision_bundle.mjs'), path.join(vendor, 'tasks-vision', 'vision_bundle.mjs'));
  for (const f of fs.readdirSync(path.join(mp, 'wasm'))) copy(path.join(mp, 'wasm', f), path.join(vendor, 'tasks-vision', 'wasm', f));
  console.log('MediaPipe copiado.');
}

const tf = path.join(root, 'node_modules', '@huggingface', 'transformers', 'dist');
if (fs.existsSync(tf)) {
  for (const f of fs.readdirSync(tf)) {
    if (f === 'transformers.min.js' || /^ort-wasm.*\.(mjs|wasm)$/.test(f)) copy(path.join(tf, f), path.join(vendor, 'transformers', f));
  }
  console.log('transformers.js copiado.');
}
