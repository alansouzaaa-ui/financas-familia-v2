// Importação de fatura de cartão: normaliza a extração (IA), confere com o total,
// detecta duplicatas e gera lançamentos. Lib pura — sem React.
import { MONTHS, type MonthAbbr, type MonthItem } from '../types/finance'
import { guessTag } from './autoTag'

export interface ExtractedLine {
  date: string
  description: string
  amount: number
  direction: 'debit' | 'credit'
  kind: string
  installmentCurrent: number | null
  installmentTotal: number | null
  cardLast4: string | null
}

export interface Extraction {
  totalAmount: number | null
  dueDate: string | null
  closingDate: string | null
  issuer: string | null
  lines: ExtractedLine[]
}

// 'replace': a linha do PDF casou com um lançamento do banco (Pluggy) e o substitui.
export type DraftStatus = 'new' | 'replace' | 'duplicate' | 'already-imported' | 'ignored'

/** Item existente com a localização (ano/mês) onde está guardado. */
export interface LocatedItem { item: MonthItem; year: number; month: MonthAbbr }

export interface DraftLine {
  key: string
  include: boolean
  status: DraftStatus
  reason?: string
  date: string // YYYY-MM-DD
  description: string
  value: number // negativo para crédito
  installment: string | null // "02/02"
  tag?: string
  kind: string
  isPaid?: boolean // herdado do item do banco substituído
  replaces?: { itemId: string; year: number; month: MonthAbbr }
}

const cents = (n: number) => Math.round(n * 100) / 100
const pad2 = (n: number) => String(n).padStart(2, '0')

export function cleanDescription(s: string): string {
  return s.replace(/\s+/g, ' ').trim()
}

/** "05/09" + vencimento 2026-10-11 -> "2026-09-05". Mês do lançamento > mês do vencimento -> ano anterior. */
export function inferYear(ddmm: string, dueDate: string | null, fallbackYear: number): string {
  const m = /^\s*(\d{1,2})\s*\/\s*(\d{1,2})(?:\s*\/\s*(\d{2}|\d{4}))?\s*$/.exec(ddmm)
  if (!m) return ddmm
  const day = Number(m[1])
  const month = Number(m[2])
  let year: number
  if (m[3]) {
    year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])
  } else {
    const due = dueDate ? /^(\d{4})-(\d{2})-\d{2}$/.exec(dueDate) : null
    if (due) {
      const dueYear = Number(due[1])
      const dueMonth = Number(due[2])
      year = month > dueMonth ? dueYear - 1 : dueYear
    } else {
      year = fallbackYear
    }
  }
  return `${year}-${pad2(month)}-${pad2(day)}`
}

function normalizeForHash(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim()
}

function fnv1a(str: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}

function lineHash(l: { date: string; description: string; value: number; installment: string | null }): string {
  return fnv1a(`${l.date}|${normalizeForHash(l.description)}|${l.value.toFixed(2)}|${l.installment ?? ''}`)
}

export function importExternalId(
  cardId: string,
  monthKey: string,
  l: { date: string; description: string; value: number; installment: string | null },
): string {
  return `import:${cardId}:${monthKey}:${lineHash(l)}`
}

function dayDiff(isoA: string, dateB: string): number {
  const a = Date.parse(isoA)
  const b = Date.parse(`${dateB}T12:00:00`)
  if (Number.isNaN(a) || Number.isNaN(b)) return Infinity
  return Math.abs(a - b) / 86_400_000
}

