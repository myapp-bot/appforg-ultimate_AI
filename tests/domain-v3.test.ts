import assert from 'node:assert/strict';
import {
  agingReceivables,
  APP_VERSION,
  auditV3Compliance,
  buildCsv,
  checkProjectStageGuard,
  computeKpis,
  computeLicenseExpiry,
  computeLines,
  defaultCompanyConfig,
  DELIVERY_STEPS,
  DomainError,
  inactiveClients,
  isValidPin4,
  orderSummary,
  parseStrictNumber,
  trialDurationLabel,
  validateBackupPayload,
  validateLicenseEmission,
  validateProductPolicy,
} from '../src/domain/domain';
import {
  BLUEPRINT_SECTOR_PRESETS,
  buildBlueprintPrompt,
  computeCompleteness,
  defaultBlueprintSpec,
  estimateBlueprintPrice,
  normalizeBlueprintPolicy,
} from '../src/domain/blueprint';
import type { WorkspaceState } from '../src/types';

function makeEmptyState(): WorkspaceState {
  return {
    config: defaultCompanyConfig(),
    members: [],
    invites: [],
    counters: {},
    clients: [],
    leads: [],
    products: [],
    quotes: [],
    orders: [],
    invoices: [],
    credits: [],
    payments: [],
    projects: [],
    licenses: [],
    operations: [],
    blueprints: [],
    audit: [],
  };
}

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

test('computeLines calcule sous-total, remise globale et TVA', () => {
  const res = computeLines(
    [{ designation: 'App Stock', qty: 2, price: 100000, discount: 10 }],
    5,
    20
  );
  assert.equal(res.subtotal, 180000);
  assert.equal(res.discount, 9000);
  assert.equal(res.taxAmount, 34200);
  assert.equal(res.total, 205200);
});

test('parseStrictNumber rejette NaN et chaînes non numériques', () => {
  assert.throws(() => parseStrictNumber('abc', 'Prix'), DomainError);
  assert.throws(() => parseStrictNumber('', 'Prix'), DomainError);
  assert.equal(parseStrictNumber('12,5', 'Qté'), 12.5);
});

test('orderSummary et checkProjectStageGuard déduisent les avoirs pour Solde reçu', () => {
  const st = makeEmptyState();
  st.orders.push({
    id: 'o1', number: 'CMD-1', quoteId: 'q1', quoteNumber: 'DEV-1', clientId: 'c1',
    status: 'en production', depositPct: 30, globalDiscount: 0, taxRate: 0, taxAmount: 0,
    subtotal: 1000, discount: 0, total: 1000, lines: [], createdDay: '2026-01-01',
  });
  st.invoices.push({
    id: 'i1', number: 'FAC-1', orderId: 'o1', clientId: 'c1', type: 'standard',
    amount: 1000, issuedAt: '2026-01-01', dueDate: '2026-02-01', status: 'émise',
  });
  st.credits.push({
    id: 'cr1', number: 'AV-1', invoiceId: 'i1', amount: 200, reason: 'Remise', issuedAt: '2026-01-02',
  });
  st.payments.push({
    id: 'p1', number: 'PAY-1', invoiceId: 'i1', amount: 200, method: 'MVola',
    reference: 'MV1', proof: '', status: 'confirmé', createdDay: '2026-01-03', confirmedAt: '2026-01-03',
  });

  // 200 paid < 30% of netTotal 800 (240 required)
  const partialErr = checkProjectStageGuard(st, { personal: false, orderId: 'o1' }, 'Acompte reçu');
  assert.ok(partialErr && partialErr.includes('Acompte partiel'));

  st.payments.push({
    id: 'p2', number: 'PAY-2', invoiceId: 'i1', amount: 600, method: 'Virement',
    reference: 'VIR1', proof: '', status: 'confirmé', createdDay: '2026-01-04', confirmedAt: '2026-01-04',
  });
  const s = orderSummary(st, 'o1');
  assert.equal(s.netTotal, 800);
  assert.equal(s.unpaidTotal, 0);
  assert.equal(checkProjectStageGuard(st, { personal: false, orderId: 'o1' }, 'Solde reçu'), null);
});

