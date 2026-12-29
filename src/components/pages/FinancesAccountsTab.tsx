import { ModalPresence } from '../ModalPresence';
import { useMemo, useState } from 'react';
import {
  formatShortDateLabelPt,
  getAccountTypeMeta,
  getCategoryMeta,
  getMonthNamePt,
  type AccountsPortfolioSummary,
  type FinanceAccount,
  type FinanceItem,
  type FinanceOccurrence,
  type FinancesData,
} from '../../lib/finances';
import {
  getAccountLedger,
  getActiveInvoiceForCard,
  getCreditCardInvoice,
  type CreditCardInvoice,
} from '../../lib/financesAnalytics';
import { FinanceBadge, FinanceBankBadge, FinanceCardArt } from '../FinanceBadge';
import {
  ArrowLeftRightIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  EditIcon,
  PlusIcon,
} from '../Icons';
import { formatDisplayMoney } from './FinancesCharts';
import {
  ACCOUNT_TEMPLATES,
  FinanceAccountModal,
  PayInvoiceModal,
  createAccountDraft,
  type AccountDraft,
} from './FinancesModals';

export function FinancesAccountsTab({
  data,
  portfolio,
  viewYear,
  viewMonth0,
  todayIso,
  monthName,
  initialSelectedAccountId,
  readOnly,
  onSaveAccount,
  onDeleteAccount,
  onPayInvoice,
  onOpenAddOnAccount,
  onOpenTransfer,
  onOpenEditItem,
}: {
  data: FinancesData;
  portfolio: AccountsPortfolioSummary;
  viewYear: number;
  viewMonth0: number;
  todayIso: string;
  monthName: string;
  initialSelectedAccountId?: string | null;
  readOnly: boolean;
  onSaveAccount: (account: FinanceAccount) => void;
  onDeleteAccount: (id: string) => void;
  onPayInvoice: (params: {
    cardAccountId: string;
    sourceAccountId: string;
    amountCents: number;
    date: string;
    billMonth: string;
    note?: string;
  }) => void;
  onOpenAddOnAccount: (accountId: string) => void;
  onOpenTransfer: (fromAccountId: string) => void;
  onOpenEditItem: (item: FinanceItem, occ?: FinanceOccurrence) => void;
}) {
  const [accountDraft, setAccountDraft] = useState<AccountDraft | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(initialSelectedAccountId ?? null);
  const [invoiceOffset, setInvoiceOffset] = useState(() => {
    const firstCard = portfolio.accounts.find((a) => a.account.type === 'credit')?.account;
    if (!firstCard) return 0;
    const active = getActiveInvoiceForCard(data, firstCard, todayIso);
    const [ay, am] = active.invoiceMonthKey.split('-').map((n) => Number.parseInt(n, 10));
    if (!Number.isFinite(ay) || !Number.isFinite(am)) return 0;
    return (ay - viewYear) * 12 + (am - 1 - viewMonth0);
  });
  const [payingInvoice, setPayingInvoice] = useState<CreditCardInvoice | null>(null);

  const cur = data.currency;
  const hide = data.hideValues;

  const creditEntries = portfolio.accounts.filter((a) => a.account.type === 'credit');
  const bankEntries = portfolio.accounts.filter((a) => a.account.type !== 'credit');
  const sourceLiquidAccounts = bankEntries.map((b) => b.account);

  const invoiceDate = useMemo(
    () => new Date(viewYear, viewMonth0 + invoiceOffset, 1),
    [viewYear, viewMonth0, invoiceOffset],
  );
  const invYear = invoiceDate.getFullYear();
  const invMonth0 = invoiceDate.getMonth();

  const totalCardLimit = creditEntries.reduce((s, c) => s + (c.account.creditLimitCents ?? 0), 0);
  const cardInvoicesMap = useMemo(() => {
    const map = new Map<string, CreditCardInvoice>();
    for (const c of creditEntries) {
      map.set(c.account.id, getCreditCardInvoice(data, c.account, invYear, invMonth0, todayIso));
    }
    return map;
  }, [creditEntries, data, invYear, invMonth0, todayIso]);

  const totalOpenInvoices = Array.from(cardInvoicesMap.values()).reduce(
    (s, inv) => s + inv.remainingCents,
    0,
  );
  const totalAvailableLimit = Math.max(0, totalCardLimit - totalOpenInvoices);

  const effectiveSelectedId =
    selectedId && portfolio.accounts.some((a) => a.account.id === selectedId)
      ? selectedId
      : creditEntries[0]?.account.id ?? bankEntries[0]?.account.id ?? null;

  const selectedEntry = portfolio.accounts.find((a) => a.account.id === effectiveSelectedId) ?? null;
  const selectedInvoice =
    selectedEntry?.account.type === 'credit'
      ? cardInvoicesMap.get(selectedEntry.account.id) ?? null
      : null;

  const selectedBankLedger = useMemo(() => {
    if (!selectedEntry || selectedEntry.account.type === 'credit') return null;
    return getAccountLedger(data, selectedEntry.account.id, viewYear, viewMonth0, todayIso);
  }, [data, selectedEntry, viewYear, viewMonth0, todayIso]);

  const statusLabel = (st: CreditCardInvoice['status']) =>
    st === 'paid' ? 'Paga' : st === 'overdue' ? 'Vencida' : st === 'closed' ? 'Fechada' : 'Aberta';

  return (
    <div className="fin-hub-stack">
      {/* Portfolio KPI Strip */}
      <div className="fin-metric-strip">
        <div className="fin-metric-cell">
          <span className="fin-kpi-label">Ativos em contas</span>
          <span className="fin-kpi-value">{formatDisplayMoney(portfolio.totalAssetsCents, cur, hide)}</span>
          <span className="fin-kpi-sub">{bankEntries.length} conta(s) ativa(s)</span>
        </div>

        <div className="fin-metric-cell">
          <span className="fin-kpi-label">Faturas ({getMonthNamePt(invMonth0).toLowerCase()})</span>
          <span className="fin-kpi-value">{formatDisplayMoney(totalOpenInvoices, cur, hide)}</span>
          <span className={`fin-kpi-sub${totalOpenInvoices > 0 ? ' is-warn' : ''}`}>
            {creditEntries.length} cartão(ões)
          </span>
        </div>

        <div className="fin-metric-cell">
          <span className="fin-kpi-label">Patrimônio líquido</span>
          <span className={`fin-kpi-value${portfolio.netWorthCents < 0 ? ' is-neg' : ' fin-pos-text'}`}>
            {formatDisplayMoney(portfolio.netWorthCents, cur, hide)}
          </span>
          <span className="fin-kpi-sub">Ativos − faturas em aberto</span>
        </div>

        <div className="fin-metric-cell">
          <span className="fin-kpi-label">Limite disponível</span>
          <span className="fin-kpi-value">
            {totalCardLimit > 0 ? formatDisplayMoney(totalAvailableLimit, cur, hide) : '—'}
          </span>
          <span className="fin-kpi-sub">
            {totalCardLimit > 0
              ? `de ${formatDisplayMoney(totalCardLimit, cur, hide)}`
              : 'Defina limite nos cartões'}
          </span>
        </div>
      </div>

      {/* Empty state */}
      {portfolio.accounts.length === 0 ? (
        <section className="fin-panel-card">
          <div className="fin-empty-box">
            <p className="fin-empty-title">Cadastre suas contas bancárias e cartões de crédito</p>
            <p className="fin-empty-desc">
              Acompanhe faturas por data real de fechamento e vencimento, pague faturas com transferência automática e consulte o extrato individual de cada conta.
            </p>
            {!readOnly && (
              <div className="fin-quick-presets">
                {ACCOUNT_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.name}
                    type="button"
                    className="fin-quick-preset-btn"
                    onClick={() => setAccountDraft(createAccountDraft(cur, undefined, tpl))}
                  >
                    <FinanceBankBadge
                      account={{
                        name: tpl.name,
                        type: tpl.type,
                        institution: tpl.institution,
                        color: tpl.color,
                        icon: tpl.icon,
                      }}
                      size="xs"
                    />
                    <span>+ {tpl.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>
      ) : (
        <div className="fin-accounts-split">
          <div className="fin-accounts-list-col">
            {/* Virtual Credit Cards Showcase */}
            {creditEntries.length > 0 && (
              <section className="fin-panel-card" aria-label="Cartões de crédito">
              <div className="fin-card-head">
                <div>
                  <h3 className="fin-card-title">Cartões de Crédito</h3>
                  <span className="fin-card-subtitle">
                    Clique em um cartão para abrir a fatura detalhada e pagar
                  </span>
                </div>
                {!readOnly && (
                  <button
                    type="button"
                    className="spec-ghost-btn"
                    onClick={() =>
                      setAccountDraft(
                        createAccountDraft(cur, undefined, ACCOUNT_TEMPLATES[1]),
                      )
                    }
                  >
                    <PlusIcon size={14} />
                    <span>Novo cartão</span>
                  </button>
                )}
              </div>

              <div className="fin-vcards-grid">
                {creditEntries.map((entry) => {
                  const inv = cardInvoicesMap.get(entry.account.id)!;
                  const accent = entry.account.color || '#7C3AED';
                  const limit = entry.account.creditLimitCents ?? 0;
                  const pct = limit > 0 ? Math.round((inv.remainingCents / limit) * 100) : null;
                  const isSel = effectiveSelectedId === entry.account.id;
                  return (
                    <article
                      key={entry.account.id}
                      className={`fin-vcard${isSel ? ' is-selected' : ''}`}
                      style={{ '--fin-vcard-accent': accent } as React.CSSProperties}
                      onClick={() => setSelectedId(entry.account.id)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedId(entry.account.id);
                        }
                      }}
                    >
                      <div className="fin-vcard-media">
                        <FinanceCardArt account={entry.account} variant="full" />
                      </div>

                      <div className="fin-vcard-body">
                        <div className="fin-vcard-head-row">
                          <div className="fin-vcard-id">
                            <FinanceBankBadge account={entry.account} size="sm" />
                            <div className="fin-vcard-id-copy">
                              <div className="fin-vcard-inst">
                                {entry.account.institution || 'Cartão de crédito'}
                              </div>
                              <div className="fin-vcard-name">{entry.account.name}</div>
                            </div>
                          </div>
                          <div className="fin-vcard-head-actions">
                            <span className={`fin-inv-badge fin-inv-badge--${inv.status}`}>
                              {statusLabel(inv.status)}
                            </span>
                            {!readOnly && (
                              <button
                                type="button"
                                className="fin-vcard-edit-btn"
                                aria-label={`Editar ${entry.account.name}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setAccountDraft(createAccountDraft(cur, entry.account));
                                }}
                              >
                                <EditIcon size={12} />
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="fin-vcard-top">
                          <div className="fin-vcard-amount">
                            <span className="fin-vcard-label">
                              Fatura · {getMonthNamePt(invMonth0).toLowerCase()}
                            </span>
                            <strong>{formatDisplayMoney(inv.remainingCents, cur, hide)}</strong>
                          </div>
                        </div>

                        {pct !== null && (
                          <div className="fin-vcard-meter">
                            <div className="fin-vcard-track">
                              <div
                                className={`fin-vcard-fill${pct >= 95 ? ' is-over' : pct >= 75 ? ' is-warn' : ''}`}
                                style={{ width: `${Math.min(100, pct)}%` }}
                              />
                            </div>
                            <div className="fin-vcard-meta">
                              <span>{pct}% usado</span>
                              <span>
                                Disp.: {formatDisplayMoney(Math.max(0, limit - inv.remainingCents), cur, hide)}
                              </span>
                            </div>
                          </div>
                        )}

                        <div className="fin-vcard-dates">
                          <span>Fecha dia {entry.account.closingDay ?? '—'}</span>
                          <span>Vence dia {entry.account.dueDay ?? '—'}</span>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          {/* Bank / Reserve / Investment / Cash Accounts */}
          <section className="fin-panel-card" aria-label="Contas e carteiras">
            <div className="fin-card-head">
              <div>
                <h3 className="fin-card-title">Contas, Reservas & Investimentos</h3>
                <span className="fin-card-subtitle">
                  Clique em uma conta para ver seu extrato e saldo corrido
                </span>
              </div>
              {!readOnly && (
                <button
                  type="button"
                  className="spec-primary-btn"
                  onClick={() => setAccountDraft(createAccountDraft(cur))}
                >
                  <PlusIcon size={14} />
                  <span>Nova conta</span>
                </button>
              )}
            </div>

            {bankEntries.length === 0 ? (
              <div className="fin-inline-empty">
                Adicione sua conta corrente para pagar faturas e acompanhar o saldo diário.
              </div>
            ) : (
              <div className="fin-cards-grid">
                {bankEntries.map((entry) => {
                  const { account } = entry;
                  const typeMeta = getAccountTypeMeta(account.type);
                  const isSel = effectiveSelectedId === account.id;
                  return (
                    <article
                      key={account.id}
                      className={`fin-account-card fin-account-card--interactive${isSel ? ' is-selected' : ''}`}
                      style={{ '--fin-acc-accent': account.color || '#2563EB' } as React.CSSProperties}
                      onClick={() => setSelectedId(account.id)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedId(account.id);
                        }
                      }}
                    >
                      <div className="fin-account-head">
                        <div className="fin-account-id">
                          <FinanceBankBadge account={account} size="lg" />
                          <div>
                            <div className="fin-account-name">{account.name}</div>
                            <div className="fin-account-type">
                              {account.institution ? `${account.institution} · ` : ''}
                              {typeMeta.label}
                            </div>
                          </div>
                        </div>

                        {!readOnly && (
                          <div className="fin-card-head-actions">
                            <button
                              type="button"
                              className="fin-row-action-btn"
                              aria-label={`Transferir de ${account.name}`}
                              title="Transferir"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenTransfer(account.id);
                              }}
                            >
                              <ArrowLeftRightIcon size={14} />
                            </button>
                            <button
                              type="button"
                              className="fin-row-action-btn"
                              aria-label={`Editar ${account.name}`}
                              title="Editar conta"
                              onClick={(e) => {
                                e.stopPropagation();
                                setAccountDraft(createAccountDraft(cur, account));
                              }}
                            >
                              <EditIcon size={14} />
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="fin-account-body">
                        <div className="fin-account-metric-row">
                          <div>
                            <span className="fin-account-metric-label">Saldo atual</span>
                            <span className={`fin-account-metric-val${entry.currentBalanceCents < 0 ? ' is-neg' : ''}`}>
                              {formatDisplayMoney(entry.currentBalanceCents, cur, hide)}
                            </span>
                          </div>
                          {entry.projectedBalanceCents !== entry.currentBalanceCents && (
                            <div style={{ textAlign: 'right' }}>
                              <span className="fin-account-metric-label">Previsto mês</span>
                              <span className="fin-account-metric-sub">
                                {formatDisplayMoney(entry.projectedBalanceCents, cur, hide)}
                              </span>
                            </div>
                          )}
                        </div>
                        <span className="fin-account-meta-line">
                          {entry.monthInflowCents > 0 && (
                            <span className="fin-pos-text">
                              +{formatDisplayMoney(entry.monthInflowCents, cur, hide)}{' '}
                            </span>
                          )}
                          {entry.monthOutflowCents > 0 && (
                            <span>−{formatDisplayMoney(entry.monthOutflowCents, cur, hide)} </span>
                          )}
                          {(entry.transferInCents > 0 || entry.transferOutCents > 0) && (
                            <span className="fin-trans-text">
                              ⇄ {formatDisplayMoney(entry.transferInCents + entry.transferOutCents, cur, hide)}{' '}
                            </span>
                          )}
                          · {entry.itemCount} mov.
                        </span>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
          </div>

          <div className="fin-accounts-detail-col">
            {/* Drill-down Panel: Selected Credit Card Invoice OR Account Ledger */}
            {selectedInvoice && (
            <section className="fin-panel-card fin-detail-panel" aria-label="Fatura detalhada do cartão">
              <div className="fin-card-head">
                <div>
                  <div className="fin-detail-title-line">
                    <FinanceCardArt account={selectedInvoice.account} variant="mini" />
                    <h3 className="fin-card-title">
                      Fatura · {selectedInvoice.account.name}
                    </h3>
                    <span className={`fin-inv-badge fin-inv-badge--${selectedInvoice.status}`}>
                      {statusLabel(selectedInvoice.status)}
                    </span>
                  </div>
                  <span className="fin-card-subtitle">
                    Período: {selectedInvoice.periodStart.split('-').reverse().slice(0, 2).join('/')} até{' '}
                    {selectedInvoice.periodEnd.split('-').reverse().slice(0, 2).join('/')} · Vencimento:{' '}
                    {selectedInvoice.dueDate.split('-').reverse().join('/')}
                    {selectedInvoice.status === 'open' && selectedInvoice.daysUntilClose >= 0
                      ? ` · fecha em ${selectedInvoice.daysUntilClose}d`
                      : ''}
                  </span>
                </div>

                <div className="fin-sort-controls">
                  <div className="fin-month-mini-nav">
                    <button
                      type="button"
                      className="fin-cal-nav-btn"
                      onClick={() => setInvoiceOffset((o) => o - 1)}
                      aria-label="Fatura anterior"
                    >
                      <ChevronLeftIcon size={16} />
                    </button>
                    <span className="fin-month-mini-label">{selectedInvoice.invoiceLabel}</span>
                    <button
                      type="button"
                      className="fin-cal-nav-btn"
                      onClick={() => setInvoiceOffset((o) => o + 1)}
                      aria-label="Próxima fatura"
                    >
                      <ChevronRightIcon size={16} />
                    </button>
                  </div>

                  {!readOnly && (
                    <>
                      <button
                        type="button"
                        className="spec-ghost-btn"
                        onClick={() => onOpenAddOnAccount(selectedInvoice.account.id)}
                      >
                        <PlusIcon size={14} />
                        <span>Lançar no cartão</span>
                      </button>
                      {selectedInvoice.remainingCents > 0 && (
                        <button
                          type="button"
                          className="spec-primary-btn"
                          onClick={() => setPayingInvoice(selectedInvoice)}
                        >
                          <CheckIcon size={14} />
                          <span>Pagar fatura</span>
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>

              <div className="fin-inv-summary-row">
                <div>
                  <span className="fin-kpi-label">Compras na fatura</span>
                  <strong>{formatDisplayMoney(selectedInvoice.totalChargesCents, cur, hide)}</strong>
                </div>
                {selectedInvoice.installmentsTotalCents > 0 && (
                  <div>
                    <span className="fin-kpi-label">Parcelamentos</span>
                    <strong>{formatDisplayMoney(selectedInvoice.installmentsTotalCents, cur, hide)}</strong>
                  </div>
                )}
                <div>
                  <span className="fin-kpi-label">Pagamentos abatidos</span>
                  <strong className="fin-pos-text">
                    {formatDisplayMoney(selectedInvoice.totalPaymentsCents, cur, hide)}
                  </strong>
                </div>
                <div>
                  <span className="fin-kpi-label">Total em aberto</span>
                  <strong className={selectedInvoice.remainingCents > 0 ? '' : 'fin-pos-text'}>
                    {formatDisplayMoney(selectedInvoice.remainingCents, cur, hide)}
                  </strong>
                </div>
              </div>

              {selectedInvoice.charges.length === 0 && selectedInvoice.payments.length === 0 ? (
                <div className="fin-inline-empty">
                  Nenhuma compra registrada no ciclo de {selectedInvoice.invoiceLabel}.
                </div>
              ) : (
                <ul className="fin-list">
                  {selectedInvoice.charges.map((occ) => (
                    <li key={occ.key} className="fin-row">
                      <FinanceBadge item={occ.item} size="sm" />
                      <button
                        type="button"
                        className="fin-row-body"
                        onClick={() => onOpenEditItem(occ.item, occ)}
                      >
                        <span className="fin-row-title-line">
                          <span className="fin-row-title">{occ.item.name}</span>
                          {occ.installmentTotal && (
                            <span className="fin-row-tag">
                              {occ.installmentIndex}/{occ.installmentTotal}
                            </span>
                          )}
                        </span>
                        <span className="fin-row-sub">
                          {formatShortDateLabelPt(occ.date, todayIso)} ·{' '}
                          {getCategoryMeta(occ.item.category).label}
                        </span>
                      </button>
                      <strong className="fin-row-amount">
                        {formatDisplayMoney(occ.amountCents, cur, hide)}
                      </strong>
                    </li>
                  ))}
                  {selectedInvoice.payments.map((pay) => (
                    <li key={pay.key} className="fin-row is-income">
                      <span className="fin-payment-dot" aria-hidden="true">
                        <CheckIcon size={12} />
                      </span>
                      <button
                        type="button"
                        className="fin-row-body"
                        onClick={() => onOpenEditItem(pay.item, pay)}
                      >
                        <span className="fin-row-title-line">
                          <span className="fin-row-title">{pay.item.name}</span>
                          <span className="fin-row-tag fin-row-tag--income">Pagamento</span>
                        </span>
                        <span className="fin-row-sub">
                          {formatShortDateLabelPt(pay.date, todayIso)}
                        </span>
                      </button>
                      <strong className="fin-row-amount fin-pos-text">
                        −{formatDisplayMoney(pay.amountCents, cur, hide)}
                      </strong>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {selectedEntry && selectedEntry.account.type !== 'credit' && selectedBankLedger && (
            <section className="fin-panel-card fin-detail-panel" aria-label="Extrato da conta selecionada">
              <div className="fin-card-head">
                <div>
                  <h3 className="fin-card-title">
                    Extrato · {selectedEntry.account.name} ({monthName})
                  </h3>
                  <span className="fin-card-subtitle">
                    Saldo base: {formatDisplayMoney(selectedBankLedger.openingCents, cur, hide)} →
                    Fechamento previsto: {formatDisplayMoney(selectedBankLedger.closingCents, cur, hide)}
                  </span>
                </div>
                <div className="fin-sort-controls">
                  {!readOnly && (
                    <>
                      <button
                        type="button"
                        className="spec-ghost-btn"
                        onClick={() => onOpenTransfer(selectedEntry.account.id)}
                      >
                        <ArrowLeftRightIcon size={14} />
                        <span>Transferir</span>
                      </button>
                      <button
                        type="button"
                        className="spec-primary-btn"
                        onClick={() => onOpenAddOnAccount(selectedEntry.account.id)}
                      >
                        <PlusIcon size={14} />
                        <span>Novo nesta conta</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => setSelectedId(null)}
                    aria-label="Fechar extrato"
                  >
                    <CloseIcon size={14} />
                  </button>
                </div>
              </div>

              {selectedBankLedger.rows.length === 0 ? (
                <div className="fin-inline-empty">
                  Nenhuma movimentação vinculada a {selectedEntry.account.name} em {monthName}.
                </div>
              ) : (
                <ul className="fin-list">
                  {selectedBankLedger.rows.map((row) => (
                    <li key={row.key} className="fin-row">
                      <FinanceBadge item={row.occurrence.item} size="sm" />
                      <button
                        type="button"
                        className="fin-row-body"
                        onClick={() => onOpenEditItem(row.occurrence.item, row.occurrence)}
                      >
                        <span className="fin-row-title-line">
                          <span className="fin-row-title">{row.occurrence.item.name}</span>
                          {row.occurrence.item.kind === 'transfer' && (
                            <span className="fin-row-tag fin-row-tag--transfer">
                              {row.counterparty ? `⇄ ${row.counterparty}` : 'Transferência'}
                            </span>
                          )}
                        </span>
                        <span className="fin-row-sub">
                          {formatShortDateLabelPt(row.occurrence.date, todayIso)} · Saldo após:{' '}
                          {formatDisplayMoney(row.runningBalanceCents, cur, hide)}
                        </span>
                      </button>
                      <strong
                        className={`fin-row-amount${row.direction === 'in' ? ' fin-pos-text' : ''}`}
                      >
                        {row.direction === 'in' ? '+' : '−'}
                        {formatDisplayMoney(row.occurrence.amountCents, cur, hide)}
                      </strong>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
          </div>
        </div>
      )}

      <ModalPresence value={accountDraft}>
        {(draft) => (
          <FinanceAccountModal
            draft={draft}
            currency={cur}
            onSave={(acc) => {
              onSaveAccount(acc);
              setAccountDraft(null);
              setSelectedId(acc.id);
            }}
            onDelete={(id) => {
              onDeleteAccount(id);
              setAccountDraft(null);
              if (selectedId === id) setSelectedId(null);
            }}
            onClose={() => setAccountDraft(null)}
          />
        )}
      </ModalPresence>

      <ModalPresence value={payingInvoice}>
        {(inv) => (
          <PayInvoiceModal
            invoice={inv}
            sourceAccounts={sourceLiquidAccounts}
            currency={cur}
            todayIso={todayIso}
            onConfirm={(params) => {
              onPayInvoice(params);
              setPayingInvoice(null);
            }}
            onClose={() => setPayingInvoice(null)}
          />
        )}
      </ModalPresence>
    </div>
  );
}
