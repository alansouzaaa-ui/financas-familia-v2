import { describe, it, expect } from 'vitest'
import { buildCategoryReport, splitByPayment, groupByMonth, limitGroups, summarize, dayLabel, reportEmptyReason, SEM_CAT_KEY } from '../src/lib/categoryReport'
import { EXPENSE_TAGS, type MonthItem, type MonthPoint } from '../src/types/finance'

const tagMap = Object.fromEntries(EXPENSE_TAGS.map(t => [t.id, t]))
let n = 0
const it_ = (o: Partial<MonthItem>): MonthItem =>
  ({ id: `i${n++}`, description: 'x', value: 100, category: 'variableCosts', isPaid: true, ...o })
const mp = (month: string, year: number, label: string, items: MonthItem[]) =>
  ({ month, year, label, items } as unknown as MonthPoint)

const months = [
  mp('Ago', 2026, 'Ago/26', [it_({ tag: 'lazer', value: 999 })]),               // antes de REPORT_FROM
  mp('Set', 2026, 'Set/26', [
    it_({ tag: 'lazer', value: 50, occurredAt: '2026-09-03T10:00:00' }),
    it_({ tag: 'lazer', value: 70, occurredAt: '2026-09-20T10:00:00' }),
    it_({ category: 'revenue', value: 5000, tag: 'lazer' }),
    it_({ category: 'cards', value: 800 }),                                       // fatura agregada sem tag
    it_({ category: 'cards', value: 30, tag: 'pets' }),
    it_({ value: 10 }),                                                            // sem categoria
    it_({ value: 5, tag: 'tag-apagada' }),                                         // tag inexistente
  ]),
  mp('Out', 2026, 'Out/26', [it_({ tag: 'lazer', value: 20, occurredAt: '2026-10-01' })]),
]

describe('buildCategoryReport', () => {
  const r = buildCategoryReport(months, tagMap)
  it('aplica as regras de exclusão e soma', () => {
    expect(r.total).toBe(50 + 70 + 30 + 10 + 5 + 20)
    expect(r.semCat).toBe(15)
    expect(r.semCatCount).toBe(2)
    expect(r.rows.map(x => [x.id, x.value, x.count])).toEqual([['lazer', 140, 3], ['pets', 30, 1]])
  })
  it('lista exatamente os itens contados, mais recentes primeiro', () => {
    expect(r.entries.lazer.map(e => e.item.value)).toEqual([20, 70, 50])
    expect(r.entries[SEM_CAT_KEY]).toHaveLength(2)
    expect(r.entries.lazer.reduce((s, e) => s + e.item.value, 0)).toBe(r.rows[0].value)
  })
})

describe('groupByMonth / summarize / limitGroups', () => {
  const list = buildCategoryReport(months, tagMap).entries.lazer
  it('agrupa com mês mais novo primeiro e subtotal', () => {
    const g = groupByMonth(list)
    expect(g.map(x => [x.label, x.total, x.count])).toEqual([['Out/26', 20, 1], ['Set/26', 120, 2]])
  })
  it('resumo com média', () => {
    expect(summarize(list)).toEqual({ count: 3, total: 140, avg: 140 / 3 })
    expect(summarize([])).toEqual({ count: 0, total: 0, avg: 0 })
  })
  it('limita itens mantendo subtotais completos', () => {
    const { groups, hidden } = limitGroups(groupByMonth(list), 2)
    expect(hidden).toBe(1)
    expect(groups.map(g => g.entries.length)).toEqual([1, 1])
    expect(groups[1].total).toBe(120)
    expect(limitGroups(groupByMonth(list), 1).groups).toHaveLength(1)
  })
})

describe('dayLabel', () => {
  it('formata dd/mm', () => {
    expect(dayLabel('2026-10-01')).toBe('01/10')
    expect(dayLabel('2026-09-03T10:00:00')).toBe('03/09')
    expect(dayLabel(undefined)).toBeNull()
    expect(dayLabel('lixo')).toBeNull()
  })
})

describe('reportEmptyReason', () => {
  it("'before-start' quando todos os meses são anteriores ao início", () => {
    expect(reportEmptyReason([mp('Ago', 2026, 'Ago/26', [it_({})])])).toBe('before-start')
  })
  it("'uncategorized' quando há fatura de cartão sem tag a partir do início", () => {
    expect(reportEmptyReason([mp('Set', 2026, 'Set/26', [it_({ category: 'cards', value: 800 })])])).toBe('uncategorized')
  })
  it("'no-expenses' com meses vazios, só receita ou lista vazia", () => {
    expect(reportEmptyReason([])).toBe('no-expenses')
    expect(reportEmptyReason([mp('Set', 2026, 'Set/26', [])])).toBe('no-expenses')
    expect(reportEmptyReason([mp('Set', 2026, 'Set/26', [it_({ category: 'revenue', value: 5000 })])])).toBe('no-expenses')
  })
  it('cartão sem tag só em mês anterior ao início não conta como uncategorized', () => {
    const r = reportEmptyReason([
      mp('Ago', 2026, 'Ago/26', [it_({ category: 'cards' })]),
      mp('Set', 2026, 'Set/26', []),
    ])
    expect(r).toBe('no-expenses')
  })
  it('respeita o parâmetro from', () => {
    expect(reportEmptyReason([mp('Set', 2026, 'Set/26', [])], 202610)).toBe('before-start')
  })
})

