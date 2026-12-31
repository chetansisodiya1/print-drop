import { day, passed, regions, type Card, type Listing, type Region } from './model'

export const kinds = { ALL: 'All', VACANCY: 'Vacancies', SCHOLARSHIP: 'Scholarships' }
export type Kind = keyof typeof kinds
export type Filters = { region: string; window: string; level: string; by: string }
export const defaults: Filters = { region: '', window: '', level: '', by: '' }
export const levels = {
  'class1-8': 'Classes 1–8',
  'class9-10': 'Classes 9–10',
  'class11-12': 'Classes 11–12',
  'ITI/diploma': 'ITI or diploma',
  UG: 'Undergraduate or graduate',
  PG: 'Postgraduate',
  PhD: 'PhD',
}
const matchesLevel: Record<keyof typeof levels, RegExp> = {
  'class1-8': /\b(class [1-8]|primary school)\b/,
  'class9-10': /\b(class (9|10|ix|x)|matriculation|10th|ssc certificate)\b/,
  'class11-12': /\b(class (11|12|xi|xii)|12th|higher secondary|10 2)\b/,
  'ITI/diploma': /\b(iti|diploma|industrial training institute)\b/,
  UG: /\b(undergraduate|graduation|graduates?|bachelor|degree|b ?tech|b ?sc|b ?com|ug)\b/,
  PG: /\b(master|post ?graduate|post ?graduation|m ?tech|m ?sc|m ?com|mba|pg)\b/,
  PhD: /\b(ph ?d|doctorate|doctoral)\b/,
}
const synonyms: Record<string, string> = {
  'mp-mmvy': 'medhavi scholarship मेधावी मुख्यमंत्री विद्यार्थी योजना',
  'mprdc-computer-technician-2026': 'कंप्यूटर तकनीशियन कम्प्यूटर टेक्नीशियन',
  'mprdc-management-assistant-2026': 'प्रबंधन सहायक',
  'auto-mppsc-sse-2027': 'राज्य सेवा परीक्षा एमपीपीएससी prelims psc sse',
  'auto-mppsc-acf-2027': 'राज्य वन सेवा सहायक वन संरक्षक एमपीपीएससी psc acf sfs',
  'auto-mppsc-ranger-2027': 'राज्य वन सेवा वन क्षेत्रपाल रेंजर एमपीपीएससी psc sfs',
}
const areaTerms: Partial<Record<Region, string>> = {
  AN: 'अंडमान निकोबार',
  AP: 'आंध्र प्रदेश आंध्रप्रदेश',
  AR: 'अरुणाचल प्रदेश',
  AS: 'असम',
  MP: 'मध्य प्रदेश मध्यप्रदेश एमपी',
  CENTRAL: 'national central केंद्रीय भारत',
  UP: 'उत्तर प्रदेश यूपी',
  RJ: 'राजस्थान',
  BR: 'बिहार',
  CH: 'चंडीगढ़',
  CG: 'छत्तीसगढ़',
  DN: 'दादरा नगर हवेली दमन दीव',
  DL: 'दिल्ली',
  GA: 'गोवा',
  GJ: 'गुजरात',
  HR: 'हरियाणा',
  HP: 'हिमाचल प्रदेश',
  JK: 'जम्मू कश्मीर',
  JH: 'झारखंड',
  KA: 'कर्नाटक',
  KL: 'केरल',
  LA: 'लद्दाख',
  LD: 'लक्षद्वीप',
  MH: 'महाराष्ट्र',
  MN: 'मणिपुर',
  ML: 'मेघालय',
  MZ: 'मिजोरम',
  NL: 'नागालैंड',
  OD: 'ओडिशा उड़ीसा orissa',
  PB: 'पंजाब',
  PY: 'पुदुचेरी pondicherry',
  SK: 'सिक्किम',
  TN: 'तमिलनाडु तमिल नाडु',
  TS: 'तेलंगाना tg',
  TR: 'त्रिपुरा',
  UK: 'उत्तराखंड उत्तराखण्ड',
  WB: 'पश्चिम बंगाल',
}
const studyTerms: Record<string, string> = {
  'class1-8': 'primary school प्राथमिक कक्षा',
  'class9-10': '9th 10th 9वीं 10वीं matric दसवीं दसवी हाई स्कूल pass पास',
  'class11-12': '11th 12th 11वीं 12वीं higher secondary बारहवीं बारहवी pass पास',
  'ITI/diploma': 'diploma iti डिप्लोमा आईटीआई',
  UG: 'graduate graduation undergraduate स्नातक',
  PG: 'postgraduate masters स्नातकोत्तर',
  PhD: 'phd doctorate पीएचडी',
}

function terms(text: string) {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[०-९]/g, (digit) => String(digit.charCodeAt(0) - 0x0966))
    .replace(/\b(9|10|11|12)\s+(वीं?|th)/g, '$1$2')
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
    .trim()
}

type SearchFields = Pick<
  Card,
  | 'name'
  | 'post'
  | 'id'
  | 'department'
  | 'qualification'
  | 'levels'
  | 'areas'
  | 'publisher'
  | 'reference'
> & {
  kind: Listing['form']['kind']
}

