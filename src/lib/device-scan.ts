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
  /** IMEI lus juste après une étiquette « IMEI2 » : toujours rangés en second */
  secondary?: string[]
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
  [/natural\s*titan|titane\s*naturel/i, 'Titane naturel'],
  [/black\s*titan|titane\s*noir/i, 'Titane noir'],
  [/white\s*titan|titane\s*blanc/i, 'Titane blanc'],
  [/blue\s*titan|titane\s*bleu/i, 'Titane bleu'],
  [/desert\s*titan|titane\s*d[ée]sert/i, 'Titane désert'],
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

  // « IMEI2 35… » : repérer quel numéro suit l'étiquette du 2e IMEI
  const secondary = imeis.filter((im) => {
    const at = digits.search(new RegExp(im.split('').join('[ \\t-]?')))
    return at > 0 && /IME\S?\s*[2Z]\W{0,3}$/i.test(digits.slice(Math.max(0, at - 12), at))
  })
  for (const b of barcodes.map((x) => x.trim())) if (/^IMEI2:?/i.test(b)) secondary.push(b.replace(/\D/g, ''))
  imeis.sort((a, b) => Number(secondary.includes(a)) - Number(secondary.includes(b)))
  return { imeis, secondary, serialNumber, model: model?.replace(/\s+/g, ' ').trim() ?? null, storage, color, productBarcode }
}

/** Fusionne les lectures de plusieurs photos d'un même appareil. */
export function mergeScans(scans: DeviceScan[]): DeviceScan {
  const secondary = [...new Set(scans.flatMap((s) => s.secondary ?? []))]
  const imeis = [...new Set(scans.flatMap((s) => s.imeis))]
    .sort((a, b) => Number(secondary.includes(a)) - Number(secondary.includes(b)))
  const pick = <K extends keyof DeviceScan>(k: K) => scans.map((s) => s[k]).find(Boolean) ?? null
  const serials = scans.map((s) => s.serialNumber).filter(Boolean) as string[]
  // L'OCR coupe parfois le dernier caractère : on garde la lecture la plus longue
  const serialNumber = serials.sort((a, b) => b.length - a.length)[0] ?? null
  return { imeis, secondary, serialNumber, model: pick('model') as string | null,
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

/**
 * Prépare la photo : texte à une taille confortable pour l'OCR (grand côté ≈ 2400 px,
 * on agrandit les petites photos), gris contrasté, et redressée de `angle` degrés.
 */
function toCanvas(bmp: ImageBitmap, angle = 0, side = 2400) {
  const k = side / Math.max(bmp.width, bmp.height)
  const w = Math.round(bmp.width * k), h = Math.round(bmp.height * k)
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h)
  ctx.filter = 'grayscale(1) contrast(1.3)'
  ctx.imageSmoothingQuality = 'high'
  ctx.translate(w / 2, h / 2); ctx.rotate((angle * Math.PI) / 180)
  ctx.drawImage(bmp, -w / 2, -h / 2, w, h)
  return c
}

let ocrWorker: Promise<import('tesseract.js').Worker> | null = null
function getOcr() {
  ocrWorker ??= import('tesseract.js').then(({ createWorker }) => createWorker('eng', 1, {
    workerPath: '/ocr/worker.min.js', corePath: '/ocr/', langPath: '/ocr', gzip: true,
  }))
  return ocrWorker
}

async function readBarcodesFrom(img: Blob | ImageData): Promise<string[]> {
  const [{ readBarcodes, prepareZXingModule }, { default: wasmUrl }] = await Promise.all([
    import('zxing-wasm/reader'), import('zxing-wasm/reader/zxing_reader.wasm?url'),
  ])
  prepareZXingModule({ overrides: { locateFile: (p: string) => (p.endsWith('.wasm') ? wasmUrl : p) } })
  const res = await readBarcodes(img, { tryHarder: true, tryRotate: true, maxNumberOfSymbols: 12,
    formats: ['Code128', 'Code39', 'EAN13', 'UPCA', 'DataMatrix', 'QRCode'] })
  return res.filter((r) => r.isValid).map((r) => r.text)
}

/** Une photo prise à la main est rarement droite : on essaie quelques angles jusqu'à trouver un IMEI. */
// Essais successifs : mode « texte dispersé » (11), adapté aux étiquettes pleines de codes-barres,
// puis mode « colonnes » (4) ; et, si la photo est penchée, quelques angles de redressement.
const TRIES: [psm: string, angle: number][] = [['11', 0], ['4', 0], ['11', 2], ['11', -2], ['4', 2], ['4', -2], ['11', 4], ['11', -4], ['11', 7], ['11', -7]]
const firstHit = (tries: DeviceScan[]) => tries.findIndex((t) => t.imeis.length)

async function scanOne(file: Blob, step: (msg: string) => void): Promise<DeviceScan> {
  const bmp = await createImageBitmap(file)
  try {
    step('Lecture des codes-barres…')
    const barcodes = await readBarcodesFrom(file).catch(() => [] as string[])
    const worker = await getOcr()
    const tries: DeviceScan[] = []
    for (const [i, [psm, angle]] of TRIES.entries()) {
      step(i === 0 ? 'Lecture du texte…' : `Lecture approfondie (${i}/${TRIES.length - 1})…`)
      await worker.setParameters({ tessedit_pageseg_mode: psm as never })
      const canvas = toCanvas(bmp, angle)
      const extra = i > 0 && barcodes.length === 0
        ? await readBarcodesFrom(canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)).catch(() => [] as string[])
        : []
      const { data } = await worker.recognize(canvas)
      const scan = parseDeviceText(data.text, [...barcodes, ...extra])
      tries.push(scan)
      const m = mergeScans(tries)
      // Arrêt dès que l'essentiel est lu ; sinon (2e IMEI, modèle) au plus deux essais de plus
      if ((m.imeis.length >= 2 && m.model) || (m.imeis.length && tries.length - firstHit(tries) > 2)) break
    }
    return mergeScans(tries)
  } finally { bmp.close() }
}

/** Lit une ou plusieurs photos d'un même appareil. */
export async function scanDevicePhotos(files: Blob[], onStep?: (msg: string) => void): Promise<DeviceScan> {
  const scans: DeviceScan[] = []
  for (const [i, f] of files.entries()) {
    const n = files.length > 1 ? `Photo ${i + 1}/${files.length} — ` : ''
    scans.push(await scanOne(f, (m) => onStep?.(n + m)))
  }
  return mergeScans(scans)
}
