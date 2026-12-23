import React, { useEffect, useState } from 'react';
import { Download, ExternalLink, Flame, FolderOpen, HardDrive, Plus, RefreshCw, RotateCcw, Trash2, Upload } from 'lucide-react';
import {
  can,
  CANONICAL_PRODUCT_ID,
  dateTimeFr,
  DISPLAY_APP_NAME,
  downloadTextFile,
  formatBytes,
  PERMS,
  RESOURCES,
  ROLES,
  validateBackupPayload,
  type ValidatedBackup,
} from '../domain/domain';
import {
  clearSavedBackupDirHandle,
  deleteLocalBrowserBackup,
  exportBackupToLocalAndDownloads,
  getAutoBackupEnabled,
  getSavedBackupDirHandle,
  listLocalBrowserBackups,
  pickDownloadBackupDirectory,
  saveLocalBrowserBackup,
  setAutoBackupEnabled,
  supportsDirectoryPicker,
  type LocalBackupSnapshot,
} from '../lib/backup';
import {
  FIREBASE_CONSOLE_URL,
  FIREBASE_DATABASE_ID,
  FIREBASE_PROJECT_ID,
  testConnection,
} from '../lib/firebase';
import type { CompanyConfig, MemberRecord, Role, UserAppearancePref, WorkspaceState } from '../types';
import { AppearanceControls } from './AppearancePanel';
import {
  Button,
  ConfirmModal,
  Field,
  Input,
  SectionCard,
  Select,
  StatusLabel,
  TabBar,
  Textarea,
} from './ui';

type AdminTab = 'entreprise' | 'apparence' | 'equipe' | 'permissions' | 'paiements' | 'sauvegarde' | 'apropos';

