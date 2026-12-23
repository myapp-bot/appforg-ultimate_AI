import {
  clientBalanceDue,
  dateFr,
  formatBytes,
  formatMoney,
  invoiceDue,
  invoiceNet,
  invoicePaid,
  invoiceStatusLabel,
  LICENSE_MODE_LABELS,
  LICENSE_PLAN_LABELS,
} from '../domain/domain';
import { BLUEPRINT_MODULES, normalizeBlueprintPolicy, parseBlueprintSpec } from '../domain/blueprint';
import type {
  BlueprintRecord,
  ClientRecord,
  CreditRecord,
  InvoiceRecord,
  LicenseRecord,
  OrderRecord,
  PaymentRecord,
  QuoteRecord,
  WorkspaceState,
} from '../types';

export type SharePayload =
  | { kind: 'quote'; item: QuoteRecord }
  | { kind: 'order'; item: OrderRecord }
  | { kind: 'invoice'; item: InvoiceRecord }
  | { kind: 'payment'; item: PaymentRecord }
  | { kind: 'credit'; item: CreditRecord }
  | { kind: 'license'; item: LicenseRecord }
  | { kind: 'blueprint'; item: BlueprintRecord }
  | { kind: 'client'; item: ClientRecord };

export function findLinkedBlueprintForQuote(
  state: WorkspaceState,
  quote: QuoteRecord
): BlueprintRecord | undefined {
  if (quote.blueprintId) {
    const direct = state.blueprints.find((b) => b.id === quote.blueprintId);
    if (direct) return direct;
  }
  return state.blueprints.find((b) => b.quoteId === quote.id);
}

export function resolveShareRecipient(
  payload: SharePayload,
  state: WorkspaceState
): { name: string; phone: string; email: string } {
  const findClient = (id?: string) => state.clients.find((c) => c.id === id);
  let client: ClientRecord | undefined;
  switch (payload.kind) {
    case 'client':
      client = payload.item;
      break;
    case 'quote':
    case 'order':
    case 'invoice':
    case 'license':
    case 'blueprint':
      client = findClient(payload.item.clientId);
      break;
    case 'payment':
      client = findClient(
        payload.item.clientId || state.invoices.find((i) => i.id === payload.item.invoiceId)?.clientId
      );
      break;
    case 'credit':
      client = findClient(
        payload.item.clientId || state.invoices.find((i) => i.id === payload.item.invoiceId)?.clientId
      );
      break;
  }
  return {
    name: client?.contact || client?.name || '',
    phone: client?.phone || '',
    email: client?.email || '',
  };
}

export function getShareTitle(payload: SharePayload): string {
  switch (payload.kind) {
    case 'quote':
      return `Devis ${payload.item.number}`;
    case 'order':
      return `Commande ${payload.item.number}`;
    case 'invoice':
      return `Facture ${payload.item.number}`;
    case 'payment':
      return `Reçu de paiement ${payload.item.number}`;
    case 'credit':
      return `Avoir ${payload.item.number}`;
    case 'license':
      return `Certificat Licence ${payload.item.number}`;
    case 'blueprint':
      return `Cahier des charges — ${payload.item.appName}`;
    case 'client':
      return `Fiche client — ${payload.item.name}`;
  }
}

