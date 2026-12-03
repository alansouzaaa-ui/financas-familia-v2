import { describe, it, expect } from 'vitest'
import {
  buildDrafts,
  cleanDescription,
  draftsToItems,
  importExternalId,
  inferYear,
  reconcile,
  bankLeftovers,
  projectedInvoiceTotal,
  type Extraction,
  type ExtractedLine,
  type LocatedItem,
} from '../src/lib/invoiceImport'
import type { MonthAbbr, MonthItem } from '../src/types/finance'

function line(
  date: string,
  description: string,
  amount: number,
  o: Partial<ExtractedLine> = {},
): ExtractedLine {
  return {
    date,
    description,
    amount,
    direction: 'debit',
    kind: 'purchase',
    installmentCurrent: null,
    installmentTotal: null,
    cardLast4: null,
    ...o,
  }
}

// Fixture anonimizada (Cartões Caixa, vencimento 2026-10-11, total 1061,11)
const fixture: Extraction = {
  totalAmount: 1061.11,
  dueDate: '2026-10-11',
  closingDate: null,
  issuer: 'Cartões Caixa',
  lines: [
    line('01/09', 'SALDO FATURA ANTERIOR', 998.16, { kind: 'previous_balance' }),
    line('08/09', 'PAGAMENTO RECEBIDO', 998.16, { kind: 'payment', direction: 'credit' }),
    line('08/09', 'AJUSTE CRED PARC S/ JUROS', 0.01, { kind: 'adjustment', direction: 'credit' }),
    line('01/10', 'CASHBACK', 8.62, { kind: 'cashback', direction: 'credit' }),
    line('01/10', 'ANUIDADE DIFERENCIADA TIT', 17.25, { kind: 'annual_fee', installmentCurrent: 6, installmentTotal: 12 }),
    line('05/09', 'ZEHFAS BURGUER', 136.0, { cardLast4: '8806' }),
    line('05/09', '60421202Cristina', 17.98, { cardLast4: '8806' }),
    line('05/09', 'DL *UberRides', 8.95, { cardLast4: '8806' }),
    line('05/09', 'DL*UberRides', 10.96, { cardLast4: '8806' }),
    line('05/09', 'DL *UberRides', 9.95, { cardLast4: '8806' }),
    line('05/09', 'ASAAS *Boxzero CT 2', 99.0, { cardLast4: '8806' }),
    line('06/09', 'DL*UberRides', 7.94, { cardLast4: '8806' }),
    line('06/09', '60421202Cristina', 22.87, { cardLast4: '8806' }),
    line('06/09', 'GIASSI SUPERMERCADOS', 263.68, { cardLast4: '8806' }),
    line('06/09', 'USIMED DE TUBARAO', 142.42, { cardLast4: '8806' }),
    line('06/09', 'DL*UberRides', 6.94, { cardLast4: '8806' }),
    line('07/09', '60421202Cristina', 8.49, { cardLast4: '8806' }),
    line('07/09', '60421202Cristina', 13.99, { cardLast4: '8806' }),
    line('07/09', '60421202Cristina', 19.89, { cardLast4: '8806' }),
    line('07/09', '60421202Cristina', 30.46, { cardLast4: '8806' }),
    line('07/09', '60421202Cristina', 8.97, { cardLast4: '8806' }),
    line('08/09', 'DL*UberRides', 16.93, { cardLast4: '8806' }),
    line('08/09', '60421202Cristina', 11.48, { cardLast4: '8806' }),
    line('08/09', '60421202Cristina', 3.49, { cardLast4: '8806' }),
    line('08/09', 'DL *UberRides', 15.95, { cardLast4: '8806' }),
    line('07/08', 'PAGUE MENOS', 59.78, { kind: 'installment', installmentCurrent: 2, installmentTotal: 2, cardLast4: '8806' }),
    line('05/09', 'DL*GOOGLE Google', 9.99, { cardLast4: '0153' }),
    line('06/09', 'IFD*CIA LATINO AMERICA', 43.99, { cardLast4: '0153' }),
    line('07/09', 'EBN*SPOTIFY', 40.9, { cardLast4: '0153' }),
    line('04/05', 'AMAZON PRIME BR', 13.9, { kind: 'installment', installmentCurrent: 5, installmentTotal: 12, cardLast4: '0153' }),
    line('06/09', 'RAILWAY', 26.66, { cardLast4: '0153' }),
    line('06/09', 'IOF COMPRA INTERNACIONAL', 0.93, { kind: 'iof', cardLast4: '0153' }),
  ],
}