export function AdminView({
  state,
  member,
  appearance,
  onChangeAppearance,
  onSaveConfig,
  onAddInvite,
  onRemoveInvite,
  onUpdateMember,
  onImportBackup,
  onSeedDemo,
  notify,
}: {
  state: WorkspaceState;
  member: MemberRecord;
  appearance: UserAppearancePref;
  onChangeAppearance: (next: UserAppearancePref) => void;
  onSaveConfig: (next: CompanyConfig) => Promise<boolean>;
  onAddInvite: (d: { email: string; name: string; role: Role }) => Promise<boolean>;
  onRemoveInvite: (email: string) => Promise<void>;
  onUpdateMember: (target: MemberRecord, patch: { role: Role; active: boolean; name: string }) => Promise<boolean>;
  onImportBackup: (backup: ValidatedBackup) => Promise<boolean>;
  onSeedDemo: () => Promise<void>;
  notify: (text: string, kind?: 'ok' | 'err' | 'info') => void;
}) {
  const canWrite = can(member.role, 'admin', 'w');
  const [tab, setTab] = useState<AdminTab>('entreprise');
  const [fbTesting, setFbTesting] = useState(false);

  // Company form
  const [cfg, setCfg] = useState<CompanyConfig>({ ...state.config });
  const [savingCfg, setSavingCfg] = useState(false);

  // Payment modes
  const [newMode, setNewMode] = useState('');

  // Invite form
  const [invEmail, setInvEmail] = useState('');
  const [invName, setInvName] = useState('');
  const [invRole, setInvRole] = useState<Role>('Commercial');

  // Backup & local snapshots
  const [pendingBackup, setPendingBackup] = useState<ValidatedBackup | null>(null);
  const [confirmImport, setConfirmImport] = useState(false);
  const [confirmDemo, setConfirmDemo] = useState(false);
  const [localBackups, setLocalBackups] = useState<LocalBackupSnapshot[]>(() => listLocalBrowserBackups());
  const [autoBackup, setAutoBackup] = useState<boolean>(() => getAutoBackupEnabled());
  const [backupDirName, setBackupDirName] = useState<string | null>(null);
  const [exportBusy, setExportBusy] = useState(false);

  useEffect(() => {
    void getSavedBackupDirHandle().then((h) => {
      if (h?.name) setBackupDirName(h.name);
    });
  }, []);

  const handleSaveLocalAndDownloads = async () => {
    setExportBusy(true);
    try {
      const res = await exportBackupToLocalAndDownloads(state);
      setLocalBackups(listLocalBrowserBackups());
      if (res.delivery === 'directory') {
        notify(`Sauvegarde enregistrée localement et dans le dossier « ${res.folderName} » (${res.snapshot.filename}).`, 'ok');
      } else {
        notify(`Sauvegarde locale enregistrée + fichier « Backup-${res.snapshot.filename} » téléchargé.`, 'ok');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde locale.', 'err');
    } finally {
      setExportBusy(false);
    }
  };

  const handleSnapshotOnly = () => {
    const snap = saveLocalBrowserBackup(state);
    setLocalBackups(listLocalBrowserBackups());
    notify(`Instantané local enregistré (${snap.filename}).`, 'ok');
  };

  const handlePickBackupDir = async () => {
    try {
      const res = await pickDownloadBackupDirectory();
      if (res?.name) {
        setBackupDirName(res.name);
        notify(`Dossier cible enregistré : « ${res.name} ». Les prochains exports y seront écrits directement.`, 'ok');
      }
    } catch (err) {
      notify(
        err instanceof Error && err.name === 'AbortError'
          ? 'Sélection du dossier annulée.'
          : err instanceof Error
            ? err.message
            : 'Impossible de sélectionner le dossier dans cet environnement.',
        'info'
      );
    }
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const validated = validateBackupPayload(text);
      setPendingBackup(validated);
      notify(`Fichier validé (schéma v${validated.schemaVersion}). Vérifiez l’aperçu avant import.`, 'info');
    } catch (err) {
      setPendingBackup(null);
      notify(err instanceof Error ? err.message : 'Sauvegarde invalide.', 'err');
    }
  };

  const togglePaymentMode = async (mode: string) => {
    const isDisabled = state.config.disabledPaymentModes.includes(mode);
    const nextDisabled = isDisabled
      ? state.config.disabledPaymentModes.filter((m) => m !== mode)
      : [...state.config.disabledPaymentModes, mode];
    const ok = await onSaveConfig({ ...state.config, disabledPaymentModes: nextDisabled });
    if (ok) setCfg((prev) => ({ ...prev, disabledPaymentModes: nextDisabled }));
  };

  const addPaymentMode = async () => {
    const clean = newMode.trim();
    if (!clean) return;
    if (state.config.paymentModes.some((m) => m.toLowerCase() === clean.toLowerCase())) {
      notify('Ce mode de paiement existe déjà.', 'err');
      return;
    }
    const nextModes = [...state.config.paymentModes, clean];
    const ok = await onSaveConfig({ ...state.config, paymentModes: nextModes });
    if (ok) {
      setCfg((prev) => ({ ...prev, paymentModes: nextModes }));
      setNewMode('');
    }
  };

  return (
    <div className="space-y-4">
      <TabBar
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'entreprise', label: 'Entreprise & Worker V3' },
          { id: 'apparence', label: 'Thème, Police & Firebase' },
          { id: 'equipe', label: 'Équipe & invitations', count: state.members.length },
          { id: 'permissions', label: 'Matrice des droits' },
          { id: 'paiements', label: 'Modes & compteurs' },
          { id: 'sauvegarde', label: 'Sauvegardes & migration', count: localBackups.length },
          { id: 'apropos', label: 'Guide & Diagnostic' },
        ]}
      />

      {tab === 'entreprise' && (
        <SectionCard title="Paramètres de l’entreprise" subtitle="Identité affichée sur les devis, factures, reçus et certificats de licence.">
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              setSavingCfg(true);
              await onSaveConfig({
                ...cfg,
                paymentModes: state.config.paymentModes,
                disabledPaymentModes: state.config.disabledPaymentModes,
              });
              setSavingCfg(false);
            }}
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Nom de l’entreprise">
                <Input value={cfg.name} disabled={!canWrite} onChange={(e) => setCfg({ ...cfg, name: e.target.value })} required />
              </Field>
              <Field label="NIF">
                <Input value={cfg.nif} disabled={!canWrite} onChange={(e) => setCfg({ ...cfg, nif: e.target.value })} />
              </Field>
              <Field label="STAT">
                <Input value={cfg.stat} disabled={!canWrite} onChange={(e) => setCfg({ ...cfg, stat: e.target.value })} />
              </Field>
              <Field label="Téléphone">
                <Input value={cfg.phone} disabled={!canWrite} onChange={(e) => setCfg({ ...cfg, phone: e.target.value })} />
              </Field>
              <Field label="E-mail">
                <Input type="email" value={cfg.email} disabled={!canWrite} onChange={(e) => setCfg({ ...cfg, email: e.target.value })} />
              </Field>
              <Field label="Devise">
                <Input value={cfg.currency} disabled={!canWrite} onChange={(e) => setCfg({ ...cfg, currency: e.target.value })} />
              </Field>
              <Field label="TVA par défaut (%)">
                <Input type="number" step="0.1" min="0" max="100" value={cfg.taxRate} disabled={!canWrite} onChange={(e) => setCfg({ ...cfg, taxRate: Number(e.target.value) })} />
              </Field>
              <Field label="Acompte par défaut (%)">
                <Input type="number" step="1" min="0" max="100" value={cfg.defaultDepositPct} disabled={!canWrite} onChange={(e) => setCfg({ ...cfg, defaultDepositPct: Number(e.target.value) })} />
              </Field>
              <Field label="Validité devis (jours)">
                <Input type="number" step="1" min="1" max="365" value={cfg.quoteValidityDays} disabled={!canWrite} onChange={(e) => setCfg({ ...cfg, quoteValidityDays: Number(e.target.value) })} />
              </Field>
              <Field label="Préfixe licence locale">
                <Input value={cfg.licensePrefix} disabled={!canWrite} onChange={(e) => setCfg({ ...cfg, licensePrefix: e.target.value.toUpperCase() })} />
              </Field>
              <Field label="URL Worker Cloudflare V3" className="sm:col-span-2">
                <Input value={cfg.workerUrl} disabled={!canWrite} onChange={(e) => setCfg({ ...cfg, workerUrl: e.target.value })} placeholder="https://appforge-license-api...workers.dev" />
              </Field>
            </div>
            <Field label="Adresse">
              <Input value={cfg.address} disabled={!canWrite} onChange={(e) => setCfg({ ...cfg, address: e.target.value })} />
            </Field>
            <Field label="Conditions de paiement par défaut">
              <Textarea rows={2} value={cfg.defaultPaymentTerms} disabled={!canWrite} onChange={(e) => setCfg({ ...cfg, defaultPaymentTerms: e.target.value })} />
            </Field>
            {canWrite && (
              <div className="flex justify-end">
                <Button type="submit" variant="primary" disabled={savingCfg}>Enregistrer les paramètres</Button>
              </div>
            )}
          </form>
        </SectionCard>
      )}

      {tab === 'apparence' && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <SectionCard
            title="Personnalisation thème & police"
            subtitle="Vos préférences d’affichage sont appliquées immédiatement et synchronisées dans votre profil Firebase."
          >
            <AppearanceControls pref={appearance} onChange={onChangeAppearance} />
          </SectionCard>

          <SectionCard
            title="Intégration Firebase (Firestore & Auth)"
            subtitle="Base de données temps réel sécurisée pour votre suite commerciale, vos préférences et votre historique IA."
            action={
              <Button
                size="sm"
                variant="secondary"
                disabled={fbTesting}
                onClick={async () => {
                  setFbTesting(true);
                  try {
                    await testConnection();
                    notify('Connexion Firebase Firestore vérifiée.', 'ok');
                  } catch {
                    notify('Erreur lors de la vérification Firebase.', 'err');
                  } finally {
                    setFbTesting(false);
                  }
                }}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${fbTesting ? 'animate-spin' : ''}`} /> Tester Firebase
              </Button>
            }
          >
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-1 gap-2 rounded-xl border border-amber-200/80 bg-amber-50/50 p-3.5 dark:border-amber-900/50 dark:bg-amber-950/20">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                    <Flame className="h-4 w-4 text-amber-600" /> Projet Firebase actif
                  </span>
                  <StatusLabel label="Actif" />
                </div>
                <div className="grid grid-cols-1 gap-1.5 pt-1 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                  <div>Projet : <span className="font-semibold">{FIREBASE_PROJECT_ID}</span></div>
                  <div className="truncate">Base : <span className="font-semibold">{FIREBASE_DATABASE_ID}</span></div>
                  <div>Compte connecté : <span className="font-semibold">{member.email}</span> ({member.role})</div>
                </div>
              </div>

              <div className="space-y-1.5 text-slate-600 dark:text-slate-300">
                <div className="font-semibold text-slate-800 dark:text-slate-200">Collections synchronisées dans Firebase :</div>
                <p>
                  Clients ({state.clients.length}) · Prospects ({state.leads.length}) · Conceptions ({state.blueprints.length}) · Produits ({state.products.length}) · Devis & Factures ({state.quotes.length + state.invoices.length}) · Projets ({state.projects.length}) · Licences miroirs ({state.licenses.length}) · Historique IA & Préférences utilisateur.
                </p>
              </div>

              <div className="pt-1">
                <a
                  href={FIREBASE_CONSOLE_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <ExternalLink className="h-3.5 w-3.5" /> Ouvrir la Console Firebase
                </a>
              </div>
            </div>
          </SectionCard>
        </div>
      )}

      {tab === 'equipe' && (
        <div className="space-y-4">
          <SectionCard title="Membres actifs" subtitle="Chaque membre se connecte avec son compte Google vérifié.">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Nom</th>
                    <th className="py-2 px-3 font-medium">E-mail</th>
                    <th className="py-2 px-3 font-medium">Profil</th>
                    <th className="py-2 px-3 font-medium">Statut</th>
                    {canWrite && <th className="py-2 pl-3 text-right font-medium">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {state.members.map((m) => (
                    <tr key={m.uid}>
                      <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-slate-100">{m.name}</td>
                      <td className="py-2.5 px-3 font-mono text-xs text-slate-600 dark:text-slate-400">{m.email}</td>
                      <td className="py-2.5 px-3">
                        {canWrite && m.uid !== member.uid ? (
                          <Select
                            value={m.role}
                            onChange={(e) => void onUpdateMember(m, { name: m.name, role: e.target.value as Role, active: m.active })}
                            className="max-w-[200px] py-1 text-xs"
                          >
                            {ROLES.map((r) => (
                              <option key={r} value={r}>{r}</option>
                            ))}
                          </Select>
                        ) : (
                          <span className="text-xs text-slate-700 dark:text-slate-300">{m.role}</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <StatusLabel label={m.active ? 'actif' : 'inactif'} />
                      </td>
                      {canWrite && (
                        <td className="py-2.5 pl-3 text-right">
                          {m.uid !== member.uid && (
                            <Button
                              size="sm"
                              variant={m.active ? 'danger' : 'secondary'}
                              onClick={() => void onUpdateMember(m, { name: m.name, role: m.role, active: !m.active })}
                            >
                              {m.active ? 'Désactiver' : 'Réactiver'}
                            </Button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionCard>

          {canWrite && (
            <SectionCard title="Invitations pré-autorisées" subtitle="Autorisez une adresse e-mail Google avant sa première connexion.">
              <form
                className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-4"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const ok = await onAddInvite({ email: invEmail, name: invName, role: invRole });
                  if (ok) {
                    setInvEmail('');
                    setInvName('');
                  }
                }}
              >
                <Input placeholder="Nom complet" value={invName} onChange={(e) => setInvName(e.target.value)} required />
                <Input type="email" placeholder="adresse@gmail.com" value={invEmail} onChange={(e) => setInvEmail(e.target.value)} required />
                <Select value={invRole} onChange={(e) => setInvRole(e.target.value as Role)}>
                  {ROLES.map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </Select>
                <Button type="submit" variant="primary">
                  <Plus className="h-4 w-4" /> Autoriser
                </Button>
              </form>
              {state.invites.length === 0 ? (
                <p className="text-xs text-slate-500">Aucune invitation en attente.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {state.invites.map((inv) => (
                    <div key={inv.email} className="flex items-center justify-between py-2 text-xs">
                      <div>
                        <span className="font-medium text-slate-800 dark:text-slate-200">{inv.name}</span>
                        <span className="ml-2 font-mono text-slate-500">{inv.email}</span>
                        <span className="ml-2 text-slate-500">→ {inv.role}</span>
                      </div>
                      <Button size="sm" variant="ghost" onClick={() => void onRemoveInvite(inv.email)}>
                        <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </SectionCard>
          )}
        </div>
      )}

      {tab === 'permissions' && (
        <SectionCard title="Matrice RBAC des 7 profils" subtitle="Appliquée à la fois dans l’interface et dans les règles de sécurité de la base de données.">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                <tr>
                  <th className="py-2 pr-3 font-medium">Ressource</th>
                  {ROLES.map((r) => (
                    <th key={r} className="py-2 px-2 text-center font-medium whitespace-nowrap">{r}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {RESOURCES.map((res) => (
                  <tr key={res}>
                    <td className="py-2 pr-3 font-mono font-medium text-slate-800 dark:text-slate-200">{res}</td>
                    {ROLES.map((r) => {
                      const p = PERMS[r][res] || '';
                      return (
                        <td
                          key={r}
                          className={`py-2 px-2 text-center font-mono ${
                            p === 'rw'
                              ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                              : p === 'r'
                                ? 'text-blue-700 dark:text-blue-400'
                                : 'text-slate-300 dark:text-slate-700'
                          }`}
                        >
                          {p === 'rw' ? 'L/É' : p === 'r' ? 'L' : '—'}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>
      )}

      {tab === 'paiements' && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <SectionCard title="Modes de paiement" subtitle="Les modes désactivés ne sont plus proposés lors d’une nouvelle déclaration.">
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {state.config.paymentModes.map((mode) => {
                const disabled = state.config.disabledPaymentModes.includes(mode);
                return (
                  <div key={mode} className="flex items-center justify-between py-2.5 text-sm">
                    <span className={disabled ? 'text-slate-400 line-through' : 'text-slate-800 dark:text-slate-200'}>{mode}</span>
                    {canWrite && (
                      <Button size="sm" variant="secondary" onClick={() => void togglePaymentMode(mode)}>
                        {disabled ? 'Réactiver' : 'Désactiver'}
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
            {canWrite && (
              <div className="mt-4 flex gap-2">
                <Input value={newMode} onChange={(e) => setNewMode(e.target.value)} placeholder="Ex. Orange Money, Chèque…" />
                <Button variant="primary" onClick={() => void addPaymentMode()}>Ajouter</Button>
              </div>
            )}
          </SectionCard>

          <SectionCard title="Compteurs de numérotation annuelle" subtitle="Incrémentés de façon atomique pour éviter tout doublon.">
            {Object.keys(state.counters).length === 0 ? (
              <p className="text-xs text-slate-500">Aucun compteur initialisé.</p>
            ) : (
              <div className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
                {Object.entries(state.counters)
                  .sort(([a], [b]) => a.localeCompare(b))
                  .map(([k, v]) => (
                    <div key={k} className="flex justify-between py-2">
                      <span className="font-mono text-slate-700 dark:text-slate-300">{k}</span>
                      <span className="font-mono font-semibold tabular-nums">{v}</span>
                    </div>
                  ))}
              </div>
            )}
          </SectionCard>
        </div>
      )}

      {tab === 'sauvegarde' && (
        <div className="space-y-4">
          <SectionCard
            title="Sauvegarde locale & dossier Download/Backup"
            subtitle="Conserve jusqu’à 5 instantanés locaux dans le navigateur et exporte vos sauvegardes JSON vers votre dossier Download/Backup."
            action={
              <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={autoBackup}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setAutoBackup(next);
                    setAutoBackupEnabled(next);
                    notify(next ? 'Sauvegarde locale automatique activée.' : 'Sauvegarde locale automatique désactivée.', 'info');
                  }}
                />
                <span>Instantané auto à l’actualisation</span>
              </label>
            }
          >
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="primary" disabled={exportBusy} onClick={() => void handleSaveLocalAndDownloads()}>
                <Download className="h-4 w-4" /> Sauvegarder localement + Download/Backup
              </Button>
              <Button variant="secondary" onClick={handleSnapshotOnly}>
                <HardDrive className="h-4 w-4" /> Instantané navigateur
              </Button>
              {supportsDirectoryPicker() && (
                <Button variant="secondary" onClick={() => void handlePickBackupDir()}>
                  <FolderOpen className="h-4 w-4" /> {backupDirName ? `Dossier : ${backupDirName}` : 'Choisir dossier Download/Backup'}
                </Button>
              )}
              {backupDirName && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    await clearSavedBackupDirHandle();
                    setBackupDirName(null);
                    notify('Dossier cible déconnecté (retour au téléchargement navigateur).', 'info');
                  }}
                >
                  Déconnecter dossier
                </Button>
              )}
            </div>

            <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
              {backupDirName
                ? `Dossier cible mémorisé : « ${backupDirName} ». Les sauvegardes y seront enregistrées directement si votre navigateur maintient l’autorisation, sinon téléchargées dans Téléchargements.`
                : 'Sans sélection directe de dossier (ou dans un aperçu intégré), le navigateur télécharge automatiquement le fichier préfixé Backup- dans votre dossier Téléchargements pour le classer dans Download/Backup.'}
            </p>

            <div className="mt-4">
              <div className="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                Instantanés locaux enregistrés ({localBackups.length}/5)
              </div>
              {localBackups.length === 0 ? (
                <p className="rounded-lg border border-dashed border-slate-200 px-3 py-4 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  Aucun instantané local enregistré pour l’instant. Cliquez sur « Sauvegarder localement + Download/Backup » pour créer votre premier point de restauration.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                  {localBackups.map((snap) => (
                    <div key={snap.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs">
                      <div className="min-w-0">
                        <div className="font-mono font-medium text-slate-900 dark:text-slate-100">{snap.filename}</div>
                        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          {dateTimeFr(snap.createdAt)} · {formatBytes(snap.sizeBytes)} · {snap.summary.clients} client(s) ·{' '}
                          {snap.summary.products} produit(s) · {snap.summary.quotes} devis · {snap.summary.invoices} facture(s) ·{' '}
                          {snap.summary.licenses} licence(s)
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            downloadTextFile(`Backup-${snap.filename}`, snap.json, 'application/json');
                            notify(`Téléchargement de Backup-${snap.filename} lancé.`, 'ok');
                          }}
                        >
                          <Download className="h-3.5 w-3.5" /> Télécharger
                        </Button>
                        {canWrite && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              try {
                                const validated = validateBackupPayload(snap.json);
                                setPendingBackup(validated);
                                notify(`Instantané « ${snap.filename} » prêt pour restauration.`, 'info');
                              } catch (err) {
                                notify(err instanceof Error ? err.message : 'Instantané invalide.', 'err');
                              }
                            }}
                          >
                            <RotateCcw className="h-3.5 w-3.5" /> Restaurer
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setLocalBackups(deleteLocalBrowserBackup(snap.id));
                            notify('Instantané local supprimé.', 'info');
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </SectionCard>

          <SectionCard
            title="Importation & migration JSON"
            subtitle="Compatible avec les sauvegardes Phase 1 (asu_v1, schéma 1) et le format actuel (schéma 2)."
          >
            <div className="flex flex-wrap gap-2">
              {canWrite && (
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800">
                  <Upload className="h-4 w-4" /> Importer JSON…
                  <input type="file" accept="application/json,.json" className="hidden" onChange={(e) => void handleFilePick(e)} />
                </label>
              )}
              {canWrite && (
                <Button variant="secondary" onClick={() => setConfirmDemo(true)}>
                  Charger données [Démo]
                </Button>
              )}
              <a
                href={FIREBASE_CONSOLE_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <ExternalLink className="h-4 w-4" /> Console Firebase
              </a>
            </div>

            {pendingBackup && (
              <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-xs dark:border-amber-800 dark:bg-amber-950/30">
                <div className="font-semibold text-amber-900 dark:text-amber-200">
                  Aperçu de l’import — schéma v{pendingBackup.schemaVersion}
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2 font-mono sm:grid-cols-4">
                  <span>Clients : {pendingBackup.clients.length}</span>
                  <span>Prospects : {pendingBackup.leads.length}</span>
                  <span>Produits : {pendingBackup.products.length}</span>
                  <span>Devis : {pendingBackup.quotes.length}</span>
                  <span>Commandes : {pendingBackup.orders.length}</span>
                  <span>Factures : {pendingBackup.invoices.length}</span>
                  <span>Paiements : {pendingBackup.payments.length}</span>
                  <span>Projets : {pendingBackup.projects.length}</span>
                  <span>Licences : {pendingBackup.licenses.length}</span>
                  <span>Conceptions : {pendingBackup.blueprints.length}</span>
                </div>
                {pendingBackup.warnings.map((w, i) => (
                  <p key={i} className="mt-2 text-amber-800 dark:text-amber-300">• {w}</p>
                ))}
                <div className="mt-3 flex gap-2">
                  <Button variant="primary" size="sm" onClick={() => setConfirmImport(true)}>
                    Confirmer l’importation
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => setPendingBackup(null)}>
                    Annuler
                  </Button>
                </div>
              </div>
            )}
          </SectionCard>
        </div>
      )}

      {tab === 'apropos' && (
        <div className="space-y-4">
          <SectionCard
            title={DISPLAY_APP_NAME}
            subtitle={`Product ID technique : ${CANONICAL_PRODUCT_ID} · Worker V3 central · Made in Madagascar`}
          >
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="space-y-2 text-xs text-slate-600 dark:text-slate-300">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Guide & FAQ</h3>
                <p><strong>Essai :</strong> la durée et l’expiration sont toujours calculées à partir des horodatages renvoyés par le Worker V3 (<code className="font-mono">startedAt</code> / <code className="font-mono">expiresAt</code>).</p>
                <p><strong>Licences & Cloud :</strong> Cloudflare D1 reste l’autorité unique pour l’activation, la révocation et les droits Cloud/R2. Les jetons d’administration restent uniquement en mémoire d’onglet.</p>
                <p><strong>Collaboration Workspace :</strong> la console configure les politiques par produit. Chaque application cliente doit également intégrer son propre parcours Workspace pour les utilisateurs finaux.</p>
                <p><strong>Livraisons guidées :</strong> chaque livraison suit les 8 étapes (Préparation → Contrôle technique → Tests fonctionnels → Validation interne → Validation client → Mise à disposition → Réception → Archivage).</p>
                <p><strong>Confidentialité :</strong> les codes de licence bruts et mots de passe ne sont jamais stockés dans la base métier. Les paiements déclarés restent en attente jusqu’à validation manuelle.</p>
              </div>
              <div>
                <h3 className="mb-2 text-sm font-semibold text-slate-900 dark:text-slate-100">Diagnostic (sans secret)</h3>
                <pre className="max-h-56 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] text-slate-700 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-200">
{JSON.stringify({
  application: DISPLAY_APP_NAME,
  productId: CANONICAL_PRODUCT_ID,
  workerUrl: state.config.workerUrl,
  currency: state.config.currency,
  clients: state.clients.length,
  products: state.products.length,
  licenses: state.licenses.length,
  projects: state.projects.length,
  online: typeof navigator !== 'undefined' ? navigator.onLine : true,
  role: member.role,
}, null, 2)}
                </pre>
                <div className="mt-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      const text = JSON.stringify({
                        application: DISPLAY_APP_NAME,
                        productId: CANONICAL_PRODUCT_ID,
                        workerUrl: state.config.workerUrl,
                        role: member.role,
                        clients: state.clients.length,
                        products: state.products.length,
                        licenses: state.licenses.length,
                      }, null, 2);
                      void navigator.clipboard?.writeText(text);
                      notify('Diagnostic copié.', 'ok');
                    }}
                  >
                    Copier le diagnostic
                  </Button>
                </div>
              </div>
            </div>
          </SectionCard>
        </div>
      )}

      <ConfirmModal
        open={confirmImport}
        title="Importer la sauvegarde ?"
        message="Les enregistrements présents dans le fichier seront écrits dans la base. Les paiements importés démarrent en attente pour revalidation manuelle."
        confirmLabel="Importer maintenant"
        onCancel={() => setConfirmImport(false)}
        onConfirm={async () => {
          setConfirmImport(false);
          if (!pendingBackup) return;
          const ok = await onImportBackup(pendingBackup);
          if (ok) setPendingBackup(null);
        }}
      />

      <ConfirmModal
        open={confirmDemo}
        title="Charger des données de démonstration ?"
        message="Ajoute quelques dossiers marqués [Démo] (clients, produit, devis, commande, factures, paiements et projet) sans écraser vos données existantes."
        confirmLabel="Charger [Démo]"
        onCancel={() => setConfirmDemo(false)}
        onConfirm={async () => {
          setConfirmDemo(false);
          await onSeedDemo();
        }}
      />
    </div>
  );
}