test('validateProductPolicy applique les règles V3 Cloud & collaboration', () => {
  assert.ok(validateProductPolicy({ cloudEnabled: false, workspaceEnabled: true, collaborationEnabled: true, maxUsers: 5, maxDevices: 3 }));
  assert.ok(validateProductPolicy({ cloudEnabled: true, workspaceEnabled: false, collaborationEnabled: true, maxUsers: 5, maxDevices: 3 }));
  assert.ok(validateProductPolicy({ cloudEnabled: true, workspaceEnabled: true, collaborationEnabled: true, maxUsers: 1, maxDevices: 3 }));
  assert.ok(validateProductPolicy({ cloudEnabled: true, workspaceEnabled: true, collaborationEnabled: false, maxUsers: 1, maxDevices: 11 }));
  assert.equal(validateProductPolicy({ cloudEnabled: true, workspaceEnabled: true, collaborationEnabled: true, maxUsers: 5, maxDevices: 10 }), null);
});

test('validateLicenseEmission vérifie paiement confirmé, collaboration et owner_master', () => {
  const prod = {
    identifiant: 'APP-PRO',
    cloudEnabled: true,
    workspaceEnabled: false,
    collaborationEnabled: false,
    maxUsers: 1,
    maxDevices: 3,
    status: 'actif' as const,
  };
  assert.ok(validateLicenseEmission({ product: prod, plan: 'annual', licenseMode: 'individual', maxDevices: 2, paymentReference: '' }));
  assert.ok(validateLicenseEmission({ product: prod, plan: 'annual', licenseMode: 'collaborative', maxDevices: 2, paymentReference: 'MV-1' }));
  assert.ok(validateLicenseEmission({ product: prod, plan: 'annual', licenseMode: 'owner_master', maxDevices: 1, paymentReference: 'MV-1' }));
  assert.equal(validateLicenseEmission({ product: prod, plan: 'annual', licenseMode: 'individual', maxDevices: 3, paymentReference: 'MV-1' }), null);
  assert.equal(validateLicenseEmission({ product: prod, plan: 'owner', licenseMode: 'owner_master', maxDevices: 1 }), null);
});

test('computeLicenseExpiry utilise 7 jours (168 h) pour essai 7 jours', () => {
  assert.equal(computeLicenseExpiry('essai 7 jours', '2026-06-01'), '2026-06-08');
  assert.equal(computeLicenseExpiry('test_day', '2026-06-01'), '2026-06-02');
  assert.equal(computeLicenseExpiry('monthly', '2026-06-01'), '2026-07-01');
  assert.equal(computeLicenseExpiry('lifetime', '2026-06-01'), '');
});

test('validateBackupPayload migre schema 1 (asu_v1) et rejette les factures négatives', () => {
  const valid = validateBackupPayload(JSON.stringify({
    schema: 1,
    company: { name: 'Studio' },
    clients: [{ id: 'c1', name: 'A' }],
    leads: [], products: [], quotes: [], orders: [],
    invoices: [{ id: 'i1', amount: 100 }],
    credits: [], payments: [], projects: [], licenses: [],
    users: [{ id: 'u1' }],
  }));
  assert.equal(valid.schemaVersion, 1);
  assert.equal(valid.warnings.length, 2);

  assert.throws(() => validateBackupPayload(JSON.stringify({
    schema: 2,
    clients: [], leads: [], products: [], quotes: [], orders: [],
    invoices: [{ id: 'i1', amount: -10 }],
    credits: [], payments: [], projects: [], licenses: [],
  })), DomainError);
});

test('computeKpis sépare projets clients et personnels en retard + devis expirés', () => {
  const st = makeEmptyState();
  st.projects.push(
    { id: 'p1', number: 'PRJ-1', name: 'Client', personal: false, stage: 'Analyse', deadline: '2026-01-01', notes: '', history: [], createdDay: '2025-12-01' },
    { id: 'p2', number: 'PRJ-2', name: 'Perso', personal: true, stage: 'Analyse', deadline: '2026-01-01', notes: '', history: [], createdDay: '2025-12-01' }
  );
  st.quotes.push({
    id: 'q1', number: 'DEV-1', clientId: 'c1', status: 'envoyé', revisions: 0,
    validUntil: '2026-01-05', paymentTerms: '', notes: '', depositPct: 30, globalDiscount: 0,
    taxRate: 0, taxAmount: 0, subtotal: 100, discount: 0, total: 100, lines: [], createdDay: '2025-12-20',
  });
  const k = computeKpis(st, new Date('2026-02-01T10:00:00Z'));
  assert.equal(k.projetsRetard, 1);
  assert.equal(k.latePersonalProjects.length, 1);
  assert.equal(k.devisExpires, 1);
});

