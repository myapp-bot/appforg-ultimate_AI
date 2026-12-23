import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, FileCheck2, Printer, Share2 } from 'lucide-react';
import {
  dateFr,
  formatBytes,
  formatMoney,
  invoiceCredits,
  invoiceDue,
  invoiceNet,
  invoicePaid,
  invoiceStatusLabel,
  LICENSE_MODE_LABELS,
  LICENSE_PLAN_LABELS,
} from '../domain/domain';
import { BLUEPRINT_MODULES, normalizeBlueprintPolicy, parseBlueprintSpec } from '../domain/blueprint';
import {
  buildStandalonePrintHtml,
  downloadTextFile,
  findLinkedBlueprintForQuote,
  type SharePayload,
} from '../lib/share';
import type {
  BlueprintRecord,
  CreditRecord,
  DocumentLine,
  InvoiceRecord,
  LicenseRecord,
  OrderRecord,
  PaymentRecord,
  QuoteRecord,
  WorkspaceState,
} from '../types';
import { Button, Modal } from './ui';

export type PrintPayload =
  | { kind: 'quote'; item: QuoteRecord }
  | { kind: 'order'; item: OrderRecord }
  | { kind: 'invoice'; item: InvoiceRecord }
  | { kind: 'payment'; item: PaymentRecord }
  | { kind: 'credit'; item: CreditRecord }
  | { kind: 'license'; item: LicenseRecord }
  | { kind: 'blueprint'; item: BlueprintRecord }
  | null;