const CARD = 'card-1'
const MONTH = '2026-10'

describe('inferYear', () => {
  it('usa o ano do vencimento e recua quando o mês do lançamento é maior', () => {
    expect(inferYear('05/09', '2026-10-11', 2026)).toBe('2026-09-05')
    expect(inferYear('04/05', '2026-10-11', 2026)).toBe('2026-05-04')
    expect(inferYear('15/12', '2027-01-10', 2027)).toBe('2026-12-15')
  })
  it('aceita DD/MM/AAAA e usa fallbackYear sem vencimento', () => {
    expect(inferYear('03/02/2025', '2026-10-11', 2026)).toBe('2025-02-03')
    expect(inferYear('03/02', null, 2024)).toBe('2024-02-03')
  })
})

describe('cleanDescription', () => {
  it('colapsa espaços sem mudar a caixa', () => {
    expect(cleanDescription('  DL   *UberRides ')).toBe('DL *UberRides')
  })
})

describe('buildDrafts / reconcile', () => {
  const drafts = buildDrafts(fixture, { cardId: CARD, fallbackYear: 2026, existing: [] })

  it('fecha com o total da fatura', () => {
    const r = reconcile(drafts, fixture.totalAmount)
    expect(r.sum).toBe(1061.11)
    expect(r.diff).toBe(0)
    expect(r.ok).toBe(true)
  })

  it('ignora pagamento e saldo anterior', () => {
    const prev = drafts.find(d => d.kind === 'previous_balance')!
    const pay = drafts.find(d => d.kind === 'payment')!
    for (const d of [prev, pay]) {
      expect(d.status).toBe('ignored')
      expect(d.include).toBe(false)
    }
    expect(pay.reason).toBe('Pagamento da fatura')
    expect(prev.reason).toBe('Saldo anterior')
  })

  it('crédito fica negativo e sem tag', () => {
    const cb = drafts.find(d => d.kind === 'cashback')!
    expect(cb.value).toBe(-8.62)
    expect(cb.tag).toBeUndefined()
    expect(cb.include).toBe(true)
  })

  it('inclui a parcela na descrição e infere o ano', () => {
    const pm = drafts.find(d => d.description.startsWith('PAGUE MENOS'))!
    expect(pm.description).toBe('PAGUE MENOS (02/02)')
    expect(pm.date).toBe('2026-08-07')
    const amz = drafts.find(d => d.description.startsWith('AMAZON PRIME'))!
    expect(amz.description).toBe('AMAZON PRIME BR (05/12)')
    expect(amz.date).toBe('2026-05-04')
    expect(drafts.find(d => d.description.startsWith('ZEHFAS'))!.date).toBe('2026-09-05')
  })

  it('sugere tag para débitos', () => {
    expect(drafts.find(d => d.description === 'DL*UberRides')!.tag).toBe('uber')
  })

  it('keys são únicas', () => {
    expect(new Set(drafts.map(d => d.key)).size).toBe(drafts.length)
  })

  it('valor zero é ignorado', () => {
    const d = buildDrafts(
      { ...fixture, lines: [line('01/09', 'ZERO', 0)] },
      { cardId: CARD, fallbackYear: 2026, existing: [] },
    )
    expect(d[0].status).toBe('ignored')
    expect(d[0].reason).toBe('Valor zero')
  })

  it('reconcile sinaliza divergência e total ausente', () => {
    expect(reconcile(drafts, 1000).ok).toBe(false)
    expect(reconcile(drafts, null).ok).toBe(false)
  })
})

describe('duplicatas', () => {
  it('marca como duplicate um lançamento manual parecido', () => {
    const manual: MonthItem = {
      id: 'm1',
      description: 'Mercado Giassi',
      value: 263.68,
      category: 'cards',
      isPaid: false,
      cardId: CARD,
      occurredAt: new Date(2026, 8, 6, 12).toISOString(),
      source: 'manual',
    }
    const drafts = buildDrafts(fixture, { cardId: CARD, fallbackYear: 2026, existing: [manual] })
    const g = drafts.find(d => d.description.startsWith('GIASSI'))!
    expect(g.status).toBe('duplicate')
    expect(g.include).toBe(false)
    expect(g.reason).toContain('Mercado Giassi')
    expect(drafts.filter(d => d.status === 'duplicate')).toHaveLength(1)
  })

  it('reimportar marca tudo como already-imported', () => {
    const first = buildDrafts(fixture, { cardId: CARD, fallbackYear: 2026, existing: [] })
    const items = draftsToItems(first, CARD, MONTH)
    const again = buildDrafts(fixture, { cardId: CARD, fallbackYear: 2026, existing: items })
    const active = again.filter(d => d.status !== 'ignored')
    expect(active.length).toBe(items.length)
    expect(active.every(d => d.status === 'already-imported' && !d.include)).toBe(true)
  })
})