test('agingReceivables ventile correctement les créances', () => {
  const st = makeEmptyState();
  st.invoices.push(
    { id: 'i1', number: 'F1', orderId: 'o1', clientId: 'c1', type: 'standard', amount: 100, issuedAt: '2026-01-01', dueDate: '2026-02-10', status: 'émise' },
    { id: 'i2', number: 'F2', orderId: 'o1', clientId: 'c1', type: 'standard', amount: 200, issuedAt: '2026-01-01', dueDate: '2026-01-20', status: 'émise' },
    { id: 'i3', number: 'F3', orderId: 'o1', clientId: 'c1', type: 'standard', amount: 300, issuedAt: '2025-11-01', dueDate: '2025-12-20', status: 'émise' },
    { id: 'i4', number: 'F4', orderId: 'o1', clientId: 'c1', type: 'standard', amount: 400, issuedAt: '2025-10-01', dueDate: '2025-11-01', status: 'émise' }
  );
  const buckets = agingReceivables(st, new Date('2026-02-01T10:00:00Z'));
  assert.deepEqual(buckets, { current: 100, d1_30: 200, d31_60: 300, d60p: 400 });
});

test('buildCsv neutralise les injections de formules', () => {
  const csv = buildCsv(['Col'], [['=SUM(A1:A2)'], ['+cmd'], ['normal']]);
  assert.ok(csv.includes('"\'=SUM(A1:A2)"'));
  assert.ok(csv.includes('"\'+cmd"'));
  assert.ok(csv.includes('"normal"'));
});

test('trialDurationLabel lit les horodatages serveur Worker', () => {
  assert.equal(trialDurationLabel({ startedAt: '2026-12-01T00:00:00Z', expiresAt: '2026-12-08T00:00:00Z' }), 'Essai 7 jours');
  assert.equal(trialDurationLabel({ startedAt: '2026-12-01T00:00:00Z', expiresAt: '2026-12-04T00:00:00Z' }), 'Essai 72 h');
  assert.equal(trialDurationLabel({}), 'Essai gratuit');
});

test('DELIVERY_STEPS et inactiveClients sont cohérents', () => {
  assert.equal(DELIVERY_STEPS.length, 8);
  assert.equal(DELIVERY_STEPS[0], 'Préparation');
  assert.equal(DELIVERY_STEPS[7], 'Archivage');

  const st = makeEmptyState();
  st.clients.push(
    { id: 'c1', number: 'C1', type: 'entreprise', name: 'Ancien', contact: '', email: '', phone: '', nif: '', stat: '', address: '', createdDay: '2025-01-01' },
    { id: 'c2', number: 'C2', type: 'entreprise', name: 'Récent', contact: '', email: '', phone: '', nif: '', stat: '', address: '', createdDay: '2026-12-01' }
  );
  const idle = inactiveClients(st, new Date('2026-12-23T00:00:00Z'), 180);
  assert.equal(idle.length, 1);
  assert.equal(idle[0].client.id, 'c1');
});

test('blueprint: chiffrage, complétude, politique V3 collaborative et prompts IA', () => {
  const spec = defaultBlueprintSpec({
    appName: 'PharmaGest',
    productCode: 'PHARMA-GEST',
    objective: 'Suivre le stock, la caisse et les licences.',
    audience: 'Pharmaciens et direction',
    businessRules: 'Bloquer toute vente sans stock.',
    acceptanceCriteria: 'Créer vente et facture sans erreur.',
    licenseMode: 'collaborative',
    cloudEnabled: false,
    maxUsers: 1,
    maxDevices: 15,
  });
  const pol = normalizeBlueprintPolicy(spec);
  assert.equal(pol.cloudEnabled, true);
  assert.equal(pol.workspaceEnabled, true);
  assert.equal(pol.collaborationEnabled, true);
  assert.equal(pol.maxUsers, 2);
  assert.equal(pol.maxDevices, 10);

  const comp = computeCompleteness(spec);
  assert.equal(comp.score, 100);
  assert.equal(comp.missing.length, 0);
  assert.ok(estimateBlueprintPrice(spec) > 1000000);

  const aiPrompt = buildBlueprintPrompt(spec, 'ai_build', { companyName: 'AppForge' });
  const clientSpec = buildBlueprintPrompt(spec, 'client_spec', { companyName: 'AppForge' });
  assert.ok(aiPrompt.includes('PharmaGest'));
  assert.ok(aiPrompt.includes('PHARMA-GEST'));
  assert.ok(aiPrompt.includes('Workspace V3'));
  assert.ok(clientSpec.includes('# Cahier des charges fonctionnel — PharmaGest'));
});

