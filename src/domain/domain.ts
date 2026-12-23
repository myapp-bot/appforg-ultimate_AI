import type {
  CompanyConfig,
  DocumentLine,
  InvoiceRecord,
  LeadStage,
  LicenseMode,
  LicensePlan,
  OrderRecord,
  PermLevel,
  ProductRecord,
  ProductType,
  ProjectRecord,
  ProjectStage,
  QuoteRecord,
  QuoteStatus,
  ResourceKey,
  Role,
  WorkspaceState,
} from '../types';

export class DomainError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DomainError';
  }
}

export const EPS = 0.005;
export const DEFAULT_WORKER_URL = 'https://appforge-license-api.lalainaadclick.workers.dev';
export const CANONICAL_PRODUCT_ID = 'APPFORGE-STUDIO';
export const DISPLAY_APP_NAME = 'AppForge Studio Business Ultimate';
export const APP_VERSION = 'v1.0.0';
export const TRIAL_HOURS_V3 = 168; // 7 × 24h — AppForge V3 reference
export const DEFAULT_LICENSE_CLOUD_BYTES = 100 * 1024 * 1024; // 100 Mio
export const DEFAULT_TRIAL_CLOUD_BYTES = 5 * 1024 * 1024; // 5 Mio
export const DEFAULT_LICENSE_REQUESTS_DAY = 10000;
export const DEFAULT_TRIAL_REQUESTS_DAY = 1000;

/** 8-step guided delivery checklist from AppForge Studio Business Ultimate */
export const DELIVERY_STEPS = [
  'Préparation',
  'Contrôle technique',
  'Tests fonctionnels',
  'Validation interne',
  'Validation client',
  'Mise à disposition',
  'Réception',
  'Archivage',
] as const;

export const RESOURCES: ResourceKey[] = [
  'dashboard',
  'crm',
  'conception',
  'catalogue',
  'ventes',
  'paiements',
  'projets',
  'licences',
  'operations',
  'reporting',
  'admin',
  'journal',
  'guide',
];

export const PERMS: Record<Role, Partial<Record<ResourceKey, PermLevel>>> = {
  Administrateur: {
    dashboard: 'rw',
    crm: 'rw',
    conception: 'rw',
    catalogue: 'rw',
    ventes: 'rw',
    paiements: 'rw',
    projets: 'rw',
    licences: 'rw',
    operations: 'rw',
    reporting: 'rw',
    admin: 'rw',
    journal: 'rw',
    guide: 'r',
  },
  Direction: {
    dashboard: 'r',
    crm: 'r',
    conception: 'rw',
    catalogue: 'r',
    ventes: 'r',
    paiements: 'rw',
    projets: 'r',
    licences: 'rw',
    operations: 'r',
    reporting: 'rw',
    admin: 'r',
    journal: 'r',
    guide: 'r',
  },
  Commercial: {
    dashboard: 'r',
    crm: 'rw',
    conception: 'rw',
    catalogue: 'r',
    ventes: 'rw',
    paiements: 'r',
    projets: 'r',
    licences: 'r',
    reporting: 'r',
    guide: 'r',
  },
  'Gestionnaire de projets': {
    dashboard: 'r',
    crm: 'r',
    conception: 'rw',
    catalogue: 'r',
    ventes: 'r',
    projets: 'rw',
    licences: 'r',
    operations: 'rw',
    reporting: 'r',
    guide: 'r',
  },
  Développeur: {
    conception: 'rw',
    catalogue: 'r',
    projets: 'rw',
    licences: 'r',
    operations: 'rw',
    guide: 'r',
  },
  'Responsable livraison': {
    crm: 'r',
    conception: 'rw',
    catalogue: 'r',
    ventes: 'r',
    projets: 'rw',
    licences: 'r',
    operations: 'rw',
    guide: 'r',
  },
  Support: {
    crm: 'r',
    conception: 'r',
    catalogue: 'r',
    projets: 'r',
    licences: 'r',
    operations: 'rw',
    guide: 'r',
  },
};

export const ROLES = Object.keys(PERMS) as Role[];

export const LEAD_STAGES: LeadStage[] = [
  'Nouveau',
  'Contacté',
  'Besoin identifié',
  'Offre présentée',
  'Devis envoyé',
  'Négociation',
  'Gagné',
  'Perdu',
];
export const LEAD_CLOSED: LeadStage[] = ['Gagné', 'Perdu'];

export const PROJECT_STAGES: ProjectStage[] = [
  'Analyse',
  'Cahier des charges',
  'Proposition',
  'Devis accepté',
  'Acompte reçu',
  'Conception',
  'Développement',
  'Tests',
  'Validation client',
  'Livraison',
  'Solde reçu',
  'Maintenance',
];

export const QUOTE_FLOW: Record<QuoteStatus, QuoteStatus[]> = {
  brouillon: ['envoyé'],
  envoyé: ['accepté', 'refusé'],
  accepté: [],
  refusé: ['brouillon'],
};

export const ORDER_FLOW = {
  confirmée: ['en production'],
  'en production': ['livrée'],
  livrée: [] as string[],
};

export const PRODUCT_TYPES: ProductType[] = [
  'standard',
  'sur mesure',
  'prestation',
  'extension',
  'maintenance',
  'support',
  'renouvellement',
];

