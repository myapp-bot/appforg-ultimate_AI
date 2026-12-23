const fs = require('fs');
const assert = require('assert');
const src = fs.readFileSync(process.argv[2], 'utf8');
const block = src.split('/* @domain-start */')[1].split('/* @domain-end */')[0];
const D = eval(block + '\nDomain');
const NOW = new Date(2026, 10, 21, 10, 0, 0);
const d = (n) => new Date(NOW.getTime() - n * 864e5);
let pass = 0, fail = 0; const results = [];
function t(name, fn) {
  try { fn(); pass++; results.push(['OK', name]); }
  catch (e) { fail++; results.push(['ÉCHEC', name + ' → ' + e.message]); }
}
const throws = (fn, re) => { let ok = false; try { fn(); } catch (e) { ok = e instanceof D.DomainError && (!re || re.test(e.message)); if (!ok) throw new Error('mauvaise erreur: ' + e.message); } if (!ok) throw new Error('aucune erreur levée'); };
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.005, `${a} ≠ ${b}`);

function fresh() {
  const S = D.emptyState();
  S.activeUserId = 'usr-admin';
  const c = D.createClient(S, { type: 'entreprise', name: 'Client A' }, d(50));
  const p = D.createProduct(S, { name: 'App X', identifiant: 'X1', type: 'standard', price: 100000, licenseType: 'annuelle' }, d(50));
  return { S, c, p };
}
function accepted(S, client, lines, date, dep = 30) {
  const q = D.createQuote(S, { clientId: client.id, lines, depositPct: dep, globalDiscount: 0 }, date);
  D.setQuoteStatus(S, q.id, 'envoyé', date); D.setQuoteStatus(S, q.id, 'accepté', date);
  return q;
}