test('BLUEPRINT_SECTOR_PRESETS et sauvegarde blueprints sont cohérents', () => {
  assert.ok(BLUEPRINT_SECTOR_PRESETS.length >= 6);
  for (const preset of BLUEPRINT_SECTOR_PRESETS) {
    const spec = defaultBlueprintSpec(preset.overrides);
    const pol = normalizeBlueprintPolicy(spec);
    assert.ok(spec.appName.length >= 3);
    assert.ok(pol.maxDevices >= 1 && pol.maxDevices <= 10);
    if (spec.licenseMode === 'collaborative') {
      assert.equal(pol.cloudEnabled, true);
      assert.ok(pol.maxUsers >= 2);
    }
    assert.ok(estimateBlueprintPrice(spec) > 0);
  }

  const backup = validateBackupPayload(JSON.stringify({
    schema: 2,
    clients: [], leads: [], products: [], quotes: [], orders: [],
    invoices: [], credits: [], payments: [], projects: [], licenses: [],
    blueprints: [{ id: 'bp1', number: 'CDC-2026-0001', appName: 'Test App', specJson: '{}' }],
  }));
  assert.equal(backup.blueprints.length, 1);
});

test('isValidPin4, règle bidirectionnelle owner_master et auditV3Compliance', () => {
  assert.equal(isValidPin4('1234'), true);
  assert.equal(isValidPin4('0009'), true);
  assert.equal(isValidPin4('123'), false);
  assert.equal(isValidPin4('12345'), false);
  assert.equal(isValidPin4('12ab'), false);

  const prod = {
    identifiant: 'APPFORGE-STUDIO',
    cloudEnabled: true,
    workspaceEnabled: true,
    collaborationEnabled: true,
    maxUsers: 5,
    maxDevices: 5,
    status: 'actif' as const,
  };
  assert.ok(validateLicenseEmission({ product: prod, plan: 'owner', licenseMode: 'individual', maxDevices: 1 }));
  assert.equal(validateLicenseEmission({ product: prod, plan: 'owner', licenseMode: 'owner_master', maxDevices: 2 }), null);

  const st = makeEmptyState();
  st.products.push({
    id: 'pr1',
    identifiant: 'CPV-PRO',
    name: 'CPV Pro',
    type: 'standard',
    category: 'Caisse',
    price: 500000,
    licenseType: 'annual',
    duration: '365',
    currentVersion: '3.0.0',
    downloadUrl: '',
    cloudEnabled: true,
    workspaceEnabled: false,
    collaborationEnabled: false,
    maxUsers: 1,
    maxDevices: 3,
    description: '',
    status: 'actif',
    createdDay: '2026-01-01',
  });
  st.payments.push({
    id: 'pay1',
    number: 'PAY-1',
    invoiceId: 'inv1',
    amount: 500000,
    method: 'MVola',
    reference: 'MVOLA-PENDING',
    proof: '',
    status: 'en attente',
    createdDay: '2026-01-02',
  });
  st.licenses.push({
    id: 'lic1',
    number: 'LIC-1',
    licenseKey: 'CF-SYNC-LIC-1',
    productId: 'pr1',
    productCode: 'CPV-PRO',
    productName: 'CPV Pro',
    clientId: 'c1',
    paymentReference: 'MVOLA-PENDING',
    type: 'annual',
    licenseMode: 'collaborative',
    status: 'active',
    maxDevices: 4,
    devices: [],
    cloudEnabled: true,
    cloudQuotaBytes: 100 * 1024 * 1024,
    cloudRequestsDay: 10000,
    features: [],
    issuedAt: '2026-01-02',
    expiresAt: '2027-01-02',
    workerSynced: true,
    notes: '',
    history: [],
  });

  const checks = auditV3Compliance(st);
  assert.equal(checks.find((c) => c.id === 'v3-product-policy')?.ok, true);
  assert.equal(checks.find((c) => c.id === 'v3-confirmed-payments')?.ok, false);
  assert.equal(checks.find((c) => c.id === 'v3-collab-mode')?.ok, false);
  assert.equal(checks.find((c) => c.id === 'v3-device-caps')?.ok, false);
  assert.equal(checks.find((c) => c.id === 'v3-cloud-quotas')?.ok, true);
});

test('APP_VERSION est configuré en v1.0.0', () => {
  assert.equal(APP_VERSION, 'v1.0.0');
});

console.log(`\n${passed} tests V3 réussis.`);
