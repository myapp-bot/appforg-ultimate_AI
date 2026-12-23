import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  FileCheck2,
  HardDrive,
  KeyRound,
  Printer,
  Search,
  Share2,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { APP_VERSION, PERMS, RESOURCES, ROLES } from '../domain/domain';
import type { MemberRecord, ResourceKey, RouteId } from '../types';
import { Button, SearchBar, SectionCard } from './ui';

interface GuideTopic {
  id: string;
  title: string;
  category: string;
  summary: string;
  steps: string[];
  targetRoute?: RouteId;
  actionLabel?: string;
}

const RESOURCE_LABELS: Record<ResourceKey, string> = {
  dashboard: 'Vue d’ensemble',
  crm: 'Clients & Prospects',
  conception: 'Studio de conception',
  catalogue: 'Catalogue Produits',
  ventes: 'Devis & Facturation',
  paiements: 'Validation paiements',
  projets: 'Projets sur mesure',
  licences: 'Licences & Cloud V3',
  operations: 'Livraisons & Support',
  reporting: 'Statistiques & BI',
  admin: 'Paramètres & Sauvegardes',
  journal: 'Journal d’audit',
  guide: 'Guide utilisateur',
};

const TOPICS: GuideTopic[] = [
  {
    id: 'parcours',
    title: 'Parcours commercial complet (6 étapes)',
    category: 'Workflow métier',
    summary:
      'Suivez un client de la première prise de contact jusqu’à l’activation de sa licence V3 dans Cloudflare D1 sans rupture ni erreur financière.',
    steps: [
      '1. Enregistrez le prospect dans Clients & Prospects (besoin, source, budget estimé).',
      '2. Ouvrez le Studio de conception guidée depuis la fiche prospect : paramétrez plateformes, modules, thème, règles V3 et laissez l’IA pré-remplir le cahier des charges.',
      '3. Générez le Devis directement depuis l’étape 6 : le cahier des charges est automatiquement rattaché en annexe et les lignes chiffrées sont pré-remplies.',
      '4. Envoyez ou partagez le devis (PDF multi-pages avec annexe, WhatsApp, Messenger ou texte), puis acceptez-le et convertissez-le en Bon de commande.',
      '5. Émettez la facture d’acompte, déclarez le paiement et faites-le confirmer par la Direction : le Projet Circuit B débloque alors les étapes de conception, dev et livraison.',
      '6. Une fois la commande soldée, émettez la licence AppForge V3 synchronisée sur Cloudflare D1 (avec code d’activation remis une seule fois au client).',
    ],
    targetRoute: 'dashboard',
    actionLabel: 'Voir le parcours sur le tableau de bord',
  },
  {
    id: 'cdc_annexe',
    title: 'Cahier des charges en annexe du Devis',
    category: 'Conception & Devis',
    summary:
      'Le cahier des charges (CDC) est stocké comme fiche structurée et lié bidirectionnellement au devis : il s’imprime en annexe A4 et s’ajoute au partage WhatsApp/Messenger.',
    steps: [
      'Depuis le Studio de conception (étape 6), cliquez sur « Créer un devis pré-rempli » : le devis lie automatiquement le dossier CDC.',
      'Dans tout devis nouveau ou brouillon, vous pouvez aussi choisir manuellement un cahier des charges dans le bloc « Cahier des charges associé (Annexe devis) » et cocher « Intégrer ce cahier des charges en annexe ».',
      'Dans l’aperçu d’impression d’un devis, une case à cocher permet d’inclure ou masquer l’annexe technique sur une nouvelle page A4.',
      'Dans la fenêtre Partager (WhatsApp / Messenger / Texte), le résumé du cahier des charges annexé est automatiquement ajouté au message du devis (activable/désactivable).',
    ],
    targetRoute: 'conception',
    actionLabel: 'Ouvrir le Studio de conception',
  },
  {
    id: 'print_share',
    title: 'Impression PDF multi-pages & Partage WhatsApp / Messenger',
    category: 'Documents & Diffusion',
    summary:
      'Tous les documents (Devis + annexe CDC, Commandes, Factures, Reçus, Avoirs, Licences, Cahiers des charges) s’impriment en A4 multi-pages et se partagent en un clic.',
    steps: [
      'Cliquez sur l’icône Imprimer sur n’importe quelle ligne ou dossier, puis « Imprimer / PDF » et choisissez « Enregistrer au format PDF » dans votre navigateur.',
      'En cas de blocage dans un navigateur embarqué ou pour archiver hors-ligne, utilisez le bouton « HTML imprimable » pour télécharger un fichier A4 autonome prêt à imprimer.',
      'Cliquez sur l’icône Partager pour ouvrir l’assistant de diffusion : choisissez le format Détaillé ou Court (chat), ajustez le texte si besoin, puis cliquez sur WhatsApp, Copier & Messenger, E-mail ou .txt.',
      'Pour Messenger, le texte complet est copié automatiquement dans votre presse-papiers avant l’ouverture de Messenger : faites Ctrl+V (ou Coller) dans la discussion client.',
    ],
    targetRoute: 'ventes',
    actionLabel: 'Aller dans Devis & Facturation',
  },
  {
    id: 'search_filters',
    title: 'Recherche globale (Ctrl+K), filtres avancés et tris',
    category: 'Productivité',
    summary:
      'Retrouvez instantanément n’importe quel dossier ou filtrez finement vos tableaux par statut, client, plage de dates, priorité ou échéance.',
    steps: [
      'Appuyez sur Ctrl+K (ou Cmd+K sur Mac), ou cliquez sur « Rechercher » dans la barre supérieure pour chercher simultanément dans Clients, Prospects, Conceptions, Devis, Commandes, Factures, Projets, Licences et Catalogue.',
      'Chaque module dispose d’une barre de filtres multicritères et de tri (par montant, date, client, priorité, échéance, complétude) avec compteur et total filtré calculé en direct.',
      'Dans Devis & Facturation, vous pouvez aussi cliquer directement sur les en-têtes Client ou Total pour inverser le tri, et filtrer en 1 clic les factures en retard ou devis avec annexe CDC.',
    ],
    targetRoute: 'crm',
    actionLabel: 'Tester sur Clients & Prospects',
  },
  {
    id: 'guards_v3',
    title: 'Garde-fous financiers, Circuit B & Licences Cloudflare V3',
    category: 'Sécurité & Conformité',
    summary:
      'L’application protège la trésorerie et applique strictement les règles AppForge V3 sans jamais stocker de secrets admin en clair.',
    steps: [
      'Validation manuelle des paiements : un paiement déclaré reste « en attente » jusqu’à confirmation par la Direction ou un Administrateur.',
      'Immuabilité des factures : une facture émise ne peut plus être modifiée ; toute régularisation passe par un Avoir traçable.',
      'Circuit B des projets : le passage à « Conception » exige l’acompte encaissé ; « Solde reçu » et l’émission d’une licence commerciale exigent le paiement complet net d’avoirs.',
      'Coffre Cloudflare V3 : vos jetons ADMIN_API_TOKEN / OWNER MASTER ne sont jamais enregistrés en clair dans le navigateur ou Firestore ; ils sont chiffrés localement (AES-GCM + PIN 4 chiffres + biométrie WebAuthn, effacement automatique après 5 échecs).',
    ],
    targetRoute: 'licences',
    actionLabel: 'Accéder aux Licences & Cloud V3',
  },
  {
    id: 'ai_backup',
    title: 'Assistant IA commercial & Sauvegardes (Download/Backup + Cloud)',
    category: 'IA & Sauvegardes',
    summary:
      'Conversez avec l’assistant IA (historique persistant et copie directe des réponses) et sécurisez vos données en local et dans Firebase.',
    steps: [
      'Ouvrez « Assistant IA » depuis la barre supérieure ou depuis un dossier (Conception guidée, Licences V3) : posez vos questions commerciales, techniques ou de rédaction et copiez chaque réponse en 1 clic.',
      'Toutes vos conversations IA sont archivées dans votre historique personnel et réouvrables à tout moment.',
      'Bouton « Sauvegarder » (Admin) : enregistre une copie instantanée dans le navigateur et exporte un fichier JSON dans votre dossier Backup (Download/Backup ou Téléchargements) en complément de la synchronisation temps réel Firebase Firestore.',
    ],
    targetRoute: 'admin',
    actionLabel: 'Gérer les sauvegardes et paramètres',
  },
];

