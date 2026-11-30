import type { ExpenseTag, MonthItem, MonthPoint } from '@/types/finance'

const MONTHS = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez']
// Igual ao monthKey do store (duplicado para manter esta lib pura/testável)
const monthKey = (year: number, month: string) => year * 100 + (MONTHS.indexOf(month) + 1)

// Relatórios só a partir daqui (dados antigos = faturas agregadas sem categoria)
export const REPORT_FROM = 202609 // Set/2026
export const SEM_CAT_KEY = '__sem_categoria__'

export interface ReportEntry {
  item: MonthItem
  year: number         // ano efetivo (no modo 'purchase', o da compra)
  month: MonthPoint['month']
  monthKey: number     // YYYYMM efetivo
  monthLabel: string   // 'Set/26' efetivo
  /** Onde o lançamento está de fato armazenado (usar para gravar/editar). */
  storedYear: number
  storedMonth: MonthPoint['month']
}

export interface ReportRow {
  id: string; value: number; count: number; tag: ExpenseTag
  cardValue: number    // parte paga no cartão
  cardCount: number
}

export type ReportDateMode = 'purchase' | 'bill'

export interface ReportOptions {
  from?: number
  /** 'bill' = mês da fatura (onde está armazenado); 'purchase' = mês da compra (occurredAt) nos itens de cartão. */
  mode?: ReportDateMode
  /** Universo de meses a varrer no modo 'purchase' (compras podem estar na fatura do mês seguinte). */
  allMonths?: MonthPoint[]
}

export interface CategoryReport {
  rows: ReportRow[]
  total: number
  semCat: number
  semCatCount: number
  semCatCard: number
  /** Lançamentos por id de tag (ordenados do mais recente ao mais antigo) e por SEM_CAT_KEY. */
  entries: Record<string, ReportEntry[]>
}

/** Timestamp do lançamento (0 quando não há data válida). */
export function entryTime(e: ReportEntry): number {
  const s = e.item.occurredAt
  if (!s) return 0
  const t = Date.parse(s)
  return Number.isFinite(t) ? t : 0
}

export function compareEntries(a: ReportEntry, b: ReportEntry): number {
  if (a.monthKey !== b.monthKey) return b.monthKey - a.monthKey
  const d = entryTime(b) - entryTime(a)
  return d !== 0 ? d : b.item.value - a.item.value
}

/** Mês (YYYY-MM) de occurredAt, ou null se ausente/inválido. */
function purchaseYearMonth(iso?: string): { year: number; mi: number } | null {
  if (!iso) return null
  const m = /^(\d{4})-(\d{2})/.exec(iso)
  if (!m) return null
  const year = Number(m[1])
  const mi = Number(m[2]) - 1
  return mi >= 0 && mi <= 11 ? { year, mi } : null
}

/** Separa o valor da lista entre cartão e demais formas (Pix/débito etc.). */
export function splitByPayment(list: ReportEntry[]): { card: number; other: number } {
  let card = 0
  let other = 0
  for (const e of list) {
    if (e.item.category === 'cards') card += e.item.value
    else other += e.item.value
  }
  return { card, other }
}

