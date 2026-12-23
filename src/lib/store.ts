import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  auth,
  BOOTSTRAP_ADMIN_EMAIL,
  db,
  handleFirestoreError,
  OperationType,
} from './firebase';
import {
  addDaysIso,
  can,
  checkProjectStageGuard,
  computeLicenseExpiry,
  computeLines,
  DEFAULT_LICENSE_CLOUD_BYTES,
  DEFAULT_LICENSE_REQUESTS_DAY,
  DEFAULT_TRIAL_CLOUD_BYTES,
  DEFAULT_TRIAL_REQUESTS_DAY,
  defaultCompanyConfig,
  DomainError,
  EPS,
  fail,
  generateLicenseKey,
  invoiceCredits,
  invoiceDue,
  invoicePaid,
  invoicePending,
  isoDay,
  isValidSafeUrl,
  LEAD_CLOSED,
  LEAD_STAGES,
  normalizeProductCode,
  ORDER_FLOW,
  orderSummary,
  parseOptionalPct,
  parseStrictNumber,
  PRODUCT_TYPES,
  PROJECT_STAGES,
  QUOTE_FLOW,
  requireText,
  ROLES,
  round2,
  sanitizeId,
  uid,
  validateLicenseEmission,
  validateProductPolicy,
  type ValidatedBackup,
} from '../domain/domain';
import type {
  AiChatMessage,
  AiConversationRecord,
  BlueprintRecord,
  BlueprintStatus,
  CompanyConfig,
  DocumentLine,
  InvoiceType,
  LeadStage,
  LicenseMode,
  LicensePlan,
  LicenseStatus,
  MemberRecord,
  OperationKind,
  OperationPriority,
  OperationStatus,
  OrderStatus,
  ProductRecord,
  ProductType,
  ProjectStage,
  QuoteStatus,
  ResourceKey,
  Role,
  UserAppearancePref,
  WorkspaceState,
} from '../types';
import { sanitizeAppearancePref } from './appearance';

function assertRole(member: MemberRecord, res: ResourceKey, level: 'r' | 'w') {
  if (!member.active) fail('Votre compte est désactivé.');
  if (!can(member.role, res, level)) {
    fail(`Action refusée : le profil « ${member.role} » n’a pas le droit ${level === 'w' ? 'de modification' : 'de lecture'} sur « ${res} ».`);
  }
}

function cleanStr(v: unknown, maxLen: number): string {
  return String(v ?? '').trim().slice(0, maxLen);
}

/** Resolve or provision the signed-in user's RBAC member document */
export async function resolveCurrentMember(user: User): Promise<MemberRecord | null> {
  if (!user.email || !user.emailVerified) return null;
  const email = user.email.toLowerCase();
  const memberRef = doc(db, 'members', user.uid);
  try {
    const snap = await getDoc(memberRef);
    if (snap.exists()) {
      const d = snap.data();
      return {
        id: snap.id,
        uid: String(d.uid),
        email: String(d.email),
        name: String(d.name),
        role: d.role as Role,
        active: Boolean(d.active),
      };
    }
    // Bootstrap admin auto-initialization
    if (email === BOOTSTRAP_ADMIN_EMAIL.toLowerCase()) {
      const name = cleanStr(user.displayName || 'Administrateur principal', 120);
      await setDoc(memberRef, {
        uid: user.uid,
        email,
        name,
        role: 'Administrateur',
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return { id: user.uid, uid: user.uid, email, name, role: 'Administrateur', active: true };
    }
    // Check pre-authorized email invite
    const inviteSnap = await getDoc(doc(db, 'invites', email));
    if (inviteSnap.exists()) {
      const inv = inviteSnap.data();
      const name = cleanStr(user.displayName || inv.name || email, 120);
      const role = inv.role as Role;
      await setDoc(memberRef, {
        uid: user.uid,
        email,
        name,
        role,
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return { id: user.uid, uid: user.uid, email, name, role, active: true };
    }
    return null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `members/${user.uid}`);
  }
}

async function safeList<T>(colName: string, allowed: boolean, max = 500): Promise<T[]> {
  if (!allowed) return [];
  try {
    const snap = await getDocs(query(collection(db, colName), limit(max)));
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as T);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, colName);
  }
}

/** Quota-bounded one-time workspace snapshot loader honoring RBAC permissions */
export async function loadWorkspace(member: MemberRecord): Promise<WorkspaceState> {
  const r = member.role;
  const canDir = r === 'Administrateur' || r === 'Direction';
  let config = defaultCompanyConfig();
  try {
    const cfgSnap = await getDoc(doc(db, 'config', 'company'));
    if (cfgSnap.exists()) {
      const d = cfgSnap.data();
      config = {
        ...defaultCompanyConfig(),
        name: String(d.name ?? ''),
        nif: String(d.nif ?? ''),
        stat: String(d.stat ?? ''),
        address: String(d.address ?? ''),
        phone: String(d.phone ?? ''),
        email: String(d.email ?? ''),
        currency: String(d.currency ?? 'Ar'),
        taxRate: Number(d.taxRate ?? 0),
        defaultDepositPct: Number(d.defaultDepositPct ?? 30),
        quoteValidityDays: Number(d.quoteValidityDays ?? 30),
        defaultPaymentTerms: String(d.defaultPaymentTerms ?? config.defaultPaymentTerms),
        licensePrefix: String(d.licensePrefix ?? 'AFG'),
        workerUrl: String(d.workerUrl ?? config.workerUrl),
        paymentModes: Array.isArray(d.paymentModes) ? d.paymentModes.map(String) : config.paymentModes,
        disabledPaymentModes: Array.isArray(d.disabledPaymentModes) ? d.disabledPaymentModes.map(String) : [],
      };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'config/company');
  }

  const [
    members,
    invites,
    countersDocs,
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
    auditDocs,
  ] = await Promise.all([
    safeList<MemberRecord>('members', canDir, 200),
    safeList<WorkspaceState['invites'][number]>('invites', r === 'Administrateur', 200),
    safeList<{ id: string; value: number }>('counters', true, 100),
    safeList<WorkspaceState['clients'][number]>('clients', can(r, 'crm'), 500),
    safeList<WorkspaceState['leads'][number]>('leads', can(r, 'crm'), 500),
    safeList<WorkspaceState['products'][number]>('products', can(r, 'catalogue'), 300),
    safeList<WorkspaceState['quotes'][number]>('quotes', can(r, 'ventes'), 500),
    safeList<WorkspaceState['orders'][number]>('orders', can(r, 'ventes'), 500),
    safeList<WorkspaceState['invoices'][number]>('invoices', can(r, 'ventes'), 500),
    safeList<WorkspaceState['credits'][number]>('credits', can(r, 'ventes'), 300),
    safeList<WorkspaceState['payments'][number]>('payments', can(r, 'paiements'), 500),
    safeList<WorkspaceState['projects'][number]>('projects', can(r, 'projets'), 400),
    safeList<WorkspaceState['licenses'][number]>('licenses', can(r, 'licences'), 500),
    safeList<WorkspaceState['operations'][number]>('operations', can(r, 'operations'), 400),
    safeList<BlueprintRecord>('blueprints', can(r, 'conception'), 300),
    safeList<Record<string, unknown>>('audit', canDir, 300),
  ]);

  const counters: Record<string, number> = {};
  for (const c of countersDocs) counters[c.id] = Number(c.value) || 0;

  const audit = auditDocs
    .map((a) => {
      const ts = a.at as { toDate?: () => Date } | string | undefined;
      const iso = typeof ts === 'string' ? ts : ts && typeof ts.toDate === 'function' ? ts.toDate().toISOString() : '';
      return {
        id: String(a.id),
        at: iso,
        user: String(a.user ?? '—'),
        userId: String(a.userId ?? ''),
        role: String(a.role ?? '—'),
        action: String(a.action ?? ''),
        entity: String(a.entity ?? ''),
        label: String(a.label ?? ''),
        details: a.details ? String(a.details) : undefined,
      };
    })
    .sort((a, b) => (a.at < b.at ? 1 : -1));

  return {
    config,
    members: canDir ? members : [member],
    invites,
    counters,
    clients: [...clients].sort((a, b) => a.name.localeCompare(b.name, 'fr')),
    leads: [...leads].sort((a, b) => (a.createdDay < b.createdDay ? 1 : -1)),
    products: [...products].sort((a, b) => a.name.localeCompare(b.name, 'fr')),
    quotes: [...quotes].sort((a, b) => (a.number < b.number ? 1 : -1)),
    orders: [...orders].sort((a, b) => (a.number < b.number ? 1 : -1)),
    invoices: [...invoices].sort((a, b) => (a.number < b.number ? 1 : -1)),
    credits: [...credits].sort((a, b) => (a.number < b.number ? 1 : -1)),
    payments: [...payments].sort((a, b) => (a.number < b.number ? 1 : -1)),
    projects: [...projects].sort((a, b) => (a.number < b.number ? 1 : -1)),
    licenses: [...licenses].sort((a, b) => (a.number < b.number ? 1 : -1)),
    operations: [...operations].sort((a, b) => (a.number < b.number ? 1 : -1)),
    blueprints: [...blueprints].sort((a, b) => (a.number < b.number ? 1 : -1)),
    audit,
  };
}

async function writeAudit(member: MemberRecord, action: string, entity: string, label: string, details = '') {
  const id = sanitizeId(`aud-${Date.now().toString(36)}-${uid().slice(0, 8)}`);
  try {
    await setDoc(doc(db, 'audit', id), {
      at: serverTimestamp(),
      user: member.name.slice(0, 120),
      userId: auth.currentUser?.uid || member.uid,
      role: member.role.slice(0, 60),
      action: action.slice(0, 80),
      entity: entity.slice(0, 60),
      label: label.slice(0, 300),
      ...(details ? { details: details.slice(0, 600) } : {}),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `audit/${id}`);
  }
}

async function nextSequence(prefix: string, now = new Date()): Promise<string> {
  const key = `${prefix}-${now.getFullYear()}`;
  const ref = doc(db, 'counters', key);
  try {
    const val = await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      const next = (snap.exists() ? Number(snap.data().value) || 0 : 0) + 1;
      tx.set(ref, { value: next, updatedAt: serverTimestamp() });
      return next;
    });
    return `${key}-${String(val).padStart(4, '0')}`;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `counters/${key}`);
  }
}

function actorUid(member: MemberRecord): string {
  return auth.currentUser?.uid || member.uid;
}

