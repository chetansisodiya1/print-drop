import { unzipSync } from 'fflate'

const nodes = (root: Document | Element, name: string) =>
  Array.from(root.getElementsByTagNameNS('*', name))
const enabled = (value: string | null) => /^(1|true|on)$/i.test(value || '')
const hidden = (element: Element) => enabled(element.getAttribute('hidden'))
const characters = (element: Element) =>
  nodes(element, 't')
    .map((t) => t.textContent)
    .join('')

function sheetRows(doc: Document, strings: string[], write: (text: string) => void) {
  // Column ranges are one-based and Excel ends at XFD.
  const skip = new Uint8Array(16385)
  for (const col of nodes(doc, 'col').filter(hidden)) {
    skip.fill(1, Number(col.getAttribute('min')), Number(col.getAttribute('max')) + 1)
  }
  for (const row of nodes(doc, 'row')) {
    if (hidden(row)) continue
    let index = 0
    let first = true
    for (const cell of nodes(row, 'c')) {
      const letters = cell.getAttribute('r')?.match(/^[A-Z]+/)?.[0]
      if (letters) {
        index = 0
        for (const letter of letters) index = index * 26 + letter.charCodeAt(0) - 64
      } else index++
      if (skip[index]) continue
      // Read cached values only. Never print the underlying formula.
      const type = cell.getAttribute('t')
      const value = nodes(cell, 'v')[0]?.textContent || ''
      if (!first) write('    ')
      first = false
      if (type === 'inlineStr') write(characters(cell))
      else if (type === 's' && value) write(strings[Number(value)] || '')
      else write(value)
    }
    if (!first) write('\n')
  }
}

export async function officeText(file: File) {
  let budget = 12_000_000
  const parts = unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter: (f) => {
      if (
        !/^(word\/document|ppt\/(presentation|slides\/slide\d+)|xl\/(workbook|sharedStrings|worksheets\/sheet\d+))\.xml$/.test(
          f.name,
        ) &&
        !/^(xl\/_rels\/workbook|ppt\/_rels\/presentation)\.xml\.rels$/.test(f.name)
      )
        return false
      budget -= f.originalSize
      if (budget < 0) throw Error('Choose a smaller Office document.')
      return true
    },
  })
  const parse = (key: string) => {
    if (!parts[key]) throw Error('Unable to read the document structure. Save a fresh Office copy.')
    const xml = new TextDecoder().decode(parts[key])
    if (/<!DOCTYPE/i.test(xml)) throw Error('Unsupported XML.')
    const doc = new DOMParser().parseFromString(xml, 'application/xml')
    if (doc.querySelector('parsererror')) throw Error('Unable to read Office document.')
    return doc
  }
  let text = ''
  const write = (value: string) => {
    if (text.length + value.length > 100_000) throw Error('Use up to 100,000 characters.')
    text += value
  }
  const paragraphs = (doc: Document) => {
    for (const p of nodes(doc, 'p')) write(characters(p) + '\n')
  }

  if (parts['word/document.xml']) paragraphs(parse('word/document.xml'))
  else {
    // Follow the workbook/deck order. Unlisted parts, notes and hidden items stay out.
    const excel = !!parts['xl/workbook.xml']
    const folder = excel ? 'xl' : 'ppt'
    const main = excel ? 'workbook.xml' : 'presentation.xml'
    const list = parse(folder + '/' + main)
    const links = parse(folder + '/_rels/' + main + '.rels')
    const targets = new Map<string, string>()
    for (const link of nodes(links, 'Relationship')) {
      const id = link.getAttribute('Id')
      const target = link.getAttribute('Target')
      if (id && target && link.getAttribute('TargetMode') !== 'External')
        targets.set(id, target.startsWith('/') ? target.slice(1) : folder + '/' + target)
    }
    const shared = 'xl/sharedStrings.xml'
    const strings = excel && parts[shared] ? nodes(parse(shared), 'si').map(characters) : []
    const entries = nodes(list, excel ? 'sheets' : 'sldIdLst')[0]
    if (!entries) throw Error('Unable to read the list of sheets or slides.')
    for (const item of Array.from(entries.children)) {
      if (item.localName !== (excel ? 'sheet' : 'sldId')) continue
      if (excel && (item.getAttribute('state') ?? 'visible') !== 'visible') continue
      const rel = Array.from(item.attributes).find(
        (a) => a.localName === 'id' && a.namespaceURI?.endsWith('/relationships'),
      )
      const path = rel && targets.get(rel.value)
      if (!path) throw Error('Unable to identify the visible sheets or slides.')
      if (excel && /^xl\/worksheets\/sheet\d+\.xml$/.test(path)) {
        sheetRows(parse(path), strings, write)
      } else if (!excel && /^ppt\/slides\/slide\d+\.xml$/.test(path)) {
        const slide = parse(path)
        if (enabled(slide.documentElement.getAttribute('show') ?? '1')) paragraphs(slide)
      }
    }
  }
  if (!text.trim()) throw Error('No printable text found.')
  return text.trimEnd()
}