describe('buildCategoryReport - modo de data', () => {
  const nov = mp('Nov', 2026, 'Nov/26', [
    it_({ category: 'cards', tag: 'lazer', value: 10, occurredAt: '2026-10-20' }),   // compra de out, fatura nov
    it_({ category: 'cards', tag: 'lazer', value: 20 }),                              // sem data
    it_({ tag: 'lazer', value: 30, occurredAt: '2026-10-05' }),                       // nao-cartao com data de outro mes
  ])
  const dez = mp('Dez', 2026, 'Dez/26', [
    it_({ category: 'cards', tag: 'lazer', value: 40, occurredAt: '2026-11-15' }),   // compra de nov, fatura dez
  ])
  const all = [nov, dez]

  it('modo bill = comportamento atual e entradas carregam local armazenado', () => {
    const r = buildCategoryReport([nov], tagMap, { mode: 'bill' })
    expect(r.total).toBe(60)
    expect(r.entries.lazer.every(e => e.storedYear === 2026 && e.storedMonth === 'Nov')).toBe(true)
  })
  it('purchase: cartao guardado em Dez com compra em Nov conta no periodo Nov', () => {
    const r = buildCategoryReport([nov], tagMap, { mode: 'purchase', allMonths: all })
    const e = r.entries.lazer.find(x => x.item.value === 40)!
    expect(e).toBeDefined()
    expect(e.monthKey).toBe(202611)
    expect(e.monthLabel).toBe('Nov/26')
    expect(e.storedMonth).toBe('Dez')
    expect(e.storedYear).toBe(2026)
    expect(e.month).toBe('Nov')
  })
  it('purchase: exclui compra de Nov do periodo so-Dez', () => {
    const r = buildCategoryReport([dez], tagMap, { mode: 'purchase', allMonths: all })
    expect(r.total).toBe(0)
  })
  it('purchase: cartao guardado em Nov com compra em Out fica fora do periodo Nov', () => {
    const r = buildCategoryReport([nov], tagMap, { mode: 'purchase', allMonths: all })
    expect(r.entries.lazer.some(x => x.item.value === 10)).toBe(false)
  })
  it('purchase: cartao sem occurredAt e nao-cartao ficam no mes armazenado', () => {
    const r = buildCategoryReport([nov], tagMap, { mode: 'purchase', allMonths: all })
    expect(r.entries.lazer.some(x => x.item.value === 20)).toBe(true)
    expect(r.entries.lazer.some(x => x.item.value === 30)).toBe(true)
    expect(r.total).toBe(20 + 30 + 40)
  })
  it('purchase sem allMonths usa apenas months', () => {
    const r = buildCategoryReport([nov], tagMap, { mode: 'purchase' })
    expect(r.total).toBe(20 + 30)
  })
  it('respeita from no mes efetivo', () => {
    const r = buildCategoryReport([nov], tagMap, { mode: 'purchase', allMonths: all, from: 202612 })
    expect(r.total).toBe(0)
  })
  it('3o argumento numerico (legado) continua valendo como from', () => {
    expect(buildCategoryReport(months, tagMap, 202610).total).toBe(20)
  })
})

describe('cardValue / cardCount / splitByPayment', () => {
  const r = buildCategoryReport([
    mp('Set', 2026, 'Set/26', [
      it_({ tag: 'lazer', value: 50 }),
      it_({ category: 'cards', tag: 'lazer', value: 30 }),
      it_({ category: 'cards', value: 7, tag: 'tag-apagada' }),
      it_({ value: 3 }),
    ]),
  ], tagMap)
  it('linhas trazem a parte do cartao', () => {
    expect(r.rows[0]).toMatchObject({ id: 'lazer', value: 80, cardValue: 30, cardCount: 1 })
    expect(r.semCatCard).toBe(7)
  })
  it('splitByPayment separa cartao do resto', () => {
    expect(splitByPayment(r.entries.lazer)).toEqual({ card: 30, other: 50 })
    expect(splitByPayment([])).toEqual({ card: 0, other: 0 })
  })
})
