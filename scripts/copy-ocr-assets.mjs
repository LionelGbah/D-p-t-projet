// Copie les fichiers de lecture de photos (OCR) dans public/ocr pour qu'ils soient servis
// par le site lui-même : aucun service extérieur n'est appelé quand on scanne un appareil.
import { copyFileSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const require = createRequire(import.meta.url)
const out = join(process.cwd(), 'public', 'ocr')
mkdirSync(out, { recursive: true })
const core = dirname(require.resolve('tesseract.js-core/package.json'))
const tjs = dirname(require.resolve('tesseract.js/package.json'))
const eng = dirname(require.resolve('@tesseract.js-data/eng/package.json'))
const files = [
  [join(tjs, 'dist', 'worker.min.js'), 'worker.min.js'],
  ...['tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js']
    .map((f) => [join(core, f), f]),
  [join(eng, '4.0.0_best_int', 'eng.traineddata.gz'), 'eng.traineddata.gz'],
]
for (const [from, to] of files) copyFileSync(from, join(out, to))
console.log(`OCR : ${files.length} fichiers copiés dans public/ocr`)
