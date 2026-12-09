/**
 * Lecture d'appareils à partir de photos : dos de la boîte (codes-barres + texte)
 * ou écran « Réglages → Général → Informations » du téléphone.
 *
 * Tout se passe dans le navigateur : codes-barres avec zxing-wasm, texte avec Tesseract.
 * Les fichiers nécessaires sont servis par le site (public/ocr), rien ne part chez un tiers.
 */
import type { VariantStock } from './types'

export interface DeviceScan {
  imeis: string[]
  serialNumber: string | null
  model: string | null
  storage: string | null
  color: string | null
  /** Code EAN/UPC du produit lu sur la boîte */
  productBarcode: string | null
}

/** Contrôle de Luhn : un IMEI valide a 15 chiffres et une clé correcte. */
export function isValidImei(s: string) {
  if (!/^\d{15}$/.test(s)) return false
  let sum = 0
  for (let i = 0; i < 15; i++) {
    let d = Number(s[i])
    if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9 }
    sum += d
  }
  return sum % 10 === 0
}

const COLORS: [RegExp, string][] = [
  [/natural titanium|titane naturel/i, 'Titane naturel'],
  [/black titanium|titane noir/i, 'Titane noir'],
  [/white titanium|titane blanc/i, 'Titane blanc'],
  [/blue titanium|titane bleu/i, 'Titane bleu'],
  [/desert titanium|titane d[ée]sert/i, 'Titane désert'],
  [/deep purple|violet intense/i, 'Violet intense'],
  [/space gr[ae]y|gris sid[ée]ral/i, 'Gris sidéral'],
  [/sierra blue|bleu alpin/i, 'Bleu alpin'],
  [/pacific blue|bleu pacifique/i, 'Bleu pacifique'],
  [/alpine green|vert alpin/i, 'Vert alpin'],
  [/starlight|lumi[èe]re stellaire/i, 'Lumière stellaire'],
  [/midnight|minuit/i, 'Minuit'],
  [/graphite/i, 'Graphite'],
  [/\b(black|noir)\b/i, 'Noir'],
  [/\b(white|blanc)\b/i, 'Blanc'],
  [/\b(blue|bleu)\b/i, 'Bleu'],
  [/\b(purple|violet|mauve)\b/i, 'Violet'],
  [/\b(red|rouge)\b/i, 'Rouge'],
  [/\b(green|vert)\b/i, 'Vert'],
  [/\b(pink|rose)\b/i, 'Rose'],
  [/\b(yellow|jaune)\b/i, 'Jaune'],
  [/\b(gold|or)\b/i, 'Or'],
  [/\b(silver|argent)\b/i, 'Argent'],
]

/** Extrait IMEI, numéro de série, modèle, capacité et couleur d'un texte lu (codes-barres + OCR). */
export function parseDeviceText(text: string, barcodes: string[] = []): DeviceScan {
  const imeis: string[] = []
  const add = (s: string) => { if (isValidImei(s) && !imeis.includes(s)) imeis.push(s) }
  let productBarcode: string | null = null
  let serialNumber: string | null = null

  for (const b of barcodes) {
    const v = b.trim().replace(/^IMEI:?/i, '')
    if (/^\d{15}$/.test(v)) add(v)
    else if (/^\d{12,13}$/.test(v)) productBarcode ??= v
    else if (/^S?[A-Z0-9]{10,12}$/i.test(v) && /[A-Z]/i.test(v) && /\d/.test(v)) serialNumber ??= v.replace(/^S(?=[A-Z0-9]{10,12}$)/i, '').toUpperCase()
  }

  // L'OCR confond parfois O/o et 0, I/l et 1 au milieu des chiffres
  const digits = text.replace(/(?<=\d[\s]?)[Oo](?=[\s]?\d)/g, '0').replace(/(?<=\d[\s]?)[Il|](?=[\s]?\d)/g, '1')
  // Recherche à chaque début de nombre (correspondances qui se chevauchent) : sur l'écran Informations,
  // « IMEI2 35 467811 234568 6 » ne doit pas être lu à partir du « 2 » de « IMEI2 ».
  for (const m of digits.matchAll(/(?<![\dA-Za-z])(?=((?:\d[ \t-]?){14}\d))/g)) add(m[1].replace(/\D/g, ''))

  if (!serialNumber) {
    const m = text.match(/(?:serial(?: no\.?| number)?|num[ée]ro de s[ée]rie|\(S\))\s*[:.]?\s*([A-Z0-9]{8,14})/i)
    if (m && /\d/.test(m[1]) && /[A-Z]/i.test(m[1])) serialNumber = m[1].toUpperCase()
  }

  const cap = text.match(/\b(\d{2,4}|1|2)\s?(GB|Go|G0|TB|To)\b/i)
  const storage = cap ? `${cap[1]} ${/^t/i.test(cap[2]) ? 'To' : 'Go'}` : null

  const model =
    text.match(/iPhone\s?(?:\d{1,2}|SE|X[RS]?)(?:\s?(?:Pro\s?Max|Pro|Plus|Max|mini|e))?/i)?.[0]
    ?? text.match(/Galaxy\s?[A-Z]\d{1,3}\s?(?:Ultra|Plus|\+|FE)?/i)?.[0]
    ?? text.match(/(?:Redmi|Tecno|Infinix|itel|Pixel|Xiaomi|Oppo|Vivo|Huawei|Honor)\s?[A-Z0-9][A-Za-z0-9 ]{0,14}?(?=\s{2}|\n|$|,)/i)?.[0]
    ?? null

  const color = COLORS.find(([re]) => re.test(text))?.[1] ?? null

  return { imeis, serialNumber, model: model?.replace(/\s+/g, ' ').trim() ?? null, storage, color, productBarcode }
}

