# Redesenho do módulo de Investimentos

Data: 2026-11-19 · Status: aprovado em conversa, aguardando revisão do arquivo

## Objetivo

Reestruturar a experiência, a interface e a arquitetura da informação de `/investimentos`. Hoje é uma página única com 14 blocos empilhados. O destino é um módulo com abas, hierarquia clara e visual premium. O módulo é o **piloto** da nova identidade visual do app (índigo + Manrope + ícones 3D). A identidade fica restrita ao módulo até o redesenho geral.

## Diagnóstico (auditoria de 2026-11-19)

1. **Página única e longa, sem navegação interna.** A carteira aparece só depois de cerca de 4 telas de rolagem.
2. **Números repetidos.** Total investido, Patrimônio e Resultado aparecem no topo e de novo no bloco "Resultado da carteira", que tem cards dentro de card. O "IBOV hoje" é dado de mercado e recebe o mesmo destaque do patrimônio.
3. **Card de posição pesado**: 6 números, até 3 selos e 2 botões. Também mostra campos sem sentido para ativos de saldo: "Qtd 1 · Preço médio R$ 6,50" na poupança, "Qtd 0,02" no Tesouro.
4. **Hierarquia plana.** Os títulos editoriais dos blocos de estratégia são maiores que os valores em dinheiro.
5. **Cadastro inline.** O formulário longo empurra a página para baixo e mistura campos obrigatórios com opcionais.
6. **Sem visão de movimentações.** O histórico existe, mas só por ativo.
7. **Faltam dados para o que foi pedido:**
   - histórico de valor da carteira;
   - indexador, taxa, vencimento e liquidez de renda fixa;
   - eventos de rendimento, dividendo e amortização;
   - metas de patrimônio e de aporte.

## Decisões tomadas com o usuário

| Tema | Decisão |
|---|---|
| Visual | Piloto da nova identidade: fundo `#F4F3FA`, cards brancos, índigo `#4F46E5`, Manrope, ícones Fluent Emoji 3D (MIT) servidos localmente. O modo escuro segue a variante aprovada: fundo `#0F0E17`, card `#1A1826`, índigo claro. |
| Escopo do visual | Só dentro do módulo, via classe de tema no contêiner da página (`.theme-v2`), que redefine os tokens CSS. O menu lateral e as outras telas não mudam. |
| Navegação | Abas internas: **Visão geral · Carteira · Movimentações · Análise · Metas**. No celular a barra de abas rola na horizontal. |
| Visão geral | **Painel em grade (B).** À esquerda, o patrimônio em destaque com filtro de período e gráfico de evolução. À direita, 3 cards de apoio (Aportado, Rendimento, Proventos). Embaixo, uma rosca por classe e as maiores posições. No celular vira uma coluna. |
| Carteira | **Grade de cartões (B).** Cada cartão traz nome, instituição, saldo em destaque, valor aplicado, rendimento em %, % da carteira e vencimento (selo âmbar se faltarem 30 dias ou menos). No topo ficam fixos a busca, os chips de classe, a ordenação e o seletor "Agrupado / Lista". |
| Cadastro | **Tela única com "Mais detalhes" (B)**, aberta por cima da página. Ordem: tipo (grade com ícones), campos essenciais do tipo, "Mais detalhes" recolhido, opção "Lançar nas despesas" e o botão Salvar. |
| Histórico | **Foto diária + reconstrução do passado.** |

## Arquitetura da informação

### Visão geral
- **Patrimônio investido**: valor atual, com variação em R$ e em % no período escolhido.
- **Períodos**: 30 dias, 90 dias, 6 meses, 12 meses e Tudo.
- **Gráfico de evolução**: o valor investido em linha. Pontos estimados aparecem com aparência própria (tracejado ou opacidade).
- **Cards de apoio**:
  - Aportado: aportes líquidos no período.
  - Rendimento: o ganho do período, calculado pela regra abaixo.
  - Proventos: os recebidos no período.