t('Calcul de ligne et remises (2 × 100,005 à 10 % puis remise globale 5 %)', () => {
  const r = D.computeLines([{ designation: 'A', qty: 2, price: 100.005, discount: 10 }], 5);
  near(r.lines[0].total, 180.01); near(r.subtotal, 180.01); near(r.discount, 9.00); near(r.total, 171.01);
});
t('Devis refusé sans ligne ou avec quantité nulle', () => {
  throws(() => D.computeLines([], 0), /au moins une ligne/);
  throws(() => D.computeLines([{ designation: 'A', qty: 0, price: 10 }], 0), /quantité/);
});
t('Numérotation continue par année (DEV-2026-0001, 0002)', () => {
  const { S, c } = fresh();
  const a = D.createQuote(S, { clientId: c.id, lines: [{ designation: 'A', qty: 1, price: 1 }] }, NOW);
  const b = D.createQuote(S, { clientId: c.id, lines: [{ designation: 'B', qty: 1, price: 1 }] }, NOW);
  assert.equal(a.number, 'DEV-2026-0001'); assert.equal(b.number, 'DEV-2026-0002');
});
t('Flux devis : brouillon → accepté refusé, accepté → envoyé refusé', () => {
  const { S, c } = fresh();
  const q = D.createQuote(S, { clientId: c.id, lines: [{ designation: 'A', qty: 1, price: 1 }] }, NOW);
  throws(() => D.setQuoteStatus(S, q.id, 'accepté', NOW), /impossible/);
  D.setQuoteStatus(S, q.id, 'envoyé', NOW); D.setQuoteStatus(S, q.id, 'accepté', NOW);
  throws(() => D.setQuoteStatus(S, q.id, 'envoyé', NOW), /impossible/);
});
t('Commande seulement depuis un devis accepté, une seule fois', () => {
  const { S, c, p } = fresh();
  const q = D.createQuote(S, { clientId: c.id, lines: [{ designation: 'A', qty: 1, price: 1 }] }, NOW);
  throws(() => D.createOrderFromQuote(S, q.id, NOW), /accepté/);
  D.setQuoteStatus(S, q.id, 'envoyé', NOW); D.setQuoteStatus(S, q.id, 'accepté', NOW);
  D.createOrderFromQuote(S, q.id, NOW);
  throws(() => D.createOrderFromQuote(S, q.id, NOW), /déjà une commande/);
});
t('Facturation plafonnée au reste à facturer', () => {
  const { S, c, p } = fresh();
  const q = accepted(S, c, [{ designation: 'A', qty: 1, price: 1000 }], d(10));
  const o = D.createOrderFromQuote(S, q.id, d(10));
  D.createInvoice(S, { orderId: o.id, type: 'acompte', amount: 300 }, d(10));
  throws(() => D.createInvoice(S, { orderId: o.id, type: 'solde', amount: 800 }, d(10)), /reste à facturer/);
  D.createInvoice(S, { orderId: o.id, type: 'solde', amount: 700 }, d(10));
  near(D.orderSummary(S, o.id).toInvoice, 0);
});
t('Paiement MVola exige une référence', () => {
  const { S, c } = fresh();
  const q = accepted(S, c, [{ designation: 'A', qty: 1, price: 1000 }], d(10));
  const o = D.createOrderFromQuote(S, q.id, d(10));
  const i = D.createInvoice(S, { orderId: o.id, type: 'standard', amount: 1000 }, d(10));
  throws(() => D.createPayment(S, { invoiceId: i.id, amount: 100, method: 'MVola' }, d(9)), /Référence MVola/);
});
t('Un paiement en attente ne compte pas comme encaissé ; la confirmation le compte', () => {
  const { S, c } = fresh();
  const q = accepted(S, c, [{ designation: 'A', qty: 1, price: 1000 }], d(10));
  const o = D.createOrderFromQuote(S, q.id, d(10));
  const i = D.createInvoice(S, { orderId: o.id, type: 'standard', amount: 1000 }, d(10));
  const p = D.createPayment(S, { invoiceId: i.id, amount: 400, method: 'MVola', reference: 'R1', proof: 'sms' }, d(9));
  near(D.invoicePaid(S, i.id), 0); near(D.invoiceDue(S, i), 1000);
  D.confirmPayment(S, p.id, d(9));
  near(D.invoicePaid(S, i.id), 400); near(D.invoiceDue(S, i), 600);
  throws(() => D.confirmPayment(S, p.id, d(9)), /en attente/);
});
t('Paiement en attente réserve le solde : on ne peut pas dépasser le disponible', () => {
  const { S, c } = fresh();
  const q = accepted(S, c, [{ designation: 'A', qty: 1, price: 1000 }], d(10));
  const o = D.createOrderFromQuote(S, q.id, d(10));
  const i = D.createInvoice(S, { orderId: o.id, type: 'standard', amount: 1000 }, d(10));
  D.createPayment(S, { invoiceId: i.id, amount: 700, method: 'Espèces' }, d(9));
  throws(() => D.createPayment(S, { invoiceId: i.id, amount: 400, method: 'Espèces' }, d(9)), /solde disponible/);
});
t('Avoir : plafonné, motif obligatoire, ne peut pas passer sous le déjà encaissé', () => {
  const { S, c } = fresh();
  const q = accepted(S, c, [{ designation: 'A', qty: 1, price: 1000 }], d(10));
  const o = D.createOrderFromQuote(S, q.id, d(10));
  const i = D.createInvoice(S, { orderId: o.id, type: 'standard', amount: 1000 }, d(10));
  const p = D.createPayment(S, { invoiceId: i.id, amount: 600, method: 'Espèces' }, d(9));
  D.confirmPayment(S, p.id, d(9));
  throws(() => D.createCredit(S, { invoiceId: i.id, amount: 100, reason: '' }), /Motif/);
  throws(() => D.createCredit(S, { invoiceId: i.id, amount: 500, reason: 'geste' }), /sous le montant déjà encaissé/);
  throws(() => D.createCredit(S, { invoiceId: i.id, amount: 1200, reason: 'x' }), /reste avoir/);
  D.createCredit(S, { invoiceId: i.id, amount: 400, reason: 'geste commercial' }, d(8));
  near(D.invoiceNet(S, i), 600); near(D.invoiceDue(S, i), 0);
});
t('Facture immuable : aucune fonction ne modifie une facture émise', () => {
  assert.equal(typeof D.updateInvoice, 'undefined');
  assert.equal(typeof D.deleteInvoice, 'undefined');
  const { S, c } = fresh();
  const q = accepted(S, c, [{ designation: 'A', qty: 1, price: 1000 }], d(10));
  const o = D.createOrderFromQuote(S, q.id, d(10));
  const i = D.createInvoice(S, { orderId: o.id, type: 'standard', amount: 1000 }, d(10));
  assert.equal(i.amount, 1000); assert.equal(i.status, 'émise');
});
t('Permissions : Support ne crée pas de client ; Commercial le peut ; Développeur ne crée pas de devis', () => {
  const S = D.emptyState();
  S.users.push({ id: 'sup', name: 'Support', role: 'Support' }, { id: 'com', name: 'Com', role: 'Commercial' }, { id: 'dev', name: 'Dev', role: 'Développeur' });
  S.activeUserId = 'sup';
  throws(() => D.createClient(S, { name: 'X' }), /n'a pas le droit/);
  S.activeUserId = 'com';
  D.createClient(S, { name: 'X' });
  S.activeUserId = 'dev';
  const c = S.clients[0];
  throws(() => D.createQuote(S, { clientId: c.id, lines: [{ designation: 'A', qty: 1, price: 1 }] }), /n'a pas le droit/);
});
t('Seule la Direction ou l’Administrateur peut confirmer un paiement', () => {
  const { S, c } = fresh();
  const q = accepted(S, c, [{ designation: 'A', qty: 1, price: 1000 }], d(10));
  const o = D.createOrderFromQuote(S, q.id, d(10));
  const i = D.createInvoice(S, { orderId: o.id, type: 'standard', amount: 1000 }, d(10));
  const p = D.createPayment(S, { invoiceId: i.id, amount: 100, method: 'Espèces' }, d(9));
  S.users.push({ id: 'com', name: 'Com', role: 'Commercial' }); S.activeUserId = 'com';
  throws(() => D.confirmPayment(S, p.id, d(9)), /n'a pas le droit/);
  S.activeUserId = 'usr-admin';
  D.confirmPayment(S, p.id, d(9));
});
t('Prospect : pas de retour arrière après Gagné, conversion sans ressaisie, pas de double conversion', () => {
  const S = D.emptyState();
  const l = D.createLead(S, { name: 'Hery', company: 'Boutique Y', email: 'h@y.mg', phone: '034', need: 'Caisse' }, NOW);
  D.moveLead(S, l.id, 'Gagné', '', NOW);
  throws(() => D.moveLead(S, l.id, 'Contacté', '', NOW), /clôturé/);
  const c = D.convertLead(S, l.id, NOW);
  assert.equal(c.name, 'Boutique Y'); assert.equal(c.contact, 'Hery'); assert.equal(c.email, 'h@y.mg'); assert.equal(c.type, 'entreprise');
  assert.equal(l.clientId, c.id);
  throws(() => D.convertLead(S, l.id, NOW), /déjà converti/);
});
t('Conversion d’un prospect particulier : type particulier, nom conservé', () => {
  const S = D.emptyState();
  const l = D.createLead(S, { name: 'Rivo' }, NOW);
  const c = D.convertLead(S, l.id, NOW);
  assert.equal(c.type, 'particulier'); assert.equal(c.name, 'Rivo');
});
t('Projet client : Acompte reçu bloqué sans paiement, puis passage possible', () => {
  const { S, c } = fresh();
  const q = accepted(S, c, [{ designation: 'A', qty: 1, price: 1000 }], d(10));
  const o = D.createOrderFromQuote(S, q.id, d(10));
  const inv = D.createInvoice(S, { orderId: o.id, type: 'acompte', amount: 300 }, d(10));
  const pr = D.createProject(S, { name: 'P', clientId: c.id, orderId: o.id }, d(10));
  for (let i = 0; i < 3; i++) D.advanceProject(S, pr.id, d(9));
  assert.equal(pr.stage, 'Devis accepté');
  throws(() => D.advanceProject(S, pr.id, d(9)), /Acompte non encaissé/);
  const pay = D.createPayment(S, { invoiceId: inv.id, amount: 300, method: 'Espèces' }, d(9));
  D.confirmPayment(S, pay.id, d(9));
  D.advanceProject(S, pr.id, d(9));
  assert.equal(pr.stage, 'Acompte reçu');
});
t('Projet personnel : avance sans commande ni client', () => {
  const S = D.emptyState();
  const pr = D.createProject(S, { name: 'Interne', personal: true }, NOW);
  D.advanceProject(S, pr.id, NOW); D.advanceProject(S, pr.id, NOW);
  assert.equal(pr.stage, 'Proposition');
  assert.equal(pr.clientId, null);
});
t('Produit : identifiant unique, prix non négatif, type connu', () => {
  const { S } = fresh();
  throws(() => D.createProduct(S, { name: 'Z', identifiant: 'x1', type: 'standard', price: 1 }), /existe déjà/);
  throws(() => D.createProduct(S, { name: 'Z', identifiant: 'Z9', type: 'standard', price: -5 }), /Prix invalide/);
  throws(() => D.createProduct(S, { name: 'Z', identifiant: 'Z9', type: 'bidule', price: 5 }), /Type de produit/);
});
t('KPI : impayés = factures échues non soldées ; encaissements = paiements confirmés seulement', () => {
  const { S, c } = fresh();
  const q = accepted(S, c, [{ designation: 'A', qty: 1, price: 1000 }], d(60));
  const o = D.createOrderFromQuote(S, q.id, d(60));
  const late = D.createInvoice(S, { orderId: o.id, type: 'acompte', amount: 400, dueDate: D.isoDay(d(20)) }, d(60));
  const pend = D.createPayment(S, { invoiceId: late.id, amount: 100, method: 'Espèces' }, d(2));
  let k = D.kpis(S, NOW);
  near(k.impayes, 400); near(k.creances, 400); near(k.encaisse, 0);
  D.confirmPayment(S, pend.id, d(2));
  k = D.kpis(S, NOW);
  near(k.encaisse, 100); near(k.impayes, 300); near(k.creances, 300);
  near(k.ca, 400);
});
t('KPI : ventes du mois et du mois précédent séparés par date d’émission', () => {
  const { S, c } = fresh();
  const q = accepted(S, c, [{ designation: 'A', qty: 1, price: 1000 }], d(60));
  const o = D.createOrderFromQuote(S, q.id, d(60));
  D.createInvoice(S, { orderId: o.id, type: 'acompte', amount: 200 }, new Date(2026, 9, 10));
  D.createInvoice(S, { orderId: o.id, type: 'solde', amount: 300 }, new Date(2026, 10, 3));
  const k = D.kpis(S, NOW);
  near(k.ventesMois, 300); near(k.ventesPrec, 200);
});
t('Journal : chaque opération est tracée avec l’utilisateur et le profil', () => {
  const { S } = fresh();
  const last = S.audit[S.audit.length - 1];
  assert.ok(last && last.user === 'Administrateur local' && last.role === 'Administrateur');
  assert.ok(S.audit.length >= 2);
});
t('Modification d’un client : champs autorisés seulement, type validé', () => {
  const { S, c } = fresh();
  D.updateEntity(S, 'clients', c.id, { name: '  Nouveau nom ', type: 'entreprise', counters: 'x' });
  assert.equal(c.name, 'Nouveau nom');
  throws(() => D.updateEntity(S, 'clients', c.id, { type: 'autre' }), /Type de client/);
  throws(() => D.updateEntity(S, 'invoices', c.id, {}), /non autorisée/);
});

console.log(results.map(([s, n]) => `[${s}] ${n}`).join('\n'));
console.log(`\n${pass} réussis, ${fail} échoué(s) sur ${pass + fail}`);
process.exitCode = fail ? 1 : 0;