export function formatBlueprintAnnexSummary(
  bp: BlueprintRecord,
  cur: string,
  compact = false
): string[] {
  const spec = parseBlueprintSpec(bp.specJson);
  const pol = normalizeBlueprintPolicy(spec);
  const mods = [
    ...spec.modules.map((id) => BLUEPRINT_MODULES.find((m) => m.id === id)?.label || id),
    ...spec.customModules.filter((m) => m.trim().length > 0),
  ];
  if (compact) {
    return [
      `Annexe CDC ${bp.number} — ${bp.appName} (${spec.offerTier})`,
      `• Supports : ${spec.platforms.join(', ')} · Mode V3 : ${spec.licenseMode}`,
      `• Modules (${mods.length}) : ${mods.slice(0, 5).join(', ')}${mods.length > 5 ? ` (+${mods.length - 5})` : ''}`,
      `• Budget estimatif : ${formatMoney(bp.estimatedPrice, cur)}`,
    ];
  }
  return [
    `--- ANNEXE CAHIER DES CHARGES (${bp.number}) ---`,
    `Application : ${bp.appName}${bp.productCode ? ` [${bp.productCode}]` : ''}`,
    `Offre : ${spec.offerTier} · Secteur : ${spec.sector}`,
    `Objectif : ${spec.objective || spec.problem || 'À préciser'}`,
    `Plateformes : ${spec.platforms.join(' · ')} · Stockage : ${spec.storageMode}`,
    `Politique V3 : ${spec.licenseMode} · Cloud ${pol.cloudEnabled ? 'autorisé' : 'désactivé'} · ${pol.maxUsers} utilisateur(s) · ${pol.maxDevices} appareil(s)`,
    `Modules (${mods.length}) : ${mods.join(', ') || 'À définir'}`,
    `Design : ${spec.visualStyle} (${spec.themeMode}) · Navigation : ${spec.navigationPattern}`,
    `Livrables : ${spec.deliverables.join(', ')}`,
  ];
}