function indexTerms(card: SearchFields) {
  const title = terms([card.post, card.name].join(' '))
  const qualification = terms(card.qualification)
  const levelTags = card.levels.length
    ? card.levels
    : (Object.keys(levels) as (keyof typeof levels)[]).filter((key) =>
        matchesLevel[key].test(qualification),
      )
  const tags =
    card.kind === 'VACANCY'
      ? 'job jobs vacancy vacancies recruitment naukri bharti bhartee naukari नौकरी भर्ती वैकेंसी'
      : 'scholarship scholarships chhatravriti chhatravritti chatravriti छात्रवृत्ति छात्रवृति'
  const other = [
    ...card.areas.map((region) => [region, regions[region], areaTerms[region]].join(' ')),
    card.department,
    qualification,
    card.reference,
    card.publisher,
    synonyms[card.id],
    'government govt sarkari सरकारी',
    tags,
    ...levelTags,
    ...levelTags.map((tag) => studyTerms[tag]),
    card.id.startsWith('auto-') ? '' : card.id,
    title.includes('gaon ki beti') ? 'गांव की बेटी गाँव की बेटी' : '',
    title.includes('railway') ? 'rail रेल रेलवे' : '',
    title.includes('police') ? 'पुलिस' : '',
    title.includes('constable') ? 'आरक्षक कांस्टेबल' : '',
    title.includes('teacher') ? 'शिक्षक अध्यापक' : '',
    title.includes('assistant') ? 'सहायक' : '',
    title.includes('nurse') ? 'नर्स' : '',
    title.includes('engineer') ? 'अभियंता इंजीनियर' : '',
  ]
  const words = new Set([title, terms(other.join(' '))].join(' ').split(' '))
  // Match common abbreviations typed with punctuation, e.g. M.P.P.S.C. and B.Tech.
  for (const value of [card.name, card.department, card.qualification]) {
    for (const part of value.match(/\b(?:[a-z]\.)+[a-z]+/gi) ?? []) {
      words.add(part.replaceAll('.', '').toLowerCase())
    }
  }
  return { title, words: Array.from(words), levelTags }
}

export function ownerKeywords({ form, automaticSource, attribution }: Listing) {
  return indexTerms({
    ...form,
    publisher: automaticSource,
    reference: form.noticeNumber,
    levels: attribution?.levels ?? [],
    areas: attribution?.areas ?? [form.region],
  }).words
}

export function searchTerms(query: string) {
  const phrase = terms(query.replace(/\b(?:[a-z]\.)+[a-z]+/gi, (s) => s.replaceAll('.', '')))
  return { phrase, tokens: phrase ? [...new Set(phrase.split(' '))] : [] }
}

export function matchesSearch(words: string[], tokens: string[]) {
  return tokens.every((token) => words.some((word) => word.startsWith(token)))
}

export function indexCard(card: Card) {
  return {
    card,
    ...indexTerms(card),
    deadline: card.closesAt ? Date.parse(card.closesAt) : Infinity,
    deadlineDay: card.closesAt ? day(card.closesAt) : null,
    opening: card.opensAt ? Date.parse(card.opensAt) : Infinity,
  }
}

type SearchRow = ReturnType<typeof indexCard>

export function availability(item: Listing, now: number): Listing {
  if (passed(item.form.closesAt, now)) return { ...item, window: 'CLOSED' }
  if (item.window === 'UPCOMING' && passed(item.form.opensAt, now)) {
    return { ...item, window: item.form.informationOnly || item.paused ? 'INFORMATION' : 'OPEN' }
  }
  return item
}

function current({ card, opening, deadline }: SearchRow, now: number): Card {
  if (deadline <= now && card.window !== 'CLOSED') return { ...card, window: 'CLOSED' }
  if (card.window === 'UPCOMING' && opening <= now) {
    return { ...card, window: card.informationOnly || card.paused ? 'INFORMATION' : 'OPEN' }
  }
  return card
}

function priority(card: Card) {
  if (card.window === 'CLOSED') return 6
  if (card.paused) return 5
  if (card.window === 'OPEN') return 0
  if (card.window === 'UPCOMING') return 2
  if (card.checklist) return 1
  if (card.citation) return card.kind === 'SCHOLARSHIP' ? 3 : 4
  return 3
}

export function results(
  index: SearchRow[],
  query: string,
  kind: Kind,
  filters: Filters,
  now: number,
) {
  const { phrase, tokens } = searchTerms(query)
  const found: { card: Card; score: number; due: number }[] = []
  const closing = filters.window === 'SOON'
  const week = now + 7 * 24 * 60 * 60 * 1000
  for (const row of index) {
    const c = row.card
    if (kind !== 'ALL' && c.kind !== kind) continue
    if (filters.region && !c.areas.some((area) => area === filters.region)) continue
    if (filters.level && !row.levelTags.includes(filters.level)) continue
    const card = current(row, now)
    if (closing) {
      if (row.deadline <= now || row.deadline > week || card.paused) continue
    } else if (filters.window && filters.window !== card.window) continue
    if (!filters.window && !phrase && card.window === 'CLOSED') continue
    if (filters.by && (!row.deadlineDay || row.deadlineDay > filters.by)) continue
    if (!matchesSearch(row.words, tokens)) continue
    const score = priority(card) + (phrase && row.title.startsWith(phrase) ? -0.75 : 0)
    const byOpening = !closing && card.window === 'UPCOMING'
    found.push({
      card,
      score,
      due: byOpening ? row.opening : card.window === 'CLOSED' ? -row.deadline : row.deadline,
    })
  }
  found.sort((a, b) => {
    const order = closing ? a.due - b.due || a.score - b.score : a.score - b.score || a.due - b.due
    return order || a.card.name.localeCompare(b.card.name)
  })
  return found.map((v) => v.card)
}