- **Por classe**: rosca com legenda e percentuais.
- **Maiores posições**: as 5 maiores, com instituição.
- **Atenção**, faixa que só aparece se houver itens: vencimentos em até 30 dias e ativos com queda acima de 10% desde a compra.

**Rentabilidade do período** = (valor no fim − valor no início − aportes líquidos no período) ÷ valor no início. Os aportes líquidos são compras + aportes − vendas − resgates. Em "Tudo", a base é o total aportado.

### Carteira
- **Classes**:
  - Renda fixa: Tesouro Direto, CDB, LCI/LCA, Outros renda fixa.
  - Fundos.
  - Ações, FIIs, ETFs.
  - Cripto, Poupança, Outros.
- **Busca** por nome ou ticker.
- **Chips de classe**, com "Todos" como padrão.
- **Ordenação**: maior saldo, maior rendimento %, pior rendimento %, vencimento mais próximo, nome.
- **Agrupado / Lista**: no modo agrupado, um cabeçalho por classe mostra o total e o % da classe.
- **Ativos de saldo** (poupança, CDB, LCI/LCA, fundos, outros renda fixa) não exibem quantidade nem preço médio.
- **Posições encerradas**: seção recolhida no fim.

### Detalhe do ativo (por cima da página)
- **Topo**: saldo, valor aplicado, rendimento em R$ e em %, e % da carteira.
- **Dados**: instituição, vencimento, indexador e taxa, e liquidez, cada um quando existir.
- **Ações**: Aportar/Comprar, Resgatar/Vender, Editar, Excluir.
- **Histórico do ativo**: inclui os botões "Lançar receita/despesa", que já existem.

### Movimentações
- **Linha do tempo** de todas as operações: compra, aporte, venda, resgate e as novas — rendimento/juros, dividendo e amortização.
- **Cores**: entradas na carteira (compra, aporte) e saídas (venda, resgate, amortização) com cor e sinal distintos. Proventos (rendimento, dividendo) ganham o próprio ícone.
- **Filtros**: período, ativo e tipo.
- **Totais do período**: aportado, resgatado e proventos.
- **"Registrar movimentação"** abre o cadastro em modo curto: ativo, tipo, valor e data.
- **Seção "Previstos"**: proventos estimados (o atual DividendsCard), visualmente distintos dos recebidos.

### Análise
- **Rentabilidade** por ativo e por classe, em barras horizontais ordenadas.
- **Concentração** por ativo e por instituição, com aviso quando um item passar de 30%.
- **Próximos vencimentos** dos próximos 12 meses.
- **Carteira × IBOV**, migrado de onde está hoje.
- **"Onde aportar"** (AporteCard) e **"Nota dos ativos"** (ChecklistCard) como cards sem sanfona.

### Metas
- **Reserva de emergência**: o ReserveCard atual, com os pilares.
- **Meta de patrimônio**: alvo e data, barra de progresso e aporte mensal necessário.
- **Meta de aporte mensal**: alvo do mês e quanto já foi aportado, calculado pelas movimentações.
- **Progresso por objetivo**: Reserva, Aposentadoria etc., derivado do campo `purpose` que já existe.

### O que sai da tela principal
- O bloco "Resultado da carteira", que era redundante.
- O "IBOV hoje" (a barra de mercado global já mostra).
- As sanfonas de estratégia, que vão para Análise e Metas.

## Modelo de dados

Todos os campos novos são opcionais. Dados antigos continuam válidos, sem migração destrutiva.

- `AssetType` ganha `'cdb' | 'lci_lca' | 'fundo'`. `'renda_fixa'` passa a ter o rótulo "Outros renda fixa". Os novos tipos são "de saldo", com o mesmo tratamento de poupança e renda fixa nos cálculos atuais.
- `InvestmentPosition` ganha:
  - `indexer?: 'cdi' | 'ipca' | 'selic' | 'pre'`
  - `rate?: number`: % do CDI, ou taxa sobre o IPCA/prefixada ao ano.
  - `maturity?: string`, no formato YYYY-MM-DD. No Tesouro vem do título.
  - `liquidity?: 'diaria' | 'vencimento' | 'dias'`, com `liquidityDays?: number`.