export function formatDocumentShareText(
  payload: SharePayload,
  state: WorkspaceState,
  opts?: { compact?: boolean; includeAnnex?: boolean }
): string {
  const compact = Boolean(opts?.compact);
  const cur = state.config.currency || 'Ar';
  const company = state.config.name || 'AppForge Studio Business Ultimate';
  const findClient = (id?: string) => state.clients.find((c) => c.id === id);

  if (payload.kind === 'quote') {
    const q = payload.item;
    const cl = findClient(q.clientId);
    const bp = findLinkedBlueprintForQuote(state, q);
    const includeAnnex = opts?.includeAnnex ?? Boolean(bp && q.includeBlueprintAnnex !== false);
    const deposit = q.depositPct > 0 ? (q.total * q.depositPct) / 100 : 0;

    if (compact) {
      const lines = [
        `Bonjour${cl?.contact ? ` ${cl.contact}` : ''},`,
        `Voici votre *Devis ${q.number}* (${company}) :`,
        `• Montant TTC : *${formatMoney(q.total, cur)}*`,
        ...(deposit > 0 ? [`• Acompte (${q.depositPct} %) : ${formatMoney(deposit, cur)}`] : []),
        `• Valide jusqu’au : ${dateFr(q.validUntil)}`,
      ];
      if (includeAnnex && bp) {
        lines.push('', ...formatBlueprintAnnexSummary(bp, cur, true));
      }
      lines.push('', `Merci de nous confirmer votre accord.`);
      return lines.join('\n');
    }

    const lines = [
      `*${company}*`,
      `📄 *DEVIS ${q.number}* (${q.status.toUpperCase()})`,
      `Client : ${cl?.name || 'Client'}`,
      `Date : ${dateFr(q.createdDay)} · Validité : ${dateFr(q.validUntil)}`,
      '',
      '*Prestations incluses :*',
      ...q.lines.map(
        (l) => `• ${l.designation} (x${l.qty}) : ${formatMoney(l.total, cur)}`
      ),
      '',
      `Sous-total : ${formatMoney(q.subtotal, cur)}`,
      ...(q.discount > 0 ? [`Remise (${q.globalDiscount} %) : -${formatMoney(q.discount, cur)}`] : []),
      ...(q.taxAmount > 0 ? [`TVA (${q.taxRate} %) : ${formatMoney(q.taxAmount, cur)}`] : []),
      `*TOTAL TTC : ${formatMoney(q.total, cur)}*`,
      ...(deposit > 0 ? [`Acompte à la commande (${q.depositPct} %) : ${formatMoney(deposit, cur)}`] : []),
      ...(q.paymentTerms ? [`Conditions : ${q.paymentTerms}`] : []),
    ];
    if (includeAnnex && bp) {
      lines.push('', ...formatBlueprintAnnexSummary(bp, cur, false));
    }
    return lines.join('\n');
  }

  if (payload.kind === 'order') {
    const o = payload.item;
    const cl = findClient(o.clientId);
    const lines = [
      `*${company}*`,
      `📦 *BON DE COMMANDE ${o.number}* (${o.status})`,
      `Client : ${cl?.name || 'Client'} · Devis : ${o.quoteNumber}`,
      `Date : ${dateFr(o.createdDay)}`,
      ...(compact
        ? [`Total commande : *${formatMoney(o.total, cur)}*`]
        : [
            '',
            ...o.lines.map((l) => `• ${l.designation} (x${l.qty}) : ${formatMoney(l.total, cur)}`),
            '',
            `*TOTAL COMMANDE : ${formatMoney(o.total, cur)}*`,
          ]),
    ];
    return lines.join('\n');
  }

  if (payload.kind === 'invoice') {
    const inv = payload.item;
    const cl = findClient(inv.clientId);
    const net = invoiceNet(state, inv);
    const paid = invoicePaid(state, inv.id);
    const due = invoiceDue(state, inv);
    const status = invoiceStatusLabel(state, inv);
    return [
      `*${company}*`,
      `🧾 *FACTURE ${inv.number}* (${status})`,
      `Client : ${cl?.name || 'Client'}`,
      `Émise le : ${dateFr(inv.issuedAt)} · Échéance : ${dateFr(inv.dueDate)}`,
      ...(compact
        ? [
            `Net : ${formatMoney(net, cur)} · Payé : ${formatMoney(paid, cur)}`,
            `*Solde dû : ${formatMoney(due, cur)}*`,
          ]
        : [
            `Type : ${inv.type}`,
            `Montant facturé : ${formatMoney(inv.amount, cur)}`,
            `Net à payer : ${formatMoney(net, cur)}`,
            `Encaissé confirmé : ${formatMoney(paid, cur)}`,
            `*Solde restant dû : ${formatMoney(due, cur)}*`,
          ]),
    ].join('\n');
  }

  if (payload.kind === 'payment') {
    const p = payload.item;
    const inv = state.invoices.find((i) => i.id === p.invoiceId);
    const cl = findClient(p.clientId || inv?.clientId);
    return [
      `*${company}*`,
      `✅ *REÇU DE PAIEMENT ${p.number}* (${p.status})`,
      `Client : ${cl?.name || '—'}${inv ? ` · Facture : ${inv.number}` : ''}`,
      `Montant : *${formatMoney(p.amount, cur)}*`,
      `Mode : ${p.method}${p.reference ? ` · Réf : ${p.reference}` : ''}`,
      `Date : ${dateFr(p.confirmedAt || p.createdDay)}`,
    ].join('\n');
  }

  if (payload.kind === 'credit') {
    const cr = payload.item;
    const inv = state.invoices.find((i) => i.id === cr.invoiceId);
    const cl = findClient(cr.clientId || inv?.clientId);
    return [
      `*${company}*`,
      `💳 *BON D’AVOIR ${cr.number}*`,
      `Client : ${cl?.name || '—'}${inv ? ` · Facture : ${inv.number}` : ''}`,
      `Montant déduit : *${formatMoney(cr.amount, cur)}*`,
      `Motif : ${cr.reason}`,
      `Date : ${dateFr(cr.issuedAt)}`,
    ].join('\n');
  }

  if (payload.kind === 'license') {
    const lic = payload.item;
    const cl = findClient(lic.clientId);
    return [
      `*${company}*`,
      `🔐 *CERTIFICAT DE LICENCE ${lic.number}* (${lic.status})`,
      `Client : ${cl?.name || 'Client'}`,
      `Application : ${lic.productName} (${lic.productCode})`,
      `Formule : ${LICENSE_PLAN_LABELS[lic.type] || lic.type} · Mode V3 : ${LICENSE_MODE_LABELS[lic.licenseMode] || lic.licenseMode}`,
      `Référence licence : ${lic.licenseKey}`,
      `Appareils max : ${lic.maxDevices} · Cloud : ${lic.cloudEnabled ? `Actif (${formatBytes(lic.cloudQuotaBytes)})` : 'Désactivé'}`,
      `Expiration : ${lic.expiresAt ? dateFr(lic.expiresAt) : 'Permanente (à vie)'}`,
    ].join('\n');
  }

  if (payload.kind === 'blueprint') {
    const bp = payload.item;
    const cl = findClient(bp.clientId);
    const header = [
      `*${company}*`,
      `📐 *CAHIER DES CHARGES — ${bp.appName}* (${bp.number})`,
      ...(cl ? [`Client : ${cl.name}`] : []),
      `Budget estimatif : *${formatMoney(bp.estimatedPrice, cur)}*`,
      '',
    ];
    return [...header, ...formatBlueprintAnnexSummary(bp, cur, compact)].join('\n');
  }

  const cl = payload.item;
  const due = clientBalanceDue(state, cl.id);
  return [
    `*${company}*`,
    `👤 *FICHE CLIENT — ${cl.name}*`,
    ...(cl.contact ? [`Contact : ${cl.contact}`] : []),
    ...(cl.phone ? [`Tél : ${cl.phone}`] : []),
    ...(cl.email ? [`E-mail : ${cl.email}`] : []),
    `Solde dû actuel : *${formatMoney(due, cur)}*`,
  ].join('\n');
}

