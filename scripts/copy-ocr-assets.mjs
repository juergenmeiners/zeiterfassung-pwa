// Kopiert die Dateien für die Offline-Texterkennung (Tesseract) nach public/ocr,
// damit sie vom eigenen Server kommen statt von einem CDN. Läuft vor dev und build.
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const pkgDir = (name) => dirname(require.resolve(`${name}/package.json`));
const out = join(process.cwd(), 'public', 'ocr');
mkdirSync(out, { recursive: true });

const files = [
  [join(pkgDir('tesseract.js'), 'dist', 'worker.min.js'), 'worker.min.js'],
  [join(pkgDir('tesseract.js-core'), 'tesseract-core-lstm.wasm.js'), 'tesseract-core-lstm.wasm.js'],
  [join(pkgDir('tesseract.js-core'), 'tesseract-core-simd-lstm.wasm.js'), 'tesseract-core-simd-lstm.wasm.js'],
  [join(pkgDir('@tesseract.js-data/deu'), '4.0.0_best_int', 'deu.traineddata.gz'), 'deu.traineddata.gz'],
];
for (const [from, name] of files) copyFileSync(from, join(out, name));
console.log(`OCR-Dateien nach ${out} kopiert`);