export const LICENSE_PLANS: { value: LicensePlan; label: string; days: number | null; note: string }[] = [
  { value: 'essai 7 jours', label: 'Essai 7 jours (168 h)', days: 7, note: 'Règle V3 standard (5 Mio / 1 000 req/j)' },
  { value: 'test_day', label: 'Test interne (1 jour)', days: 1, note: 'Réservé aux tests éditeur' },
  { value: 'monthly', label: 'Mensuelle (30 j)', days: 30, note: 'Formule commerciale 30 jours' },
  { value: 'annual', label: 'Annuelle (365 j)', days: 365, note: 'Formule commerciale 1 an' },
  { value: 'lifetime', label: 'À vie (permanente)', days: null, note: 'Sans expiration' },
  { value: 'owner', label: 'OWNER MASTER (interne)', days: null, note: 'Administration globale Business Manager' },
];

export const LICENSE_MODES: { value: LicenseMode; label: string; desc: string }[] = [
  { value: 'individual', label: 'Individuelle', desc: 'Un titulaire commercial. Pas de Workspace collaboratif.' },
  { value: 'collaborative', label: 'Collaborative', desc: 'Workspace partagé (Owner/Editor/Viewer). Exige la politique produit activée.' },
  { value: 'owner_master', label: 'OWNER MASTER', desc: 'Licence interne à vie rattachée au Product ID Business Manager.' },
];

export const LICENSE_PLAN_LABELS: Record<string, string> = {
  'essai 7 jours': 'Essai 7 j (168 h)',
  'essai 72 heures': 'Essai 72 h (ancien)',
  test_day: 'Test interne (1 j)',
  monthly: 'Mensuelle',
  mensuelle: 'Mensuelle',
  annual: 'Annuelle',
  annuelle: 'Annuelle',
  lifetime: 'À vie',
  'à vie': 'À vie',
  owner: 'OWNER MASTER',
};

export const LICENSE_MODE_LABELS: Record<LicenseMode, string> = {
  individual: 'Individuelle',
  collaborative: 'Collaborative',
  owner_master: 'OWNER MASTER',
};

export function fail(message: string): never {
  throw new DomainError(message);
}

export function round2(n: unknown): number {
  const num = Number(n);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100) / 100;
}

/** Strict numeric parser rejecting non-numeric strings instead of silently returning 0 */
export function parseStrictNumber(raw: unknown, label: string, opts?: { min?: number; max?: number; gtZero?: boolean }): number {
  if (raw === '' || raw === null || raw === undefined) fail(`${label} obligatoire.`);
  const normalized = typeof raw === 'string' ? raw.trim().replace(',', '.') : raw;
  const num = Number(normalized);
  if (!Number.isFinite(num)) fail(`${label} invalide (nombre attendu).`);
  if (opts?.gtZero && !(num > 0)) fail(`${label} doit être supérieur à 0.`);
  if (opts?.min !== undefined && num < opts.min) fail(`${label} doit être ≥ ${opts.min}.`);
  if (opts?.max !== undefined && num > opts.max) fail(`${label} doit être ≤ ${opts.max}.`);
  return num;
}

export function parseOptionalPct(raw: unknown, label: string): number {
  if (raw === '' || raw === null || raw === undefined) return 0;
  return parseStrictNumber(raw, label, { min: 0, max: 100 });
}

export function requireText(v: unknown, message: string, maxLen = 400): string {
  const s = String(v ?? '').trim();
  if (!s) fail(message);
  if (s.length > maxLen) fail(`Texte trop long (max ${maxLen} caractères).`);
  return s;
}

export function sanitizeId(raw: string): string {
  const cleaned = String(raw || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  return cleaned || `id_${Date.now().toString(36)}`;
}

export function normalizeProductCode(raw: string): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 40);
}

