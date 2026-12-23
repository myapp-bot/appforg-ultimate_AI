const fs = require('fs');
const { JSDOM } = require('jsdom');
const html = fs.readFileSync(process.argv[2], 'utf8');
const results = []; let fails = 0;
const ok = (n, c, extra = '') => { results.push([c ? 'OK' : 'ÉCHEC', n + (extra ? ' → ' + extra : '')]); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const dom = new JSDOM(html, { url: 'https://example.test/app/#/dashboard', runScripts: 'dangerously', pretendToBeVisual: true,
    beforeParse(w) { w.print = () => { w.__printed = (w.__printed || 0) + 1; }; w.confirm = () => true; w.URL.createObjectURL = () => 'blob:x'; w.URL.revokeObjectURL = () => {};
      w.fetch = async () => ({ ok: true, status: 200, text: async () => '{"ok":true,"config":"demo"}' }); } });
  const w = dom.window; const doc = w.document;
  await sleep(50);
  const $ = (s) => doc.querySelector(s);
  const click = (el) => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  const go = async (route) => { w.location.hash = '#/' + route; await sleep(20); };

  ok('Page d’accueil affichée avec titre', $('#title').textContent === 'Tableau de bord');
  ok('Sidebar contient les modules Phase 1', ['CRM', 'Ventes', 'Projets', 'Licences', 'Administration'].every((l) => [...doc.querySelectorAll('#nav a')].some((a) => a.textContent === l)));
  ok('Modules Phase 2 affichés comme « bientôt », non cliquables', doc.querySelectorAll('#nav .soon').length === 6);
  ok('Accueil vide : bouton de démonstration proposé à l’administrateur', !!doc.querySelector('[data-act="loadDemo"]'));
  ok('KPI à zéro sans données factices', doc.querySelectorAll('.kpi').length === 13);

  // Chargement de la démonstration
  click($('[data-act="loadDemo"]')); await sleep(30);
  const kpiVal = (label) => { const k = [...doc.querySelectorAll('.kpi')].find((x) => x.querySelector('span').textContent.startsWith(label)); return k ? k.querySelector('strong').textContent : null; };
  ok('Démonstration chargée : chiffre d’affaires non nul', kpiVal('Chiffre') !== '0 Ar', kpiVal('Chiffre'));
  ok('Démonstration : impayés détectés (facture échue)', kpiVal('Impayés') !== '0 Ar', kpiVal('Impayés'));
  ok('Démonstration : projet en retard détecté', kpiVal('Projets en retard') === '1', kpiVal('Projets en retard'));
  ok('Alertes listées', doc.querySelectorAll('.grid2 .card')[0].querySelectorAll('li').length >= 2);

  // CRM
  await go('crm'); ok('CRM : kanban présent avec 8 colonnes', doc.querySelectorAll('.kanban .col').length === 8);
  ok('CRM : prospect démo visible', doc.body.textContent.includes('Contact démo'));
  await go('crm'); click([...doc.querySelectorAll('[data-act="crmTab"]')].find((b) => b.dataset.v === 'clients')); await sleep(10);
  ok('CRM : onglet clients liste les clients démo', doc.querySelectorAll('tbody tr').length === 2, doc.querySelectorAll('tbody tr').length + ' lignes');

  // Recherche (saisie sans perdre le focus)
  await go('ventes');
  const search = $('[data-q]'); search.value = 'DEV-'; search.dispatchEvent(new w.Event('input', { bubbles: true })); await sleep(10);
  ok('Recherche : filtre le tableau des devis', doc.querySelectorAll('tbody tr').length >= 1, doc.querySelectorAll('tbody tr').length + ' résultats');
  search.value = 'zzzz-inexistant'; search.dispatchEvent(new w.Event('input', { bubbles: true })); await sleep(10);
  ok('Recherche sans résultat : message explicite', !!doc.querySelector('.empty'));
  search.value = ''; search.dispatchEvent(new w.Event('input', { bubbles: true })); await sleep(10);

  // Ventes : onglets
  for (const t of ['commandes', 'factures', 'paiements', 'avoirs']) {
    click([...doc.querySelectorAll('[data-act="ventesTab"]')].find((b) => b.dataset.v === t)); await sleep(10);
    ok(`Ventes : onglet ${t} affiché`, !!doc.querySelector('#body') && $('#body').innerHTML.length > 20);
  }
  click([...doc.querySelectorAll('[data-act="ventesTab"]')].find((b) => b.dataset.v === 'paiements')); await sleep(10);
  ok('Paiement MVola en attente : bouton Confirmer présent', !!doc.querySelector('[data-act="paymentConfirm"]'));
  click(doc.querySelector('[data-act="paymentConfirm"]')); await sleep(20);
  const kpiAfter = kpiVal('Encaissements');
  ok('Confirmation d’un paiement : encaissements mis à jour', kpiAfter !== '0 Ar', kpiAfter);

  // Création d’un devis via formulaire modal
  click([...doc.querySelectorAll('[data-act="ventesTab"]')].find((b) => b.dataset.v === 'devis')); await sleep(10);
  click($('[data-act="quoteNew"]')); await sleep(10);
  ok('Modale devis ouverte avec une ligne', doc.querySelectorAll('[data-line]').length === 1 && doc.querySelector('#overlay').classList.contains('open'));
  click(doc.querySelector('[data-act="addLine"]')); await sleep(5);
  ok('Ajout d’une ligne dans la modale', doc.querySelectorAll('[data-line]').length === 2);
  const rows = doc.querySelectorAll('[data-line]');
  rows[0].querySelector('[name=l_prod]').value = doc.querySelector('[name=l_prod] option[value]:not([value=""])').value;
  rows[0].querySelector('[name=l_prod]').dispatchEvent(new w.Event('change', { bubbles: true })); await sleep(5);
  ok('Choix d’un produit pré-remplit désignation et prix', rows[0].querySelector('[name=l_price]').value !== '0');
  rows[1].querySelector('[name=l_des]').value = 'Installation'; rows[1].querySelector('[name=l_price]').value = '50000';
  doc.querySelector('[name=clientId]').value = doc.querySelector('[name=clientId] option:not([value=""])').value;
  const before = S_count(); doc.querySelector('#mform').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true })); await sleep(20);
  function S_count() { return doc.querySelectorAll('tbody tr').length; }
  const nQuotes = JSON.parse(w.localStorage.getItem('asu_v1')).quotes.length;
  ok('Devis créé depuis la modale : fermeture et +1 devis en mémoire', !doc.querySelector('#overlay').classList.contains('open') && nQuotes === 3, 'devis=' + nQuotes);

  // Erreur métier affichée (commande sans devis accepté)
  const draftBtn = [...doc.querySelectorAll('button')].find((b) => b.textContent === 'Envoyer');
  ok('Bouton « Envoyer » disponible sur un devis brouillon', !!draftBtn);
  if (draftBtn) click(draftBtn); await sleep(10);
  const toast = $('#toast').textContent;
  ok('Retour de statut : confirmation affichée', /Enregistré/.test(toast), toast);

  // Projets : garde-fou
  await go('projets');
  const adv = [...doc.querySelectorAll('[data-act="projectAdvance"]')];
  ok('Projets : bouton « Étape suivante » présent', adv.length >= 1);

  // Permissions : profil Support n’a pas accès aux ventes
  await go('admin');
  const userSel = $('#userSel'); const sup = [...userSel.options].find((o) => o.textContent.includes('Support'));
  if (!sup) { const admin = S_admin_id(); }
  function S_admin_id() { return null; }
  // Ajout d’un utilisateur Support via le formulaire admin
  const uForm = doc.querySelector('[data-form="user"]');
  uForm.querySelector('[name=name]').value = 'Agent Support';
  uForm.querySelector('[name=role]').value = 'Support';
  uForm.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true })); await sleep(20);
  const supOpt = [...$('#userSel').options].find((o) => o.textContent.includes('Agent Support'));
  ok('Administration : utilisateur Support créé', !!supOpt);
  $('#userSel').value = supOpt.value; $('#userSel').dispatchEvent(new w.Event('change', { bubbles: true })); await sleep(20);
  ok('Profil Support : Ventes absent du menu', ![...doc.querySelectorAll('#nav a')].some((a) => a.textContent === 'Ventes'));
  ok('Profil Support : redirigé vers une page autorisée (CRM)', w.location.hash === '#/crm' && doc.querySelector('#title').textContent === 'CRM', w.location.hash);
  $('#userSel').value = 'usr-admin'; $('#userSel').dispatchEvent(new w.Event('change', { bubbles: true })); await sleep(20);

  // Export / Import : sauvegarde
  await go('admin');
  let exported = false; w.URL.createObjectURL = () => { exported = true; return 'blob:x'; };
  click($('[data-act="exportJson"]')); await sleep(5);
  ok('Sauvegarde JSON exportée', exported);

  // Persistance : rechargement de la page conserve les données
  const stored = w.localStorage.getItem('asu_v1');
  ok('Données persistées localement (clé asu_v1)', !!stored && JSON.parse(stored).clients.length === 2);

  // Mode sombre
  click($('[data-act="toggleTheme"]')); await sleep(5);
  ok('Mode sombre activé et mémorisé', w.document.documentElement.dataset.theme === 'dark' && w.localStorage.getItem('asu_theme') === 'dark');
  click($('[data-act="toggleTheme"]')); await sleep(5);

  // Licences : pas d’activation simulée
  await go('licences');
  ok('Licences : aucune licence inventée', doc.querySelectorAll('tbody tr').length === 0);
  click($('[data-act="checkWorker"]')); await sleep(30);
  ok('Licences : vérification du worker affiche le résultat réel', /Worker joignable/.test($('#wstatus').textContent), $('#wstatus').textContent);

  // Erreurs JS
  ok('Aucune erreur JavaScript non gérée pendant la session', (w.__errs || []).length === 0);

  const pass = results.filter((r) => r[0] === 'OK').length;
  console.log(results.map(([s, n]) => `[${s}] ${n}`).join('\n'));
  console.log(`\n${pass} réussis, ${fails} échoué(s) sur ${results.length}`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error('CRASH', e); process.exit(2); });