export function normalizePhoneForWhatsApp(rawPhone: string): string {
  const cleaned = rawPhone.replace(/[^\d+]/g, '');
  if (!cleaned) return '';
  if (cleaned.startsWith('+')) return cleaned.slice(1);
  if (cleaned.startsWith('00')) return cleaned.slice(2);
  // Local Madagascar format 03x xx xxx xx -> 2613x...
  if (cleaned.startsWith('0') && cleaned.length >= 9) {
    return `261${cleaned.slice(1)}`;
  }
  return cleaned;
}

export function buildWhatsAppUrl(phone: string, text: string): string {
  const digits = normalizePhoneForWhatsApp(phone);
  const encoded = encodeURIComponent(text);
  return digits ? `https://wa.me/${digits}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export function buildMailtoUrl(email: string, subject: string, body: string): string {
  const target = email.trim();
  return `mailto:${encodeURIComponent(target)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function buildStandalonePrintHtml(title: string, bodyHtml: string): string {
  const safeTitle = title.replace(/[<>&"]/g, '');
  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <title>${safeTitle}</title>
  <style>
    @page { size: A4; margin: 14mm; }
    * { box-sizing: border-box; }
    body {
      font-family: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      color: #0f172a;
      background: #ffffff;
      margin: 0;
      padding: 24px;
      font-size: 13px;
      line-height: 1.45;
    }
    h1, h2, h3 { margin: 0; color: #0f172a; }
    table { width: 100%; border-collapse: collapse; margin-top: 14px; }
    th, td { padding: 7px 6px; border-bottom: 1px solid #e2e8f0; text-align: left; }
    th { border-bottom: 2px solid #0f172a; font-size: 11px; color: #475569; }
    .text-right { text-align: right; }
    .font-mono { font-family: ui-monospace, Menlo, monospace; font-variant-numeric: tabular-nums; }
    .print-page-break { break-before: page; page-break-before: always; margin-top: 24px; padding-top: 12px; border-top: 1px dashed #cbd5e1; }
    @media print {
      body { padding: 0; }
      .print-page-break { border-top: none; margin-top: 0; padding-top: 0; }
      .no-print { display: none !important; }
    }
  </style>
</head>
<body>
  <div class="no-print" style="margin-bottom:16px;padding:10px 14px;border:1px solid #cbd5e1;border-radius:8px;background:#f8fafc;display:flex;justify-content:space-between;align-items:center;">
    <span style="font-size:12px;color:#334155;">Document prêt pour impression A4 ou export PDF (Ctrl+P / Cmd+P).</span>
    <button onclick="window.print()" style="background:#2563eb;color:#fff;border:none;border-radius:6px;padding:7px 14px;font-weight:600;cursor:pointer;">Imprimer / PDF</button>
  </div>
  ${bodyHtml}
</body>
</html>`;
}
