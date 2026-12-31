import { release, renderPage, withPdf, type Job } from '../tools/files'

export type Suggestion = { label: string; page: number; context: string }
export type NoticeScan = {
  found: Suggestion[]
  pages: number
  firstScan?: number
  limited: boolean
}

// These are search terms, never evidence that an item is required or should be uploaded.
const mentions: [string, RegExp][] = [
  [
    'Recent photograph',
    /\b(?:passport[- ]size[d]? (?:colour )?photo|photograph|recent photo|scanned photo)\b|फोटोग्राफ|पासपोर्ट साइज फोटो/i,
  ],
  ['Signature', /\b(?:scanned |applicant.s |candidate.s )?signature\b|हस्ताक्षर/i],
  [
    'Class 10 marksheet',
    /\b(?:class (?:x|10)|10th|matriculation|high school) (?:mark ?sheet|certificate)\b|(?:दसवीं|10वीं|हाई स्कूल) की अंकसूची/i,
  ],
  [
    'Class 12 marksheet',
    /\b(?:class (?:xii|12)|12th|higher secondary) (?:mark ?sheet|certificate)\b|(?:बारहवीं|12वीं|हायर सेकेंडरी) की अंकसूची/i,
  ],
  [
    'Degree certificate',
    /\b(?:graduate|graduation|degree|provisional degree) certificate\b|उपाधि प्रमाण/i,
  ],
  ['Income certificate', /\bincome certificate\b|आय प्रमाण/i],
  ['Caste certificate', /\b(?:caste|community|sc\/st) certificate\b|जाति प्रमाण/i],
  [
    'Domicile certificate',
    /\b(?:domicile|residen(?:ce|t)) certificate\b|(?:स्थानीय|मूल) निवासी प्रमाण/i,
  ],
  ['Birth certificate', /\bbirth certificate\b|जन्म प्रमाण/i],
  [
    'Disability certificate',
    /\b(?:disability|pwd|pwbd) certificate\b|(?:दिव्यांगता|विकलांगता) प्रमाण/i,
  ],
  ['EWS certificate', /\b(?:EWS certificate|income and asset certificate)\b/i],
  ['Non-creamy layer certificate', /\b(?:non[- ]creamy layer|obc[- ]ncl) certificate\b/i],
  ['Experience certificate', /\bexperience certificates?\b|अनुभव प्रमाण/i],
  ['No objection certificate', /\bno[- ]objection certificate\b|अनापत्ति प्रमाण/i],
  ['Photo identity proof', /\b(?:photo identity|photo id|identity proof)\b|फोटो पहचान पत्र/i],
  ['College enrolment certificate', /\b(?:enroll?ment|bonafide|bona fide) certificate\b/i],
  ['Fee receipt', /\bfee(?:s)? receipt\b|शुल्क रसीद/i],
]

function collect(found: Map<string, Suggestion>, page: number, raw: string) {
  const text = raw.normalize('NFKC').replace(/\s+/gu, ' ')
  for (const [label, pattern] of mentions) {
    if (found.has(label)) continue
    const match = pattern.exec(text)
    if (!match) continue
    const from = Math.max(0, match.index - 55)
    const until = Math.min(match.index + match[0].length + 70, text.length)
    const context =
      (from ? '…' : '') + text.slice(from, until).trim() + (until < text.length ? '…' : '')
    found.set(label, { label, page, context })
  }
}

export async function readNotice(file: File, job: Job, scanPage?: number): Promise<NoticeScan> {
  if (!file.size || file.size > 20 * 1024 * 1024) throw Error('Choose a notice PDF up to 20 MB.')
  if (!new TextDecoder().decode(await file.slice(0, 1024).arrayBuffer()).includes('%PDF-'))
    throw Error('Choose a PDF downloaded from the official website.')
  const { signal, report } = job
  return withPdf(file, signal, async (pdf) => {
    const found = new Map<string, Suggestion>()
    if (scanPage !== undefined) {
      if (!Number.isInteger(scanPage) || scanPage < 1 || scanPage > pdf.numPages)
        throw Error('Choose a page in this PDF.')
      const { readLocal } = await import('../tools/process')
      const canvas = await renderPage(await pdf.getPage(scanPage), 2100, signal)
      try {
        collect(found, scanPage, await readLocal(canvas, 'eng+hin', job))
      } finally {
        release(canvas)
      }
      return { found: Array.from(found.values()), pages: pdf.numPages, limited: false }
    }
    let firstScan: number | undefined
    const maxPages = Math.min(100, pdf.numPages)
    let limited = maxPages < pdf.numPages
    for (let n = 1; n <= maxPages; n++) {
      signal.throwIfAborted()
      report('Checking page ' + n + ' of ' + maxPages)
      const page = await pdf.getPage(n)
      try {
        const layer = await page.getTextContent()
        let text = ''
        for (const item of layer.items) {
          if (!('str' in item)) continue
          text += item.str + (item.hasEOL ? ' ' : '')
          if (text.length >= 60_000) {
            limited = true
            break
          }
        }
        if (text.trim().length < 30) firstScan ??= n
        collect(found, n, text.slice(0, 60_000))
      } finally {
        page.cleanup()
      }
    }
    return { found: Array.from(found.values()), pages: pdf.numPages, firstScan, limited }
  })
}
