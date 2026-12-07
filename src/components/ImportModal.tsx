import { CheckCircle2, Download, FileUp } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { csvToObjects, toIsoDate } from '../lib/csv'
import type { ImportError } from '../lib/types'
import { Button, ErrorBox, Modal, Table } from './ui'

interface Report { lines: number; errors: ImportError[] }

/**
 * Import CSV en deux temps : vérification complète côté serveur (rien n'est écrit),
 * puis import « tout ou rien » une fois toutes les lignes correctes.
 */
export function ImportModal<R extends Report>({ title, intro, columns, aliases, dateColumns = [], template, templateName, run, summary, onClose, onDone }: {
  title: string
  intro: ReactNode
  columns: string[]
  aliases: Record<string, string>
  dateColumns?: string[]
  template: string
  templateName: string
  run: (rows: Record<string, string>[], dryRun: boolean) => Promise<R>
  summary: (r: R, done: boolean) => ReactNode
  onClose: () => void
  onDone: () => void
}) {
  const [file, setFile] = useState<string | null>(null)
  const [rows, setRows] = useState<Record<string, string>[] | null>(null)
  const [unknown, setUnknown] = useState<string[]>([])
  const [report, setReport] = useState<R | null>(null)
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const downloadTemplate = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob(['﻿' + template], { type: 'text/csv;charset=utf-8' }))
    a.download = templateName; a.click(); URL.revokeObjectURL(a.href)
  }
  const pick = async (f: File | undefined) => {
    if (!f) return
    setError(null); setReport(null); setDone(false); setFile(f.name)
    try {
      const parsed = csvToObjects(await f.text(), aliases, columns)
      const data = parsed.rows.map((r) => { const x = { ...r }; for (const c of dateColumns) if (x[c]) x[c] = toIsoDate(x[c]); return x })
      if (!data.length) throw new Error("Aucune ligne trouvée : vérifiez que la première ligne contient les noms de colonnes.")
      setRows(data); setUnknown(parsed.unknown)
      setBusy(true)
      setReport(await run(data, true))
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  const doImport = async () => {
    if (!rows) return
    setBusy(true); setError(null)
    try { setReport(await run(rows, false)); setDone(true) } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  return (
    <Modal open onClose={done ? onDone : onClose} title={title} wide>
      <div className="space-y-4">
        <div className="text-sm text-slate-600">{intro}</div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={downloadTemplate}><Download size={16} />Modèle CSV</Button>
          {!done && (
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-brand-700">
              <FileUp size={16} />{file ? 'Choisir un autre fichier' : 'Choisir le fichier CSV'}
              <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = '' }} />
            </label>
          )}
          {file && <span className="text-sm text-slate-500">{file}{rows && ` · ${rows.length} ligne(s)`}</span>}
        </div>
        {unknown.length > 0 && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">Colonnes ignorées : {unknown.join(', ')}</p>}
        <ErrorBox message={error} />
        {busy && <p className="text-sm text-slate-500">{done ? 'Import…' : 'Vérification…'}</p>}
        {report && (
          <div className="space-y-3">
            <div className={done ? 'rounded-xl bg-emerald-50 p-4' : 'rounded-xl bg-slate-50 p-4'}>
              {done && <div className="mb-1 flex items-center gap-2 font-semibold text-emerald-800"><CheckCircle2 size={18} />Import terminé</div>}
              {summary(report, done)}
            </div>
            {report.errors.length > 0 && (
              <>
                <p className="text-sm font-medium text-red-700">{report.errors.length} ligne(s) à corriger dans le fichier avant l'import (rien n'a été enregistré) :</p>
                <div className="max-h-64 overflow-y-auto rounded-xl border border-slate-200">
                  <Table head={['Ligne', 'Problème']}>
                    {report.errors.slice(0, 200).map((e, i) => (
                      <tr key={i}><td className="tabular px-4 py-2">{e.line}</td><td className="px-4 py-2 text-sm">{e.message}</td></tr>
                    ))}
                  </Table>
                </div>
              </>
            )}
          </div>
        )}
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          {done ? <Button onClick={onDone}>Fermer</Button> : (
            <>
              <Button variant="secondary" onClick={onClose}>Annuler</Button>
              <Button disabled={busy || !report || report.errors.length > 0} onClick={doImport}>Importer</Button>
            </>
          )}
        </div>
      </div>
    </Modal>
  )
}
