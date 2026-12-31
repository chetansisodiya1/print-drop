import { useRef, useState, type Ref } from 'react'
import { QRCodeCanvas } from 'qrcode.react'
import {
  ClipboardList,
  Copy as CopyIcon,
  Download,
  ExternalLink,
  Info,
  MapPin,
  Monitor,
  Printer,
} from 'lucide-react'
import { Alert, Copy, Dialog, FeedbackProvider, Logo } from '../components/common'
import { message } from '../api/types'
import type { Shop, ShopLink } from '../model'
import { printPoster } from './print'
import printer from '../assets/printer.webp'
import './poster.css'

type CodeProps = { shop: Shop; link: ShopLink }

function ShopCode({
  name,
  url,
  canvas,
}: {
  name: string
  url: string
  canvas: Ref<HTMLCanvasElement>
}) {
  return (
    <QRCodeCanvas
      title={'QR for ' + name}
      value={url}
      marginSize={4}
      level="M"
      size={1024}
      ref={canvas}
    />
  )
}

function useShopCode(slug: string) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [error, setError] = useState('')
  function png() {
    const data = canvas.current?.toDataURL('image/png')
    if (!data?.startsWith('data:image/png;base64,')) {
      throw new Error('Couldn’t prepare this QR code. Refresh the page and try again.')
    }
    return data
  }
  function download() {
    setError('')
    try {
      const a = document.createElement('a')
      a.href = png()
      a.download = 'PrintDrop-' + slug + '-QR.png'
      document.body.appendChild(a)
      try {
        a.click()
      } finally {
        a.remove()
      }
    } catch (e) {
      setError(message(e))
    }
  }
  return { canvas, png, download, error, setError }
}

export function Poster({ shop, link, close }: CodeProps & { close: () => void }) {
  const code = useShopCode(shop.slug)
  const paper = useRef<HTMLDivElement>(null)
  const [busy, setBusy] = useState(false)
  const url = link.publicUrl
  async function print() {
    if (!url || !paper.current || busy) return
    code.setError('')
    setBusy(true)
    try {
      await printPoster(paper.current, code.png(), shop.name)
    } catch (e) {
      code.setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog className="mode-poster" title="Shop QR code" close={close} busy={busy}>
      <FeedbackProvider>
        <div className="qr-layout">
          <div className="poster-board">
            <div className="counter-poster" ref={paper}>
              <div className="poster-brand">
                <Logo />
                <span aria-hidden="true">
                  <i />
                  <i />
                  <i />
                  <i />
                </span>
              </div>
              <div className="poster-art">
                <span>
                  Scan to
                  <br />
                  get started
                </span>
                <img src={printer} alt="" />
              </div>
              <div className="poster-intro">Print documents or get help with a form.</div>
              <div className="poster-code">
                {url ? (
                  <ShopCode name={shop.name} url={url} canvas={code.canvas} />
                ) : (
                  <div className="preview-only">
                    <Monitor size={29} />
                    <strong>This computer only</strong>
                    <span>Public HTTPS required</span>
                  </div>
                )}
              </div>
              <div className="poster-shop">{shop.name}</div>
              {shop.address && (
                <div className="poster-address">
                  <MapPin size={14} />
                  {shop.address}
                </div>
              )}
              {url && <div className="poster-href">{url}</div>}
            </div>
          </div>
          <div className="poster-actions">
            <h3>One QR for both services</h3>
            <div className="poster-service">
              <span>
                <Printer size={21} />
              </span>
              <div>
                <strong>Print documents</strong>
                <p>Choose pages, copies and paper.</p>
              </div>
            </div>
            <div className="poster-service">
              <span>
                <ClipboardList size={21} />
              </span>
              <div>
                <strong>Online form filling</strong>
                <p>Check requirements and send a PDF.</p>
              </div>
            </div>
            <div className="panel-tip">
              <Info size={17} />
              {url
                ? 'Display this poster at the counter. Customers get payment details on their private order page.'
                : 'This link opens on this computer. A public HTTPS address is needed to download or print a scannable QR code.'}
            </div>
            {code.error && <Alert>{code.error}</Alert>}
            {url ? (
              <button
                type="button"
                className="btn primary full"
                disabled={busy}
                onClick={() => void print()}
              >
                <Printer size={17} />
                {busy ? 'Preparing poster…' : 'Print poster'}
              </button>
            ) : (
              <a className="btn primary full" href={link.href} target="_blank" rel="noreferrer">
                <ExternalLink size={16} />
                Open local shop
              </a>
            )}
            <div className="poster-controls">
              {url && (
                <button
                  type="button"
                  className="btn outline"
                  disabled={busy}
                  onClick={code.download}
                >
                  <Download size={16} />
                  Download QR
                </button>
              )}
              <Copy
                label={url ? 'Shop link' : 'Local link'}
                className="btn outline"
                value={url ?? new URL(link.href, location.origin).href}
              >
                <CopyIcon size={15} />
                {url ? 'Copy shop link' : 'Copy local link'}
              </Copy>
            </div>
            {url && (
              <a className="textlink" href={link.href} target="_blank" rel="noreferrer">
                <ExternalLink size={15} />
                View shop page
              </a>
            )}
          </div>
        </div>
      </FeedbackProvider>
    </Dialog>
  )
}