/** Mesmas regras do relatório: ignora receita, anterior a `from` e fatura de cartão sem tag. */
export function buildCategoryReport(
  months: MonthPoint[],
  tagMap: Record<string, ExpenseTag>,
  opts: ReportOptions | number = {},
): CategoryReport {
  const { from = REPORT_FROM, mode = 'bill', allMonths } = typeof opts === 'number' ? { from: opts } : opts
  const purchase = mode === 'purchase'
  const allowed = new Set(months.map(m => monthKey(m.year, m.month)))
  const source = purchase ? (allMonths ?? months) : months
  const entries: Record<string, ReportEntry[]> = {}
  const sums = new Map<string, { value: number; cardValue: number; cardCount: number }>()
  let semCat = 0
  let semCatCard = 0
  let total = 0
  for (const m of source) {
    const storedKey = monthKey(m.year, m.month)
    for (const it of m.items ?? []) {
      if (it.category === 'revenue') continue
      if (it.category === 'cards' && !it.tag) continue
      let year = m.year
      let month = m.month
      let mk = storedKey
      let label = m.label
      if (purchase && it.category === 'cards') {
        const p = purchaseYearMonth(it.occurredAt)
        if (p) {
          year = p.year
          month = MONTHS[p.mi] as MonthPoint['month']
          mk = p.year * 100 + p.mi + 1
          label = `${month}/${String(p.year).slice(-2)}`
        }
      }
      if (purchase ? !allowed.has(mk) : false) continue
      if (mk < from) continue
      const isCard = it.category === 'cards'
      total += it.value
      const key = it.tag && tagMap[it.tag] ? it.tag : SEM_CAT_KEY
      if (key === SEM_CAT_KEY) {
        semCat += it.value
        if (isCard) semCatCard += it.value
      } else {
        const acc = sums.get(key) ?? { value: 0, cardValue: 0, cardCount: 0 }
        acc.value += it.value
        if (isCard) { acc.cardValue += it.value; acc.cardCount += 1 }
        sums.set(key, acc)
      }
      ;(entries[key] ??= []).push({
        item: it, year, month, monthKey: mk, monthLabel: label,
        storedYear: m.year, storedMonth: m.month,
      })
    }
  }
  for (const k of Object.keys(entries)) entries[k].sort(compareEntries)
  const rows = [...sums.entries()]
    .map(([id, a]) => ({ id, value: a.value, count: entries[id].length, tag: tagMap[id], cardValue: a.cardValue, cardCount: a.cardCount }))
    .sort((a, b) => b.value - a.value)
  return { rows, total, semCat, semCatCount: entries[SEM_CAT_KEY]?.length ?? 0, semCatCard, entries }
}

export type ReportEmptyReason = 'before-start' | 'uncategorized' | 'no-expenses'

/** Por que o relatório está vazio (só faz sentido quando buildCategoryReport devolve total 0). */
export function reportEmptyReason(months: MonthPoint[], from: number = REPORT_FROM): ReportEmptyReason {
  if (months.length > 0 && months.every(m => monthKey(m.year, m.month) < from)) return 'before-start'
  const hasUntagged = months.some(m =>
    monthKey(m.year, m.month) >= from &&
    (m.items ?? []).some(it => it.category === 'cards' && !it.tag))
  return hasUntagged ? 'uncategorized' : 'no-expenses'
}

export function summarize(list: ReportEntry[]): { count: number; total: number; avg: number } {
  const total = list.reduce((s, e) => s + e.item.value, 0)
  return { count: list.length, total, avg: list.length ? total / list.length : 0 }
}

export interface MonthGroup { key: number; label: string; total: number; count: number; entries: ReportEntry[] }

/** Agrupa por mês, mês mais recente primeiro (a ordem interna é preservada). */
export function groupByMonth(list: ReportEntry[]): MonthGroup[] {
  const map = new Map<number, MonthGroup>()
  for (const e of list) {
    let g = map.get(e.monthKey)
    if (!g) { g = { key: e.monthKey, label: e.monthLabel, total: 0, count: 0, entries: [] }; map.set(e.monthKey, g) }
    g.total += e.item.value
    g.count += 1
    g.entries.push(e)
  }
  return [...map.values()].sort((a, b) => b.key - a.key)
}

/** Mostra só os primeiros `limit` lançamentos (somas/contagens do mês seguem completas). */
export function limitGroups(groups: MonthGroup[], limit: number): { groups: MonthGroup[]; hidden: number } {
  let left = limit
  let hidden = 0
  const out: MonthGroup[] = []
  for (const g of groups) {
    if (left <= 0) { hidden += g.entries.length; continue }
    const take = g.entries.slice(0, left)
    left -= take.length
    hidden += g.entries.length - take.length
    out.push({ ...g, entries: take })
  }
  return { groups: out, hidden }
}

/** 'dd/mm' a partir de occurredAt; sem data válida devolve null. */
export function dayLabel(iso?: string): string | null {
  if (!iso) return null
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  if (m) return `${m[3]}/${m[2]}`
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`
}