export function PrintModal({
  payload,
  state,
  onClose,
  onShare,
}: {
  payload: PrintPayload;
  state: WorkspaceState;
  onClose: () => void;
  onShare?: (share: SharePayload) => void;
}) {
  const previewRef = useRef<HTMLDivElement | null>(null);
  const linkedBlueprint = useMemo(() => {
    if (!payload || payload.kind !== 'quote') return undefined;
    return findLinkedBlueprintForQuote(state, payload.item);
  }, [payload, state]);

  const [includeAnnex, setIncludeAnnex] = useState(true);

  useEffect(() => {
    if (payload?.kind === 'quote') {
      setIncludeAnnex(Boolean(linkedBlueprint && payload.item.includeBlueprintAnnex !== false));
    } else {
      setIncludeAnnex(false);
    }
  }, [payload, linkedBlueprint]);

  if (!payload) return null;
  const c = state.config;
  const cur = c.currency || 'Ar';

  const getClient = (clientId?: string) => state.clients.find((x) => x.id === clientId);

  const renderLines = (lines: DocumentLine[]) => (
    <table className="mt-4 w-full border-collapse text-sm">
      <thead>
        <tr className="border-b-2 border-slate-900 text-left text-xs text-slate-600">
          <th className="py-2 pr-2">Désignation</th>
          <th className="py-2 px-2 text-right">Qté</th>
          <th className="py-2 px-2 text-right">PU</th>
          <th className="py-2 px-2 text-right">Remise</th>
          <th className="py-2 pl-2 text-right">Total</th>
        </tr>
      </thead>
      <tbody>
        {lines.map((l, idx) => (
          <tr key={idx} className="border-b border-slate-200 print-avoid-break">
            <td className="py-2 pr-2">{l.designation}</td>
            <td className="py-2 px-2 text-right font-mono tabular-nums">{l.qty}</td>
            <td className="py-2 px-2 text-right font-mono tabular-nums">{formatMoney(l.price, cur)}</td>
            <td className="py-2 px-2 text-right font-mono tabular-nums">{l.discount ? `${l.discount} %` : '—'}</td>
            <td className="py-2 pl-2 text-right font-mono tabular-nums">{formatMoney(l.total, cur)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  let docTitle = '';
  let content: React.ReactNode = null;

  if (payload.kind === 'quote') {
    const q = payload.item;
    const cl = getClient(q.clientId);
    docTitle = `Devis ${q.number}`;
    content = (
      <>
        <DocHeader
          title={`DEVIS ${q.number}`}
          stamp={q.status.toUpperCase() + (q.revisions ? ` · RÉV. ${q.revisions}` : '')}
          company={c}
          client={cl}
          meta={[
            ['Date', dateFr(q.createdDay)],
            ['Valide jusqu’au', dateFr(q.validUntil)],
            ['Acompte demandé', `${q.depositPct || 0} %`],
            ...(linkedBlueprint ? [['Annexe CDC', linkedBlueprint.number] as [string, string]] : []),
          ]}
        />
        {renderLines(q.lines)}
        <div className="print-avoid-break mt-5 ml-auto max-w-xs space-y-1 text-sm">
          <TotalRow label="Sous-total HT" value={formatMoney(q.subtotal, cur)} />
          {q.globalDiscount > 0 && (
            <TotalRow label={`Remise globale (${q.globalDiscount} %)`} value={`- ${formatMoney(q.discount, cur)}`} />
          )}
          {q.taxRate > 0 && (
            <TotalRow label={`TVA (${q.taxRate} %)`} value={formatMoney(q.taxAmount, cur)} />
          )}
          <TotalRow label="Total TTC" value={formatMoney(q.total, cur)} bold />
          {q.depositPct > 0 && (
            <TotalRow label="Acompte à la commande" value={formatMoney((q.total * q.depositPct) / 100, cur)} />
          )}
        </div>
        {(q.paymentTerms || q.notes) && (
          <div className="print-avoid-break mt-6 border-t border-slate-200 pt-3 text-xs text-slate-600 space-y-1">
            {q.paymentTerms && <p><strong>Conditions de paiement :</strong> {q.paymentTerms}</p>}
            {q.notes && <p><strong>Notes :</strong> {q.notes}</p>}
          </div>
        )}
        {linkedBlueprint && includeAnnex && (
          <div className="print-page-break">
            <BlueprintAnnexBody bp={linkedBlueprint} cur={cur} quoteNumber={q.number} />
          </div>
        )}
      </>
    );
  } else if (payload.kind === 'order') {
    const o = payload.item;
    const cl = getClient(o.clientId);
    docTitle = `Commande ${o.number}`;
    content = (
      <>
        <DocHeader
          title={`BON DE COMMANDE ${o.number}`}
          stamp={o.status.toUpperCase()}
          company={c}
          client={cl}
          meta={[
            ['Date', dateFr(o.createdDay)],
            ['Devis d’origine', o.quoteNumber],
            ['Acompte prévu', `${o.depositPct || 0} %`],
          ]}
        />
        {renderLines(o.lines)}
        <div className="print-avoid-break mt-5 ml-auto max-w-xs space-y-1 text-sm">
          <TotalRow label="Sous-total" value={formatMoney(o.subtotal, cur)} />
          {o.globalDiscount > 0 && <TotalRow label={`Remise (${o.globalDiscount} %)`} value={`- ${formatMoney(o.discount, cur)}`} />}
          {o.taxRate > 0 && <TotalRow label={`TVA (${o.taxRate} %)`} value={formatMoney(o.taxAmount, cur)} />}
          <TotalRow label="Total commande" value={formatMoney(o.total, cur)} bold />
        </div>
      </>
    );
  } else if (payload.kind === 'invoice') {
    const inv = payload.item;
    const o = state.orders.find((x) => x.id === inv.orderId);
    const cl = getClient(inv.clientId);
    const credits = state.credits.filter((x) => x.invoiceId === inv.id);
    const payments = state.payments.filter((x) => x.invoiceId === inv.id && x.status === 'confirmé');
    const crTotal = invoiceCredits(state, inv.id);
    const net = invoiceNet(state, inv);
    const paid = invoicePaid(state, inv.id);
    const due = invoiceDue(state, inv);
    const status = invoiceStatusLabel(state, inv);
    docTitle = `Facture ${inv.number}`;
    const lines: DocumentLine[] =
      inv.linesSnapshot && inv.linesSnapshot.length
        ? inv.linesSnapshot
        : o?.lines?.length
          ? o.lines
          : [{ designation: `Facturation ${inv.type}`, qty: 1, price: inv.amount, discount: 0, total: inv.amount }];
    content = (
      <>
        <DocHeader
          title={`FACTURE ${inv.number}`}
          stamp={status.toUpperCase()}
          company={c}
          client={cl}
          meta={[
            ['Type', inv.type],
            ['Date d’émission', dateFr(inv.issuedAt)],
            ['Échéance', dateFr(inv.dueDate)],
            ['Commande', o?.number || '—'],
          ]}
        />
        <p className="mt-4 text-xs text-slate-600">Détail de la commande de référence :</p>
        {renderLines(lines)}
        <div className="print-avoid-break mt-5 ml-auto max-w-xs space-y-1 text-sm">
          <TotalRow label={`Montant facturé (${inv.type})`} value={formatMoney(inv.amount, cur)} />
          {crTotal > 0 && <TotalRow label="Avoirs déduits" value={`- ${formatMoney(crTotal, cur)}`} />}
          <TotalRow label="Net à payer" value={formatMoney(net, cur)} />
          <TotalRow label="Encaissé confirmé" value={formatMoney(paid, cur)} />
          <TotalRow label="Solde dû" value={formatMoney(due, cur)} bold />
        </div>
        {(payments.length > 0 || credits.length > 0) && (
          <div className="print-avoid-break mt-6 grid grid-cols-1 gap-4 border-t border-slate-200 pt-3 text-xs sm:grid-cols-2">
            {payments.length > 0 && (
              <div>
                <div className="font-semibold text-slate-700">Paiements confirmés</div>
                <ul className="mt-1 space-y-0.5 text-slate-600">
                  {payments.map((p) => (
                    <li key={p.id}>
                      {dateFr(p.confirmedAt)} · {p.method} {p.reference ? `(${p.reference})` : ''} : <span className="font-mono tabular-nums">{formatMoney(p.amount, cur)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {credits.length > 0 && (
              <div>
                <div className="font-semibold text-slate-700">Avoirs rattachés</div>
                <ul className="mt-1 space-y-0.5 text-slate-600">
                  {credits.map((cr) => (
                    <li key={cr.id}>
                      {cr.number} ({dateFr(cr.issuedAt)}) : <span className="font-mono tabular-nums">- {formatMoney(cr.amount, cur)}</span> — {cr.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
        {inv.note && <p className="mt-4 text-xs text-slate-600">Note : {inv.note}</p>}
      </>
    );
  } else if (payload.kind === 'payment') {
    const p = payload.item;
    const inv = state.invoices.find((x) => x.id === p.invoiceId);
    const cl = getClient(p.clientId || inv?.clientId);
    docTitle = `Reçu ${p.number}`;
    content = (
      <>
        <DocHeader
          title={`REÇU DE PAIEMENT ${p.number}`}
          stamp={p.status.toUpperCase()}
          company={c}
          client={cl}
          meta={[
            ['Déclaré le', dateFr(p.createdDay)],
            ['Confirmé le', dateFr(p.confirmedAt)],
            ['Facture', inv?.number || '—'],
            ['Mode', p.method],
            ['Référence', p.reference || '—'],
          ]}
        />
        <div className="mt-6 rounded-lg border border-slate-300 p-4 text-sm">
          <div className="text-xs text-slate-500">Montant {p.status === 'confirmé' ? 'encaissé' : 'déclaré'}</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums">{formatMoney(p.amount, cur)}</div>
          {p.proof && <p className="mt-2 text-xs text-slate-600">Justificatif : {p.proof}</p>}
        </div>
      </>
    );
  } else if (payload.kind === 'credit') {
    const cr = payload.item;
    const inv = state.invoices.find((x) => x.id === cr.invoiceId);
    const cl = getClient(cr.clientId || inv?.clientId);
    docTitle = `Avoir ${cr.number}`;
    content = (
      <>
        <DocHeader
          title={`BON D’AVOIR ${cr.number}`}
          stamp="ÉMIS"
          company={c}
          client={cl}
          meta={[
            ['Date', dateFr(cr.issuedAt)],
            ['Facture corrigée', inv?.number || '—'],
          ]}
        />
        <div className="mt-6 rounded-lg border border-slate-300 p-4 text-sm">
          <div className="text-xs text-slate-500">Montant de l’avoir</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums">{formatMoney(cr.amount, cur)}</div>
          <p className="mt-2 text-xs text-slate-600">Motif : {cr.reason}</p>
        </div>
      </>
    );
  } else if (payload.kind === 'license') {
    const lic = payload.item;
    const cl = getClient(lic.clientId);
    docTitle = `Certificat Licence ${lic.number}`;
    content = (
      <>
        <DocHeader
          title={`CERTIFICAT DE LICENCE ${lic.number}`}
          stamp={lic.status.toUpperCase()}
          company={c}
          client={cl}
          meta={[
            ['Application', `${lic.productName} (${lic.productCode})`],
            ['Formule', LICENSE_PLAN_LABELS[lic.type] || lic.type],
            ['Mode d’accès V3', LICENSE_MODE_LABELS[lic.licenseMode] || lic.licenseMode],
            ['Émise le', dateFr(lic.issuedAt)],
            ['Expiration', lic.expiresAt ? dateFr(lic.expiresAt) : 'Permanente (à vie)'],
            ['Appareils max', String(lic.maxDevices)],
            ['Cloud', lic.cloudEnabled ? `Autorisé (${formatBytes(lic.cloudQuotaBytes)} · ${lic.cloudRequestsDay} req/j)` : 'Désactivé'],
            ['Référence paiement', lic.paymentReference || 'Interne'],
          ]}
        />
        <div className="mt-6 rounded-lg border border-slate-300 bg-slate-50 p-4">
          <div className="text-xs text-slate-500">Identifiant / Référence de licence</div>
          <div className="mt-1 font-mono text-lg font-semibold tracking-wider">{lic.licenseKey}</div>
          {lic.workerSynced && (
            <p className="mt-2 text-xs text-slate-600">
              Source de vérité : Cloudflare D1. Le code d’activation secret est remis uniquement lors de la création et n’est jamais conservé en clair.
            </p>
          )}
        </div>
      </>
    );
  } else if (payload.kind === 'blueprint') {
    const bp = payload.item;
    const cl = getClient(bp.clientId);
    docTitle = `Cahier des charges ${bp.number}`;
    content = (
      <>
        <DocHeader
          title={`CAHIER DES CHARGES — ${bp.appName}`}
          stamp={bp.status.toUpperCase()}
          company={c}
          client={cl}
          meta={[
            ['Référence', bp.number],
            ['Product ID', bp.productCode || '—'],
            ['Date', dateFr(bp.createdDay)],
          ]}
        />
        <BlueprintAnnexBody bp={bp} cur={cur} />
      </>
    );
  }

  const documentNode = (
    <div id="print-document" className="rounded-lg border border-slate-200 bg-white p-6 text-slate-900">
      {content}
      <footer className="mt-8 border-t border-slate-200 pt-3 text-[11px] text-slate-500">
        {c.name || 'AppForge Studio Business Ultimate'} {c.email ? `· ${c.email}` : ''} {c.phone ? `· ${c.phone}` : ''}
      </footer>
    </div>
  );

  const handleDownloadPrintableHtml = () => {
    const htmlBody = previewRef.current?.innerHTML;
    if (!htmlBody) return;
    const fullHtml = buildStandalonePrintHtml(docTitle, htmlBody);
    const slug = docTitle.toLowerCase().replace(/[^a-z0-9]+/gi, '-');
    downloadTextFile(`${slug}.html`, fullHtml, 'text/html;charset=utf-8');
  };

  return (
    <>
      <Modal open={Boolean(payload)} title={`Aperçu — ${docTitle}`} onClose={onClose} size="xl">
        <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            {payload.kind === 'quote' && linkedBlueprint && (
              <label className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={includeAnnex}
                  onChange={(e) => setIncludeAnnex(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300"
                />
                <FileCheck2 className="h-3.5 w-3.5 text-blue-600" />
                Inclure le cahier des charges en annexe ({linkedBlueprint.number})
              </label>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onShare && (
              <Button variant="secondary" onClick={() => onShare(payload)}>
                <Share2 className="h-4 w-4" /> Partager
              </Button>
            )}
            <Button variant="secondary" onClick={handleDownloadPrintableHtml} title="Télécharger un fichier HTML autonome prêt pour impression A4">
              <Download className="h-4 w-4" /> HTML imprimable
            </Button>
            <Button variant="secondary" onClick={onClose}>Fermer</Button>
            <Button variant="primary" onClick={() => window.print()}>
              <Printer className="h-4 w-4" /> Imprimer / PDF
            </Button>
          </div>
        </div>
        <div ref={previewRef}>{documentNode}</div>
      </Modal>
      {typeof document !== 'undefined' &&
        createPortal(
          <div id="print-portal-root" aria-hidden="true">
            {documentNode}
          </div>,
          document.body
        )}
    </>
  );
}

function BlueprintAnnexBody({
  bp,
  cur,
  quoteNumber,
}: {
  bp: BlueprintRecord;
  cur: string;
  quoteNumber?: string;
}) {
  const spec = parseBlueprintSpec(bp.specJson);
  const pol = normalizeBlueprintPolicy(spec);
  const mods = [
    ...spec.modules.map((id) => BLUEPRINT_MODULES.find((m) => m.id === id)?.label || id),
    ...spec.customModules.filter((m) => m.trim().length > 0),
  ];

  return (
    <div className="space-y-4 text-xs text-slate-800">
      {quoteNumber && (
        <div className="border-b-2 border-slate-900 pb-3">
          <div className="text-[11px] font-bold tracking-wider text-slate-500 uppercase">
            Annexe technique au devis {quoteNumber}
          </div>
          <h2 className="mt-1 text-lg font-bold text-slate-900">
            CAHIER DES CHARGES — {bp.appName} ({bp.number})
          </h2>
          <p className="mt-0.5 text-slate-600">
            Product ID : <span className="font-mono">{bp.productCode || 'À attribuer'}</span> · Offre : {spec.offerTier}
          </p>
        </div>
      )}

      <div className="print-avoid-break">
        <h3 className="border-b border-slate-300 pb-1 text-sm font-bold">1. Contexte & objectif</h3>
        <p className="mt-2"><strong>Secteur :</strong> {spec.sector}</p>
        <p className="mt-1"><strong>Problème à résoudre :</strong> {spec.problem || 'À préciser'}</p>
        <p className="mt-1"><strong>Objectif principal :</strong> {spec.objective || 'À préciser'}</p>
        <p className="mt-1"><strong>Utilisateurs cibles :</strong> {spec.audience || 'À préciser'}</p>
        <p className="mt-1"><strong>Langues :</strong> {spec.languages.join(', ')}</p>
      </div>

      <div className="print-avoid-break">
        <h3 className="border-b border-slate-300 pb-1 text-sm font-bold">2. Plateformes & politique AppForge V3</h3>
        <p className="mt-2"><strong>Supports :</strong> {spec.platforms.join(' · ')}</p>
        <p className="mt-1"><strong>Stockage :</strong> {spec.storageMode}</p>
        <p className="mt-1">
          <strong>Droits V3 :</strong> {spec.licenseMode} · Cloud {pol.cloudEnabled ? 'autorisé' : 'désactivé'} ·{' '}
          {pol.maxUsers} utilisateur(s) max · {pol.maxDevices} appareil(s) max{spec.r2Attachments ? ' · Pièces jointes R2' : ''}
        </p>
      </div>

      <div className="print-avoid-break">
        <h3 className="border-b border-slate-300 pb-1 text-sm font-bold">3. Modules inclus ({mods.length})</h3>
        <ul className="mt-2 grid grid-cols-1 gap-1 sm:grid-cols-2 list-disc pl-5">
          {mods.map((m, idx) => <li key={idx}>{m}</li>)}
        </ul>
        {spec.businessRules && <p className="mt-2"><strong>Règles métier :</strong> {spec.businessRules}</p>}
        {spec.priorityScreens && <p className="mt-1"><strong>Écrans prioritaires :</strong> {spec.priorityScreens}</p>}
      </div>

      <div className="print-avoid-break">
        <h3 className="border-b border-slate-300 pb-1 text-sm font-bold">4. Direction visuelle & finitions</h3>
        <p className="mt-2"><strong>Style :</strong> {spec.visualStyle} · <strong>Thème :</strong> {spec.themeMode} · <strong>Navigation :</strong> {spec.navigationPattern}</p>
        <p className="mt-1"><strong>Typographie :</strong> {spec.typography} · <strong>Couleurs :</strong> {spec.primaryColor} / {spec.accentColor}</p>
        <p className="mt-1"><strong>Finitions :</strong> {spec.premiumFeatures.join(', ')}</p>
      </div>

      <div className="print-avoid-break rounded-lg border border-slate-300 bg-slate-50 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-[11px] text-slate-500">Estimation initiale du périmètre</div>
            <div className="font-mono text-lg font-bold tabular-nums">{formatMoney(bp.estimatedPrice, cur)}</div>
            {spec.budgetNote && <div className="text-[11px] text-slate-600">{spec.budgetNote}</div>}
          </div>
          <div className="text-right">
            <div className="text-[11px] text-slate-500">Échéance cible</div>
            <div className="font-medium">{spec.targetDeadline ? dateFr(spec.targetDeadline) : 'À définir ensemble'}</div>
          </div>
        </div>
      </div>

      <div className="print-avoid-break">
        <h3 className="border-b border-slate-300 pb-1 text-sm font-bold">5. Critères d’acceptation & livrables</h3>
        <p className="mt-2">{spec.acceptanceCriteria || 'Parcours complets testés sans erreur ni régression.'}</p>
        <ul className="mt-2 list-disc pl-5">
          {spec.deliverables.map((d, idx) => <li key={idx}>{d}</li>)}
        </ul>
      </div>
    </div>
  );
}

function DocHeader({
  title,
  stamp,
  company,
  client,
  meta,
}: {
  title: string;
  stamp: string;
  company: WorkspaceState['config'];
  client?: WorkspaceState['clients'][number];
  meta: Array<[string, string]>;
}) {
  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-300 pb-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">{title}</h1>
          <div className="mt-2 text-xs text-slate-600 space-y-0.5">
            <div className="font-semibold text-slate-900">{company.name || 'Entreprise'}</div>
            {company.address && <div>{company.address}</div>}
            <div>NIF : {company.nif || '—'} · STAT : {company.stat || '—'}</div>
            {(company.phone || company.email) && (
              <div>{[company.phone, company.email].filter(Boolean).join(' · ')}</div>
            )}
          </div>
        </div>
        <div className="text-right">
          <div className="inline-block border border-slate-900 px-2.5 py-1 text-xs font-bold tracking-wide">
            {stamp}
          </div>
          {client && (
            <div className="mt-3 text-xs text-slate-600 space-y-0.5">
              <div className="font-semibold text-slate-900">{client.name}</div>
              {client.contact && <div>Attn : {client.contact}</div>}
              {client.address && <div>{client.address}</div>}
              {(client.nif || client.stat) && <div>NIF : {client.nif || '—'} · STAT : {client.stat || '—'}</div>}
              {(client.phone || client.email) && <div>{[client.phone, client.email].filter(Boolean).join(' · ')}</div>}
            </div>
          )}
        </div>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
        {meta.map(([k, v]) => (
          <div key={k}>
            <span className="text-slate-500">{k} : </span>
            <span className="font-medium text-slate-900">{v}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function TotalRow({ label, value, bold = false }: { label: string; value: string; bold?: boolean }) {
  return (
    <div className={`flex items-center justify-between gap-4 ${bold ? 'border-t border-slate-900 pt-1.5 font-bold text-slate-900' : 'text-slate-700'}`}>
      <span>{label}</span>
      <span className="font-mono tabular-nums">{value}</span>
    </div>
  );
}