export function isValidSafeUrl(url: string): boolean {
  if (!url) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function isoDay(d = new Date()): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function isIsoDayString(s: unknown): s is string {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

export function addDaysIso(baseIso: string, days: number): string {
  const [y, m, d] = (isIsoDayString(baseIso) ? baseIso : isoDay()).split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return isoDay(dt);
}

export function prevMonth(monthStr: string): string {
  const [y, m] = monthStr.split('-').map(Number);
  const d = new Date(y, m - 2, 1);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
}

export function monthLabelFr(monthStr: string): string {
  const [y, m] = monthStr.split('-').map(Number);
  const d = new Date(y, m - 1, 1);
  return d.toLocaleDateString('fr-FR', { month: 'short', year: '2-digit' });
}

export function dateFr(iso?: string | null): string {
  if (!iso) return '—';
  if (/^\d{4}-\d{2}-\d{2}/.test(iso)) return iso.slice(0, 10).split('-').reverse().join('/');
  const dt = new Date(iso);
  return Number.isNaN(dt.getTime()) ? '—' : dt.toLocaleDateString('fr-FR');
}

export function dateTimeFr(iso?: string | null): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  return Number.isNaN(dt.getTime()) ? '—' : dt.toLocaleString('fr-FR');
}

export function uid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `u-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Generate a readable cryptographically strong license reference key */
export function generateLicenseKey(prefix = 'AFG'): string {
  const cleanPrefix = (prefix.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'AFG');
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  const chunk = (start: number) =>
    Array.from(bytes.slice(start, start + 4))
      .map((b) => alphabet[b % alphabet.length])
      .join('');
  return `${cleanPrefix}-${chunk(0)}-${chunk(4)}-${chunk(8)}-${chunk(12)}`;
}

export function formatMoney(n: unknown, currency = 'Ar'): string {
  const val = Number(n) || 0;
  return `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(val)} ${currency}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 o';
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} Gio`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} Mio`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} Kio`;
  return `${bytes} o`;
}

export function can(role: Role | undefined | null, res: ResourceKey, level: 'r' | 'w' = 'r'): boolean {
  if (!role) return false;
  const p = (PERMS[role] || {})[res] || '';
  return level === 'r' ? p.length > 0 : p === 'rw';
}

export function defaultCompanyConfig(): CompanyConfig {
  return {
    name: '',
    nif: '',
    stat: '',
    address: '',
    phone: '',
    email: '',
    currency: 'Ar',
    taxRate: 0,
    defaultDepositPct: 30,
    quoteValidityDays: 30,
    defaultPaymentTerms: 'Acompte à la commande, solde à la livraison.',
    licensePrefix: 'AFG',
    workerUrl: DEFAULT_WORKER_URL,
    paymentModes: ['MVola', 'Espèces', 'Virement'],
    disabledPaymentModes: [],
  };
}

export function computeLines(
  lines: Array<{ productId?: string | null; designation: string; qty: unknown; price: unknown; discount?: unknown }>,
  globalDiscountRaw: unknown = 0,
  taxRateRaw: unknown = 0
): {
  lines: DocumentLine[];
  subtotal: number;
  globalDiscount: number;
  discount: number;
  taxRate: number;
  taxAmount: number;
  total: number;
} {
  if (!Array.isArray(lines) || lines.length === 0) fail('Le document doit contenir au moins une ligne.');
  if (lines.length > 50) fail('Maximum 50 lignes par document.');

  const rows: DocumentLine[] = lines.map((l, idx) => {
    const designation = requireText(l.designation, `Ligne ${idx + 1} : désignation obligatoire.`, 200);
    const qty = parseStrictNumber(l.qty, `Ligne ${idx + 1} : quantité`, { gtZero: true });
    const price = parseStrictNumber(l.price, `Ligne ${idx + 1} : prix unitaire`, { min: 0 });
    const discount = parseOptionalPct(l.discount, `Ligne ${idx + 1} : remise`);
    return {
      productId: l.productId || null,
      designation,
      qty,
      price: round2(price),
      discount,
      total: round2(qty * price * (1 - discount / 100)),
    };
  });

  const subtotal = round2(rows.reduce((s, r) => s + r.total, 0));
  const globalDiscount = parseOptionalPct(globalDiscountRaw, 'Remise globale (%)');
  const discount = round2((subtotal * globalDiscount) / 100);
  const netHt = round2(subtotal - discount);
  const taxRate = parseOptionalPct(taxRateRaw, 'TVA (%)');
  const taxAmount = round2((netHt * taxRate) / 100);
  const total = round2(netHt + taxAmount);

  return { lines: rows, subtotal, globalDiscount, discount, taxRate, taxAmount, total };
}

export function invoiceCredits(state: Pick<WorkspaceState, 'credits'>, invoiceId: string): number {
  return round2(
    state.credits.filter((c) => c.invoiceId === invoiceId).reduce((s, c) => s + (Number(c.amount) || 0), 0)
  );
}

export function invoiceNet(state: Pick<WorkspaceState, 'credits'>, inv: InvoiceRecord): number {
  return round2((Number(inv.amount) || 0) - invoiceCredits(state, inv.id));
}

export function invoicePaid(state: Pick<WorkspaceState, 'payments'>, invoiceId: string): number {
  return round2(
    state.payments
      .filter((p) => p.invoiceId === invoiceId && p.status === 'confirmé')
      .reduce((s, p) => s + (Number(p.amount) || 0), 0)
  );
}

export function invoicePending(state: Pick<WorkspaceState, 'payments'>, invoiceId: string): number {
  return round2(
    state.payments
      .filter((p) => p.invoiceId === invoiceId && p.status === 'en attente')
      .reduce((s, p) => s + (Number(p.amount) || 0), 0)
  );
}

export function invoiceDue(state: Pick<WorkspaceState, 'credits' | 'payments'>, inv: InvoiceRecord): number {
  return round2(invoiceNet(state, inv) - invoicePaid(state, inv.id));
}

export function clientBalanceDue(state: Pick<WorkspaceState, 'invoices' | 'credits' | 'payments'>, clientId: string): number {
  return round2(
    state.invoices
      .filter((inv) => inv.clientId === clientId)
      .reduce((s, inv) => s + invoiceDue(state, inv), 0)
  );
}

export function invoiceStatusLabel(
  state: Pick<WorkspaceState, 'credits' | 'payments'>,
  inv: InvoiceRecord,
  today = isoDay()
): 'Soldée' | 'En attente' | 'Impayée' | 'Partielle' | 'Émise' {
  const due = invoiceDue(state, inv);
  const paid = invoicePaid(state, inv.id);
  const pend = invoicePending(state, inv.id);
  if (due <= EPS) return 'Soldée';
  if (inv.dueDate && inv.dueDate < today) return 'Impayée';
  if (pend > EPS && paid <= EPS) return 'En attente';
  if (paid > EPS) return 'Partielle';
  return 'Émise';
}

export interface OrderSummary {
  total: number;
  credited: number;
  netTotal: number;
  invoicedGross: number;
  invoiced: number;
  toInvoice: number;
  paid: number;
  pending: number;
  due: number;
  unpaidTotal: number;
  depositRequired: number;
}

/**
 * FIXED (P1): unpaidTotal is now computed net of credit notes (o.total - credited - paid)
 * so projects with a legitimate credit note are NEVER permanently blocked before "Solde reçu"!
 */
export function orderSummary(
  state: Pick<WorkspaceState, 'orders' | 'invoices' | 'credits' | 'payments'>,
  orderId: string
): OrderSummary {
  const o = state.orders.find((x) => x.id === orderId);
  if (!o) fail('Commande introuvable.');
  const invs = state.invoices.filter((i) => i.orderId === o.id);
  const credited = round2(invs.reduce((s, i) => s + invoiceCredits(state, i.id), 0));
  const invoicedGross = round2(invs.reduce((s, i) => s + (Number(i.amount) || 0), 0));
  const invoiced = round2(invs.reduce((s, i) => s + invoiceNet(state, i), 0));
  const paid = round2(invs.reduce((s, i) => s + invoicePaid(state, i.id), 0));
  const pending = round2(invs.reduce((s, i) => s + invoicePending(state, i.id), 0));
  const netTotal = round2(o.total - credited);
  const depositRequired = round2((netTotal * (o.depositPct || 0)) / 100);
  return {
    total: o.total,
    credited,
    netTotal,
    invoicedGross,
    invoiced,
    toInvoice: round2(o.total - invoicedGross),
    paid,
    pending,
    due: round2(invoiced - paid),
    unpaidTotal: Math.max(0, round2(netTotal - paid)),
    depositRequired,
  };
}

/**
 * FIXED (P1): Strict project stage guard checking:
 * - Deposit threshold (`depositRequired` when `depositPct > 0`, otherwise `> EPS`)
 * - Net balance (`unpaidTotal` net of credit notes!)
 */
export function checkProjectStageGuard(
  state: Pick<WorkspaceState, 'orders' | 'invoices' | 'credits' | 'payments'>,
  project: Pick<ProjectRecord, 'personal' | 'orderId'>,
  nextStage: ProjectStage
): string | null {
  if (project.personal) return null;
  if (nextStage === 'Acompte reçu' || nextStage === 'Conception') {
    if (!project.orderId) return 'Liez une commande à ce projet avant ce passage.';
    const s = orderSummary(state, project.orderId);
    const minRequired = s.depositRequired > EPS ? s.depositRequired : EPS;
    if (s.paid + EPS < minRequired) {
      if (s.paid > EPS && s.depositRequired > EPS) {
        return `Acompte partiel (${formatMoney(s.paid)} encaissés sur ${formatMoney(s.depositRequired)} requis).`;
      }
      return 'Acompte non encaissé : le projet ne peut pas avancer.';
    }
    return null;
  }
  if (nextStage === 'Solde reçu') {
    if (!project.orderId) return 'Liez une commande pour valider le solde reçu.';
    const s = orderSummary(state, project.orderId);
    if (s.unpaidTotal > EPS) {
      return `Solde net non encaissé (${formatMoney(s.unpaidTotal)} restant après avoirs).`;
    }
    return null;
  }
  return null;
}

/** AppForge V3 product collaboration policy validation */
export function validateProductPolicy(policy: {
  cloudEnabled: boolean;
  workspaceEnabled: boolean;
  collaborationEnabled: boolean;
  maxUsers: number;
  maxDevices: number;
}): string | null {
  if (!Number.isInteger(policy.maxDevices) || policy.maxDevices < 1 || policy.maxDevices > 10) {
    return 'Le plafond d’appareils doit être compris entre 1 et 10 (règle V3).';
  }
  if (!Number.isInteger(policy.maxUsers) || policy.maxUsers < 1 || policy.maxUsers > 100) {
    return 'Le nombre maximal d’utilisateurs doit être compris entre 1 et 100.';
  }
  if (policy.collaborationEnabled) {
    if (!policy.cloudEnabled) return 'La collaboration exige que le Cloud soit autorisé.';
    if (!policy.workspaceEnabled) return 'La collaboration exige que le Workspace partagé soit activé.';
    if (policy.maxUsers < 2) return 'La collaboration exige au moins 2 utilisateurs maximum.';
  }
  return null;
}

/** Strict 4-digit numeric PIN validation for local token vault */
export function isValidPin4(pin: unknown): boolean {
  return typeof pin === 'string' && /^\d{4}$/.test(pin);
}

/** Validate AppForge V3 license mode rules before issuing */
export function validateLicenseEmission(params: {
  product: Pick<ProductRecord, 'identifiant' | 'cloudEnabled' | 'workspaceEnabled' | 'collaborationEnabled' | 'maxUsers' | 'maxDevices' | 'status'>;
  plan: LicensePlan;
  licenseMode: LicenseMode;
  maxDevices: number;
  paymentReference?: string;
}): string | null {
  if (params.product.status !== 'actif') return 'Le produit sélectionné est inactif.';
  const cap = Math.min(10, Math.max(1, params.product.maxDevices || 10));
  if (!Number.isInteger(params.maxDevices) || params.maxDevices < 1 || params.maxDevices > cap) {
    return `Le nombre d’appareils doit être compris entre 1 et ${cap} (plafond produit).`;
  }
  const isInternal = params.plan === 'owner' || params.plan === 'test_day' || params.plan === 'essai 7 jours';
  if (!isInternal && !String(params.paymentReference || '').trim()) {
    return 'Règle V3 : une référence de paiement confirmé est obligatoire pour une licence client.';
  }
  if (params.licenseMode === 'collaborative') {
    if (!params.product.cloudEnabled || !params.product.workspaceEnabled || !params.product.collaborationEnabled || (params.product.maxUsers || 1) < 2) {
      return 'La collaboration doit être activée dans la politique du produit avant de créer une licence collaborative.';
    }
  }
  if (params.licenseMode === 'owner_master' && params.plan !== 'owner') {
    return 'Le mode OWNER MASTER exige la formule interne « owner ».';
  }
  if (params.plan === 'owner' && params.licenseMode !== 'owner_master') {
    return 'La formule interne « owner » doit utiliser le mode OWNER MASTER.';
  }
  return null;
}

export interface V3RuleCheckResult {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
}

/** Live audit of AppForge V3 rules across current workspace state */
export function auditV3Compliance(state: Pick<WorkspaceState, 'products' | 'licenses' | 'payments'>): V3RuleCheckResult[] {
  const activeProducts = state.products.filter((p) => p.status === 'actif');
  const invalidProducts = activeProducts.filter(
    (p) =>
      validateProductPolicy({
        cloudEnabled: Boolean(p.cloudEnabled),
        workspaceEnabled: Boolean(p.workspaceEnabled),
        collaborationEnabled: Boolean(p.collaborationEnabled),
        maxUsers: Number(p.maxUsers) || 1,
        maxDevices: Number(p.maxDevices) || 10,
      }) !== null
  );

  const activeLicenses = state.licenses.filter((l) => l.status === 'active');
  const commercialLicenses = activeLicenses.filter(
    (l) => !['owner', 'test_day', 'essai 7 jours'].includes(l.type)
  );
  const missingPayRef = commercialLicenses.filter((l) => !String(l.paymentReference || '').trim());
  const unconfirmedPayRef = commercialLicenses.filter((l) => {
    const ref = String(l.paymentReference || '').trim().toLowerCase();
    if (!ref) return false;
    const matching = state.payments.filter(
      (p) => p.reference.trim().toLowerCase() === ref || p.number.trim().toLowerCase() === ref
    );
    return matching.length > 0 && !matching.some((p) => p.status === 'confirmé');
  });

  const badCollabLicenses = activeLicenses.filter((l) => {
    if (l.licenseMode !== 'collaborative') return false;
    const prod = state.products.find((p) => p.id === l.productId || p.identifiant === l.productCode);
    if (!prod) return false;
    return !prod.cloudEnabled || !prod.workspaceEnabled || !prod.collaborationEnabled || (prod.maxUsers || 1) < 2;
  });

  const badDeviceCaps = activeLicenses.filter((l) => {
    const cap = state.products.find((p) => p.id === l.productId || p.identifiant === l.productCode)?.maxDevices || 10;
    return l.maxDevices < 1 || l.maxDevices > Math.min(10, cap);
  });

  const badQuotas = activeLicenses.filter(
    (l) =>
      l.cloudQuotaBytes < 1024 ||
      l.cloudQuotaBytes > 1073741824 ||
      l.cloudRequestsDay < 1 ||
      l.cloudRequestsDay > 100000
  );

  return [
    {
      id: 'v3-product-policy',
      label: 'Politiques Cloud & Collaboration par produit',
      ok: invalidProducts.length === 0,
      detail:
        invalidProducts.length === 0
          ? `${activeProducts.length} produit(s) actif(s) conforme(s) (1–10 app., collab ⇒ Cloud + Workspace + ≥2 util.).`
          : `${invalidProducts.length} produit(s) non conforme(s) : ${invalidProducts.map((p) => p.identifiant).join(', ')}`,
    },
    {
      id: 'v3-confirmed-payments',
      label: 'Paiement confirmé obligatoire sur licences commerciales',
      ok: missingPayRef.length === 0 && unconfirmedPayRef.length === 0,
      detail:
        missingPayRef.length === 0 && unconfirmedPayRef.length === 0
          ? `${commercialLicenses.length} licence(s) commerciale(s) active(s) appuyée(s) par une référence validée.`
          : `${missingPayRef.length} sans référence, ${unconfirmedPayRef.length} avec paiement non confirmé.`,
    },
    {
      id: 'v3-collab-mode',
      label: 'Licences collaboratives alignées sur le produit',
      ok: badCollabLicenses.length === 0,
      detail:
        badCollabLicenses.length === 0
          ? 'Toutes les licences collaboratives pointent vers un produit éligible.'
          : `${badCollabLicenses.length} licence(s) collaborative(s) sur produit sans politique active.`,
    },
    {
      id: 'v3-device-caps',
      label: 'Plafond d’appareils V3 (1–10 max)',
      ok: badDeviceCaps.length === 0,
      detail:
        badDeviceCaps.length === 0
          ? 'Toutes les licences respectent la borne 1–10 et le plafond produit.'
          : `${badDeviceCaps.length} licence(s) dépassent le plafond autorisé.`,
    },
    {
      id: 'v3-cloud-quotas',
      label: 'Bornes quotas Cloud (1 Kio–1 Gio, 1–100 000 req/j)',
      ok: badQuotas.length === 0,
      detail:
        badQuotas.length === 0
          ? 'Tous les quotas Cloud enregistrés respectent les bornes Cloudflare V3.'
          : `${badQuotas.length} licence(s) hors bornes de quota.`,
    },
  ];
}

export function computeLicenseExpiry(plan: LicensePlan, fromDay = isoDay()): string {
  const entry = LICENSE_PLANS.find((p) => p.value === plan);
  if (!entry || entry.days === null) return '';
  return addDaysIso(fromDay, entry.days);
}

export function isQuoteExpired(q: Pick<QuoteRecord, 'status' | 'validUntil'>, today = isoDay()): boolean {
  return q.status === 'envoyé' && Boolean(q.validUntil) && q.validUntil < today;
}

export function isLicenseExpiring(expiresAt: string | undefined, status: string, today = isoDay()): boolean {
  if (status !== 'active' || !expiresAt) return false;
  const in30 = addDaysIso(today, 30);
  return expiresAt >= today && expiresAt <= in30;
}

export function isLicenseExpiredDate(expiresAt: string | undefined, status: string, today = isoDay()): boolean {
  return status === 'active' && Boolean(expiresAt) && expiresAt! < today;
}

/** V3-R2 rule: always derive displayed trial duration from Worker server timestamps */
export function trialDurationLabel(meta: { startedAt?: string | null; expiresAt?: string | null }): string {
  const start = Date.parse(meta.startedAt || '');
  const end = Date.parse(meta.expiresAt || '');
  if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
    const hours = Math.max(1, Math.round((end - start) / 3600000));
    return hours % 24 === 0 && hours >= 120 ? `Essai ${Math.round(hours / 24)} jours` : `Essai ${hours} h`;
  }
  return 'Essai gratuit';
}

/** Identify active clients with no order or support ticket activity in the last N days */
export function inactiveClients(state: WorkspaceState, now = new Date(), days = 180) {
  const cutoff = now.getTime() - days * 86400000;
  return state.clients
    .filter((c) => !c.archived)
    .map((client) => {
      const dates = [
        client.createdDay,
        ...state.orders.filter((o) => o.clientId === client.id).map((o) => o.createdDay),
        ...state.invoices.filter((i) => i.clientId === client.id).map((i) => i.issuedAt),
        ...state.operations.filter((op) => op.clientId === client.id).map((op) => op.createdDay),
      ].filter(Boolean);
      const last = dates.sort().pop() || client.createdDay;
      return { client, last, ts: last ? Date.parse(last) : 0 };
    })
    .filter((row) => Number.isFinite(row.ts) && row.ts < cutoff)
    .sort((a, b) => a.ts - b.ts);
}

export function computeKpis(state: WorkspaceState, now = new Date()) {
  const day = isoDay(now);
  const month = day.slice(0, 7);
  const prev = prevMonth(month);
  const invs = state.invoices;

  const ca = round2(invs.reduce((s, i) => s + invoiceNet(state, i), 0));
  const ventesMois = round2(invs.filter((i) => i.issuedAt.startsWith(month)).reduce((s, i) => s + invoiceNet(state, i), 0));
  const ventesPrec = round2(invs.filter((i) => i.issuedAt.startsWith(prev)).reduce((s, i) => s + invoiceNet(state, i), 0));
  const confirmed = state.payments.filter((p) => p.status === 'confirmé');
  const pendingPay = state.payments.filter((p) => p.status === 'en attente');
  const encaisse = round2(confirmed.reduce((s, p) => s + p.amount, 0));
  const encaisseMois = round2(confirmed.filter((p) => (p.confirmedAt || '').startsWith(month)).reduce((s, p) => s + p.amount, 0));
  const paiementsAttente = round2(pendingPay.reduce((s, p) => s + p.amount, 0));
  const creances = round2(invs.reduce((s, i) => s + invoiceDue(state, i), 0));
  const overdueInvoices = invs.filter((i) => i.dueDate && i.dueDate < day && invoiceDue(state, i) > EPS);
  const impayes = round2(overdueInvoices.reduce((s, i) => s + invoiceDue(state, i), 0));

  const expiredQuotes = state.quotes.filter((q) => isQuoteExpired(q, day));
  const clientProjects = state.projects.filter((p) => !p.personal);
  const lateClientProjects = clientProjects.filter(
    (p) => p.deadline && p.deadline < day && !['Maintenance', 'Solde reçu'].includes(p.stage)
  );
  const latePersonalProjects = state.projects.filter(
    (p) => p.personal && p.deadline && p.deadline < day && p.stage !== 'Maintenance'
  );

  const lics = state.licenses;
  const activeLicenses = lics.filter((l) => l.status === 'active' && !isLicenseExpiredDate(l.expiresAt, l.status, day));
  const expiringLicenses = activeLicenses.filter((l) => isLicenseExpiring(l.expiresAt, l.status, day));
  const convertedLeads = state.leads.filter((l) => Boolean(l.clientId)).length;
  const conversionRate = state.leads.length ? Math.round((convertedLeads / state.leads.length) * 100) : 0;

  return {
    ca,
    ventesMois,
    ventesPrec,
    encaisse,
    encaisseMois,
    paiementsAttente,
    paiementsAttenteCount: pendingPay.length,
    creances,
    impayes,
    overdueInvoices,
    devisAttente: state.quotes.filter((q) => q.status === 'envoyé').length,
    devisExpires: expiredQuotes.length,
    expiredQuotes,
    commandesEnCours: state.orders.filter((o) => o.status !== 'livrée').length,
    projetsProduction: clientProjects.filter((p) => ['Conception', 'Développement', 'Tests'].includes(p.stage)).length,
    projetsRetard: lateClientProjects.length,
    lateClientProjects,
    latePersonalProjects,
    livraisonsAttente: clientProjects.filter((p) => ['Validation client', 'Livraison'].includes(p.stage)).length,
    appsCommercialisees: state.products.filter((p) => p.type === 'standard' && p.status === 'actif').length,
    licencesActives: activeLicenses.length,
    licencesExpirant: expiringLicenses.length,
    expiringLicenses,
    licencesCollab: activeLicenses.filter((l) => l.licenseMode === 'collaborative').length,
    ticketsOuverts: state.operations.filter((o) => !['résolu', 'livré', 'fermé'].includes(o.status)).length,
    conversionRate,
  };
}

export function monthlySeries(state: WorkspaceState, monthsCount = 6, now = new Date()) {
  const months: string[] = [];
  let cur = isoDay(now).slice(0, 7);
  for (let i = 0; i < monthsCount; i++) {
    months.unshift(cur);
    cur = prevMonth(cur);
  }
  return months.map((m) => {
    const facturé = round2(state.invoices.filter((i) => i.issuedAt.startsWith(m)).reduce((s, i) => s + invoiceNet(state, i), 0));
    const encaissé = round2(
      state.payments
        .filter((p) => p.status === 'confirmé' && (p.confirmedAt || '').startsWith(m))
        .reduce((s, p) => s + p.amount, 0)
    );
    return { month: m, label: monthLabelFr(m), facturé, encaissé };
  });
}

export function agingReceivables(state: WorkspaceState, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const buckets = { current: 0, d1_30: 0, d31_60: 0, d60p: 0 };
  for (const inv of state.invoices) {
    const due = invoiceDue(state, inv);
    if (due <= EPS) continue;
    if (!inv.dueDate || !isIsoDayString(inv.dueDate)) {
      buckets.current = round2(buckets.current + due);
      continue;
    }
    const [y, m, d] = inv.dueDate.split('-').map(Number);
    const dueTs = new Date(y, m - 1, d).getTime();
    const daysLate = Math.floor((today - dueTs) / 86400000);
    if (daysLate <= 0) buckets.current = round2(buckets.current + due);
    else if (daysLate <= 30) buckets.d1_30 = round2(buckets.d1_30 + due);
    else if (daysLate <= 60) buckets.d31_60 = round2(buckets.d31_60 + due);
    else buckets.d60p = round2(buckets.d60p + due);
  }
  return buckets;
}

/** CSV export helper with formula-injection protection */
export function buildCsv(headers: string[], rows: Array<Array<string | number | boolean | null | undefined>>): string {
  const cell = (v: unknown) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  return [headers.map(cell).join(';'), ...rows.map((r) => r.map(cell).join(';'))].join('\r\n');
}

export function downloadTextFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}

/** Strict backup JSON validator supporting both Phase 1 (`asu_v1`, schema: 1) and Phase 2/3 (`schema: 2`) */
export interface ValidatedBackup {
  schemaVersion: 1 | 2;
  company: CompanyConfig;
  counters: Record<string, number>;
  clients: Record<string, unknown>[];
  leads: Record<string, unknown>[];
  products: Record<string, unknown>[];
  quotes: Record<string, unknown>[];
  orders: Record<string, unknown>[];
  invoices: Record<string, unknown>[];
  credits: Record<string, unknown>[];
  payments: Record<string, unknown>[];
  projects: Record<string, unknown>[];
  licenses: Record<string, unknown>[];
  operations: Record<string, unknown>[];
  blueprints: Record<string, unknown>[];
  warnings: string[];
}

export function validateBackupPayload(rawText: string): ValidatedBackup {
  if (rawText.length > 5 * 1024 * 1024) {
    fail('Fichier trop volumineux (limite : 5 Mo).');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    fail('Fichier JSON illisible ou corrompu.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    fail('Format de sauvegarde invalide (objet JSON attendu).');
  }
  const obj = parsed as Record<string, unknown>;
  const schema = obj.schema === 2 ? 2 : obj.schema === 1 ? 1 : null;
  if (!schema) fail('Version de schéma non reconnue (schema 1 ou 2 attendu).');

  const requiredLists = ['clients', 'leads', 'products', 'quotes', 'orders', 'invoices', 'credits', 'payments', 'projects', 'licenses'];
  for (const key of requiredLists) {
    if (!Array.isArray(obj[key])) fail(`Tableau manquant ou invalide : « ${key} ».`);
  }

  const warnings: string[] = [];
  const rawCompany = (obj.company && typeof obj.company === 'object' ? obj.company : {}) as Record<string, unknown>;
  const paymentModes = Array.isArray(obj.paymentModes)
    ? (obj.paymentModes as unknown[]).filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 30)
    : Array.isArray(rawCompany.paymentModes)
      ? (rawCompany.paymentModes as unknown[]).filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 30)
      : defaultCompanyConfig().paymentModes;

  const company: CompanyConfig = {
    ...defaultCompanyConfig(),
    name: String(rawCompany.name ?? '').slice(0, 160),
    nif: String(rawCompany.nif ?? '').slice(0, 60),
    stat: String(rawCompany.stat ?? '').slice(0, 60),
    address: String(rawCompany.address ?? '').slice(0, 400),
    phone: String(rawCompany.phone ?? '').slice(0, 60),
    email: String(rawCompany.email ?? '').slice(0, 160),
    currency: String(rawCompany.currency ?? 'Ar').slice(0, 12) || 'Ar',
    taxRate: Number.isFinite(Number(rawCompany.taxRate)) ? Math.max(0, Math.min(100, Number(rawCompany.taxRate))) : 0,
    defaultDepositPct: Number.isFinite(Number(rawCompany.defaultDepositPct)) ? Math.max(0, Math.min(100, Number(rawCompany.defaultDepositPct))) : 30,
    quoteValidityDays: Number.isFinite(Number(rawCompany.quoteValidityDays)) ? Math.max(1, Math.min(365, Number(rawCompany.quoteValidityDays))) : 30,
    defaultPaymentTerms: String(rawCompany.defaultPaymentTerms ?? defaultCompanyConfig().defaultPaymentTerms).slice(0, 500),
    licensePrefix: /^[A-Z0-9]{2,12}$/.test(String(rawCompany.licensePrefix ?? '')) ? String(rawCompany.licensePrefix) : 'AFG',
    workerUrl: isValidSafeUrl(String(rawCompany.workerUrl ?? '')) && String(rawCompany.workerUrl ?? '') ? String(rawCompany.workerUrl) : DEFAULT_WORKER_URL,
    paymentModes: paymentModes.length ? paymentModes : defaultCompanyConfig().paymentModes,
    disabledPaymentModes: Array.isArray(rawCompany.disabledPaymentModes)
      ? (rawCompany.disabledPaymentModes as unknown[]).filter((x): x is string => typeof x === 'string').slice(0, 30)
      : [],
  };

  const counters: Record<string, number> = {};
  if (obj.counters && typeof obj.counters === 'object') {
    for (const [k, v] of Object.entries(obj.counters as Record<string, unknown>)) {
      const n = Number(v);
      if (/^[a-zA-Z0-9_-]{1,40}$/.test(k) && Number.isFinite(n) && n >= 0) counters[k] = Math.floor(n);
    }
  }

  // Validate monetary sanity on quotes/invoices/payments
  const ensureList = (key: string) => (obj[key] as unknown[]).filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object' && !Array.isArray(x)));
  const invoices = ensureList('invoices');
  for (const inv of invoices) {
    if (!(Number(inv.amount) > 0)) fail(`Facture invalide (${String(inv.number || '?')}) : montant ≤ 0.`);
  }
  const payments = ensureList('payments');
  for (const pay of payments) {
    if (!(Number(pay.amount) > 0)) fail(`Paiement invalide (${String(pay.number || '?')}) : montant ≤ 0.`);
  }

  const clients = ensureList('clients');
  const leads = ensureList('leads');
  const products = ensureList('products');
  const quotes = ensureList('quotes');
  const orders = ensureList('orders');
  const credits = ensureList('credits');
  const projects = ensureList('projects');
  const licenses = ensureList('licenses');
  const operations = Array.isArray(obj.operations) ? ensureList('operations') : [];
  const blueprints = Array.isArray(obj.blueprints) ? ensureList('blueprints') : [];

  if (schema === 1) warnings.push('Sauvegarde Phase 1 (asu_v1) détectée : les licences héritées sont migrées vers le format V3 (essai 7 jours, mode individuelle par défaut).');
  if (Array.isArray(obj.users) && obj.users.length > 0) warnings.push(`${obj.users.length} profil(s) local(aux) ignoré(s) : l’authentification utilise désormais Google Sign-In et les invitations RBAC.`);
  if (leads.length + clients.length + products.length + quotes.length + orders.length + invoices.length + payments.length + credits.length + projects.length + licenses.length + operations.length + blueprints.length > 1500) {
    fail('La sauvegarde dépasse la limite de 1 500 enregistrements par import.');
  }

  return {
    schemaVersion: schema,
    company,
    counters,
    clients,
    leads,
    products,
    quotes,
    orders,
    invoices,
    credits,
    payments,
    projects,
    licenses,
    operations,
    blueprints,
    warnings,
  };
}
