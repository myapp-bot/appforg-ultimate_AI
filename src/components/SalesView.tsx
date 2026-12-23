import React, { useMemo, useState } from 'react';
import { Copy, Download, Pencil, Plus, Printer } from 'lucide-react';
import {
  addDaysIso,
  buildCsv,
  can,
  dateFr,
  downloadTextFile,
  EPS,
  formatMoney,
  invoiceCredits,
  invoiceDue,
  invoiceNet,
  invoicePaid,
  invoicePending,
  invoiceStatusLabel,
  isoDay,
  isQuoteExpired,
  ORDER_FLOW,
  orderSummary,
  QUOTE_FLOW,
  round2,
} from '../domain/domain';
import type {
  CreditRecord,
  InvoiceRecord,
  InvoiceType,
  MemberRecord,
  OrderRecord,
  OrderStatus,
  PaymentRecord,
  QuoteRecord,
  QuoteStatus,
  WorkspaceState,
} from '../types';
import {
  Button,
  EmptyState,
  Field,
  Input,
  Modal,
  Pagination,
  SearchBar,
  Select,
  StatusLabel,
  TabBar,
  Textarea,
} from './ui';

type SalesTab = 'devis' | 'commandes' | 'factures' | 'paiements' | 'avoirs';

export function SalesView({
  state,
  member,
  onNewQuote,
  onEditQuote,
  onDuplicateQuote,
  onSetQuoteStatus,
  onCreateOrderFromQuote,
  onSetOrderStatus,
  onCreateInvoice,
  onCreateCredit,
  onCreatePayment,
  onConfirmPayment,
  onRejectPayment,
  onPrint,
}: {
  state: WorkspaceState;
  member: MemberRecord;
  onNewQuote: () => void;
  onEditQuote: (q: QuoteRecord) => void;
  onDuplicateQuote: (id: string) => Promise<void>;
  onSetQuoteStatus: (id: string, status: QuoteStatus) => Promise<void>;
  onCreateOrderFromQuote: (quoteId: string) => Promise<void>;
  onSetOrderStatus: (id: string, status: OrderStatus) => Promise<void>;
  onCreateInvoice: (d: { orderId: string; type: InvoiceType; amount: string; dueDate: string; note: string }) => Promise<boolean>;
  onCreateCredit: (d: { invoiceId: string; amount: string; reason: string }) => Promise<boolean>;
  onCreatePayment: (d: { invoiceId: string; amount: string; method: string; reference: string; proof: string }) => Promise<boolean>;
  onConfirmPayment: (id: string) => Promise<void>;
  onRejectPayment: (id: string, reason: string) => Promise<boolean>;
  onPrint: (
    payload:
      | { kind: 'quote'; item: QuoteRecord }
      | { kind: 'order'; item: OrderRecord }
      | { kind: 'invoice'; item: InvoiceRecord }
      | { kind: 'payment'; item: PaymentRecord }
      | { kind: 'credit'; item: CreditRecord }
  ) => void;
}) {
  const cur = state.config.currency || 'Ar';
  const canSalesW = can(member.role, 'ventes', 'w');
  const canPayR = can(member.role, 'paiements', 'r');
  const canPayW = can(member.role, 'paiements', 'w');

  const [tab, setTab] = useState<SalesTab>('devis');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 20;

  // Invoice modal
  const [invoiceOrder, setInvoiceOrder] = useState<OrderRecord | null>(null);
  const [invType, setInvType] = useState<InvoiceType>('acompte');
  const [invAmount, setInvAmount] = useState('');
  const [invDue, setInvDue] = useState(addDaysIso(isoDay(), 15));
  const [invNote, setInvNote] = useState('');

  // Credit modal
  const [creditInvoice, setCreditInvoice] = useState<InvoiceRecord | null>(null);
  const [creditAmount, setCreditAmount] = useState('');
  const [creditReason, setCreditReason] = useState('');

  // Payment modal
  const [payInvoice, setPayInvoice] = useState<InvoiceRecord | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('');
  const [payRef, setPayRef] = useState('');
  const [payProof, setPayProof] = useState('');

  // Reject payment modal
  const [rejectPay, setRejectPay] = useState<PaymentRecord | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const [busy, setBusy] = useState(false);

  const clientName = (id?: string) => state.clients.find((c) => c.id === id)?.name || '—';
  const orderNumber = (id?: string) => state.orders.find((o) => o.id === id)?.number || '—';
  const invoiceNumber = (id?: string) => state.invoices.find((i) => i.id === id)?.number || '—';
  const activePaymentModes = useMemo(
    () => state.config.paymentModes.filter((m) => !state.config.disabledPaymentModes.includes(m)),
    [state.config.paymentModes, state.config.disabledPaymentModes]
  );

  const term = q.trim().toLowerCase();
  const match = (...fields: Array<string | undefined | null>) =>
    !term || fields.some((f) => String(f || '').toLowerCase().includes(term));

  const quotes = useMemo(
    () => state.quotes.filter((x) => match(x.number, clientName(x.clientId), x.status, x.notes)),
    [state.quotes, state.clients, term]
  );
  const orders = useMemo(
    () => state.orders.filter((x) => match(x.number, x.quoteNumber, clientName(x.clientId), x.status)),
    [state.orders, state.clients, term]
  );
  const invoices = useMemo(
    () => state.invoices.filter((x) => match(x.number, orderNumber(x.orderId), clientName(x.clientId), x.type, x.note)),
    [state.invoices, state.orders, state.clients, term]
  );
  const payments = useMemo(
    () => state.payments.filter((x) => match(x.number, invoiceNumber(x.invoiceId), clientName(x.clientId), x.method, x.reference, x.status)),
    [state.payments, state.invoices, state.clients, term]
  );
  const credits = useMemo(
    () => state.credits.filter((x) => match(x.number, invoiceNumber(x.invoiceId), clientName(x.clientId), x.reason)),
    [state.credits, state.invoices, state.clients, term]
  );

  const switchTab = (next: SalesTab) => {
    setTab(next);
    setPage(1);
  };

  const openInvoiceModal = (order: OrderRecord) => {
    const s = orderSummary(state, order.id);
    const defaultType: InvoiceType = s.invoicedGross <= EPS && order.depositPct > 0 ? 'acompte' : s.toInvoice > EPS ? 'solde' : 'standard';
    const suggested =
      defaultType === 'acompte'
        ? Math.min(s.toInvoice, round2((order.total * order.depositPct) / 100))
        : s.toInvoice;
    setInvoiceOrder(order);
    setInvType(defaultType);
    setInvAmount(String(round2(suggested)));
    setInvDue(addDaysIso(isoDay(), 15));
    setInvNote(defaultType === 'acompte' ? `Acompte ${order.depositPct} %` : defaultType === 'solde' ? 'Solde' : '');
  };

  const openCreditModal = (inv: InvoiceRecord) => {
    const maxCredit = round2(inv.amount - invoiceCredits(state, inv.id) - invoicePaid(state, inv.id));
    setCreditInvoice(inv);
    setCreditAmount(maxCredit > EPS ? String(maxCredit) : '');
    setCreditReason('');
  };

  const openPayModal = (inv: InvoiceRecord) => {
    const avail = Math.max(0, round2(invoiceDue(state, inv) - invoicePending(state, inv.id)));
    setPayInvoice(inv);
    setPayAmount(avail > EPS ? String(avail) : '');
    setPayMethod(activePaymentModes[0] || '');
    setPayRef('');
    setPayProof('');
  };

  const exportCurrentTab = () => {
    if (tab === 'devis') {
      const csv = buildCsv(
        ['Numéro', 'Client', 'Statut', 'Validité', 'Total', 'Acompte %', 'Date'],
        quotes.map((x) => [x.number, clientName(x.clientId), x.status, x.validUntil, x.total, x.depositPct, x.createdDay])
      );
      downloadTextFile(`devis-${isoDay()}.csv`, csv, 'text/csv;charset=utf-8;');
    } else if (tab === 'commandes') {
      const csv = buildCsv(
        ['Numéro', 'Devis', 'Client', 'Statut', 'Total', 'Facturé net', 'Encaissé', 'Date'],
        orders.map((x) => {
          const s = orderSummary(state, x.id);
          return [x.number, x.quoteNumber, clientName(x.clientId), x.status, x.total, s.invoiced, s.paid, x.createdDay];
        })
      );
      downloadTextFile(`commandes-${isoDay()}.csv`, csv, 'text/csv;charset=utf-8;');
    } else if (tab === 'factures') {
      const csv = buildCsv(
        ['Numéro', 'Commande', 'Client', 'Type', 'Montant', 'Avoirs', 'Payé', 'Reste dû', 'Échéance', 'Statut'],
        invoices.map((x) => [
          x.number,
          orderNumber(x.orderId),
          clientName(x.clientId),
          x.type,
          x.amount,
          invoiceCredits(state, x.id),
          invoicePaid(state, x.id),
          invoiceDue(state, x),
          x.dueDate,
          invoiceStatusLabel(state, x),
        ])
      );
      downloadTextFile(`factures-${isoDay()}.csv`, csv, 'text/csv;charset=utf-8;');
    } else if (tab === 'paiements') {
      const csv = buildCsv(
        ['Numéro', 'Facture', 'Client', 'Mode', 'Référence', 'Montant', 'Statut', 'Déclaré le', 'Confirmé le'],
        payments.map((x) => [
          x.number,
          invoiceNumber(x.invoiceId),
          clientName(x.clientId),
          x.method,
          x.reference,
          x.amount,
          x.status,
          x.createdDay,
          x.confirmedAt || '',
        ])
      );
      downloadTextFile(`paiements-${isoDay()}.csv`, csv, 'text/csv;charset=utf-8;');
    } else {
      const csv = buildCsv(
        ['Numéro', 'Facture', 'Client', 'Montant', 'Motif', 'Émis le'],
        credits.map((x) => [x.number, invoiceNumber(x.invoiceId), clientName(x.clientId), x.amount, x.reason, x.issuedAt])
      );
      downloadTextFile(`avoirs-${isoDay()}.csv`, csv, 'text/csv;charset=utf-8;');
    }
  };

  const tabs: Array<{ id: SalesTab; label: string; count: number }> = [
    { id: 'devis', label: 'Devis', count: state.quotes.length },
    { id: 'commandes', label: 'Commandes', count: state.orders.length },
    { id: 'factures', label: 'Factures', count: state.invoices.length },
    ...(canPayR ? [{ id: 'paiements' as const, label: 'Paiements', count: state.payments.length }] : []),
    { id: 'avoirs', label: 'Avoirs', count: state.credits.length },
  ];

  const slicePage = <T,>(list: T[]) => list.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TabBar tabs={tabs} active={tab} onChange={switchTab} />
        <div className="flex flex-wrap items-center gap-2">
          <SearchBar
            value={q}
            onChange={(v) => {
              setQ(v);
              setPage(1);
            }}
            placeholder="Client, n°, référence…"
          />
          <Button variant="secondary" size="sm" onClick={exportCurrentTab}>
            <Download className="h-3.5 w-3.5" /> CSV
          </Button>
          {canSalesW && (
            <Button variant="primary" size="sm" onClick={onNewQuote}>
              <Plus className="h-3.5 w-3.5" /> Nouveau devis
            </Button>
          )}
        </div>
      </div>

      {/* DEVIS */}
      {tab === 'devis' &&
        (quotes.length === 0 ? (
          <EmptyState
            title="Aucun devis"
            description="Créez un devis depuis le catalogue pour amorcer une commande et sa facturation."
            action={
              canSalesW ? (
                <Button variant="primary" onClick={onNewQuote}>
                  <Plus className="h-4 w-4" /> Créer un devis
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3 font-medium">N° Devis</th>
                    <th className="px-4 py-3 font-medium">Client</th>
                    <th className="px-4 py-3 font-medium">Statut</th>
                    <th className="px-4 py-3 font-medium">Validité</th>
                    <th className="px-4 py-3 text-right font-medium">Total</th>
                    <th className="px-4 py-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {slicePage(quotes).map((item) => {
                    const expired = isQuoteExpired(item);
                    const hasOrder = state.orders.some((o) => o.quoteId === item.id);
                    const nextStatuses = QUOTE_FLOW[item.status] || [];
                    return (
                      <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-3">
                          <div className="font-mono text-xs font-medium text-slate-900 dark:text-slate-100">{item.number}</div>
                          {item.revisions > 0 && (
                            <div className="text-[11px] text-slate-500">Rév. {item.revisions}</div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-800 dark:text-slate-200">{clientName(item.clientId)}</td>
                        <td className="px-4 py-3">
                          <StatusLabel label={expired ? 'Expiré' : item.status} />
                        </td>
                        <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
                          {dateFr(item.validUntil)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs font-medium tabular-nums text-slate-900 dark:text-slate-100">
                          {formatMoney(item.total, cur)}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap justify-end gap-1.5">
                            {canSalesW && item.status === 'brouillon' && (
                              <Button size="sm" variant="ghost" title="Modifier le brouillon" onClick={() => onEditQuote(item)}>
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                            )}
                            {canSalesW && (
                              <Button size="sm" variant="ghost" title="Dupliquer" onClick={() => void onDuplicateQuote(item.id)}>
                                <Copy className="h-3.5 w-3.5" />
                              </Button>
                            )}
                            {canSalesW &&
                              nextStatuses.map((st) => (
                                <Button
                                  key={st}
                                  size="sm"
                                  variant={st === 'accepté' ? 'primary' : st === 'refusé' ? 'danger' : 'secondary'}
                                  onClick={() => void onSetQuoteStatus(item.id, st)}
                                >
                                  {st === 'envoyé'
                                    ? 'Envoyer'
                                    : st === 'accepté'
                                      ? 'Accepter'
                                      : st === 'refusé'
                                        ? 'Refuser'
                                        : 'Réviser'}
                                </Button>
                              ))}
                            {canSalesW && item.status === 'accepté' && !hasOrder && (
                              <Button size="sm" variant="primary" onClick={() => void onCreateOrderFromQuote(item.id)}>
                                → Commande
                              </Button>
                            )}
                            <Button size="sm" variant="ghost" title="Imprimer" onClick={() => onPrint({ kind: 'quote', item })}>
                              <Printer className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination page={page} totalItems={quotes.length} pageSize={pageSize} onPage={setPage} />
          </>
        ))}

      {/* COMMANDES */}
      {tab === 'commandes' &&
        (orders.length === 0 ? (
          <EmptyState title="Aucune commande" description="Acceptez un devis puis convertissez-le en commande." />
        ) : (
          <>
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3 font-medium">N° Commande</th>
                    <th className="px-4 py-3 font-medium">Client</th>
                    <th className="px-4 py-3 font-medium">Statut</th>
                    <th className="px-4 py-3 text-right font-medium">Total</th>
                    <th className="px-4 py-3 text-right font-medium">À facturer</th>
                    <th className="px-4 py-3 text-right font-medium">Encaissé</th>
                    <th className="px-4 py-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {slicePage(orders).map((item) => {
                    const s = orderSummary(state, item.id);
                    const nextStatuses = ORDER_FLOW[item.status] || [];
                    return (
                      <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-3">
                          <div className="font-mono text-xs font-medium text-slate-900 dark:text-slate-100">{item.number}</div>
                          <div className="font-mono text-[11px] text-slate-500">{item.quoteNumber}</div>
                        </td>
                        <td className="px-4 py-3 text-slate-800 dark:text-slate-200">{clientName(item.clientId)}</td>
                        <td className="px-4 py-3">
                          <StatusLabel label={item.status} />
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">{formatMoney(s.total, cur)}</td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-amber-700 dark:text-amber-400">
                          {formatMoney(Math.max(0, s.toInvoice), cur)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-emerald-700 dark:text-emerald-400">
                          {formatMoney(s.paid, cur)}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap justify-end gap-1.5">
                            {canSalesW && s.toInvoice > EPS && (
                              <Button size="sm" variant="primary" onClick={() => openInvoiceModal(item)}>
                                Facturer
                              </Button>
                            )}
                            {canSalesW &&
                              nextStatuses.map((st) => (
                                <Button
                                  key={st}
                                  size="sm"
                                  variant="secondary"
                                  onClick={() => void onSetOrderStatus(item.id, st as OrderStatus)}
                                >
                                  → {st}
                                </Button>
                              ))}
                            <Button size="sm" variant="ghost" title="Imprimer" onClick={() => onPrint({ kind: 'order', item })}>
                              <Printer className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination page={page} totalItems={orders.length} pageSize={pageSize} onPage={setPage} />
          </>
        ))}

      {/* FACTURES */}
      {tab === 'factures' &&
        (invoices.length === 0 ? (
          <EmptyState title="Aucune facture" description="Émettez une facture d’acompte, intermédiaire ou de solde depuis une commande." />
        ) : (
          <>
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3 font-medium">N° Facture</th>
                    <th className="px-4 py-3 font-medium">Client</th>
                    <th className="px-4 py-3 font-medium">Type</th>
                    <th className="px-4 py-3 font-medium">Statut</th>
                    <th className="px-4 py-3 font-medium">Échéance</th>
                    <th className="px-4 py-3 text-right font-medium">Net</th>
                    <th className="px-4 py-3 text-right font-medium">Reste dû</th>
                    <th className="px-4 py-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {slicePage(invoices).map((item) => {
                    const net = invoiceNet(state, item);
                    const due = invoiceDue(state, item);
                    const paid = invoicePaid(state, item.id);
                    const pend = invoicePending(state, item.id);
                    const availToPay = round2(due - pend);
                    const maxCredit = round2(net - paid);
                    const label = invoiceStatusLabel(state, item);
                    return (
                      <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-3">
                          <div className="font-mono text-xs font-medium text-slate-900 dark:text-slate-100">{item.number}</div>
                          <div className="font-mono text-[11px] text-slate-500">{orderNumber(item.orderId)}</div>
                        </td>
                        <td className="px-4 py-3 text-slate-800 dark:text-slate-200">{clientName(item.clientId)}</td>
                        <td className="px-4 py-3 text-xs capitalize text-slate-600 dark:text-slate-400">{item.type}</td>
                        <td className="px-4 py-3">
                          <StatusLabel label={label} />
                        </td>
                        <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
                          {dateFr(item.dueDate)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">{formatMoney(net, cur)}</td>
                        <td className="px-4 py-3 text-right font-mono text-xs font-medium tabular-nums">
                          {formatMoney(Math.max(0, due), cur)}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap justify-end gap-1.5">
                            {canSalesW && availToPay > EPS && (
                              <Button size="sm" variant="primary" onClick={() => openPayModal(item)}>
                                Paiement
                              </Button>
                            )}
                            {canSalesW && maxCredit > EPS && (
                              <Button size="sm" variant="secondary" onClick={() => openCreditModal(item)}>
                                Avoir
                              </Button>
                            )}
                            <Button size="sm" variant="ghost" title="Imprimer" onClick={() => onPrint({ kind: 'invoice', item })}>
                              <Printer className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination page={page} totalItems={invoices.length} pageSize={pageSize} onPage={setPage} />
          </>
        ))}

      {/* PAIEMENTS */}
      {tab === 'paiements' &&
        canPayR &&
        (payments.length === 0 ? (
          <EmptyState title="Aucun paiement" description="Les paiements déclarés restent en attente jusqu’à validation manuelle par la Direction." />
        ) : (
          <>
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3 font-medium">N° Paiement</th>
                    <th className="px-4 py-3 font-medium">Facture / Client</th>
                    <th className="px-4 py-3 font-medium">Mode / Référence</th>
                    <th className="px-4 py-3 font-medium">Statut</th>
                    <th className="px-4 py-3 text-right font-medium">Montant</th>
                    <th className="px-4 py-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {slicePage(payments).map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3">
                        <div className="font-mono text-xs font-medium text-slate-900 dark:text-slate-100">{item.number}</div>
                        <div className="font-mono text-[11px] text-slate-500">{dateFr(item.createdDay)}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-mono text-xs text-slate-800 dark:text-slate-200">{invoiceNumber(item.invoiceId)}</div>
                        <div className="text-xs text-slate-500">{clientName(item.clientId)}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="text-xs font-medium text-slate-800 dark:text-slate-200">{item.method}</div>
                        {item.reference && <div className="font-mono text-[11px] text-slate-500">{item.reference}</div>}
                        {item.rejectReason && <div className="text-[11px] text-rose-600 dark:text-rose-400">{item.rejectReason}</div>}
                      </td>
                      <td className="px-4 py-3">
                        <StatusLabel label={item.status} />
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-medium tabular-nums">
                        {formatMoney(item.amount, cur)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          {canPayW && item.status === 'en attente' && (
                            <>
                              <Button size="sm" variant="primary" onClick={() => void onConfirmPayment(item.id)}>
                                Confirmer
                              </Button>
                              <Button
                                size="sm"
                                variant="danger"
                                onClick={() => {
                                  setRejectPay(item);
                                  setRejectReason('');
                                }}
                              >
                                Rejeter
                              </Button>
                            </>
                          )}
                          <Button size="sm" variant="ghost" title="Reçu" onClick={() => onPrint({ kind: 'payment', item })}>
                            <Printer className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={page} totalItems={payments.length} pageSize={pageSize} onPage={setPage} />
          </>
        ))}

      {/* AVOIRS */}
      {tab === 'avoirs' &&
        (credits.length === 0 ? (
          <EmptyState title="Aucun avoir émis" description="Les avoirs réduisent le net dû sur une facture émise sans la supprimer." />
        ) : (
          <>
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3 font-medium">N° Avoir</th>
                    <th className="px-4 py-3 font-medium">Facture</th>
                    <th className="px-4 py-3 font-medium">Client</th>
                    <th className="px-4 py-3 font-medium">Motif</th>
                    <th className="px-4 py-3 text-right font-medium">Montant</th>
                    <th className="px-4 py-3 text-right font-medium">Imprimer</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {slicePage(credits).map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3 font-mono text-xs font-medium">{item.number}</td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{invoiceNumber(item.invoiceId)}</td>
                      <td className="px-4 py-3 text-slate-800 dark:text-slate-200">{clientName(item.clientId)}</td>
                      <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">{item.reason}</td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-medium tabular-nums">
                        {formatMoney(item.amount, cur)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button size="sm" variant="ghost" onClick={() => onPrint({ kind: 'credit', item })}>
                          <Printer className="h-3.5 w-3.5" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={page} totalItems={credits.length} pageSize={pageSize} onPage={setPage} />
          </>
        ))}

      {/* Modal Facture */}
      <Modal
        open={Boolean(invoiceOrder)}
        title={`Émettre une facture — ${invoiceOrder?.number || ''}`}
        subtitle={
          invoiceOrder
            ? `Reste à facturer : ${formatMoney(Math.max(0, orderSummary(state, invoiceOrder.id).toInvoice), cur)}`
            : undefined
        }
        onClose={() => setInvoiceOrder(null)}
        size="md"
      >
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!invoiceOrder) return;
            setBusy(true);
            const ok = await onCreateInvoice({
              orderId: invoiceOrder.id,
              type: invType,
              amount: invAmount,
              dueDate: invDue,
              note: invNote,
            });
            setBusy(false);
            if (ok) setInvoiceOrder(null);
          }}
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Type de facture">
              <Select value={invType} onChange={(e) => setInvType(e.target.value as InvoiceType)}>
                <option value="acompte">Acompte</option>
                <option value="intermédiaire">Intermédiaire</option>
                <option value="solde">Solde</option>
                <option value="standard">Standard</option>
              </Select>
            </Field>
            <Field label={`Montant (${cur})`}>
              <Input type="number" step="0.01" min="0.01" value={invAmount} onChange={(e) => setInvAmount(e.target.value)} required />
            </Field>
            <Field label="Échéance">
              <Input type="date" value={invDue} onChange={(e) => setInvDue(e.target.value)} />
            </Field>
            <Field label="Note / libellé">
              <Input value={invNote} onChange={(e) => setInvNote(e.target.value)} placeholder="Tranche, jalon…" />
            </Field>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Une facture émise est immuable : toute correction ultérieure passe par un avoir.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setInvoiceOrder(null)}>Annuler</Button>
            <Button type="submit" variant="primary" disabled={busy}>Émettre la facture</Button>
          </div>
        </form>
      </Modal>

      {/* Modal Avoir */}
      <Modal
        open={Boolean(creditInvoice)}
        title={`Émettre un avoir — ${creditInvoice?.number || ''}`}
        subtitle={
          creditInvoice
            ? `Plafond autorisé : ${formatMoney(Math.max(0, round2(invoiceNet(state, creditInvoice) - invoicePaid(state, creditInvoice.id))), cur)}`
            : undefined
        }
        onClose={() => setCreditInvoice(null)}
        size="sm"
      >
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!creditInvoice) return;
            setBusy(true);
            const ok = await onCreateCredit({ invoiceId: creditInvoice.id, amount: creditAmount, reason: creditReason });
            setBusy(false);
            if (ok) setCreditInvoice(null);
          }}
        >
          <Field label={`Montant (${cur})`}>
            <Input type="number" step="0.01" min="0.01" value={creditAmount} onChange={(e) => setCreditAmount(e.target.value)} required />
          </Field>
          <Field label="Motif obligatoire">
            <Textarea rows={3} value={creditReason} onChange={(e) => setCreditReason(e.target.value)} required />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCreditInvoice(null)}>Annuler</Button>
            <Button type="submit" variant="primary" disabled={busy}>Émettre l’avoir</Button>
          </div>
        </form>
      </Modal>

      {/* Modal Paiement */}
      <Modal
        open={Boolean(payInvoice)}
        title={`Déclarer un paiement — ${payInvoice?.number || ''}`}
        subtitle="Le paiement démarre « en attente » jusqu’à validation manuelle par la Direction."
        onClose={() => setPayInvoice(null)}
        size="md"
      >
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!payInvoice) return;
            setBusy(true);
            const ok = await onCreatePayment({
              invoiceId: payInvoice.id,
              amount: payAmount,
              method: payMethod,
              reference: payRef,
              proof: payProof,
            });
            setBusy(false);
            if (ok) setPayInvoice(null);
          }}
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label={`Montant (${cur})`}>
              <Input type="number" step="0.01" min="0.01" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} required />
            </Field>
            <Field label="Mode de paiement">
              <Select value={payMethod} onChange={(e) => setPayMethod(e.target.value)} required>
                {activePaymentModes.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </Select>
            </Field>
            <Field label="Référence transaction" hint={payMethod === 'MVola' ? 'Obligatoire pour MVola' : 'Recommandé'}>
              <Input value={payRef} onChange={(e) => setPayRef(e.target.value)} required={payMethod === 'MVola'} />
            </Field>
            <Field label="Preuve / observation">
              <Input value={payProof} onChange={(e) => setPayProof(e.target.value)} placeholder="N° SMS, bordereau…" />
            </Field>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setPayInvoice(null)}>Annuler</Button>
            <Button type="submit" variant="primary" disabled={busy}>Enregistrer en attente</Button>
          </div>
        </form>
      </Modal>

      {/* Modal Rejet paiement */}
      <Modal
        open={Boolean(rejectPay)}
        title={`Rejeter le paiement ${rejectPay?.number || ''}`}
        onClose={() => setRejectPay(null)}
        size="sm"
      >
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!rejectPay) return;
            setBusy(true);
            const ok = await onRejectPayment(rejectPay.id, rejectReason);
            setBusy(false);
            if (ok) setRejectPay(null);
          }}
        >
          <Field label="Motif du rejet">
            <Textarea rows={3} value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} required />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setRejectPay(null)}>Annuler</Button>
            <Button type="submit" variant="danger" disabled={busy}>Confirmer le rejet</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
