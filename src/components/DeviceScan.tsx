import { Camera, CheckCircle2, Loader2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { scanDevicePhotos, scanToLines, type DeviceScan } from '../lib/device-scan'
import { Button } from './ui'

/**
 * Bouton « Photo de la boîte » : ouvre l'appareil photo (ou la galerie), lit les photos
 * et renvoie l'appareil détecté. Plusieurs photos d'un même appareil peuvent être choisies
 * d'un coup (dos de la boîte + écran Informations du téléphone).
 */
export function DeviceScanButton({ onScan, label = 'Photo de la boîte / des infos' }: { onScan: (scan: DeviceScan) => void; label?: string }) {
  const input = useRef<HTMLInputElement>(null)
  const [step, setStep] = useState<string | null>(null)
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)

  const run = async (files: FileList | null) => {
    if (!files?.length) return
    setResult(null)
    try {
      const scan = await scanDevicePhotos([...files], setStep)
      const lines = scanToLines(scan)
      const info = [scan.model, scan.storage, scan.color].filter(Boolean).join(' · ')
      if (!lines.length) {
        setResult({ ok: false, text: `Aucun IMEI lisible${info ? ` (lu : ${info})` : ''}. Reprenez la photo de plus près, bien à plat, sans reflet, ou saisissez l'IMEI à la main.` })
      } else {
        setResult({ ok: true, text: `${info ? `${info} — ` : ''}${lines.length > 1 ? `${lines.length} appareils lus` : `lu : ${lines[0]}`}${lines.length > 1 ? '. Vérifiez la liste.' : ''}` })
      }
      onScan(scan)
    } catch {
      setResult({ ok: false, text: 'Impossible de lire cette photo. Réessayez ou saisissez l\'IMEI à la main.' })
    } finally {
      setStep(null)
      if (input.current) input.current.value = ''
    }
  }

  return (
    <div className="space-y-2">
      <input ref={input} type="file" accept="image/*" capture="environment" multiple hidden
        data-testid="device-photo" onChange={(e) => run(e.target.files)} />
      <Button type="button" variant="secondary" className="w-full" disabled={!!step} onClick={() => input.current?.click()}>
        {step ? <Loader2 size={16} className="animate-spin" /> : <Camera size={16} />}{step ?? label}
      </Button>
      {result && (
        <p className={result.ok ? 'flex items-start gap-1.5 rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-800' : 'rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800'}>
          {result.ok && <CheckCircle2 size={14} className="mt-0.5 shrink-0" />}{result.text}
        </p>
      )}
    </div>
  )
}