export function GuideView({
  member,
  onNavigate,
}: {
  member: MemberRecord;
  onNavigate: (r: RouteId) => void;
}) {
  const [search, setSearch] = useState('');
  const term = search.trim().toLowerCase();

  const visibleTopics = useMemo(() => {
    if (!term) return TOPICS;
    return TOPICS.filter((t) =>
      [t.title, t.category, t.summary, ...t.steps].join(' ').toLowerCase().includes(term)
    );
  }, [term]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="max-w-2xl">
          <div className="flex items-center gap-2 text-xs font-semibold text-blue-600 dark:text-blue-400">
            <BookOpen className="h-4 w-4" />
            <span>Documentation intégrée · AppForge Studio Business Ultimate</span>
            <span className="rounded bg-blue-100 px-1.5 py-0.2 font-mono text-[10px] font-bold text-blue-700 dark:bg-blue-950 dark:text-blue-300">
              {APP_VERSION}
            </span>
          </div>
          <h2 className="mt-1 text-lg font-bold text-slate-900 dark:text-slate-100">
            Guide utilisateur & bonnes pratiques métier
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Connecté en tant que <strong>{member.name}</strong> ({member.role}). Retrouvez le parcours complet de commercialisation, la gestion des annexes cahier des charges, l’impression PDF, le partage WhatsApp/Messenger et vos droits d’accès.
          </p>
        </div>
        <SearchBar value={search} onChange={setSearch} placeholder="Rechercher dans le guide…" />
      </div>

      {/* Quick highlights */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { icon: Sparkles, title: 'Conception + IA', text: 'Pré-remplissage intelligent du cahier des charges et prompt prêt à copier.', route: 'conception' as RouteId },
          { icon: FileCheck2, title: 'Devis + Annexe CDC', text: 'Liaison directe du cahier des charges dans le PDF et le partage.', route: 'ventes' as RouteId },
          { icon: Printer, title: 'PDF multi-pages & Partage', text: 'Impression A4 complète, HTML autonome, WhatsApp, Messenger & Texte.', route: 'ventes' as RouteId },
          { icon: ShieldCheck, title: 'Règles V3 & Coffre PIN', text: 'Cloudflare D1 source de vérité, jeton chiffré par PIN 4 chiffres + biométrie.', route: 'licences' as RouteId },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.title}
              type="button"
              onClick={() => onNavigate(card.route)}
              className="rounded-xl border border-slate-200 bg-white p-4 text-left transition hover:border-blue-400 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-blue-600"
            >
              <Icon className="h-5 w-5 text-blue-600 dark:text-blue-400" />
              <div className="mt-2 text-sm font-semibold text-slate-900 dark:text-slate-100">{card.title}</div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{card.text}</p>
            </button>
          );
        })}
      </div>

      {/* Detailed Topics */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {visibleTopics.map((topic) => (
          <SectionCard
            key={topic.id}
            title={topic.title}
            subtitle={topic.category}
            action={
              topic.targetRoute && topic.actionLabel ? (
                <Button size="sm" variant="secondary" onClick={() => onNavigate(topic.targetRoute!)}>
                  Ouvrir <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              ) : undefined
            }
          >
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">{topic.summary}</p>
            <ol className="mt-3 space-y-1.5 border-t border-slate-100 pt-3 text-xs text-slate-700 dark:border-slate-800 dark:text-slate-300">
              {topic.steps.map((st) => (
                <li key={st} className="leading-relaxed">{st}</li>
              ))}
            </ol>
          </SectionCard>
        ))}
      </div>

      {/* Shortcuts & Icons Reference */}
      <SectionCard title="Raccourcis clavier & icônes rapides" subtitle="Gagnez du temps au quotidien">
        <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
          <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
            <Search className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
            <div>
              <div className="font-semibold text-slate-900 dark:text-slate-100">Ctrl+K / Cmd+K</div>
              <div className="text-slate-500 dark:text-slate-400">Recherche instantanée globale dans toute l’application.</div>
            </div>
          </div>
          <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
            <Share2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <div>
              <div className="font-semibold text-slate-900 dark:text-slate-100">Icône Partager</div>
              <div className="text-slate-500 dark:text-slate-400">Format court ou détaillé vers WhatsApp, Messenger (auto-copié), E-mail ou .txt.</div>
            </div>
          </div>
          <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
            <HardDrive className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
            <div>
              <div className="font-semibold text-slate-900 dark:text-slate-100">Bouton Sauvegarder</div>
              <div className="text-slate-500 dark:text-slate-400">Double sauvegarde locale navigateur + dossier Download/Backup.</div>
            </div>
          </div>
        </div>
      </SectionCard>

      {/* Live RBAC Permissions Matrix */}
      <SectionCard
        title="Matrice des droits par rôle (RBAC)"
        subtitle="R = Lecture seule · R/W = Lecture et écriture · — = Non autorisé"
        action={
          <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300">
            <KeyRound className="h-3.5 w-3.5" /> Votre rôle : {member.role}
          </span>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <tr>
                <th className="py-2 pr-3 font-medium">Module</th>
                {ROLES.map((r) => (
                  <th key={r} className={`px-2 py-2 text-center font-medium ${r === member.role ? 'text-blue-600 dark:text-blue-400 font-bold' : ''}`}>
                    {r}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {RESOURCES.map((res) => (
                <tr key={res} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="py-2 pr-3 font-medium text-slate-800 dark:text-slate-200">{RESOURCE_LABELS[res]}</td>
                  {ROLES.map((r) => {
                    const lvl = PERMS[r]?.[res];
                    return (
                      <td key={r} className="px-2 py-2 text-center font-mono">
                        {lvl === 'rw' ? (
                          <span className="font-semibold text-emerald-700 dark:text-emerald-400">R/W</span>
                        ) : lvl === 'r' ? (
                          <span className="text-sky-700 dark:text-sky-400">R</span>
                        ) : (
                          <span className="text-slate-300 dark:text-slate-700">—</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>
    </div>
  );
}