/** Data (YYYY-MM-DD, fuso de São Paulo) de um ISO. */
function spYmd(iso: string): string | null {
  const t = Date.parse(iso)
  return Number.isNaN(t) ? null : new Date(t - 3 * 3600_000).toISOString().slice(0, 10)
}
function ymdDiff(a: string, b: string): number {
  return Math.round(Math.abs(Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 86_400_000)
}

const isBankItem = (it: MonthItem) => it.source === 'pluggy' || (it.externalId ?? '').startsWith('pluggy:')
const INSTALLMENT_RE = /\((\d{2}\/\d{2,})\)/
const monthIndex = (year: number, month: MonthAbbr) => year * 12 + MONTHS.indexOf(month)

export function buildDrafts(
  ex: Extraction,
  opts: {
    cardId: string
    fallbackYear: number
    existing: MonthItem[]
    /** Itens com localização: habilita a substituição de itens do banco. */
    located?: LocatedItem[]
    /** Mês da fatura detectado: limita o casamento por parcela a ele e aos vizinhos. */
    target?: { year: number; month: MonthAbbr }
  },
): DraftLine[] {
  const drafts: DraftLine[] = ex.lines.map((l, i) => {
    const date = inferYear(l.date, ex.dueDate, opts.fallbackYear)
    const installment =
      l.installmentCurrent && l.installmentTotal
        ? `${pad2(l.installmentCurrent)}/${pad2(l.installmentTotal)}`
        : null
    const description = cleanDescription(l.description) + (installment ? ` (${installment})` : '')
    const amount = cents(l.amount)
    const value = (l.direction === 'credit' ? -amount : amount) || 0
    const base: DraftLine = {
      key: '',
      include: true,
      status: 'new',
      date,
      description,
      value,
      installment,
      kind: l.kind,
    }
    if (l.direction === 'debit') {
      const tag = guessTag(description)
      if (tag) base.tag = tag
    }
    base.key = `${i}-${lineHash(base)}`

    if (l.kind === 'payment') {
      return { ...base, include: false, status: 'ignored', reason: 'Pagamento da fatura' }
    }
    if (l.kind === 'previous_balance') {
      return { ...base, include: false, status: 'ignored', reason: 'Saldo anterior' }
    }
    if (amount === 0) {
      return { ...base, include: false, status: 'ignored', reason: 'Valor zero' }
    }
    return base
  })

  // 1) Já importadas (mesmo externalId de import, independente do mês-alvo). Cada item casa uma vez.
  const importPrefix = `import:${opts.cardId}:`
  const importedPool = new Map<string, number>()
  for (const it of opts.existing) {
    const id = it.externalId
    if (id && id.startsWith(importPrefix)) {
      const hash = id.slice(id.lastIndexOf(':') + 1)
      importedPool.set(hash, (importedPool.get(hash) ?? 0) + 1)
    }
  }
  for (const d of drafts) {
    if (d.status !== 'new') continue
    const h = lineHash(d)
    const n = importedPool.get(h) ?? 0
    if (n > 0) {
      importedPool.set(h, n - 1)
      d.status = 'already-imported'
      d.include = false
      d.reason = 'Já importada anteriormente'
    }
  }

  // 2) Itens do banco (Pluggy) do mesmo cartão: o PDF manda e os substitui (1 para 1).
  // Mesmo valor (±0,01) e (data a ≤ 3 dias OU mesma parcela "(NN/TT)"). Atribuição global
  // por proximidade de data para que valores iguais em dias vizinhos não roubem o casamento.
  const targetIdx = opts.target ? monthIndex(opts.target.year, opts.target.month) : null
  const banks = (opts.located ?? []).filter(l => l.item.cardId === opts.cardId && isBankItem(l.item))
  const pairs: { rank: number; di: number; bi: number }[] = []
  drafts.forEach((d, di) => {
    if (d.status !== 'new') return
    banks.forEach((b, bi) => {
      if (Math.abs(d.value - b.item.value) > 0.01) return
      const ymd = b.item.occurredAt ? spYmd(b.item.occurredAt) : null
      const diff = ymd ? ymdDiff(ymd, d.date) : Infinity
      // Valor idêntico vence o de 1 centavo de diferença no mesmo dia (corridas 8,93/8,94/8,95).
      const off = cents(d.value) === cents(b.item.value) ? 0 : 1
      if (diff <= 3) { pairs.push({ rank: diff * 2 + off, di, bi }); return }
      const suffix = d.installment && INSTALLMENT_RE.exec(b.item.description)?.[1] === d.installment
      const nearTarget = targetIdx !== null && Math.abs(monthIndex(b.year, b.month) - targetIdx) <= 1
      if (suffix && nearTarget) pairs.push({ rank: 8 + off, di, bi })
    })
  })
  pairs.sort((a, b) => a.rank - b.rank || a.di - b.di || a.bi - b.bi)
  const bankUsed = new Set<number>()
  const draftDone = new Set<number>()
  for (const { di, bi } of pairs) {
    if (bankUsed.has(bi) || draftDone.has(di)) continue
    bankUsed.add(bi); draftDone.add(di)
    const d = drafts[di]
    const b = banks[bi]
    d.status = 'replace'
    d.include = true
    d.reason = `Substitui o lançamento do banco: ${b.item.description}`
    d.replaces = { itemId: b.item.id, year: b.year, month: b.month }
    d.isPaid = b.item.isPaid
    if (b.item.tag) d.tag = b.item.tag
  }

  // 3) Possíveis duplicatas de lançamentos manuais do mesmo cartão.
  const manual = opts.existing.filter(
    it => it.cardId === opts.cardId && !isBankItem(it) && !(it.externalId && it.externalId.startsWith('import:')),
  )
  const used = new Set<string>()
  for (const d of drafts) {
    if (d.status !== 'new') continue
    const match = manual.find(
      it =>
        !used.has(it.id) &&
        Math.abs(d.value - it.value) <= 0.01 &&
        (!it.occurredAt || dayDiff(it.occurredAt, d.date) <= 3),
    )
    if (match) {
      used.add(match.id)
      d.status = 'duplicate'
      d.include = false
      d.reason = `Parece já lançado: ${match.description}`
    }
  }

  return drafts
}

export function reconcile(
  drafts: DraftLine[],
  total: number | null,
): { sum: number; total: number | null; diff: number | null; ok: boolean } {
  const sum = cents(drafts.filter(d => d.include && d.status !== 'ignored').reduce((s, d) => s + d.value, 0))
  if (total === null) return { sum, total: null, diff: null, ok: false }
  const diff = cents(sum - total)
  return { sum, total, diff, ok: Math.abs(diff) <= 0.02 }
}

export function draftsToItems(drafts: DraftLine[], cardId: string, monthKey: string): MonthItem[] {
  return drafts
    .filter(d => d.include && (d.status === 'new' || d.status === 'replace' || d.status === 'duplicate'))
    .map(d => {
      const item: MonthItem = {
        id: crypto.randomUUID(),
        description: d.description,
        value: d.value,
        category: 'cards',
        isPaid: d.isPaid ?? false,
        cardId,
        occurredAt: new Date(`${d.date}T12:00:00`).toISOString(),
        source: 'import',
        externalId: importExternalId(cardId, monthKey, d),
      }
      if (d.tag) item.tag = d.tag
      return item
    })
}

export interface BankLeftover {
  itemId: string
  year: number
  month: MonthAbbr
  date: string | null // YYYY-MM-DD
  description: string
  value: number
  isPaid: boolean
  defaultRemove: boolean
}

/**
 * Itens do banco deste cartão que o PDF não cobre: no mês-alvo, ou no mês seguinte com data até a
 * última linha do PDF. Itens referenciados por algum rascunho (mesmo desmarcado) não são sobra.
 */
export function bankLeftovers(
  drafts: DraftLine[],
  located: LocatedItem[],
  sel: { cardId: string; year: number; month: MonthAbbr },
): BankLeftover[] {
  const referenced = new Set(drafts.flatMap(d => (d.replaces ? [d.replaces.itemId] : [])))
  const dates = drafts.filter(d => d.status !== 'ignored').map(d => d.date).sort()
  const latest = dates.length ? dates[dates.length - 1] : null
  const selIdx = monthIndex(sel.year, sel.month)
  const out: BankLeftover[] = []
  for (const l of located) {
    const it = l.item
    if (it.cardId !== sel.cardId || !isBankItem(it) || referenced.has(it.id)) continue
    const idx = monthIndex(l.year, l.month)
    const date = it.occurredAt ? spYmd(it.occurredAt) : null
    const inTarget = idx === selIdx
    if (!inTarget && !(idx === selIdx + 1 && date && latest && date <= latest)) continue
    out.push({
      itemId: it.id, year: l.year, month: l.month, date,
      description: it.description, value: it.value, isPaid: it.isPaid,
      defaultRemove: inTarget && !!date && !!latest && date <= latest && !it.isPaid,
    })
  }
  return out.sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''))
}

/** Total do cartão no mês escolhido depois de importar: existentes − substituídos − removidos + importados. */
export function projectedInvoiceTotal(
  drafts: DraftLine[],
  located: LocatedItem[],
  sel: { cardId: string; year: number; month: MonthAbbr; removeIds: string[] },
): number {
  const imported = drafts.filter(d => d.include && (d.status === 'new' || d.status === 'replace' || d.status === 'duplicate'))
  const gone = new Set([...sel.removeIds, ...imported.flatMap(d => (d.replaces ? [d.replaces.itemId] : []))])
  const base = located
    .filter(l => l.item.cardId === sel.cardId && l.year === sel.year && l.month === sel.month && !gone.has(l.item.id))
    .reduce((s, l) => s + l.item.value, 0)
  return cents(base + imported.reduce((s, d) => s + d.value, 0))
}