- `OperationType` ganha `'income' | 'dividend' | 'amortization'`.
  - Usam `amount`.
  - `income` e `dividend` não alteram quantidade nem custo. Entram nos proventos e podem lançar receita com a mesma regra da venda (`entryFromOperation`, id `invest:<opId>`).
  - `amortization` reduz o custo aplicado, proporcionalmente, como já é feito em `withdraw`.
- **Foto diária**:
  - Formato: `PortfolioSnapshot { date: YYYY-MM-DD; total: number; invested: number; byClass: Record<string, number>; estimated?: boolean }`.
  - Armazenamento: store própria persistida e incluída no `SyncPayload` (`portfolio_snapshots`), com merge por data e o mais recente vencendo.
  - Criação: ao abrir o app, no máximo uma vez por dia, depois das cotações carregarem.
- **Reconstrução**:
  - Roda uma vez e depois quando faltarem dias.
  - Ações, FIIs e ETFs: histórico de cotações via Yahoo. Precisa de endpoint de série histórica, a confirmar se o atual cobre.
  - Tesouro: PU por data (`/api/tesouro` com `data`).
  - Ativos de saldo: o valor aplicado acumulado.
  - Snapshots reconstruídos ficam com `estimated: true` e nunca sobrescrevem uma foto real.
- **Metas**: store `investment-goals`, com `{ patrimonio?: { target, date }, aporteMensal?: number }`, sincronizada no `SyncPayload`.

## Restrições

- **Limite da Vercel Hobby**: 12 funções. Helpers em `api/_lib`. Nenhum endpoint novo sem antes contar as funções. Preferir estender endpoints existentes.
- **Ícones 3D**: os PNGs da Fluent Emoji 3D ficam em `public/icons3d/`, com o aviso de licença MIT. Sem CDN em runtime.
- **Acessibilidade**:
  - contraste AA nos dois temas;
  - alvos de toque de pelo menos 40px;
  - abas com `role="tablist"`;
  - telas sobrepostas com foco preso e fechamento por Esc.
- **Responsivo**: 375px sem rolagem horizontal; grade de 2 colunas a partir de 768px.
- **Cálculos existentes** são mantidos e reutilizados, sem duplicar: preço médio, resultado realizado e em aberto, proventos, reserva, IBOV, notas e aporte sugerido.

## Entregas

Cada etapa tem plano próprio. É testada localmente com dados fictícios e publicada só com aprovação.

1. Tema `.theme-v2` no módulo, abas, Visão geral sem gráfico, Carteira, detalhe do ativo. Usa apenas os dados atuais.
2. Cadastro novo, com os campos de renda fixa e os tipos CDB, LCI/LCA e Fundo. Tipos novos de movimentação. Aba Movimentações.
3. Foto diária, reconstrução do passado, gráfico e filtros de período na Visão geral. Aba Análise.
4. Aba Metas.

## Testes

- **Unitários (Vitest)**:
  - rentabilidade do período;
  - aportes líquidos;
  - agrupamento e ordenação da carteira;
  - vencimentos próximos;
  - concentração;
  - efeito dos novos tipos de operação;
  - merge de snapshots;
  - reconstrução, com fetch mockado.
- **Visual**: em cada etapa, as abas em 375px e em desktop, nos temas claro e escuro, com dados fictícios. Verificação de que o resto do app não mudou.
- **Regressão**: os 584 testes atuais continuam passando.

## Pendência

- A mensagem original do usuário chegou cortada em "4. Experiência e usabilidade — 1. O usuário deve entender facilmente onde está". Regras adicionais dessa seção serão incorporadas quando ele as enviar.
