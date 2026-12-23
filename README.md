# AppForge Studio Ultimate — Phase 1 (HTML standalone)

Fichier unique : `index.html`. Ouvrez-le dans un navigateur ; aucune installation nécessaire.

## Périmètre livré
- Tableau de bord : 13 KPI calculés à partir des données saisies.
- CRM : kanban des prospects, conversion prospect → client sans ressaisie, liste des clients.
- Catalogue : produits (types, licences, prix, statut).
- Ventes : devis (révisions, acceptation), commandes, factures (acompte, solde, standard), paiements (en attente / confirmé / rejeté), avoirs.
- Projets : circuit B avec garde-fous (conception et solde bloqués tant que l’acompte ou le solde n’est pas encaissé).
- Licences : lecture seule et vérification de la connexion au worker. Aucune activation simulée.
- Administration : entreprise, utilisateurs et profils, matrice des droits, numérotation, modes de paiement, sauvegarde JSON (export, import, effacement).
- Journal d’audit.
- Mode clair / sombre mémorisé. Navigation PC (barre latérale) et mobile (barre basse).

## Hors périmètre Phase 1
Production, livraisons, support, reporting, Cloud, migration, builds Android.

## Règles importantes
- Montants facturés, encaissés et soldes dus sont séparés.
- Une facture émise ne se modifie pas : correction par avoir.
- Un paiement MVola reste « en attente » jusqu’à validation manuelle. Un justificatif n’est pas un encaissement.
- Les droits sont vérifiés dans la couche domaine (`Domain`), pas seulement masqués.
- Le sélecteur de profil est local : ce n’est pas une authentification serveur.

## Données
Stockage dans le navigateur (`localStorage`, clé `asu_v1`). Sauvegardez régulièrement via Administration → Exporter. La démonstration (bouton « Charger la démonstration ») ajoute des données préfixées « [Démo] ».

## Tests
Prérequis : Node 18+ et `npm install jsdom@24` dans le dossier `tests/`.
- `node tests/domain.test.js index.html` : 22 tests unitaires sur la logique métier.
- `node tests/ui.test.js index.html` : 36 tests de parcours dans un DOM simulé (jsdom).

Limite : ces tests ne remplacent pas un test dans un vrai navigateur ni sur téléphone.