// ---------- Admin & Config ----------
export async function saveCompanyConfig(member: MemberRecord, next: CompanyConfig) {
  assertRole(member, 'admin', 'w');
  const name = requireText(next.name, 'Nom de l’entreprise obligatoire.', 160);
  if (next.workerUrl && !isValidSafeUrl(next.workerUrl)) fail('URL Worker Cloudflare invalide (http/https requis).');
  const licensePrefix = next.licensePrefix.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  if (licensePrefix.length < 2) fail('Préfixe de licence : 2 à 12 caractères alphanumériques majuscules.');
  const taxRate = parseOptionalPct(next.taxRate, 'TVA (%)');
  const defaultDepositPct = parseOptionalPct(next.defaultDepositPct, 'Acompte par défaut (%)');
  const quoteValidityDays = Math.round(parseStrictNumber(next.quoteValidityDays, 'Validité devis (j)', { min: 1, max: 365 }));
  try {
    await setDoc(doc(db, 'config', 'company'), {
      name,
      nif: cleanStr(next.nif, 60),
      stat: cleanStr(next.stat, 60),
      address: cleanStr(next.address, 400),
      phone: cleanStr(next.phone, 60),
      email: cleanStr(next.email, 160),
      currency: cleanStr(next.currency || 'Ar', 12) || 'Ar',
      taxRate,
      defaultDepositPct,
      quoteValidityDays,
      defaultPaymentTerms: cleanStr(next.defaultPaymentTerms, 500),
      licensePrefix,
      workerUrl: cleanStr(next.workerUrl, 300),
      paymentModes: next.paymentModes.slice(0, 30),
      disabledPaymentModes: next.disabledPaymentModes.slice(0, 30),
      updatedAt: serverTimestamp(),
      updatedBy: actorUid(member),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'config/company');
  }
  await writeAudit(member, 'modification', 'entreprise', name);
}

export async function addInvite(member: MemberRecord, data: { email: string; name: string; role: Role }) {
  assertRole(member, 'admin', 'w');
  const email = requireText(data.email, 'E-mail obligatoire.', 160).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('Format d’e-mail invalide.');
  const name = requireText(data.name, 'Nom obligatoire.', 120);
  if (!ROLES.includes(data.role)) fail('Profil inconnu.');
  try {
    await setDoc(doc(db, 'invites', email), {
      email,
      name,
      role: data.role,
      createdAt: serverTimestamp(),
      createdBy: actorUid(member),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `invites/${email}`);
  }
  await writeAudit(member, 'invitation', 'utilisateurs', `${name} (${email}) → ${data.role}`);
}

export async function removeInvite(member: MemberRecord, email: string) {
  assertRole(member, 'admin', 'w');
  try {
    await deleteDoc(doc(db, 'invites', email));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `invites/${email}`);
  }
  await writeAudit(member, 'suppression invitation', 'utilisateurs', email);
}

export async function updateMemberRole(
  member: MemberRecord,
  target: MemberRecord,
  patch: { role: Role; active: boolean; name: string }
) {
  assertRole(member, 'admin', 'w');
  if (!ROLES.includes(patch.role)) fail('Profil inconnu.');
  if (target.uid === member.uid && (!patch.active || patch.role !== 'Administrateur')) {
    fail('Vous ne pouvez pas vous retirer le rôle Administrateur ni vous désactiver.');
  }
  try {
    await updateDoc(doc(db, 'members', target.uid), {
      name: requireText(patch.name, 'Nom obligatoire.', 120),
      role: patch.role,
      active: Boolean(patch.active),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `members/${target.uid}`);
  }
  await writeAudit(member, 'modification rôle', 'utilisateurs', `${target.email} → ${patch.role} (${patch.active ? 'actif' : 'inactif'})`);
}

// ---------- CRM ----------
export async function createClient(
  member: MemberRecord,
  data: { type: 'entreprise' | 'particulier'; name: string; contact?: string; email?: string; phone?: string; nif?: string; stat?: string; address?: string; fromLeadId?: string }
): Promise<string> {
  assertRole(member, 'crm', 'w');
  const name = requireText(data.name, 'Nom du client obligatoire.', 160);
  const number = await nextSequence('CLI');
  const id = sanitizeId(uid());
  try {
    await setDoc(doc(db, 'clients', id), {
      number,
      type: data.type === 'particulier' ? 'particulier' : 'entreprise',
      name,
      contact: cleanStr(data.contact, 120),
      email: cleanStr(data.email, 160),
      phone: cleanStr(data.phone, 60),
      nif: cleanStr(data.nif, 60),
      stat: cleanStr(data.stat, 60),
      address: cleanStr(data.address, 400),
      fromLeadId: cleanStr(data.fromLeadId, 128),
      archived: false,
      createdDay: isoDay(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actorUid(member),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `clients/${id}`);
  }
  await writeAudit(member, 'création', 'clients', `${number} · ${name}`);
  return id;
}

export async function updateClient(
  member: MemberRecord,
  id: string,
  patch: Partial<{ type: 'entreprise' | 'particulier'; name: string; contact: string; email: string; phone: string; nif: string; stat: string; address: string; archived: boolean }>
) {
  assertRole(member, 'crm', 'w');
  if (patch.name !== undefined) requireText(patch.name, 'Le nom du client ne peut pas être vide.', 160);
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.type !== undefined) payload.type = patch.type === 'particulier' ? 'particulier' : 'entreprise';
  if (patch.name !== undefined) payload.name = cleanStr(patch.name, 160);
  if (patch.contact !== undefined) payload.contact = cleanStr(patch.contact, 120);
  if (patch.email !== undefined) payload.email = cleanStr(patch.email, 160);
  if (patch.phone !== undefined) payload.phone = cleanStr(patch.phone, 60);
  if (patch.nif !== undefined) payload.nif = cleanStr(patch.nif, 60);
  if (patch.stat !== undefined) payload.stat = cleanStr(patch.stat, 60);
  if (patch.address !== undefined) payload.address = cleanStr(patch.address, 400);
  if (patch.archived !== undefined) payload.archived = Boolean(patch.archived);
  try {
    await updateDoc(doc(db, 'clients', id), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `clients/${id}`);
  }
  await writeAudit(member, 'modification', 'clients', patch.name || id);
}

export async function createLead(
  member: MemberRecord,
  data: { name: string; company?: string; email?: string; phone?: string; need?: string; source?: string; estimatedValue?: unknown }
) {
  assertRole(member, 'crm', 'w');
  const name = requireText(data.name, 'Nom du prospect obligatoire.', 120);
  const est = data.estimatedValue === '' || data.estimatedValue === undefined ? 0 : parseStrictNumber(data.estimatedValue, 'Valeur estimée', { min: 0 });
  const id = sanitizeId(uid());
  try {
    await setDoc(doc(db, 'leads', id), {
      name,
      company: cleanStr(data.company, 160),
      email: cleanStr(data.email, 160),
      phone: cleanStr(data.phone, 60),
      need: cleanStr(data.need, 1000),
      source: cleanStr(data.source, 80),
      estimatedValue: round2(est),
      stage: 'Nouveau',
      clientId: '',
      history: [{ at: isoDay(), stage: 'Nouveau', comment: 'Création', by: member.name }],
      createdDay: isoDay(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actorUid(member),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `leads/${id}`);
  }
  await writeAudit(member, 'création', 'prospects', name);
}

export async function moveLead(member: MemberRecord, state: WorkspaceState, id: string, stage: LeadStage, comment = '') {
  assertRole(member, 'crm', 'w');
  const lead = state.leads.find((l) => l.id === id);
  if (!lead) fail('Prospect introuvable.');
  if (!LEAD_STAGES.includes(stage)) fail('Étape inconnue.');
  if (LEAD_CLOSED.includes(lead.stage)) fail('Un prospect clôturé ne peut plus changer d’étape.');
  if (lead.stage === stage) return;
  const history = [...(lead.history || []), { at: isoDay(), stage, comment: cleanStr(comment, 200), by: member.name }].slice(-50);
  try {
    await updateDoc(doc(db, 'leads', id), { stage, history, updatedAt: serverTimestamp() });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `leads/${id}`);
  }
  await writeAudit(member, 'changement d’étape', 'prospects', `${lead.name} → ${stage}`);
}

export async function convertLead(member: MemberRecord, state: WorkspaceState, leadId: string) {
  assertRole(member, 'crm', 'w');
  const lead = state.leads.find((l) => l.id === leadId);
  if (!lead) fail('Prospect introuvable.');
  if (lead.clientId) fail('Ce prospect est déjà converti en client.');
  const clientId = await createClient(member, {
    type: lead.company ? 'entreprise' : 'particulier',
    name: lead.company || lead.name,
    contact: lead.company ? lead.name : '',
    email: lead.email,
    phone: lead.phone,
    fromLeadId: lead.id,
  });
  try {
    await updateDoc(doc(db, 'leads', leadId), { clientId, updatedAt: serverTimestamp() });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `leads/${leadId}`);
  }
  await writeAudit(member, 'conversion', 'prospects', `${lead.name} → client`);
}

// ---------- Catalogue ----------
export async function createProduct(
  member: MemberRecord,
  state: WorkspaceState,
  data: {
    identifiant: string;
    name: string;
    type: ProductType;
    category?: string;
    price: unknown;
    licenseType?: string;
    duration?: string;
    currentVersion?: string;
    downloadUrl?: string;
    cloudEnabled?: boolean;
    workspaceEnabled?: boolean;
    collaborationEnabled?: boolean;
    maxUsers?: unknown;
    maxDevices?: unknown;
    description?: string;
    status?: 'actif' | 'inactif';
  }
) {
  assertRole(member, 'catalogue', 'w');
  const identifiant = normalizeProductCode(data.identifiant);
  if (identifiant.length < 2) fail('Identifiant produit invalide (min 2 caractères alphanumériques).');
  if (state.products.some((p) => p.identifiant.toUpperCase() === identifiant)) fail('Cet identifiant produit existe déjà.');
  const name = requireText(data.name, 'Nom du produit obligatoire.', 160);
  if (!PRODUCT_TYPES.includes(data.type)) fail('Type de produit inconnu.');
  const price = round2(parseStrictNumber(data.price, 'Prix', { min: 0 }));
  const downloadUrl = cleanStr(data.downloadUrl, 400);
  if (downloadUrl && !isValidSafeUrl(downloadUrl)) fail('URL de téléchargement invalide (http/https requis).');
  const maxDevices = Math.round(parseStrictNumber(data.maxDevices ?? 10, 'Plafond d’appareils', { min: 1, max: 10 }));
  const maxUsers = Math.round(parseStrictNumber(data.maxUsers ?? 1, 'Utilisateurs max', { min: 1, max: 100 }));
  const policyErr = validateProductPolicy({
    cloudEnabled: Boolean(data.cloudEnabled),
    workspaceEnabled: Boolean(data.workspaceEnabled),
    collaborationEnabled: Boolean(data.collaborationEnabled),
    maxUsers,
    maxDevices,
  });
  if (policyErr) fail(policyErr);

  const id = sanitizeId(uid());
  try {
    await setDoc(doc(db, 'products', id), {
      identifiant,
      name,
      type: data.type,
      category: cleanStr(data.category, 80),
      price,
      licenseType: cleanStr(data.licenseType, 40),
      duration: cleanStr(data.duration, 60),
      currentVersion: cleanStr(data.currentVersion, 40),
      downloadUrl,
      cloudEnabled: Boolean(data.cloudEnabled),
      workspaceEnabled: Boolean(data.workspaceEnabled),
      collaborationEnabled: Boolean(data.collaborationEnabled),
      maxUsers,
      maxDevices,
      description: cleanStr(data.description, 1500),
      status: data.status === 'inactif' ? 'inactif' : 'actif',
      createdDay: isoDay(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actorUid(member),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `products/${id}`);
  }
  await writeAudit(member, 'création', 'produits', `${identifiant} · ${name}`);
  return id;
}

export async function updateProduct(
  member: MemberRecord,
  id: string,
  patch: Partial<{
    name: string;
    category: string;
    price: unknown;
    licenseType: string;
    duration: string;
    currentVersion: string;
    downloadUrl: string;
    cloudEnabled: boolean;
    workspaceEnabled: boolean;
    collaborationEnabled: boolean;
    maxUsers: unknown;
    maxDevices: unknown;
    description: string;
    status: 'actif' | 'inactif';
  }>
) {
  assertRole(member, 'catalogue', 'w');
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.name !== undefined) payload.name = requireText(patch.name, 'Nom obligatoire.', 160);
  if (patch.category !== undefined) payload.category = cleanStr(patch.category, 80);
  if (patch.price !== undefined) payload.price = round2(parseStrictNumber(patch.price, 'Prix', { min: 0 }));
  if (patch.licenseType !== undefined) payload.licenseType = cleanStr(patch.licenseType, 40);
  if (patch.duration !== undefined) payload.duration = cleanStr(patch.duration, 60);
  if (patch.currentVersion !== undefined) payload.currentVersion = cleanStr(patch.currentVersion, 40);
  if (patch.downloadUrl !== undefined) {
    const u = cleanStr(patch.downloadUrl, 400);
    if (u && !isValidSafeUrl(u)) fail('URL de téléchargement invalide (http/https requis).');
    payload.downloadUrl = u;
  }
  if (patch.description !== undefined) payload.description = cleanStr(patch.description, 1500);
  if (patch.status !== undefined) payload.status = patch.status === 'inactif' ? 'inactif' : 'actif';

  if (
    patch.cloudEnabled !== undefined ||
    patch.workspaceEnabled !== undefined ||
    patch.collaborationEnabled !== undefined ||
    patch.maxUsers !== undefined ||
    patch.maxDevices !== undefined
  ) {
    let curData: Record<string, unknown> = {};
    if (
      patch.cloudEnabled === undefined ||
      patch.workspaceEnabled === undefined ||
      patch.collaborationEnabled === undefined ||
      patch.maxUsers === undefined ||
      patch.maxDevices === undefined
    ) {
      try {
        const snap = await getDoc(doc(db, 'products', id));
        if (snap.exists()) curData = snap.data();
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `products/${id}`);
      }
    }
    const cloudEnabled = patch.cloudEnabled !== undefined ? Boolean(patch.cloudEnabled) : Boolean(curData.cloudEnabled);
    const workspaceEnabled = patch.workspaceEnabled !== undefined ? Boolean(patch.workspaceEnabled) : Boolean(curData.workspaceEnabled);
    const collaborationEnabled = patch.collaborationEnabled !== undefined ? Boolean(patch.collaborationEnabled) : Boolean(curData.collaborationEnabled);
    const maxUsers = Math.round(parseStrictNumber(patch.maxUsers ?? curData.maxUsers ?? 1, 'Utilisateurs max', { min: 1, max: 100 }));
    const maxDevices = Math.round(parseStrictNumber(patch.maxDevices ?? curData.maxDevices ?? 10, 'Plafond d’appareils', { min: 1, max: 10 }));
    const err = validateProductPolicy({ cloudEnabled, workspaceEnabled, collaborationEnabled, maxUsers, maxDevices });
    if (err) fail(err);
    payload.cloudEnabled = cloudEnabled;
    payload.workspaceEnabled = workspaceEnabled;
    payload.collaborationEnabled = collaborationEnabled;
    payload.maxUsers = maxUsers;
    payload.maxDevices = maxDevices;
  }

  try {
    await updateDoc(doc(db, 'products', id), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `products/${id}`);
  }
  await writeAudit(member, 'modification', 'produits', String(patch.name ?? id));
}

// ---------- Devis, Commandes, Factures, Avoirs, Paiements ----------
export async function createQuote(
  member: MemberRecord,
  state: WorkspaceState,
  data: {
    clientId: string;
    validUntil?: string;
    paymentTerms?: string;
    notes?: string;
    depositPct?: unknown;
    globalDiscount?: unknown;
    taxRate?: unknown;
    blueprintId?: string;
    includeBlueprintAnnex?: boolean;
    lines: Array<{ productId?: string | null; designation: string; qty: unknown; price: unknown; discount?: unknown }>;
  }
) {
  assertRole(member, 'ventes', 'w');
  if (!state.clients.some((c) => c.id === data.clientId)) fail('Client introuvable.');
  const calc = computeLines(data.lines, data.globalDiscount, data.taxRate);
  const depositPct = parseOptionalPct(data.depositPct, 'Acompte (%)');
  const number = await nextSequence('DEV');
  const id = sanitizeId(uid());
  const blueprintId = cleanStr(data.blueprintId, 128);
  const includeBlueprintAnnex = Boolean(blueprintId && (data.includeBlueprintAnnex ?? true));
  try {
    await setDoc(doc(db, 'quotes', id), {
      number,
      clientId: data.clientId,
      status: 'brouillon',
      revisions: 0,
      validUntil: cleanStr(data.validUntil, 10),
      paymentTerms: cleanStr(data.paymentTerms, 600),
      notes: cleanStr(data.notes, 1000),
      depositPct,
      ...calc,
      blueprintId,
      includeBlueprintAnnex,
      createdDay: isoDay(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actorUid(member),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `quotes/${id}`);
  }
  await writeAudit(member, 'création', 'devis', number);
  return id;
}

/** FIXED (P1): Draft quotes (including after "Réviser") are now fully editable! */
export async function updateDraftQuote(
  member: MemberRecord,
  state: WorkspaceState,
  quoteId: string,
  data: {
    clientId: string;
    validUntil?: string;
    paymentTerms?: string;
    notes?: string;
    depositPct?: unknown;
    globalDiscount?: unknown;
    taxRate?: unknown;
    blueprintId?: string;
    includeBlueprintAnnex?: boolean;
    lines: Array<{ productId?: string | null; designation: string; qty: unknown; price: unknown; discount?: unknown }>;
  }
) {
  assertRole(member, 'ventes', 'w');
  const existing = state.quotes.find((q) => q.id === quoteId);
  if (!existing) fail('Devis introuvable.');
  if (existing.status !== 'brouillon') fail('Seul un devis en brouillon peut être modifié. Utilisez « Réviser » après refus.');
  if (!state.clients.some((c) => c.id === data.clientId)) fail('Client introuvable.');
  const calc = computeLines(data.lines, data.globalDiscount, data.taxRate);
  const depositPct = parseOptionalPct(data.depositPct, 'Acompte (%)');
  const blueprintId = data.blueprintId !== undefined ? cleanStr(data.blueprintId, 128) : cleanStr(existing.blueprintId, 128);
  const includeBlueprintAnnex =
    blueprintId.length > 0
      ? data.includeBlueprintAnnex !== undefined
        ? Boolean(data.includeBlueprintAnnex)
        : Boolean(existing.includeBlueprintAnnex)
      : false;
  try {
    await updateDoc(doc(db, 'quotes', quoteId), {
      clientId: data.clientId,
      validUntil: cleanStr(data.validUntil, 10),
      paymentTerms: cleanStr(data.paymentTerms, 600),
      notes: cleanStr(data.notes, 1000),
      depositPct,
      ...calc,
      blueprintId,
      includeBlueprintAnnex,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `quotes/${quoteId}`);
  }
  await writeAudit(member, 'modification', 'devis', existing.number);
}

export async function duplicateQuote(member: MemberRecord, state: WorkspaceState, quoteId: string) {
  assertRole(member, 'ventes', 'w');
  const q = state.quotes.find((x) => x.id === quoteId);
  if (!q) fail('Devis introuvable.');
  await createQuote(member, state, {
    clientId: q.clientId,
    validUntil: addDaysIso(isoDay(), state.config.quoteValidityDays || 30),
    paymentTerms: q.paymentTerms,
    notes: q.notes,
    depositPct: q.depositPct,
    globalDiscount: q.globalDiscount,
    taxRate: q.taxRate,
    blueprintId: q.blueprintId,
    includeBlueprintAnnex: q.includeBlueprintAnnex,
    lines: q.lines.map((l) => ({ ...l })),
  });
}

export async function setQuoteStatus(member: MemberRecord, state: WorkspaceState, quoteId: string, status: QuoteStatus) {
  assertRole(member, 'ventes', 'w');
  const q = state.quotes.find((x) => x.id === quoteId);
  if (!q) fail('Devis introuvable.');
  if (!(QUOTE_FLOW[q.status] || []).includes(status)) fail(`Passage de « ${q.status} » à « ${status} » impossible.`);
  const patch: Record<string, unknown> = { status, updatedAt: serverTimestamp() };
  if (q.status === 'refusé' && status === 'brouillon') patch.revisions = (q.revisions || 0) + 1;
  try {
    await updateDoc(doc(db, 'quotes', quoteId), patch);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `quotes/${quoteId}`);
  }
  await writeAudit(member, 'statut', 'devis', `${q.number} → ${status}`);
}

export async function createOrderFromQuote(member: MemberRecord, state: WorkspaceState, quoteId: string) {
  assertRole(member, 'ventes', 'w');
  const q = state.quotes.find((x) => x.id === quoteId);
  if (!q) fail('Devis introuvable.');
  if (q.status !== 'accepté') fail('Seul un devis accepté peut devenir une commande.');
  if (state.orders.some((o) => o.quoteId === q.id)) fail('Ce devis a déjà une commande.');
  const number = await nextSequence('CMD');
  const id = sanitizeId(uid());
  try {
    await setDoc(doc(db, 'orders', id), {
      number,
      quoteId: q.id,
      quoteNumber: q.number,
      clientId: q.clientId,
      status: 'confirmée',
      depositPct: q.depositPct || 0,
      globalDiscount: q.globalDiscount || 0,
      taxRate: q.taxRate || 0,
      taxAmount: q.taxAmount || 0,
      subtotal: q.subtotal,
      discount: q.discount || 0,
      total: q.total,
      lines: q.lines,
      createdDay: isoDay(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actorUid(member),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `orders/${id}`);
  }
  await writeAudit(member, 'création', 'commandes', `${number} depuis ${q.number}`);
}

export async function setOrderStatus(member: MemberRecord, state: WorkspaceState, orderId: string, status: OrderStatus) {
  assertRole(member, 'ventes', 'w');
  const o = state.orders.find((x) => x.id === orderId);
  if (!o) fail('Commande introuvable.');
  if (!(ORDER_FLOW[o.status] || []).includes(status)) fail(`Passage de « ${o.status} » à « ${status} » impossible.`);
  try {
    await updateDoc(doc(db, 'orders', orderId), { status, updatedAt: serverTimestamp() });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `orders/${orderId}`);
  }
  await writeAudit(member, 'statut', 'commandes', `${o.number} → ${status}`);
}

export async function createInvoice(
  member: MemberRecord,
  state: WorkspaceState,
  data: { orderId: string; type: InvoiceType; amount: unknown; dueDate?: string; note?: string }
) {
  assertRole(member, 'ventes', 'w');
  const o = state.orders.find((x) => x.id === data.orderId);
  if (!o) fail('Commande introuvable.');
  const amount = round2(parseStrictNumber(data.amount, 'Montant de la facture', { gtZero: true }));
  const summary = orderSummary(state, o.id);
  if (amount > summary.toInvoice + EPS) fail(`Montant supérieur au reste à facturer (${round2(summary.toInvoice)}).`);
  const number = await nextSequence('FAC');
  const id = sanitizeId(uid());
  try {
    await setDoc(doc(db, 'invoices', id), {
      number,
      orderId: o.id,
      clientId: o.clientId,
      type: data.type,
      amount,
      issuedAt: isoDay(),
      dueDate: cleanStr(data.dueDate, 10),
      status: 'émise',
      note: cleanStr(data.note, 500),
      linesSnapshot: o.lines.slice(0, 50),
      createdAt: serverTimestamp(),
      createdBy: actorUid(member),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `invoices/${id}`);
  }
  await writeAudit(member, 'émission', 'factures', `${number} (${data.type})`);
}

export async function createCredit(
  member: MemberRecord,
  state: WorkspaceState,
  data: { invoiceId: string; amount: unknown; reason: string }
) {
  assertRole(member, 'ventes', 'w');
  const inv = state.invoices.find((x) => x.id === data.invoiceId);
  if (!inv) fail('Facture introuvable.');
  const amount = round2(parseStrictNumber(data.amount, 'Montant de l’avoir', { gtZero: true }));
  const credited = invoiceCredits(state, inv.id);
  if (amount > round2(inv.amount - credited) + EPS) fail('Montant supérieur à ce qui reste avoir sur cette facture.');
  if (invoicePaid(state, inv.id) > round2(inv.amount - credited - amount) + EPS) {
    fail('Cet avoir ferait passer la facture sous le montant déjà encaissé.');
  }
  const reason = requireText(data.reason, 'Motif de l’avoir obligatoire.', 600);
  const number = await nextSequence('AV');
  const id = sanitizeId(uid());
  try {
    await setDoc(doc(db, 'credits', id), {
      number,
      invoiceId: inv.id,
      clientId: inv.clientId,
      amount,
      reason,
      issuedAt: isoDay(),
      createdAt: serverTimestamp(),
      createdBy: actorUid(member),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `credits/${id}`);
  }
  await writeAudit(member, 'avoir', 'avoirs', `${number} sur ${inv.number}`);
}

export async function createPayment(
  member: MemberRecord,
  state: WorkspaceState,
  data: { invoiceId: string; amount: unknown; method: string; reference?: string; proof?: string }
) {
  assertRole(member, 'ventes', 'w');
  const inv = state.invoices.find((x) => x.id === data.invoiceId);
  if (!inv) fail('Facture introuvable.');
  const amount = round2(parseStrictNumber(data.amount, 'Montant du paiement', { gtZero: true }));
  const available = round2(invoiceDue(state, inv) - invoicePending(state, inv.id));
  if (amount > available + EPS) fail(`Montant supérieur au solde disponible (${available}).`);
  const activeModes = state.config.paymentModes.filter((m) => !state.config.disabledPaymentModes.includes(m));
  if (!activeModes.includes(data.method)) fail('Mode de paiement invalide ou désactivé.');
  const reference = cleanStr(data.reference, 120);
  if (data.method === 'MVola' && !reference) fail('Référence MVola obligatoire pour valider ultérieurement la transaction.');
  const number = await nextSequence('PAY');
  const id = sanitizeId(uid());
  try {
    await setDoc(doc(db, 'payments', id), {
      number,
      invoiceId: inv.id,
      clientId: inv.clientId,
      amount,
      method: data.method,
      reference,
      proof: cleanStr(data.proof, 500),
      status: 'en attente',
      createdDay: isoDay(),
      confirmedAt: '',
      confirmedBy: '',
      rejectReason: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actorUid(member),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `payments/${id}`);
  }
  await writeAudit(member, 'paiement déclaré', 'paiements', `${number} · ${amount}`);
}

export async function confirmPayment(member: MemberRecord, state: WorkspaceState, paymentId: string) {
  assertRole(member, 'paiements', 'w');
  const p = state.payments.find((x) => x.id === paymentId);
  if (!p) fail('Paiement introuvable.');
  if (p.status !== 'en attente') fail('Seul un paiement en attente peut être confirmé.');
  try {
    await updateDoc(doc(db, 'payments', paymentId), {
      status: 'confirmé',
      confirmedAt: isoDay(),
      confirmedBy: actorUid(member),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `payments/${paymentId}`);
  }
  await writeAudit(member, 'encaissement confirmé', 'paiements', p.number);
}

export async function rejectPayment(member: MemberRecord, state: WorkspaceState, paymentId: string, reason: string) {
  assertRole(member, 'paiements', 'w');
  const p = state.payments.find((x) => x.id === paymentId);
  if (!p) fail('Paiement introuvable.');
  if (p.status !== 'en attente') fail('Seul un paiement en attente peut être rejeté.');
  const cleanReason = requireText(reason, 'Motif du rejet obligatoire.', 500);
  try {
    await updateDoc(doc(db, 'payments', paymentId), {
      status: 'rejeté',
      rejectReason: cleanReason,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `payments/${paymentId}`);
  }
  await writeAudit(member, 'paiement rejeté', 'paiements', `${p.number} · ${cleanReason}`);
}

// ---------- Projets ----------
export async function createProject(
  member: MemberRecord,
  state: WorkspaceState,
  data: { name: string; personal: boolean; clientId?: string; orderId?: string; deadline?: string; assignee?: string; notes?: string }
) {
  assertRole(member, 'projets', 'w');
  const name = requireText(data.name, 'Nom du projet obligatoire.', 160);
  let clientId = '';
  let orderId = '';
  if (!data.personal) {
    if (!data.clientId || !state.clients.some((c) => c.id === data.clientId)) fail('Client requis pour un projet client.');
    clientId = data.clientId;
    if (data.orderId) {
      const o = state.orders.find((x) => x.id === data.orderId);
      if (!o) fail('Commande introuvable.');
      if (o.clientId !== clientId) fail('La commande ne correspond pas à ce client.');
      orderId = o.id;
    }
  }
  const number = await nextSequence('PRJ');
  const id = sanitizeId(uid());
  try {
    await setDoc(doc(db, 'projects', id), {
      number,
      name,
      personal: Boolean(data.personal),
      clientId,
      orderId,
      stage: PROJECT_STAGES[0],
      deadline: cleanStr(data.deadline, 10),
      assignee: cleanStr(data.assignee, 120),
      notes: cleanStr(data.notes, 2000),
      history: [{ at: isoDay(), stage: PROJECT_STAGES[0], comment: 'Création', by: member.name }],
      createdDay: isoDay(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actorUid(member),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `projects/${id}`);
  }
  await writeAudit(member, 'création', 'projets', name);
  return id;
}

/** FIXED (P1): Projects can now update notes, deadline, assignee, clientId and orderId after creation! */
export async function updateProject(
  member: MemberRecord,
  state: WorkspaceState,
  projectId: string,
  patch: { name?: string; clientId?: string; orderId?: string; deadline?: string; assignee?: string; notes?: string }
) {
  assertRole(member, 'projets', 'w');
  const pr = state.projects.find((p) => p.id === projectId);
  if (!pr) fail('Projet introuvable.');
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.name !== undefined) payload.name = requireText(patch.name, 'Nom obligatoire.', 160);
  if (patch.deadline !== undefined) payload.deadline = cleanStr(patch.deadline, 10);
  if (patch.assignee !== undefined) payload.assignee = cleanStr(patch.assignee, 120);
  if (patch.notes !== undefined) payload.notes = cleanStr(patch.notes, 2000);
  if (!pr.personal && patch.clientId !== undefined) {
    if (patch.clientId && !state.clients.some((c) => c.id === patch.clientId)) fail('Client introuvable.');
    payload.clientId = patch.clientId;
  }
  if (!pr.personal && patch.orderId !== undefined) {
    const effectiveClient = (payload.clientId as string | undefined) ?? pr.clientId;
    if (patch.orderId) {
      const o = state.orders.find((x) => x.id === patch.orderId);
      if (!o) fail('Commande introuvable.');
      if (effectiveClient && o.clientId !== effectiveClient) fail('La commande ne correspond pas au client du projet.');
      payload.orderId = o.id;
      if (!effectiveClient) payload.clientId = o.clientId;
    } else {
      payload.orderId = '';
    }
  }
  try {
    await updateDoc(doc(db, 'projects', projectId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `projects/${projectId}`);
  }
  await writeAudit(member, 'modification', 'projets', pr.name);
}

export async function advanceProject(member: MemberRecord, state: WorkspaceState, projectId: string, comment = '') {
  assertRole(member, 'projets', 'w');
  const pr = state.projects.find((p) => p.id === projectId);
  if (!pr) fail('Projet introuvable.');
  const idx = PROJECT_STAGES.indexOf(pr.stage);
  if (idx < 0 || idx >= PROJECT_STAGES.length - 1) fail('Ce projet est déjà à la dernière étape.');
  const next = PROJECT_STAGES[idx + 1] as ProjectStage;
  const guardErr = checkProjectStageGuard(state, pr, next);
  if (guardErr) fail(guardErr);
  const history = [...(pr.history || []), { at: isoDay(), stage: next, comment: cleanStr(comment, 200), by: member.name }].slice(-80);
  try {
    await updateDoc(doc(db, 'projects', projectId), { stage: next, history, updatedAt: serverTimestamp() });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `projects/${projectId}`);
  }
  await writeAudit(member, 'étape', 'projets', `${pr.name} → ${next}`);
}

// ---------- Licences (suivi commercial Firebase synchronisable avec Cloudflare V3) ----------
export async function createLicenseRecord(
  member: MemberRecord,
  state: WorkspaceState,
  data: {
    productId: string;
    clientId: string;
    orderId?: string;
    invoiceId?: string;
    paymentReference?: string;
    cfLicenseId?: string;
    type: LicensePlan;
    licenseMode: LicenseMode;
    maxDevices: unknown;
    cloudEnabled: boolean;
    cloudQuotaBytes?: unknown;
    cloudRequestsDay?: unknown;
    features?: string[];
    expiresAt?: string;
    workerSynced?: boolean;
    notes?: string;
    maskedKey?: string;
  }
) {
  assertRole(member, 'licences', 'w');
  const product = state.products.find((p) => p.id === data.productId);
  if (!product) fail('Application / produit introuvable.');
  if (!state.clients.some((c) => c.id === data.clientId)) fail('Client introuvable.');
  const maxDevices = Math.round(parseStrictNumber(data.maxDevices, 'Appareils max', { min: 1, max: 10 }));
  const err = validateLicenseEmission({
    product,
    plan: data.type,
    licenseMode: data.licenseMode,
    maxDevices,
    paymentReference: data.paymentReference,
  });
  if (err) fail(err);

  const isCommercial = !['owner', 'test_day', 'essai 7 jours'].includes(data.type);
  if (isCommercial) {
    const refClean = cleanStr(data.paymentReference, 100).toLowerCase();
    const matchingPays = state.payments.filter(
      (p) => p.reference.trim().toLowerCase() === refClean || p.number.trim().toLowerCase() === refClean
    );
    if (matchingPays.length > 0 && !matchingPays.some((p) => p.status === 'confirmé')) {
      fail('Règle V3 : ce paiement est encore en attente ou rejeté. La Direction doit le confirmer avant d’émettre la licence.');
    }
    if (data.invoiceId) {
      const invConfirmed = state.payments.some((p) => p.invoiceId === data.invoiceId && p.status === 'confirmé');
      if (!invConfirmed) {
        fail('Règle V3 : la facture liée ne comporte aucun paiement confirmé.');
      }
    }
  }

  const isTrial = data.type === 'essai 7 jours' || data.type === 'test_day';
  const cloudQuotaBytes = Math.round(
    parseStrictNumber(data.cloudQuotaBytes ?? (isTrial ? DEFAULT_TRIAL_CLOUD_BYTES : DEFAULT_LICENSE_CLOUD_BYTES), 'Quota Cloud (octets)', {
      min: 1024,
      max: 1073741824,
    })
  );
  const cloudRequestsDay = Math.round(
    parseStrictNumber(data.cloudRequestsDay ?? (isTrial ? DEFAULT_TRIAL_REQUESTS_DAY : DEFAULT_LICENSE_REQUESTS_DAY), 'Requêtes Cloud / jour', {
      min: 1,
      max: 100000,
    })
  );

  const issuedAt = isoDay();
  const expiresAt = data.expiresAt !== undefined && data.expiresAt !== '' ? data.expiresAt : computeLicenseExpiry(data.type, issuedAt);
  const number = await nextSequence('LIC');
  const id = sanitizeId(uid());
  // For Cloudflare-issued licenses we NEVER store the raw secret code in Firestore — only a masked tracking label!
  const licenseKey = data.maskedKey || (data.workerSynced ? `CF-SYNC-${number}` : generateLicenseKey(state.config.licensePrefix));
  try {
    await setDoc(doc(db, 'licenses', id), {
      number,
      licenseKey,
      cfLicenseId: cleanStr(data.cfLicenseId, 128),
      productId: product.id,
      productCode: product.identifiant,
      productName: product.name,
      clientId: data.clientId,
      orderId: cleanStr(data.orderId, 128),
      invoiceId: cleanStr(data.invoiceId, 128),
      paymentReference: cleanStr(data.paymentReference, 100),
      type: data.type,
      licenseMode: data.licenseMode,
      status: 'active',
      maxDevices,
      devices: [],
      cloudEnabled: Boolean(data.cloudEnabled),
      cloudQuotaBytes,
      cloudRequestsDay,
      features: (data.features || []).slice(0, 20),
      issuedAt,
      expiresAt,
      revokeReason: '',
      workerSynced: Boolean(data.workerSynced),
      notes: cleanStr(data.notes, 1000),
      history: [{ at: issuedAt, stage: 'Créée', comment: data.workerSynced ? 'Émise via Worker Cloudflare V3' : 'Dossier commercial local (non activé Cloudflare)', by: member.name }],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actorUid(member),
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, `licenses/${id}`);
  }
  await writeAudit(member, 'création licence', 'licences', `${number} · ${product.identifiant} (${data.licenseMode})`);
  return { id, number };
}

export async function updateLicenseRecord(
  member: MemberRecord,
  state: WorkspaceState,
  licenseId: string,
  patch: Partial<{
    status: LicenseStatus;
    expiresAt: string;
    maxDevices: number;
    cloudEnabled: boolean;
    cloudQuotaBytes: number;
    cloudRequestsDay: number;
    revokeReason: string;
    notes: string;
    cfLicenseId: string;
    workerSynced: boolean;
    devices: Array<{ id: string; label: string; activatedAt: string }>;
  }>,
  historyComment = ''
) {
  assertRole(member, 'licences', 'w');
  const lic = state.licenses.find((l) => l.id === licenseId);
  if (!lic) fail('Licence introuvable.');
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.status !== undefined) payload.status = patch.status;
  if (patch.expiresAt !== undefined) payload.expiresAt = cleanStr(patch.expiresAt, 10);
  if (patch.maxDevices !== undefined) {
    payload.maxDevices = Math.round(parseStrictNumber(patch.maxDevices, 'Appareils max', { min: 1, max: 10 }));
  }
  if (patch.cloudEnabled !== undefined) payload.cloudEnabled = Boolean(patch.cloudEnabled);
  if (patch.cloudQuotaBytes !== undefined) {
    payload.cloudQuotaBytes = Math.round(parseStrictNumber(patch.cloudQuotaBytes, 'Quota Cloud (octets)', { min: 1024, max: 1073741824 }));
  }
  if (patch.cloudRequestsDay !== undefined) {
    payload.cloudRequestsDay = Math.round(parseStrictNumber(patch.cloudRequestsDay, 'Requêtes/jour', { min: 1, max: 100000 }));
  }
  if (patch.revokeReason !== undefined) payload.revokeReason = cleanStr(patch.revokeReason, 500);
  if (patch.notes !== undefined) payload.notes = cleanStr(patch.notes, 1000);
  if (patch.cfLicenseId !== undefined) payload.cfLicenseId = cleanStr(patch.cfLicenseId, 128);
  if (patch.workerSynced !== undefined) payload.workerSynced = Boolean(patch.workerSynced);
  if (patch.devices !== undefined) payload.devices = patch.devices.slice(0, 10);
  if (historyComment) {
    payload.history = [...(lic.history || []), { at: isoDay(), stage: patch.status || lic.status, comment: cleanStr(historyComment, 200), by: member.name }].slice(-50);
  }
  try {
    await updateDoc(doc(db, 'licenses', licenseId), payload);
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `licenses/${licenseId}`);
  }
  await writeAudit(member, 'mise à jour licence', 'licences', `${lic.number} · ${historyComment || patch.status || ''}`);
}

// ---------- Opérations (Phase 2 : Production, Livraisons, Support) ----------
export async function createOperation(
  member: MemberRecord,
  data: {
    kind: OperationKind;
    title: string;
    description?: string;
    priority: OperationPriority;
    clientId?: string;
    productId?: string;
    licenseId?: string;
    orderId?: string;
    projectId?: string;
    version?: string;
    downloadUrl?: string;
    assignee?: string;
    dueDate?: string;
  }
) {
  assertRole(member, 'operations', 'w');
  const title = requireText(data.title, 'Titre obligatoire.', 180);
  const downloadUrl = cleanStr(data.downloadUrl, 400);
  if (downloadUrl && !isValidSafeUrl(downloadUrl)) fail('URL invalide (http/https requis).');
  const number = await nextSequence(data.kind === 'production' ? 'REL' : data.kind === 'livraison' ? 'LIV' : 'TKT');
  const id = sanitizeId(uid());
  try {
    await setDoc(doc(db, 'operations', id), {
      number,
      kind: data.kind,
      title,
      description: cleanStr(data.description, 2000),
      priority: data.priority,
      status: 'ouvert',
      clientId: cleanStr(data.clientId, 128),
      productId: cleanStr(data.productId, 128),
      licenseId: cleanStr(data.licenseId, 128),
      orderId: cleanStr(data.orderId, 128),
      projectId: cleanStr(data.projectId, 128),
      version: cleanStr(data.version, 40),
      downloadUrl,
      assignee: cleanStr(data.assignee, 120),
      dueDate: cleanStr(data.dueDate, 10),
      resolution: '',
      createdDay: isoDay(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actorUid(member),
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, `operations/${id}`);
  }
  await writeAudit(member, 'création', data.kind, `${number} · ${title}`);
}

export async function updateOperation(
  member: MemberRecord,
  id: string,
  patch: Partial<{
    status: OperationStatus;
    priority: OperationPriority;
    assignee: string;
    resolution: string;
    version: string;
    downloadUrl: string;
    dueDate: string;
  }>
) {
  assertRole(member, 'operations', 'w');
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.status !== undefined) payload.status = patch.status;
  if (patch.priority !== undefined) payload.priority = patch.priority;
  if (patch.assignee !== undefined) payload.assignee = cleanStr(patch.assignee, 120);
  if (patch.resolution !== undefined) payload.resolution = cleanStr(patch.resolution, 1000);
  if (patch.version !== undefined) payload.version = cleanStr(patch.version, 40);
  if (patch.downloadUrl !== undefined) {
    const u = cleanStr(patch.downloadUrl, 400);
    if (u && !isValidSafeUrl(u)) fail('URL invalide (http/https requis).');
    payload.downloadUrl = u;
  }
  if (patch.dueDate !== undefined) payload.dueDate = cleanStr(patch.dueDate, 10);
  try {
    await updateDoc(doc(db, 'operations', id), payload);
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `operations/${id}`);
  }
  await writeAudit(member, 'mise à jour', 'opérations', `${id} → ${patch.status || 'modifié'}`);
}

// ---------- Conception guidée (blueprints & prompts IA reliés au parcours métier) ----------
export async function createBlueprint(
  member: MemberRecord,
  data: {
    appName: string;
    productCode?: string;
    status?: BlueprintStatus;
    leadId?: string;
    clientId?: string;
    productId?: string;
    projectId?: string;
    quoteId?: string;
    estimatedPrice?: number;
    specJson: string;
  }
): Promise<{ id: string; number: string }> {
  assertRole(member, 'conception', 'w');
  const appName = requireText(data.appName, 'Nom de l’application obligatoire.', 160);
  if (data.specJson.length > 24000) fail('La fiche de conception dépasse la taille maximale (24 Ko).');
  const number = await nextSequence('CDC');
  const id = sanitizeId(uid());
  try {
    await setDoc(doc(db, 'blueprints', id), {
      number,
      appName,
      productCode: cleanStr(data.productCode, 60),
      status: data.status || 'brouillon',
      leadId: cleanStr(data.leadId, 128),
      clientId: cleanStr(data.clientId, 128),
      productId: cleanStr(data.productId, 128),
      projectId: cleanStr(data.projectId, 128),
      quoteId: cleanStr(data.quoteId, 128),
      estimatedPrice: Math.max(0, round2(Number(data.estimatedPrice) || 0)),
      specJson: data.specJson,
      createdDay: isoDay(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actorUid(member),
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, `blueprints/${id}`);
  }
  await writeAudit(member, 'création', 'conception', `${number} · ${appName}`);
  return { id, number };
}

export async function updateBlueprint(
  member: MemberRecord,
  id: string,
  patch: Partial<{
    appName: string;
    productCode: string;
    status: BlueprintStatus;
    leadId: string;
    clientId: string;
    productId: string;
    projectId: string;
    quoteId: string;
    estimatedPrice: number;
    specJson: string;
  }>
) {
  assertRole(member, 'conception', 'w');
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.appName !== undefined) payload.appName = requireText(patch.appName, 'Nom obligatoire.', 160);
  if (patch.productCode !== undefined) payload.productCode = cleanStr(patch.productCode, 60);
  if (patch.status !== undefined) payload.status = patch.status;
  if (patch.leadId !== undefined) payload.leadId = cleanStr(patch.leadId, 128);
  if (patch.clientId !== undefined) payload.clientId = cleanStr(patch.clientId, 128);
  if (patch.productId !== undefined) payload.productId = cleanStr(patch.productId, 128);
  if (patch.projectId !== undefined) payload.projectId = cleanStr(patch.projectId, 128);
  if (patch.quoteId !== undefined) payload.quoteId = cleanStr(patch.quoteId, 128);
  if (patch.estimatedPrice !== undefined) payload.estimatedPrice = Math.max(0, round2(Number(patch.estimatedPrice) || 0));
  if (patch.specJson !== undefined) {
    if (patch.specJson.length > 24000) fail('La fiche de conception dépasse 24 Ko.');
    payload.specJson = patch.specJson;
  }
  try {
    await updateDoc(doc(db, 'blueprints', id), payload);
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `blueprints/${id}`);
  }
  await writeAudit(member, 'mise à jour', 'conception', `${patch.appName || id}`);
}

export async function deleteBlueprint(member: MemberRecord, id: string, label: string) {
  assertRole(member, 'admin', 'w');
  try {
    await deleteDoc(doc(db, 'blueprints', id));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `blueprints/${id}`);
  }
  await writeAudit(member, 'suppression', 'conception', label);
}

// ---------- Idempotent Demo Seed (ONLY on explicit user click) ----------
export async function seedDemoWorkspace(member: MemberRecord, state: WorkspaceState) {
  assertRole(member, 'admin', 'w');
  const alreadySeeded = state.products.some((p) => p.identifiant === 'APP-STOCK');
  if (alreadySeeded) {
    fail('Les données de démonstration (« [Démo] ») sont déjà présentes.');
  }
  const now = new Date();
  const ago = (n: number) => isoDay(new Date(now.getTime() - n * 86400000));
  const ahead = (n: number) => isoDay(new Date(now.getTime() + n * 86400000));
  const author = actorUid(member);

  const c1Id = sanitizeId('demo-cli-ravo');
  const c2Id = sanitizeId('demo-cli-part');
  const p1Id = sanitizeId('demo-prod-stock');
  const p2Id = sanitizeId('demo-prod-custom');
  const q1Id = sanitizeId('demo-quote-1');
  const o1Id = sanitizeId('demo-order-1');
  const i1Id = sanitizeId('demo-inv-1');
  const i2Id = sanitizeId('demo-inv-2');
  const pay1Id = sanitizeId('demo-pay-1');
  const pay2Id = sanitizeId('demo-pay-2');
  const pr1Id = sanitizeId('demo-prj-1');
  const lead1Id = sanitizeId('demo-lead-1');

  const lines1: DocumentLine[] = [
    { productId: p1Id, designation: '[Démo] Gestion de stock', qty: 1, price: 350000, discount: 0, total: 350000 },
    { productId: null, designation: 'Formation (démo)', qty: 1, price: 150000, discount: 0, total: 150000 },
  ];

  const batch = writeBatch(db);
  if (!state.config.name) {
    batch.set(doc(db, 'config', 'company'), {
      ...defaultCompanyConfig(),
      name: 'AppForge Studio Business Ultimate (démo)',
      address: 'Antananarivo, Madagascar',
      updatedAt: serverTimestamp(),
      updatedBy: author,
    });
  }
  batch.set(doc(db, 'clients', c1Id), {
    number: 'CLI-DEMO-01', type: 'entreprise', name: '[Démo] Société Ravo', contact: 'Contact démo',
    email: 'contact@example.com', phone: '034 00 000 01', nif: '', stat: '', address: 'Antananarivo',
    fromLeadId: '', archived: false, createdDay: ago(45), createdAt: serverTimestamp(), updatedAt: serverTimestamp(), createdBy: author,
  });
  batch.set(doc(db, 'clients', c2Id), {
    number: 'CLI-DEMO-02', type: 'particulier', name: '[Démo] Client particulier', contact: 'Contact démo',
    email: '', phone: '', nif: '', stat: '', address: '', fromLeadId: '', archived: false,
    createdDay: ago(40), createdAt: serverTimestamp(), updatedAt: serverTimestamp(), createdBy: author,
  });
  batch.set(doc(db, 'products', p1Id), {
    identifiant: 'APP-STOCK', name: '[Démo] Gestion de stock', type: 'standard', category: 'Gestion',
    price: 350000, licenseType: 'annual', duration: '12 mois', currentVersion: '1.2.0', downloadUrl: '',
    cloudEnabled: true, workspaceEnabled: false, collaborationEnabled: false, maxUsers: 1, maxDevices: 3,
    description: 'Application standard de démonstration (règles V3 individuelles).',
    status: 'actif', createdDay: ago(60), createdAt: serverTimestamp(), updatedAt: serverTimestamp(), createdBy: author,
  });
  batch.set(doc(db, 'products', p2Id), {
    identifiant: 'SUR-MESURE', name: '[Démo] Application sur mesure', type: 'sur mesure', category: 'Développement',
    price: 0, licenseType: '', duration: '', currentVersion: '', downloadUrl: '',
    cloudEnabled: false, workspaceEnabled: false, collaborationEnabled: false, maxUsers: 1, maxDevices: 3,
    description: 'Prestation sur mesure.', status: 'actif', createdDay: ago(60), createdAt: serverTimestamp(), updatedAt: serverTimestamp(), createdBy: author,
  });
  batch.set(doc(db, 'leads', lead1Id), {
    name: 'Contact démo', company: '[Démo] Boutique', email: '', phone: '', need: 'Gestion des ventes',
    source: 'Facebook', estimatedValue: 350000, stage: 'Besoin identifié', clientId: '',
    history: [{ at: ago(10), stage: 'Nouveau', comment: 'Démo' }, { at: ago(8), stage: 'Besoin identifié', comment: 'Démo' }],
    createdDay: ago(10), createdAt: serverTimestamp(), updatedAt: serverTimestamp(), createdBy: author,
  });
  batch.set(doc(db, 'quotes', q1Id), {
    number: 'DEV-DEMO-01', clientId: c1Id, status: 'accepté', revisions: 0, validUntil: ahead(15),
    paymentTerms: 'Acompte 30 % à la commande, solde à la livraison.', notes: 'Démo',
    depositPct: 30, globalDiscount: 0, taxRate: 0, taxAmount: 0, subtotal: 500000, discount: 0, total: 500000,
    lines: lines1, createdDay: ago(44), createdAt: serverTimestamp(), updatedAt: serverTimestamp(), createdBy: author,
  });
  batch.set(doc(db, 'orders', o1Id), {
    number: 'CMD-DEMO-01', quoteId: q1Id, quoteNumber: 'DEV-DEMO-01', clientId: c1Id, status: 'en production',
    depositPct: 30, globalDiscount: 0, taxRate: 0, taxAmount: 0, subtotal: 500000, discount: 0, total: 500000,
    lines: lines1, createdDay: ago(43), createdAt: serverTimestamp(), updatedAt: serverTimestamp(), createdBy: author,
  });
  batch.set(doc(db, 'invoices', i1Id), {
    number: 'FAC-DEMO-01', orderId: o1Id, clientId: c1Id, type: 'acompte', amount: 150000,
    issuedAt: ago(43), dueDate: ago(30), status: 'émise', note: 'Acompte 30 %', linesSnapshot: lines1,
    createdAt: serverTimestamp(), createdBy: author,
  });
  batch.set(doc(db, 'invoices', i2Id), {
    number: 'FAC-DEMO-02', orderId: o1Id, clientId: c1Id, type: 'solde', amount: 350000,
    issuedAt: ago(5), dueDate: ago(1), status: 'émise', note: 'Solde (échu pour démo alerte)', linesSnapshot: lines1,
    createdAt: serverTimestamp(), createdBy: author,
  });
  batch.set(doc(db, 'payments', pay1Id), {
    number: 'PAY-DEMO-01', invoiceId: i1Id, clientId: c1Id, amount: 150000, method: 'MVola',
    reference: 'DEMO-MVOLA-001', proof: 'Capture démo', status: 'confirmé', createdDay: ago(42),
    confirmedAt: ago(42), confirmedBy: author, rejectReason: '', createdAt: serverTimestamp(), updatedAt: serverTimestamp(), createdBy: author,
  });
  batch.set(doc(db, 'payments', pay2Id), {
    number: 'PAY-DEMO-02', invoiceId: i2Id, clientId: c1Id, amount: 175000, method: 'MVola',
    reference: 'DEMO-MVOLA-002', proof: 'En attente de vérification', status: 'en attente', createdDay: isoDay(),
    confirmedAt: '', confirmedBy: '', rejectReason: '', createdAt: serverTimestamp(), updatedAt: serverTimestamp(), createdBy: author,
  });
  batch.set(doc(db, 'projects', pr1Id), {
    number: 'PRJ-DEMO-01', name: '[Démo] Gestion de stock — Ravo', personal: false, clientId: c1Id, orderId: o1Id,
    stage: 'Conception', deadline: ahead(45), assignee: member.name, notes: 'Démo Circuit B avec acompte confirmé.',
    history: [{ at: ago(38), stage: 'Analyse', comment: 'Démo' }, { at: ago(3), stage: 'Conception', comment: 'Acompte confirmé' }],
    createdDay: ago(38), createdAt: serverTimestamp(), updatedAt: serverTimestamp(), createdBy: author,
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'demo-seed');
  }
  await writeAudit(member, 'démonstration', 'système', 'Données [Démo] chargées');
}

// ---------- Migration / JSON Backup Import (Phase 1 asu_v1 & Phase 2/3) ----------
export async function importBackupToFirestore(member: MemberRecord, backup: ValidatedBackup): Promise<number> {
  assertRole(member, 'admin', 'w');
  const author = actorUid(member);
  const ops: Array<{ col: string; id: string; data: Record<string, unknown> }> = [];

  const mapPlan = (t: unknown): LicensePlan => {
    const s = String(t || '').toLowerCase();
    if (s.includes('owner')) return 'owner';
    if (s.includes('vie') || s === 'lifetime') return 'lifetime';
    if (s.includes('annu') || s === 'annual') return 'annual';
    if (s.includes('mensu') || s === 'monthly') return 'monthly';
    if (s === 'test_day') return 'test_day';
    return 'essai 7 jours';
  };
  const mapMode = (m: unknown, plan: LicensePlan): LicenseMode => {
    if (plan === 'owner') return 'owner_master';
    if (m === 'collaborative') return 'collaborative';
    return 'individual';
  };

  for (const c of backup.clients) {
    const id = sanitizeId(String(c.id || uid()));
    ops.push({
      col: 'clients',
      id,
      data: {
        number: cleanStr(c.number || 'CLI-IMP', 40),
        type: c.type === 'particulier' ? 'particulier' : 'entreprise',
        name: cleanStr(c.name || 'Client importé', 160),
        contact: cleanStr(c.contact, 120),
        email: cleanStr(c.email, 160),
        phone: cleanStr(c.phone, 60),
        nif: cleanStr(c.nif, 60),
        stat: cleanStr(c.stat, 60),
        address: cleanStr(c.address, 400),
        fromLeadId: cleanStr(c.fromLeadId, 128),
        archived: Boolean(c.archived),
        createdDay: /^\d{4}-\d{2}-\d{2}$/.test(String(c.createdDay || c.createdAt || '')) ? String(c.createdDay || c.createdAt).slice(0, 10) : isoDay(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: author,
      },
    });
  }
  for (const l of backup.leads) {
    const id = sanitizeId(String(l.id || uid()));
    ops.push({
      col: 'leads',
      id,
      data: {
        name: cleanStr(l.name || 'Prospect', 120),
        company: cleanStr(l.company, 160),
        email: cleanStr(l.email, 160),
        phone: cleanStr(l.phone, 60),
        need: cleanStr(l.need, 1000),
        source: cleanStr(l.source, 80),
        estimatedValue: round2(Number(l.estimatedValue) || 0),
        stage: LEAD_STAGES.includes(l.stage as LeadStage) ? l.stage : 'Nouveau',
        clientId: cleanStr(l.clientId, 128),
        history: Array.isArray(l.history) ? l.history.slice(-50) : [],
        createdDay: /^\d{4}-\d{2}-\d{2}$/.test(String(l.createdDay || l.createdAt || '')) ? String(l.createdDay || l.createdAt).slice(0, 10) : isoDay(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: author,
      },
    });
  }
  for (const p of backup.products) {
    const id = sanitizeId(String(p.id || uid()));
    ops.push({
      col: 'products',
      id,
      data: {
        identifiant: normalizeProductCode(String(p.identifiant || id)) || 'APP-IMP',
        name: cleanStr(p.name || 'Produit', 160),
        type: PRODUCT_TYPES.includes(p.type as ProductType) ? p.type : 'standard',
        category: cleanStr(p.category, 80),
        price: Math.max(0, round2(Number(p.price) || 0)),
        licenseType: cleanStr(p.licenseType, 40),
        duration: cleanStr(p.duration, 60),
        currentVersion: cleanStr(p.currentVersion, 40),
        downloadUrl: isValidSafeUrl(String(p.downloadUrl || '')) ? cleanStr(p.downloadUrl, 400) : '',
        cloudEnabled: Boolean(p.cloudEnabled),
        workspaceEnabled: Boolean(p.workspaceEnabled),
        collaborationEnabled: Boolean(p.collaborationEnabled),
        maxUsers: Math.min(100, Math.max(1, Number(p.maxUsers) || 1)),
        maxDevices: Math.min(10, Math.max(1, Number(p.maxDevices) || 10)),
        description: cleanStr(p.description, 1500),
        status: p.status === 'inactif' ? 'inactif' : 'actif',
        createdDay: /^\d{4}-\d{2}-\d{2}$/.test(String(p.createdDay || p.createdAt || '')) ? String(p.createdDay || p.createdAt).slice(0, 10) : isoDay(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: author,
      },
    });
  }
  for (const q of backup.quotes) {
    const id = sanitizeId(String(q.id || uid()));
    const lines = Array.isArray(q.lines) && q.lines.length ? q.lines.slice(0, 50) : [{ designation: 'Ligne importée', qty: 1, price: Number(q.total) || 0, discount: 0, total: Number(q.total) || 0 }];
    ops.push({
      col: 'quotes',
      id,
      data: {
        number: cleanStr(q.number || 'DEV-IMP', 40),
        clientId: sanitizeId(String(q.clientId || 'unknown')),
        status: ['brouillon', 'envoyé', 'accepté', 'refusé'].includes(String(q.status)) ? String(q.status) : 'brouillon',
        revisions: Math.max(0, Number(q.revisions) || 0),
        validUntil: cleanStr(q.validUntil, 10),
        paymentTerms: cleanStr(q.paymentTerms, 600),
        notes: cleanStr(q.notes, 1000),
        depositPct: Math.min(100, Math.max(0, Number(q.depositPct) || 0)),
        globalDiscount: Math.min(100, Math.max(0, Number(q.globalDiscount) || 0)),
        taxRate: Math.min(100, Math.max(0, Number(q.taxRate) || 0)),
        taxAmount: Math.max(0, round2(Number(q.taxAmount) || 0)),
        subtotal: Math.max(0, round2(Number(q.subtotal) || Number(q.total) || 0)),
        discount: Math.max(0, round2(Number(q.discount) || 0)),
        total: Math.max(0, round2(Number(q.total) || 0)),
        lines,
        blueprintId: cleanStr((q as { blueprintId?: string }).blueprintId, 128),
        includeBlueprintAnnex: Boolean((q as { includeBlueprintAnnex?: boolean }).includeBlueprintAnnex),
        createdDay: /^\d{4}-\d{2}-\d{2}$/.test(String(q.createdDay || q.createdAt || '')) ? String(q.createdDay || q.createdAt).slice(0, 10) : isoDay(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: author,
      },
    });
  }
  for (const o of backup.orders) {
    const id = sanitizeId(String(o.id || uid()));
    const lines = Array.isArray(o.lines) && o.lines.length ? o.lines.slice(0, 50) : [{ designation: 'Ligne importée', qty: 1, price: Number(o.total) || 0, discount: 0, total: Number(o.total) || 0 }];
    ops.push({
      col: 'orders',
      id,
      data: {
        number: cleanStr(o.number || 'CMD-IMP', 40),
        quoteId: sanitizeId(String(o.quoteId || 'unknown')),
        quoteNumber: cleanStr(o.quoteNumber || 'DEV-IMP', 40),
        clientId: sanitizeId(String(o.clientId || 'unknown')),
        status: ['confirmée', 'en production', 'livrée'].includes(String(o.status)) ? String(o.status) : 'confirmée',
        depositPct: Math.min(100, Math.max(0, Number(o.depositPct) || 0)),
        globalDiscount: Math.min(100, Math.max(0, Number(o.globalDiscount) || 0)),
        taxRate: Math.min(100, Math.max(0, Number(o.taxRate) || 0)),
        taxAmount: Math.max(0, round2(Number(o.taxAmount) || 0)),
        subtotal: Math.max(0, round2(Number(o.subtotal) || Number(o.total) || 0)),
        discount: Math.max(0, round2(Number(o.discount) || 0)),
        total: Math.max(0, round2(Number(o.total) || 0)),
        lines,
        createdDay: /^\d{4}-\d{2}-\d{2}$/.test(String(o.createdDay || o.createdAt || '')) ? String(o.createdDay || o.createdAt).slice(0, 10) : isoDay(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: author,
      },
    });
  }
  for (const inv of backup.invoices) {
    const id = sanitizeId(String(inv.id || uid()));
    ops.push({
      col: 'invoices',
      id,
      data: {
        number: cleanStr(inv.number || 'FAC-IMP', 40),
        orderId: sanitizeId(String(inv.orderId || 'unknown')),
        clientId: sanitizeId(String(inv.clientId || 'unknown')),
        type: ['acompte', 'intermédiaire', 'solde', 'standard'].includes(String(inv.type)) ? String(inv.type) : 'standard',
        amount: round2(Number(inv.amount)),
        issuedAt: /^\d{4}-\d{2}-\d{2}$/.test(String(inv.issuedAt || '')) ? String(inv.issuedAt).slice(0, 10) : isoDay(),
        dueDate: cleanStr(inv.dueDate, 10),
        status: 'émise',
        note: cleanStr(inv.note, 500),
        linesSnapshot: Array.isArray(inv.linesSnapshot) ? inv.linesSnapshot.slice(0, 50) : [],
        createdAt: serverTimestamp(),
        createdBy: author,
      },
    });
  }
  for (const cr of backup.credits) {
    const id = sanitizeId(String(cr.id || uid()));
    ops.push({
      col: 'credits',
      id,
      data: {
        number: cleanStr(cr.number || 'AV-IMP', 40),
        invoiceId: sanitizeId(String(cr.invoiceId || 'unknown')),
        clientId: cleanStr(cr.clientId, 128),
        amount: Math.max(0.01, round2(Number(cr.amount) || 0.01)),
        reason: cleanStr(cr.reason || 'Importé', 600),
        issuedAt: /^\d{4}-\d{2}-\d{2}$/.test(String(cr.issuedAt || '')) ? String(cr.issuedAt).slice(0, 10) : isoDay(),
        createdAt: serverTimestamp(),
        createdBy: author,
      },
    });
  }
  for (const p of backup.payments) {
    const id = sanitizeId(String(p.id || uid()));
    ops.push({
      col: 'payments',
      id,
      data: {
        number: cleanStr(p.number || 'PAY-IMP', 40),
        invoiceId: sanitizeId(String(p.invoiceId || 'unknown')),
        clientId: cleanStr(p.clientId, 128),
        amount: round2(Number(p.amount)),
        method: cleanStr(p.method || 'Espèces', 60),
        reference: cleanStr(p.reference, 120),
        proof: cleanStr(p.proof, 500),
        // Security rule requires create with status 'en attente'; admin confirms manually after import audit
        status: 'en attente',
        createdDay: /^\d{4}-\d{2}-\d{2}$/.test(String(p.createdDay || p.createdAt || '')) ? String(p.createdDay || p.createdAt).slice(0, 10) : isoDay(),
        confirmedAt: '',
        confirmedBy: '',
        rejectReason: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: author,
      },
    });
  }
  for (const pr of backup.projects) {
    const id = sanitizeId(String(pr.id || uid()));
    ops.push({
      col: 'projects',
      id,
      data: {
        number: cleanStr(pr.number || 'PRJ-IMP', 40),
        name: cleanStr(pr.name || 'Projet', 160),
        personal: Boolean(pr.personal),
        clientId: cleanStr(pr.clientId, 128),
        orderId: cleanStr(pr.orderId, 128),
        stage: PROJECT_STAGES.includes(pr.stage as ProjectStage) ? pr.stage : 'Analyse',
        deadline: cleanStr(pr.deadline, 10),
        assignee: cleanStr(pr.assignee, 120),
        notes: cleanStr(pr.notes, 2000),
        history: Array.isArray(pr.history) ? pr.history.slice(-80) : [],
        createdDay: /^\d{4}-\d{2}-\d{2}$/.test(String(pr.createdDay || pr.createdAt || '')) ? String(pr.createdDay || pr.createdAt).slice(0, 10) : isoDay(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: author,
      },
    });
  }
  for (const l of backup.licenses) {
    const id = sanitizeId(String(l.id || uid()));
    const plan = mapPlan(l.type);
    const mode = mapMode(l.licenseMode, plan);
    ops.push({
      col: 'licenses',
      id,
      data: {
        number: cleanStr(l.number || 'LIC-IMP', 40),
        licenseKey: cleanStr(l.licenseKey || `IMP-${id.slice(0, 12)}`, 80),
        cfLicenseId: cleanStr(l.cfLicenseId, 128),
        productId: sanitizeId(String(l.productId || 'unknown')),
        productCode: cleanStr(l.productCode, 60),
        productName: cleanStr(l.productName || l.product || 'Application', 160),
        clientId: sanitizeId(String(l.clientId || 'unknown')),
        orderId: cleanStr(l.orderId, 128),
        invoiceId: cleanStr(l.invoiceId, 128),
        paymentReference: cleanStr(l.paymentReference, 100),
        type: plan,
        licenseMode: mode,
        status: ['active', 'suspendue', 'révoquée', 'expirée'].includes(String(l.status)) ? String(l.status) : 'active',
        maxDevices: Math.min(10, Math.max(1, Number(l.maxDevices) || 1)),
        devices: Array.isArray(l.devices) ? l.devices.slice(0, 10) : [],
        cloudEnabled: Boolean(l.cloudEnabled),
        cloudQuotaBytes: Math.min(1073741824, Math.max(1024, Number(l.cloudQuotaBytes) || DEFAULT_LICENSE_CLOUD_BYTES)),
        cloudRequestsDay: Math.min(100000, Math.max(1, Number(l.cloudRequestsDay) || DEFAULT_LICENSE_REQUESTS_DAY)),
        features: Array.isArray(l.features) ? l.features.slice(0, 20) : [],
        issuedAt: /^\d{4}-\d{2}-\d{2}$/.test(String(l.issuedAt || '')) ? String(l.issuedAt).slice(0, 10) : isoDay(),
        expiresAt: cleanStr(l.expiresAt, 10),
        revokeReason: cleanStr(l.revokeReason, 500),
        workerSynced: Boolean(l.workerSynced),
        notes: cleanStr(l.notes, 1000),
        history: Array.isArray(l.history) ? l.history.slice(-50) : [],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: author,
      },
    });
  }
  for (const bp of backup.blueprints || []) {
    const id = sanitizeId(String(bp.id || uid()));
    const specJson = typeof bp.specJson === 'string' && bp.specJson.length <= 24000 ? bp.specJson : '{}';
    const bpStatus: BlueprintStatus = ['brouillon', 'validé client', 'devis créé', 'en projet'].includes(String(bp.status))
      ? (String(bp.status) as BlueprintStatus)
      : 'brouillon';
    ops.push({
      col: 'blueprints',
      id,
      data: {
        number: cleanStr(bp.number || 'CDC-IMP', 40),
        appName: cleanStr(bp.appName || 'Application', 160),
        productCode: cleanStr(bp.productCode, 60),
        status: bpStatus,
        leadId: cleanStr(bp.leadId, 128),
        clientId: cleanStr(bp.clientId, 128),
        productId: cleanStr(bp.productId, 128),
        projectId: cleanStr(bp.projectId, 128),
        quoteId: cleanStr(bp.quoteId, 128),
        estimatedPrice: Math.max(0, round2(Number(bp.estimatedPrice) || 0)),
        specJson,
        createdDay: /^\d{4}-\d{2}-\d{2}$/.test(String(bp.createdDay || '')) ? String(bp.createdDay).slice(0, 10) : isoDay(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: author,
      },
    });
  }

  for (const [k, v] of Object.entries(backup.counters)) {
    ops.push({ col: 'counters', id: sanitizeId(k), data: { value: v, updatedAt: serverTimestamp() } });
  }

  try {
    await setDoc(doc(db, 'config', 'company'), {
      ...backup.company,
      updatedAt: serverTimestamp(),
      updatedBy: author,
    });
    // Commit in safe batches of 400
    for (let i = 0; i < ops.length; i += 400) {
      const b = writeBatch(db);
      for (const item of ops.slice(i, i + 400)) {
        b.set(doc(db, item.col, item.id), item.data);
      }
      await b.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'backup-import');
  }
  await writeAudit(
    member,
    'import sauvegarde',
    'migration',
    `Import schéma v${backup.schemaVersion} (${ops.length} enregistrements)`,
    'Les paiements importés démarrent en attente pour revalidation manuelle.'
  );
  return ops.length;
}

// ---------- User Appearance Preferences (Firestore /members/{uid}/preferences/appearance) ----------
export async function loadUserAppearance(memberUid: string): Promise<UserAppearancePref | null> {
  const safeUid = sanitizeId(memberUid);
  const path = `members/${safeUid}/preferences/appearance`;
  try {
    const snap = await getDoc(doc(db, 'members', safeUid, 'preferences', 'appearance'));
    if (!snap.exists()) return null;
    return sanitizeAppearancePref(snap.data());
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function saveUserAppearance(memberUid: string, pref: UserAppearancePref): Promise<void> {
  const safeUid = sanitizeId(memberUid);
  const clean = sanitizeAppearancePref(pref);
  const path = `members/${safeUid}/preferences/appearance`;
  try {
    await setDoc(doc(db, 'members', safeUid, 'preferences', 'appearance'), {
      themeMode: clean.themeMode,
      accentPalette: clean.accentPalette,
      fontPreset: clean.fontPreset,
      fontScale: clean.fontScale,
      updatedAt: serverTimestamp(),
      updatedBy: safeUid,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// ---------- AI Assistant Conversation History (Firestore /members/{uid}/ai_conversations) ----------
function timestampToIso(v: unknown): string {
  if (v instanceof Timestamp) return v.toDate().toISOString();
  if (v && typeof v === 'object' && typeof (v as { toDate?: () => Date }).toDate === 'function') {
    return (v as { toDate: () => Date }).toDate().toISOString();
  }
  return typeof v === 'string' && v ? v : new Date().toISOString();
}

export async function listAiConversations(memberUid: string): Promise<AiConversationRecord[]> {
  const safeUid = sanitizeId(memberUid);
  const path = `members/${safeUid}/ai_conversations`;
  try {
    const q = query(
      collection(db, 'members', safeUid, 'ai_conversations'),
      where('createdBy', '==', safeUid),
      limit(30)
    );
    const snap = await getDocs(q);
    const items: AiConversationRecord[] = snap.docs.map((d) => {
      const data = d.data();
      const rawMsgs = Array.isArray(data.messages) ? data.messages : [];
      const messages: AiChatMessage[] = rawMsgs
        .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
        .map((m) => ({
          role: m.role === 'assistant' ? ('assistant' as const) : ('user' as const),
          content: cleanStr(m.content, 4000),
          at: typeof m.at === 'string' ? m.at : undefined,
        }))
        .filter((m) => m.content.length > 0);
      return {
        id: d.id,
        title: cleanStr(data.title || 'Discussion IA', 160),
        preview: cleanStr(data.preview || '', 300),
        messageCount: Number(data.messageCount) || messages.length,
        messages,
        updatedAtIso: timestampToIso(data.updatedAt || data.createdAt),
      };
    });
    return items.sort((a, b) => b.updatedAtIso.localeCompare(a.updatedAtIso));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveAiConversation(
  memberUid: string,
  payload: { id?: string; title: string; messages: AiChatMessage[] }
): Promise<AiConversationRecord> {
  const safeUid = sanitizeId(memberUid);
  const convId = payload.id ? sanitizeId(payload.id) : sanitizeId(`conv_${uid()}`);
  const boundedMsgs = payload.messages
    .slice(-80)
    .map((m) => ({
      role: m.role === 'assistant' ? ('assistant' as const) : ('user' as const),
      content: cleanStr(m.content, 3800),
      at: m.at || new Date().toISOString(),
    }))
    .filter((m) => m.content.length > 0);

  const firstUser = boundedMsgs.find((m) => m.role === 'user')?.content || 'Nouvelle discussion';
  const lastMsg = boundedMsgs[boundedMsgs.length - 1]?.content || firstUser;
  const title = cleanStr(payload.title || firstUser, 140) || 'Discussion IA';
  const preview = cleanStr(lastMsg.replace(/\s+/g, ' '), 240);
  const ref = doc(db, 'members', safeUid, 'ai_conversations', convId);
  const path = `members/${safeUid}/ai_conversations/${convId}`;

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        title,
        preview,
        messageCount: boundedMsgs.length,
        messages: boundedMsgs,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        title,
        preview,
        messageCount: boundedMsgs.length,
        messages: boundedMsgs,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: safeUid,
      });
    }
    return {
      id: convId,
      title,
      preview,
      messageCount: boundedMsgs.length,
      messages: boundedMsgs,
      updatedAtIso: new Date().toISOString(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteAiConversation(memberUid: string, convId: string): Promise<void> {
  const safeUid = sanitizeId(memberUid);
  const safeConv = sanitizeId(convId);
  const path = `members/${safeUid}/ai_conversations/${safeConv}`;
  try {
    await deleteDoc(doc(db, 'members', safeUid, 'ai_conversations', safeConv));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

