import { instructions, printPlan, type DraftFile, type OrderFile, type Paper } from '../model'
export const services = { SPIRAL: 'Spiral binding', STAPLE: 'Stapling', LAMINATION: 'Lamination' }
export type Service = keyof typeof services
export type Rate = {
  paper: Paper
  color: OrderFile['colorMode']
  sides: OrderFile['sides']
  basis: 'PAGE' | 'SHEET'
  fromCopies: number
  price: number
}
export type Extra = { service: Service; unit: 'COPY' | 'DOCUMENT' | 'ORDER'; price: number }
export type Pricing = {
  version: number
  card: { rates: Rate[]; extras: Extra[]; urgentFee: number | null; formFee: number }
}
export type PrintSelection = {
  version: number
  urgent: boolean
  contact: string | null
  extras: Record<string, Service[]>
}
export type Item = {
  id?: string
  files?: string[]
  label: string
  available: boolean
  reason?: string | null
  quantity: number
  unitPrice: number
  amount: number
}
export type Estimate = { lines: Item[]; total: number; priced: boolean }
export type Quote = {
  estimate: Estimate
  revised: Estimate | null
  revisionId: string | null
  reason: string | null
  approval: string | null
  approvedAt: string | null
  urgent: boolean
  readyAt: string | null
}
export function estimate(files: DraftFile[], card: Pricing['card'], urgent: boolean): Estimate {
  const lines: Item[] = []
  function add(label: string, quantity: number, unitPrice: number) {
    lines.push({ label, quantity, unitPrice, amount: quantity * unitPrice, available: true })
  }
  files.forEach((f, i) => {
    const plan = printPlan(instructions(f))
    if (!plan) return
    const rate = card.rates
      .filter(
        (r) =>
          r.paper === f.paperSize &&
          r.color === f.colorMode &&
          r.sides === f.sides &&
          r.fromCopies <= f.copies,
      )
      .sort((a, b) => b.fromCopies - a.fromCopies)[0]
    const prefix = 'Document ' + (i + 1) + ' · '
    const sheets = rate?.basis === 'SHEET'
    add(prefix + (sheets ? 'sheets' : 'pages'), sheets ? plan.sheets : plan.pages, rate?.price ?? 0)
    for (const x of card.extras)
      if (x.unit !== 'ORDER' && f.extras?.includes(x.service))
        add(prefix + services[x.service], x.unit === 'COPY' ? f.copies : 1, x.price)
  })
  for (const x of card.extras)
    if (x.unit === 'ORDER' && files.some((f) => f.extras?.includes(x.service)))
      add(services[x.service] + ' · order', 1, x.price)
  if (urgent) add('Urgent service', 1, card.urgentFee ?? 0)
  return { lines, total: lines.reduce((n, l) => n + l.amount, 0), priced: !!card.rates.length }
}
