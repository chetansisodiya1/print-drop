import { useState } from 'react'
import { Download, FileText, PanelLeft, Wrench } from 'lucide-react'
import { downloadAsset } from '../api/assets'
import { Dialog } from '../components/common'
import { bytes, plural } from '../model'
import { Workbench } from '../tools/DocumentTools'
import { Preview, TaskStatus, useJob, useUrl } from '../tools/controls'
import type { Source } from '../tools/files'
import type { FileNote, View } from './model'

export function ReceivedFiles({ v, path, staff }: { v: View; path: string; staff: boolean }) {
  if (!v.documents.length) return null
  return (
    <section className="received-files">
      <h2>{staff ? 'Received documents' : 'Sent documents'}</h2>
      {v.documents.map((file) => (
        <Document
          key={file.slot}
          file={file}
          title={
            v.details?.applicant
              ? (v.form.documents.find((d) => d.slot === file.slot)?.label ?? file.name)
              : 'Documents.pdf'
          }
          path={
            staff
              ? path + '/documents/' + encodeURIComponent(file.slot) + '/download-link'
              : undefined
          }
        />
      ))}
    </section>
  )
}

function Document({ file, title, path }: { file: FileNote; title: string; path?: string }) {
  const [source, show] = useState<Source>()
  const [page, changePage] = useState(1)
  const [tools, showTools] = useState(false)
  const [beside, keepBeside] = useState(false)
  const job = useJob()
  const url = useUrl(source?.file)
  function preview() {
    if (!path || job.progress) return
    void job.run(
      'Opening document…',
      async ({ signal }): Promise<Source> => {
        const blob = await downloadAsset(path, signal)
        if (blob.size !== file.sizeBytes || blob.type !== file.contentType)
          throw Error('The file changed. Refresh the request.')
        const data = new File([blob], file.name, { type: file.contentType })
        if (file.contentType === 'application/pdf')
          return { type: file.contentType, file: data, pages: file.pageCount }
        const { inspect } = await import('../tools/files')
        return inspect(data, signal)
      },
      show,
    )
  }
  return (
    <>
      <div className="received-file">
        <span className="form-symbol">
          <FileText size={19} />
        </span>
        <div>
          <b>{title}</b>
          <small>
            {file.name !== title && file.name + ' · '}
            {plural(file.pageCount, 'page')} · {bytes(file.sizeBytes)}
          </small>
        </div>
        {path && (
          <button
            className="btn outline small"
            disabled={!!job.progress}
            onClick={() => (source ? keepBeside(false) : preview())}
          >
            {source && beside
              ? 'Expand'
              : file.contentType === 'application/pdf'
                ? 'Open PDF'
                : 'Preview'}
          </button>
        )}
      </div>
      <TaskStatus job={job} />
      {source && beside && (
        <div className="inline-document">
          <Preview source={source} label="Attached document" page={page} change={changePage} />
          <button
            className="textlink"
            onClick={() => {
              keepBeside(false)
              show(undefined)
              changePage(1)
            }}
          >
            Close preview
          </button>
        </div>
      )}
      {source && !beside && (
        <Dialog
          title={tools ? 'Document tools' : title}
          className="dt-dialog"
          close={() => {
            show(undefined)
            showTools(false)
            changePage(1)
          }}
        >
          <div className="pd-stack">
            {tools ? (
              <>
                <button className="textlink" onClick={() => showTools(false)}>
                  Back to preview
                </button>
                <Workbench file={source.file} />
              </>
            ) : (
              <>
                <Preview source={source} page={page} change={changePage} label="Document preview" />
                <div className="fa-actions">
                  <a className="btn primary" download={source.file.name} href={url}>
                    <Download size={15} />
                    Save a copy
                  </a>
                  <button type="button" className="btn outline" onClick={() => keepBeside(true)}>
                    <PanelLeft size={16} /> Keep on request
                  </button>
                  <button type="button" className="btn outline" onClick={() => showTools(true)}>
                    <Wrench size={15} />
                    Document tools
                  </button>
                </div>
              </>
            )}
          </div>
        </Dialog>
      )}
    </>
  )
}