/** Fusionne les lectures de plusieurs photos d'un même appareil. */
export function mergeScans(scans: DeviceScan[]): DeviceScan {
  const imeis = [...new Set(scans.flatMap((s) => s.imeis))]
  const pick = <K extends keyof DeviceScan>(k: K) => scans.map((s) => s[k]).find(Boolean) ?? null
  return { imeis, serialNumber: pick('serialNumber') as string | null, model: pick('model') as string | null,
    storage: pick('storage') as string | null, color: pick('color') as string | null, productBarcode: pick('productBarcode') as string | null }
}

const norm = (s: string | null | undefined) => (s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '')

/** Trouve le produit du catalogue qui correspond à la lecture (code-barres, sinon modèle + capacité + couleur). */
export function matchVariant(scan: DeviceScan, variants: VariantStock[]): VariantStock | null {
  if (scan.productBarcode) {
    const byCode = variants.find((v) => v.barcode && v.barcode.replace(/^0+/, '') === scan.productBarcode!.replace(/^0+/, ''))
    if (byCode) return byCode
  }
  if (!scan.model) return null
  const model = norm(scan.model)
  const num = (s: string | null) => s?.match(/\d+/)?.[0] ?? null
  let best: { v: VariantStock; score: number } | null = null
  for (const v of variants) {
    if (!v.isSerialized) continue
    const name = norm(v.productName)
    // le nom du produit doit correspondre exactement au modèle (« iPhone 13 » ≠ « iPhone 13 Pro »)
    if (name !== model && name !== norm(`${v.brand ?? ''}${v.productName}`) && name.replace(/^apple/, '') !== model) continue
    let score = 10
    if (scan.storage && v.storage) score += num(scan.storage) === num(v.storage) ? 5 : -20
    if (scan.color && v.color) score += norm(scan.color) === norm(v.color) ? 3 : -2
    if (!best || score > best.score) best = { v, score }
  }
  return best && best.score > 0 ? best.v : null
}

/** Ligne à ajouter dans la zone IMEI : « IMEI1 IMEI2 » ou le numéro de série. */
export function scanToLines(scan: DeviceScan): string[] {
  if (scan.imeis.length === 0) return scan.serialNumber ? [scan.serialNumber] : []
  if (scan.imeis.length <= 2) return [scan.imeis.join(' ')]
  return scan.imeis // plusieurs boîtes sur la même photo : un appareil par IMEI
}

/** Ajoute les lignes lues à la zone IMEI sans doublon. */
export function appendScanLines(current: string, scan: DeviceScan) {
  const existing = current.split('\n').map((l) => l.trim()).filter(Boolean)
  const known = new Set(existing.flatMap((l) => l.split(/[\s,;]+/)))
  const fresh = scanToLines(scan).filter((l) => !l.split(' ').some((x) => known.has(x)))
  return [...existing, ...fresh].join('\n')
}

async function toCanvas(file: Blob, maxSide = 2000) {
  const bmp = await createImageBitmap(file)
  const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k)
  const ctx = c.getContext('2d')!
  ctx.filter = 'grayscale(1) contrast(1.3)'
  ctx.drawImage(bmp, 0, 0, c.width, c.height)
  bmp.close()
  return c
}

let ocrWorker: Promise<import('tesseract.js').Worker> | null = null
function getOcr() {
  ocrWorker ??= import('tesseract.js').then(({ createWorker }) => createWorker('eng', 1, {
    workerPath: '/ocr/worker.min.js', corePath: '/ocr/', langPath: '/ocr', gzip: true,
  }))
  return ocrWorker
}

async function readBarcodesFrom(file: Blob): Promise<string[]> {
  const [{ readBarcodes, prepareZXingModule }, { default: wasmUrl }] = await Promise.all([
    import('zxing-wasm/reader'), import('zxing-wasm/reader/zxing_reader.wasm?url'),
  ])
  prepareZXingModule({ overrides: { locateFile: (p: string) => (p.endsWith('.wasm') ? wasmUrl : p) } })
  const res = await readBarcodes(file, { tryHarder: true, maxNumberOfSymbols: 12,
    formats: ['Code128', 'Code39', 'EAN13', 'UPCA', 'DataMatrix', 'QRCode'] })
  return res.filter((r) => r.isValid).map((r) => r.text)
}

/** Lit une ou plusieurs photos d'un même appareil. */
export async function scanDevicePhotos(files: Blob[], onStep?: (msg: string) => void): Promise<DeviceScan> {
  const scans: DeviceScan[] = []
  for (const [i, f] of files.entries()) {
    const n = files.length > 1 ? ` (${i + 1}/${files.length})` : ''
    onStep?.(`Lecture des codes-barres${n}…`)
    const barcodes = await readBarcodesFrom(f).catch(() => [] as string[])
    onStep?.(`Lecture du texte${n}…`)
    const worker = await getOcr()
    const { data } = await worker.recognize(await toCanvas(f))
    scans.push(parseDeviceText(data.text, barcodes))
  }
  return mergeScans(scans)
}