describe('draftsToItems', () => {
  const drafts = buildDrafts(fixture, { cardId: CARD, fallbackYear: 2026, existing: [] })
  const items = draftsToItems(drafts, CARD, MONTH)

  it('cria itens de cartão apenas para linhas incluídas', () => {
    expect(items).toHaveLength(drafts.filter(d => d.include).length)
    for (const it of items) {
      expect(it.category).toBe('cards')
      expect(it.isPaid).toBe(false)
      expect(it.cardId).toBe(CARD)
      expect(it.source).toBe('import')
      expect(it.externalId).toMatch(/^import:card-1:2026-10:[0-9a-f]{8}$/)
    }
    expect(new Set(items.map(i => i.id)).size).toBe(items.length)
  })

  it('inclui duplicata marcada pelo usuário', () => {
    const manual: MonthItem = {
      id: 'm1', description: 'x', value: 263.68, category: 'cards', isPaid: false, cardId: CARD,
    }
    const d2 = buildDrafts(fixture, { cardId: CARD, fallbackYear: 2026, existing: [manual] })
    const g = d2.find(d => d.status === 'duplicate')!
    expect(draftsToItems(d2, CARD, MONTH).some(i => i.value === 263.68)).toBe(false)
    g.include = true
    expect(draftsToItems(d2, CARD, MONTH).some(i => i.value === 263.68)).toBe(true)
  })

  it('importExternalId é determinístico', () => {
    const l = { date: '2026-09-05', description: 'Foo  Bar', value: 10, installment: null }
    expect(importExternalId('c', '2026-10', l)).toBe(importExternalId('c', '2026-10', { ...l, description: 'foo bar' }))
    expect(importExternalId('c', '2026-10', l)).not.toBe(importExternalId('c', '2026-10', { ...l, value: 10.01 }))
  })
})

// --- Fatura PDF substitui lançamentos do banco (Pluggy) ---
describe('substituição de lançamentos do banco', () => {
  const exDez: Extraction = {
    totalAmount: null,
    dueDate: '2026-12-11',
    closingDate: null,
    issuer: 'Banco X',
    lines: [],
  }
  const withLines = (...lines: ExtractedLine[]): Extraction => ({ ...exDez, lines })
  const bank = (id: string, description: string, value: number, d: string, o: Partial<MonthItem> = {}): MonthItem => ({
    id, description, value, category: 'cards', isPaid: false, cardId: CARD, source: 'pluggy',
    externalId: `pluggy:${id}`, occurredAt: `${d}T15:00:00.000Z`, ...o,
  })
  const at = (item: MonthItem, month: MonthAbbr = 'Dez', year = 2026): LocatedItem => ({ item, year, month })
  const target = { year: 2026, month: 'Dez' as MonthAbbr }
  const build = (ex: Extraction, located: LocatedItem[]) =>
    buildDrafts(ex, { cardId: CARD, fallbackYear: 2026, existing: located.map(l => l.item), located, target })

  it('casa por valor e data exata, herda isPaid e a tag do banco', () => {
    const b = bank('b1', 'MERCADO X', 100, '2026-12-05', { isPaid: true, tag: 'supermercado' })
    const [d] = build(withLines(line('05/12', 'UBER TRIP', 100)), [at(b)])
    expect(d.status).toBe('replace')
    expect(d.include).toBe(true)
    expect(d.replaces).toEqual({ itemId: 'b1', year: 2026, month: 'Dez' })
    expect(d.isPaid).toBe(true)
    expect(d.tag).toBe('supermercado')
  })

  it('sem tag no banco, mantém a sugestão', () => {
    const b = bank('b1', 'x', 100, '2026-12-05')
    const [d] = build(withLines(line('05/12', 'DL*UberRides', 100)), [at(b)])
    expect(d.status).toBe('replace')
    expect(d.tag).toBe('uber')
  })

  it('não casa com valor diferente, outro cartão ou data distante', () => {
    const items = [
      bank('v', 'x', 100.5, '2026-12-05'),
      bank('c', 'x', 100, '2026-12-05', { cardId: 'outro' }),
      bank('d', 'x', 100, '2026-12-09'),
    ]
    const [d] = build(withLines(line('05/12', 'LOJA', 100)), items.map(i => at(i)))
    expect(d.status).toBe('new')
    expect(d.replaces).toBeUndefined()
  })

  it('um item do banco só casa uma linha (a de data mais próxima)', () => {
    const b = bank('b1', 'x', 100, '2026-12-06')
    const ds = build(withLines(line('05/12', 'A', 100), line('06/12', 'B', 100)), [at(b)])
    expect(ds[0].status).toBe('new')
    expect(ds[1].status).toBe('replace')
  })

  it('atribuição global: mesmo valor em dias vizinhos não rouba o casamento', () => {
    const b1 = bank('b1', 'x', 100, '2026-12-06')
    const b2 = bank('b2', 'x', 100, '2026-12-07')
    const ds = build(withLines(line('05/12', 'A', 100), line('06/12', 'B', 100)), [at(b2), at(b1)])
    expect(ds[1].replaces?.itemId).toBe('b1')
    expect(ds[0].replaces?.itemId).toBe('b2')
  })

  it('parcela casa pelo sufixo mesmo com data distante, só no mês-alvo e vizinhos', () => {
    const l = line('01/12', 'ANUIDADE', 17.25, { installmentCurrent: 8, installmentTotal: 12 })
    const b = bank('b1', 'ANUIDADE (08/12)', 17.25, '2026-05-04')
    expect(build(withLines(l), [at(b, 'Dez')])[0].status).toBe('replace')
    expect(build(withLines(l), [at(b, 'Jan', 2027)])[0].status).toBe('replace')
    expect(build(withLines(l), [at(b, 'Mar', 2026)])[0].status).toBe('new')
    expect(build(withLines(l), [at(bank('b2', 'ANUIDADE (07/12)', 17.25, '2026-05-04'))])[0].status).toBe('new')
  })

  it('item manual/Telegram segue como duplicata e o do banco não vira duplicata', () => {
    const manual: MonthItem = { id: 'm1', description: 'mercado', value: 100, category: 'cards', isPaid: false, cardId: CARD, source: 'manual', occurredAt: '2026-12-05T15:00:00.000Z' }
    const b = bank('b1', 'x', 100, '2026-12-05')
    const ds = build(withLines(line('05/12', 'A', 100), line('05/12', 'B', 100)), [at(manual), at(b)])
    expect(ds.map(d => d.status).sort()).toEqual(['duplicate', 'replace'])
    // sem o item manual, o do banco não gera "duplicate" para uma 2ª linha igual
    const ds2 = build(withLines(line('05/12', 'A', 100), line('05/12', 'B', 100)), [at(b)])
    expect(ds2.map(d => d.status).sort()).toEqual(['new', 'replace'])
  })

  it('item com externalId pluggy: mesmo sem source é tratado como do banco', () => {
    const b = bank('b1', 'x', 100, '2026-12-05')
    delete b.source
    expect(build(withLines(line('05/12', 'A', 100)), [at(b)])[0].status).toBe('replace')
  })

  it('draftsToItems inclui replace e preserva isPaid', () => {
    const b = bank('b1', 'x', 100, '2026-12-05', { isPaid: true })
    const ds = build(withLines(line('05/12', 'A', 100)), [at(b)])
    const items = draftsToItems(ds, CARD, '2026-12')
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ isPaid: true, source: 'import', value: 100 })
    ds[0].include = false
    expect(draftsToItems(ds, CARD, '2026-12')).toHaveLength(0)
  })

  describe('bankLeftovers', () => {
    const ex = withLines(
      line('05/12', 'A', 100),
      line('08/12', 'B', 50),
      line('30/12', 'PAGAMENTO', 999, { kind: 'payment', direction: 'credit' }),
    )
    const items = {
      matched: at(bank('matched', 'x', 100, '2026-12-05')),
      stale: at(bank('stale', 'x', 33, '2026-12-04')),
      paid: at(bank('paid', 'x', 34, '2026-12-04', { isPaid: true })),
      later: at(bank('later', 'x', 35, '2026-12-20')),
      nextEarly: at(bank('nextEarly', 'x', 36, '2026-12-03'), 'Jan', 2027),
      nextLate: at(bank('nextLate', 'x', 37, '2026-12-20'), 'Jan', 2027),
      other: at(bank('other', 'x', 38, '2026-12-04', { cardId: 'outro' })),
      nov: at(bank('nov', 'x', 39, '2026-11-04'), 'Nov'),
      manual: at(bank('man', 'x', 40, '2026-12-04', { source: 'manual', externalId: undefined })),
    }
    const all = Object.values(items)
    const drafts = build(ex, all)
    const left = bankLeftovers(drafts, all, { cardId: CARD, year: 2026, month: 'Dez' })
    const byId = Object.fromEntries(left.map(l => [l.itemId, l]))

    it('lista só itens do banco não referenciados, no mês-alvo ou no seguinte até a última data', () => {
      expect(Object.keys(byId).sort()).toEqual(['later', 'nextEarly', 'paid', 'stale'])
    })
    it('defaultRemove: só mês-alvo, data <= última linha e não pago', () => {
      expect(byId.stale.defaultRemove).toBe(true)
      expect(byId.paid.defaultRemove).toBe(false)
      expect(byId.later.defaultRemove).toBe(false)
      expect(byId.nextEarly.defaultRemove).toBe(false)
      expect(byId.stale).toMatchObject({ date: '2026-12-04', value: 33, description: 'x', year: 2026, month: 'Dez' })
    })
    it('linha desmarcada pelo usuário mantém o item (não é sobra)', () => {
      const unchecked = drafts.map(d => (d.replaces ? { ...d, include: false } : d))
      const l = bankLeftovers(unchecked, all, { cardId: CARD, year: 2026, month: 'Dez' })
      expect(l.some(x => x.itemId === 'matched')).toBe(false)
    })
    it('reimportar o mesmo PDF (already-imported) expõe as cópias do banco como sobra', () => {
      const imported = draftsToItems(drafts, CARD, '2026-12').map(i => at(i))
      const bankCopy = at(bank('copy', 'x', 100, '2026-12-05'))
      const loc = [...imported, bankCopy]
      const again = build(ex, loc)
      expect(again.filter(d => d.status === 'already-imported')).toHaveLength(2)
      const l = bankLeftovers(again, loc, { cardId: CARD, year: 2026, month: 'Dez' })
      expect(l.map(x => x.itemId)).toEqual(['copy'])
      expect(l[0].defaultRemove).toBe(true)
    })
  })

  describe('projectedInvoiceTotal', () => {
    it('itens do cartão no mês − substituídos − removidos + importados', () => {
      const a = bank('a', 'x', 100, '2026-12-05')
      const gone = bank('gone', 'x', 30, '2026-12-04')
      const keep = bank('keep', 'x', 20, '2026-12-04', { source: 'manual' })
      const outro = bank('o', 'x', 999, '2026-12-04', { cardId: 'outro' })
      const jan = bank('jan', 'x', 500, '2026-12-04')
      const loc = [at(a), at(gone), at(keep), at(outro), at(jan, 'Jan', 2027)]
      const ds = build(withLines(line('05/12', 'A', 100), line('06/12', 'N', 10)), loc)
      const sel = { cardId: CARD, year: 2026, month: 'Dez' as MonthAbbr }
      // existentes: 100 + 30 + 20 = 150; −100 (substituído) −30 (removido) +100 +10 = 130
      expect(projectedInvoiceTotal(ds, loc, { ...sel, removeIds: ['gone'] })).toBe(130)
      expect(projectedInvoiceTotal(ds, loc, { ...sel, removeIds: [] })).toBe(160)
      // linha desmarcada não entra nem substitui
      const un = ds.map(d => ({ ...d, include: false }))
      expect(projectedInvoiceTotal(un, loc, { ...sel, removeIds: [] })).toBe(150)
    })
  })
})

describe('buildDrafts: valores com 1 centavo de diferença no mesmo dia', () => {
  it('casa cada linha com o item do banco de valor idêntico', () => {
    const values = [8.95, 8.94, 8.93]
    const line = (amount: number) => ({
      date: '14/11', description: 'Corrida', amount, direction: 'debit' as const, kind: 'purchase',
      installmentCurrent: null, installmentTotal: null, cardLast4: null,
    })
    const located = [8.93, 8.94, 8.95].map(v => ({
      year: 2026, month: 'Dez' as const,
      item: {
        id: `pluggy:${v}`, description: 'Corrida', value: v, category: 'cards' as const, isPaid: false,
        cardId: 'c1', source: 'pluggy' as const, occurredAt: '2026-11-14T15:00:00.000Z',
      },
    }))
    const drafts = buildDrafts(
      { totalAmount: 26.82, dueDate: '2026-12-11', closingDate: null, issuer: null, lines: values.map(line) },
      { cardId: 'c1', fallbackYear: 2026, existing: located.map(l => l.item), located, target: { year: 2026, month: 'Dez' } },
    )
    expect(drafts.map(d => d.replaces?.itemId)).toEqual(values.map(v => `pluggy:${v}`))
  })
})
