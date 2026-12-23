import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  Copy,
  Download,
  Fingerprint,
  KeyRound,
  Lock,
  Mail,
  MessageSquare,
  Plus,
  Printer,
  RefreshCw,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
} from 'lucide-react';
import {
  auditV3Compliance,
  buildCsv,
  can,
  CANONICAL_PRODUCT_ID,
  dateFr,
  DEFAULT_LICENSE_CLOUD_BYTES,
  DEFAULT_LICENSE_REQUESTS_DAY,
  DEFAULT_TRIAL_CLOUD_BYTES,
  DEFAULT_TRIAL_REQUESTS_DAY,
  downloadTextFile,
  formatBytes,
  inactiveClients,
  isLicenseExpiredDate,
  isLicenseExpiring,
  isValidPin4,
  LICENSE_MODE_LABELS,
  LICENSE_MODES,
  LICENSE_PLAN_LABELS,
  LICENSE_PLANS,
  trialDurationLabel,
  validateLicenseEmission,
  validateProductPolicy,
} from '../domain/domain';
import {
  checkWorkerPublic,
  createCfApp,
  createCfLicense,
  fetchCfAppPolicy,
  fetchCfApps,
  fetchCfLicenseCloud,
  fetchCfLicenses,
  fetchCfTrials,
  fetchCfUsageAndQuotas,
  revokeCfLicense,
  updateCfAppPolicy,
  updateCfLicenseCloud,
} from '../lib/cloudflare';
import {
  disableBiometricForVault,
  enableBiometricForVault,
  forgetVault,
  getBiometricCapabilities,
  getVaultMeta,
  saveVaultWithPin,
  unlockVaultWithBiometric,
  unlockVaultWithPin,
  type BiometricCapabilities,
  type VaultMeta,
  type VaultSecretPayload,
} from '../lib/vault';
import type {
  CfApp,
  CfAppPolicy,
  CfCloudEntitlements,
  CfLicense,
  CfSession,
  CfTrial,
  LicenseMode,
  LicensePlan,
  LicenseRecord,
  MemberRecord,
  WorkspaceState,
} from '../types';
import {
  Button,
  ConfirmModal,
  EmptyState,
  Field,
  Input,
  KpiCard,
  Modal,
  SearchBar,
  SectionCard,
  Select,
  StatusLabel,
  TabBar,
  Textarea,
} from './ui';

export function LicensesView({
  state,
  member,
  cfSession,
  onCfSessionChange,
  onSaveWorkerUrl,
  onCreateLocalLicense,
  onUpdateLocalLicense,
  onPrintLicense,
  onShareLicense,
  onOpenAssistant,
  notify,
}: {
  state: WorkspaceState;
  member: MemberRecord;
  cfSession: CfSession;
  onCfSessionChange: (next: CfSession) => void;
  onSaveWorkerUrl?: (url: string) => Promise<boolean>;
  onCreateLocalLicense: (d: {
    productId: string;
    clientId: string;
    orderId?: string;
    invoiceId?: string;
    paymentReference?: string;
    cfLicenseId?: string;
    type: LicensePlan;
    licenseMode: LicenseMode;
    maxDevices: string;
    cloudEnabled: boolean;
    cloudQuotaBytes: string;
    cloudRequestsDay: string;
    workerSynced?: boolean;
    notes?: string;
  }) => Promise<boolean>;
  onUpdateLocalLicense: (
    id: string,
    patch: Partial<Pick<LicenseRecord, 'status' | 'expiresAt' | 'maxDevices' | 'cloudEnabled' | 'cloudQuotaBytes' | 'cloudRequestsDay' | 'revokeReason' | 'notes'>>,
    comment: string
  ) => Promise<boolean>;
  onPrintLicense: (lic: LicenseRecord) => void;
  onShareLicense?: (lic: LicenseRecord) => void;
  onOpenAssistant?: (initialPrompt: string) => void;
  notify: (text: string, kind?: 'ok' | 'err' | 'info') => void;
}) {
  const canWrite = can(member.role, 'licences', 'w');
  const [tab, setTab] = useState<'dossiers' | 'cf_licenses' | 'cf_policies' | 'cf_trials' | 'renewals' | 'rules'>('dossiers');
  const [q, setQ] = useState('');
  const [licStatusFilter, setLicStatusFilter] = useState('tous');
  const [licModeFilter, setLicModeFilter] = useState('tous');
  const [licPlanFilter, setLicPlanFilter] = useState('tous');
  const [licCloudFilter, setLicCloudFilter] = useState<'tous' | 'cloud' | 'local' | 'expiring'>('tous');
  const [licSort, setLicSort] = useState<'recent' | 'expiry_asc' | 'devices_desc' | 'client'>('recent');

  // Public worker probe
  const [probeBusy, setProbeBusy] = useState(false);
  const [probeResult, setProbeResult] = useState<{
    healthOk: boolean;
    healthStatus: number;
    service?: string;
    serverTime?: string;
    configOk: boolean;
    configStatus: number;
    protocol?: string;
    publicKeyPreview?: string;
  } | null>(null);

  // Live Cloudflare D1 data (never fabricated!)
  const [cfApps, setCfApps] = useState<CfApp[]>([]);
  const [cfLicenses, setCfLicenses] = useState<CfLicense[]>([]);
  const [cfTrials, setCfTrials] = useState<CfTrial[]>([]);
  const [cfUsage, setCfUsage] = useState<{ usage: unknown; quotas: unknown } | null>(null);
  const [cfBusy, setCfBusy] = useState(false);
  const [cfFilterProduct, setCfFilterProduct] = useState('');

  // Modals & Encrypted Vault state
  const [newLocalOpen, setNewLocalOpen] = useState(false);
  const [newCfLicenseOpen, setNewCfLicenseOpen] = useState(false);
  const [issuedCodeModal, setIssuedCodeModal] = useState<{ code: string; customer: string; productId: string; mode: string; plan: string } | null>(null);
  const [cloudQuotaModal, setCloudQuotaModal] = useState<{ cfId: string; label: string; data: CfCloudEntitlements } | null>(null);
  const [revokeModal, setRevokeModal] = useState<{ kind: 'local' | 'cf'; id: string; label: string } | null>(null);
  const [policyEdit, setPolicyEdit] = useState<CfAppPolicy | null>(null);
  const [newCfAppOpen, setNewCfAppOpen] = useState(false);
  const [localDetail, setLocalDetail] = useState<LicenseRecord | null>(null);

  const [vaultMeta, setVaultMeta] = useState<VaultMeta>(() => getVaultMeta(member.uid));
  const [bioCaps, setBioCaps] = useState<BiometricCapabilities>({
    webAuthnSupported: false,
    platformAvailable: false,
    cryptoSupported: false,
    indexedDbSupported: false,
    ready: false,
  });
  const [unlockPin, setUnlockPin] = useState('');
  const [vaultBusy, setVaultBusy] = useState(false);
  const [saveVaultOpen, setSaveVaultOpen] = useState(false);
  const [confirmForgetOpen, setConfirmForgetOpen] = useState(false);

  useEffect(() => {
    setVaultMeta(getVaultMeta(member.uid));
    void getBiometricCapabilities().then(setBioCaps);
  }, [member.uid]);

  const workerConnected =
    (cfSession.mode === 'bearer' && cfSession.bearerToken.trim().length > 0) ||
    (cfSession.mode === 'owner_master' && cfSession.ownerToken.trim().length > 0 && cfSession.installationId.trim().length > 0);

  const v3Checks = useMemo(() => auditV3Compliance(state), [state]);

  const runProbe = async () => {
    setProbeBusy(true);
    try {
      const res = await checkWorkerPublic(cfSession.workerUrl);
      setProbeResult(res);
      notify(res.healthOk ? 'Worker Cloudflare joignable.' : `Worker répond HTTP ${res.healthStatus}.`, res.healthOk ? 'ok' : 'err');
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Erreur de connexion Worker.', 'err');
    } finally {
      setProbeBusy(false);
    }
  };

  const loadCfApps = async (sessionOverride?: CfSession) => {
    const sess = sessionOverride || cfSession;
    setCfBusy(true);
    try {
      const apps = await fetchCfApps(sess);
      setCfApps(apps);
      notify(`${apps.length} application(s) lue(s) depuis Cloudflare D1.`, 'ok');
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Erreur Worker.', 'err');
    } finally {
      setCfBusy(false);
    }
  };

  const loadCfLicenses = async (prodFilter = cfFilterProduct, sessionOverride?: CfSession) => {
    const sess = sessionOverride || cfSession;
    setCfBusy(true);
    try {
      const lics = await fetchCfLicenses(sess, prodFilter || undefined);
      setCfLicenses(lics);
      notify(`${lics.length} licence(s) lue(s) depuis Cloudflare D1.`, 'ok');
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Erreur Worker.', 'err');
    } finally {
      setCfBusy(false);
    }
  };

  const loadCfTrialsAndUsage = async () => {
    setCfBusy(true);
    try {
      const [trials, usage] = await Promise.all([
        fetchCfTrials(cfSession),
        fetchCfUsageAndQuotas(cfSession),
      ]);
      setCfTrials(trials);
      setCfUsage(usage);
      notify('Essais 7 jours et quotas chargés depuis Cloudflare D1.', 'ok');
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Erreur Worker.', 'err');
    } finally {
      setCfBusy(false);
    }
  };

  const applyUnlockedSecret = async (payload: VaultSecretPayload) => {
    const nextSession: CfSession = {
      mode: payload.mode,
      bearerToken: payload.bearerToken,
      ownerToken: payload.ownerToken,
      installationId: payload.installationId,
      workerUrl: payload.workerUrl || cfSession.workerUrl,
    };
    onCfSessionChange(nextSession);
    setUnlockPin('');
    setVaultMeta(getVaultMeta(member.uid));
    await loadCfApps(nextSession);
    await loadCfLicenses(cfFilterProduct, nextSession);
  };

  const handlePinUnlock = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!isValidPin4(unlockPin)) {
      notify('Saisissez votre code PIN à 4 chiffres.', 'err');
      return;
    }
    setVaultBusy(true);
    try {
      const payload = await unlockVaultWithPin(member.uid, unlockPin);
      notify('Coffre déverrouillé par code PIN.', 'ok');
      await applyUnlockedSecret(payload);
    } catch (err) {
      setUnlockPin('');
      setVaultMeta(getVaultMeta(member.uid));
      notify(err instanceof Error ? err.message : 'Impossible de déverrouiller le coffre.', 'err');
    } finally {
      setVaultBusy(false);
    }
  };

  const handleBiometricUnlock = async () => {
    setVaultBusy(true);
    try {
      const payload = await unlockVaultWithBiometric(member.uid);
      notify('Coffre déverrouillé par biométrie.', 'ok');
      await applyUnlockedSecret(payload);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Échec du déverrouillage biométrique.', 'err');
    } finally {
      setVaultBusy(false);
    }
  };

  const handleLockOnly = () => {
    onCfSessionChange({ ...cfSession, mode: vaultMeta.mode || 'bearer', bearerToken: '', ownerToken: '', installationId: '' });
    setCfApps([]);
    setCfLicenses([]);
    setCfTrials([]);
    setCfUsage(null);
    setUnlockPin('');
    notify('Session Cloudflare verrouillée en mémoire. Le jeton reste chiffré sur cet appareil.', 'info');
  };

  const handleForgetToken = async () => {
    setConfirmForgetOpen(false);
    await forgetVault(member.uid);
    setVaultMeta(getVaultMeta(member.uid));
    onCfSessionChange({ ...cfSession, mode: 'bearer', bearerToken: '', ownerToken: '', installationId: '' });
    setCfApps([]);
    setCfLicenses([]);
    setCfTrials([]);
    setCfUsage(null);
    setUnlockPin('');
    notify('Jeton oublié et effacé définitivement de cet appareil.', 'info');
  };

  const handleToggleBiometric = async () => {
    if (!workerConnected || (cfSession.mode !== 'bearer' && cfSession.mode !== 'owner_master')) {
      notify('Déverrouillez d’abord le jeton pour modifier la biométrie.', 'err');
      return;
    }
    setVaultBusy(true);
    try {
      if (vaultMeta.hasBiometric) {
        const nextMeta = await disableBiometricForVault(member.uid);
        setVaultMeta(nextMeta);
        notify('Déverrouillage biométrique retiré.', 'info');
      } else {
        const payload: VaultSecretPayload = {
          mode: cfSession.mode,
          bearerToken: cfSession.bearerToken.trim(),
          ownerToken: cfSession.ownerToken.trim(),
          installationId: cfSession.installationId.trim(),
          workerUrl: cfSession.workerUrl.trim(),
        };
        const nextMeta = await enableBiometricForVault(member.uid, payload, {
          email: member.email,
          name: member.name,
        });
        setVaultMeta(nextMeta);
        notify('Sécurité biométrique activée pour ce jeton.', 'ok');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Action biométrique impossible.', 'err');
    } finally {
      setVaultBusy(false);
    }
  };

  const openPolicyEditor = async (productId: string) => {
    setCfBusy(true);
    try {
      const policy = await fetchCfAppPolicy(cfSession, productId);
      setPolicyEdit(policy);
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Impossible de lire la politique produit.', 'err');
    } finally {
      setCfBusy(false);
    }
  };

  const openCloudQuotaModal = async (lic: CfLicense) => {
    setCfBusy(true);
    try {
      const data = await fetchCfLicenseCloud(cfSession, lic.id);
      setCloudQuotaModal({ cfId: lic.id, label: `${lic.productId} · ${lic.customerName}`, data });
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Impossible de lire les quotas Cloud.', 'err');
    } finally {
      setCfBusy(false);
    }
  };

  const clientName = (id: string) => state.clients.find((c) => c.id === id)?.name || '—';

  const filteredLocal = useMemo(() => {
    const term = q.trim().toLowerCase();
    const list = state.licenses.filter((l) => {
      if (licStatusFilter !== 'tous' && l.status !== licStatusFilter) return false;
      if (licModeFilter !== 'tous' && l.licenseMode !== licModeFilter) return false;
      if (licPlanFilter !== 'tous' && l.type !== licPlanFilter) return false;
      if (licCloudFilter === 'cloud' && !l.cloudEnabled) return false;
      if (licCloudFilter === 'local' && l.cloudEnabled) return false;
      if (licCloudFilter === 'expiring' && !isLicenseExpiring(l.expiresAt, l.status)) return false;
      if (!term) return true;
      return [l.number, l.licenseKey, l.productCode, l.productName, clientName(l.clientId), l.type, l.licenseMode, l.status, l.paymentReference || '']
        .join(' ')
        .toLowerCase()
        .includes(term);
    });
    return [...list].sort((a, b) => {
      if (licSort === 'expiry_asc') return (a.expiresAt || '9999-12-31').localeCompare(b.expiresAt || '9999-12-31');
      if (licSort === 'devices_desc') return (b.maxDevices || 0) - (a.maxDevices || 0);
      if (licSort === 'client') return clientName(a.clientId).localeCompare(clientName(b.clientId), 'fr');
      return b.number.localeCompare(a.number);
    });
  }, [state.licenses, state.clients, q, licStatusFilter, licModeFilter, licPlanFilter, licCloudFilter, licSort]);

  const activeLocalCount = state.licenses.filter((l) => l.status === 'active' && !isLicenseExpiredDate(l.expiresAt, l.status)).length;
  const expiringLicensesList = useMemo(
    () => state.licenses.filter((l) => isLicenseExpiring(l.expiresAt, l.status) || isLicenseExpiredDate(l.expiresAt, l.status)),
    [state.licenses]
  );
  const expiringCount = state.licenses.filter((l) => isLicenseExpiring(l.expiresAt, l.status)).length;
  const inactiveClientsList = useMemo(() => inactiveClients(state, new Date(), 180), [state]);
  const collabCount = state.licenses.filter((l) => l.licenseMode === 'collaborative' && l.status === 'active').length;

  const exportCsv = () => {
    const csv = buildCsv(
      ['Numéro', 'Référence', 'Product ID', 'Client', 'Formule', 'Mode V3', 'Statut', 'Appareils max', 'Cloud', 'Quota octets', 'Req/jour', 'Expiration', 'Réf. paiement', 'Sync CF'],
      filteredLocal.map((l) => [
        l.number, l.licenseKey, l.productCode, clientName(l.clientId),
        LICENSE_PLAN_LABELS[l.type] || l.type, LICENSE_MODE_LABELS[l.licenseMode],
        l.status, l.maxDevices, l.cloudEnabled ? 'Oui' : 'Non',
        l.cloudQuotaBytes, l.cloudRequestsDay, l.expiresAt || 'À vie',
        l.paymentReference || '', l.workerSynced ? 'Oui' : 'Non',
      ])
    );
    downloadTextFile('appforge-licences.csv', csv, 'text/csv;charset=utf-8');
  };

  return (
    <div className="space-y-5">
      {/* Cloudflare Worker V3 Connection Panel */}
      <SectionCard
        title="Worker Cloudflare V3 — Source de vérité Licences & Cloud"
        subtitle={cfSession.workerUrl}
        action={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={runProbe} disabled={probeBusy}>
              <RefreshCw className={`h-3.5 w-3.5 ${probeBusy ? 'animate-spin' : ''}`} /> Tester connexion publique
            </Button>
            {workerConnected && vaultMeta.hasVault && (
              <Button size="sm" variant="secondary" onClick={handleLockOnly}>
                <Lock className="h-3.5 w-3.5" /> Verrouiller
              </Button>
            )}
            {vaultMeta.hasVault && (
              <Button size="sm" variant="ghost" onClick={() => setConfirmForgetOpen(true)}>
                <Trash2 className="h-3.5 w-3.5 text-rose-600" /> Oublier le jeton
              </Button>
            )}
            {workerConnected && !vaultMeta.hasVault && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  onCfSessionChange({ ...cfSession, mode: 'bearer', bearerToken: '', ownerToken: '', installationId: '' });
                  setCfApps([]); setCfLicenses([]); setCfTrials([]); setCfUsage(null);
                  notify('Jeton Cloudflare effacé de la mémoire.', 'info');
                }}
              >
                Déconnecter Worker
              </Button>
            )}
          </div>
        }
      >
        {probeResult && (
          <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-300">
            <StatusLabel label={probeResult.healthOk ? 'Worker joignable' : 'Erreur Worker'} />
            <span> · Health HTTP {probeResult.healthStatus}</span>
            {probeResult.protocol && <span> · Protocole {probeResult.protocol}</span>}
            {probeResult.serverTime && <span> · Heure serveur : {probeResult.serverTime}</span>}
          </div>
        )}

        {canWrite && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 items-end gap-3 md:grid-cols-12">
              <Field label="URL du Worker Cloudflare V3" className="md:col-span-9">
                <Input
                  type="url"
                  value={cfSession.workerUrl}
                  placeholder="https://appforge-license-api...workers.dev"
                  onChange={(e) => onCfSessionChange({ ...cfSession, workerUrl: e.target.value })}
                />
              </Field>
              {onSaveWorkerUrl && (
                <div className="md:col-span-3">
                  <Button
                    size="md"
                    variant="secondary"
                    className="w-full"
                    disabled={!cfSession.workerUrl.trim()}
                    onClick={() => void onSaveWorkerUrl(cfSession.workerUrl)}
                  >
                    Enregistrer l’URL
                  </Button>
                </div>
              )}
            </div>

            {vaultMeta.hasVault && !workerConnected ? (
              <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 dark:border-blue-900/60 dark:bg-blue-950/30">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                    <div>
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        Jeton enregistré chiffré ({vaultMeta.mode === 'owner_master' ? 'OWNER MASTER' : 'ADMIN_API_TOKEN'})
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-400">
                        Déverrouillez avec votre code PIN à 4 chiffres{vaultMeta.hasBiometric ? ' ou par biométrie' : ''} sans jamais recopier le jeton.
                        {vaultMeta.failedAttempts > 0 && (
                          <span className="ml-1 font-medium text-amber-700 dark:text-amber-400">
                            ({vaultMeta.maxAttempts - vaultMeta.failedAttempts} essai(s) restant(s))
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                <form onSubmit={(e) => void handlePinUnlock(e)} className="mt-3 flex flex-wrap items-center gap-2">
                  <Input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    pattern="\d{4}"
                    autoComplete="one-time-code"
                    placeholder="PIN (4 chiffres)"
                    value={unlockPin}
                    onChange={(e) => setUnlockPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    className="w-36 text-center font-mono tracking-[0.35em]"
                  />
                  <Button type="submit" size="md" variant="primary" disabled={vaultBusy || unlockPin.length !== 4}>
                    <Unlock className="h-3.5 w-3.5" /> Déverrouiller (PIN)
                  </Button>
                  {vaultMeta.hasBiometric && (
                    <Button type="button" size="md" variant="secondary" disabled={vaultBusy} onClick={() => void handleBiometricUnlock()}>
                      <Fingerprint className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" /> Déverrouiller par biométrie
                    </Button>
                  )}
                </form>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 items-end gap-3 md:grid-cols-12">
                  <Field label="Mode d’authentification" className="md:col-span-3">
                    <Select
                      value={cfSession.mode}
                      onChange={(e) => onCfSessionChange({ ...cfSession, mode: e.target.value as CfSession['mode'] })}
                    >
                      <option value="bearer">Bearer (ADMIN_API_TOKEN)</option>
                      <option value="owner_master">OWNER MASTER</option>
                      <option value="none">Public uniquement</option>
                    </Select>
                  </Field>
                  {cfSession.mode === 'bearer' && (
                    <Field label="Jeton ADMIN_API_TOKEN" className="md:col-span-6">
                      <Input
                        type="password"
                        autoComplete="off"
                        placeholder="Coller le jeton admin Cloudflare"
                        value={cfSession.bearerToken}
                        onChange={(e) => onCfSessionChange({ ...cfSession, bearerToken: e.target.value })}
                      />
                    </Field>
                  )}
                  {cfSession.mode === 'owner_master' && (
                    <>
                      <Field label="Clé OWNER MASTER" className="md:col-span-3">
                        <Input
                          type="password"
                          autoComplete="off"
                          placeholder="X-AppForge-Owner-Token"
                          value={cfSession.ownerToken}
                          onChange={(e) => onCfSessionChange({ ...cfSession, ownerToken: e.target.value })}
                        />
                      </Field>
                      <Field label="ID d’installation (poste)" className="md:col-span-3">
                        <Input
                          autoComplete="off"
                          placeholder="ID du poste activé"
                          value={cfSession.installationId}
                          onChange={(e) => onCfSessionChange({ ...cfSession, installationId: e.target.value })}
                        />
                      </Field>
                    </>
                  )}
                  <div className={cfSession.mode === 'none' ? 'md:col-span-3 md:col-start-10' : 'md:col-span-3'}>
                    <Button
                      size="md"
                      variant="primary"
                      className="w-full"
                      disabled={!workerConnected || cfBusy}
                      onClick={async () => {
                        await loadCfApps();
                        await loadCfLicenses();
                      }}
                    >
                      <Cloud className="h-4 w-4" /> Synchroniser D1
                    </Button>
                  </div>
                </div>

                {cfSession.mode === 'owner_master' && (
                  <p className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                    <strong>Précision V3 :</strong> l’ID d’installation n’est pas l’ID de l’application (déjà défini sur{' '}
                    <code className="font-mono">{CANONICAL_PRODUCT_ID}</code>). C’est l’identifiant unique de la machine sur laquelle la licence{' '}
                    <code className="font-mono">OWNER MASTER</code> a été activée. Pour administrer depuis le web sans poste activé, choisissez plutôt{' '}
                    <strong>Bearer (ADMIN_API_TOKEN)</strong>.
                  </p>
                )}

                {workerConnected && cfSession.mode !== 'none' && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-800/40">
                    <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                      <ShieldCheck className={`h-4 w-4 ${vaultMeta.hasVault ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}`} />
                      {vaultMeta.hasVault ? (
                        <span>
                          Jeton enregistré chiffré (PIN 4 chiffres actif{vaultMeta.hasBiometric ? ' + biométrie activée' : ''}).
                        </span>
                      ) : (
                        <span>Enregistrez ce jeton localement (chiffré AES-GCM par PIN 4 chiffres + biométrie) pour éviter de le recopier.</span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button size="sm" variant="secondary" onClick={() => setSaveVaultOpen(true)}>
                        <Lock className="h-3.5 w-3.5" /> {vaultMeta.hasVault ? 'Changer le PIN' : 'Enregistrer (PIN 4 chiffres)'}
                      </Button>
                      {vaultMeta.hasVault && (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={vaultBusy || (!vaultMeta.hasBiometric && !bioCaps.ready)}
                          title={!bioCaps.ready && !vaultMeta.hasBiometric ? bioCaps.reason : undefined}
                          onClick={() => void handleToggleBiometric()}
                        >
                          <Fingerprint className="h-3.5 w-3.5" />
                          {vaultMeta.hasBiometric ? 'Retirer biométrie' : 'Activer biométrie'}
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}
        <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
          Le jeton n’est jamais stocké en clair dans le navigateur ni dans Firestore : l’enregistrement utilise un chiffrement local WebCrypto (PBKDF2 + AES-GCM 256) protégé par votre code PIN à 4 chiffres (effacement automatique après 5 échecs) et optionnellement votre biométrie plateforme.
        </p>
      </SectionCard>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Dossiers licences actifs" value={activeLocalCount} sub="Suivi commercial Firebase" />
        <KpiCard label="Licences collaboratives" value={collabCount} sub="Workspace partagé V3" />
        <KpiCard label="Expirant sous 30 jours" value={expiringCount} tone={expiringCount > 0 ? 'warn' : 'neutral'} />
        <KpiCard label="Licences Cloudflare D1 lues" value={workerConnected ? cfLicenses.length : '—'} sub={workerConnected ? 'En direct du Worker' : 'Non connecté'} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <TabBar
          active={tab}
          onChange={setTab}
          tabs={[
            { id: 'dossiers', label: 'Dossiers commerciaux', count: state.licenses.length },
            { id: 'cf_licenses', label: 'Cloudflare D1', count: cfLicenses.length },
            { id: 'cf_policies', label: 'Politiques Apps & Cloud', count: cfApps.length },
            { id: 'cf_trials', label: 'Essais 7 j & Quotas', count: cfTrials.length },
            { id: 'renewals', label: 'Renouvellements & Inactifs', count: expiringLicensesList.length + inactiveClientsList.length },
            { id: 'rules', label: 'Règles V3' },
          ]}
        />
        <div className="flex flex-wrap gap-2">
          {tab === 'dossiers' && (
            <>
              <Button size="sm" variant="secondary" onClick={exportCsv}><Download className="h-3.5 w-3.5" /> CSV</Button>
              {canWrite && (
                <Button size="sm" variant="primary" onClick={() => setNewLocalOpen(true)}>
                  <Plus className="h-3.5 w-3.5" /> Dossier licence
                </Button>
              )}
            </>
          )}
          {tab === 'cf_licenses' && canWrite && workerConnected && (
            <Button size="sm" variant="primary" onClick={() => setNewCfLicenseOpen(true)}>
              <KeyRound className="h-3.5 w-3.5" /> Émettre sur Cloudflare
            </Button>
          )}
          {tab === 'cf_policies' && canWrite && workerConnected && (
            <Button size="sm" variant="primary" onClick={() => setNewCfAppOpen(true)}>
              <Plus className="h-3.5 w-3.5" /> App Cloudflare
            </Button>
          )}
        </div>
      </div>

      {/* TAB 1: Commercial tracking dossiers in Firebase */}
      {tab === 'dossiers' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center gap-2">
              <SearchBar value={q} onChange={setQ} placeholder="Produit, client, mode, réf. paiement…" />
              <Select aria-label="Statut licence" className="w-auto" value={licStatusFilter} onChange={(e) => setLicStatusFilter(e.target.value)}>
                <option value="tous">Tous statuts</option>
                <option value="active">Active</option>
                <option value="revoked">Révoquée</option>
                <option value="expired">Expirée</option>
              </Select>
              <Select aria-label="Mode V3" className="w-auto" value={licModeFilter} onChange={(e) => setLicModeFilter(e.target.value)}>
                <option value="tous">Tous modes V3</option>
                {LICENSE_MODES.map((m) => (
                  <option key={m.value} value={m.value}>{m.label}</option>
                ))}
              </Select>
              <Select aria-label="Formule licence" className="w-auto" value={licPlanFilter} onChange={(e) => setLicPlanFilter(e.target.value)}>
                <option value="tous">Toutes formules</option>
                {LICENSE_PLANS.map((p) => (
                  <option key={p.value} value={p.value}>{p.label}</option>
                ))}
              </Select>
              <Select aria-label="Filtre Cloud / échéance" className="w-auto" value={licCloudFilter} onChange={(e) => setLicCloudFilter(e.target.value as typeof licCloudFilter)}>
                <option value="tous">Cloud / expiration : tous</option>
                <option value="cloud">Cloud activé</option>
                <option value="local">Local uniquement</option>
                <option value="expiring">Expire sous 30 jours</option>
              </Select>
              <Select aria-label="Tri licences" className="w-auto" value={licSort} onChange={(e) => setLicSort(e.target.value as typeof licSort)}>
                <option value="recent">Tri : Plus récents</option>
                <option value="expiry_asc">Tri : Expiration proche</option>
                <option value="devices_desc">Tri : Appareils max</option>
                <option value="client">Tri : Client A→Z</option>
              </Select>
            </div>
            <div className="font-mono tabular-nums text-slate-600 dark:text-slate-300">{filteredLocal.length} licence(s)</div>
          </div>
          {filteredLocal.length ? (
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <table className="w-full min-w-[880px] text-left text-sm">
                <thead className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Dossier / Réf.</th>
                    <th className="px-4 py-2.5 font-medium">Application</th>
                    <th className="px-4 py-2.5 font-medium">Client</th>
                    <th className="px-4 py-2.5 font-medium">Formule & Mode V3</th>
                    <th className="px-4 py-2.5 font-medium">Cloud</th>
                    <th className="px-4 py-2.5 font-medium">Expiration</th>
                    <th className="px-4 py-2.5 font-medium">Statut</th>
                    <th className="px-4 py-2.5 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredLocal.map((l) => (
                    <tr key={l.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-2.5">
                        <div className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">{l.number}</div>
                        <div className="font-mono text-[11px] text-slate-500">{l.licenseKey}</div>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-medium">{l.productName}</div>
                        <div className="font-mono text-xs text-slate-500">{l.productCode}</div>
                      </td>
                      <td className="px-4 py-2.5 text-xs">{clientName(l.clientId)}</td>
                      <td className="px-4 py-2.5 text-xs">
                        <div>{LICENSE_PLAN_LABELS[l.type] || l.type}</div>
                        <div className="text-slate-500">{LICENSE_MODE_LABELS[l.licenseMode]} · {l.maxDevices} app.</div>
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-600 dark:text-slate-300">
                        {l.cloudEnabled ? `${formatBytes(l.cloudQuotaBytes)} · ${l.cloudRequestsDay}/j` : 'Désactivé'}
                      </td>
                      <td className="px-4 py-2.5 text-xs font-mono tabular-nums">{l.expiresAt ? dateFr(l.expiresAt) : 'À vie'}</td>
                      <td className="px-4 py-2.5">
                        <StatusLabel label={l.status} />
                        <div className="text-[11px] text-slate-400">{l.workerSynced ? 'Cloudflare D1' : 'Suivi local'}</div>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex justify-end gap-1">
                          <Button size="sm" variant="ghost" onClick={() => setLocalDetail(l)}>Détail</Button>
                          {onShareLicense && (
                            <Button size="sm" variant="ghost" onClick={() => onShareLicense(l)} title="Partager WhatsApp / Messenger / Texte">
                              <Share2 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                          <Button size="sm" variant="ghost" onClick={() => onPrintLicense(l)} title="Certificat">
                            <Printer className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              title="Aucun dossier licence"
              description="Créez un dossier commercial ou émettez directement une licence sur Cloudflare D1 après paiement confirmé."
            />
          )}
        </div>
      )}

      {/* TAB 2: Live Cloudflare D1 Licenses */}
      {tab === 'cf_licenses' && (
        !workerConnected ? (
          <EmptyState
            title="Connexion Cloudflare requise"
            description="Saisissez votre jeton administrateur ou votre preuve OWNER MASTER ci-dessus (en mémoire uniquement) pour lire et administrer les vraies licences D1."
          />
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Input
                placeholder="Filtrer par Product ID (ex : CPV_PRO)"
                className="max-w-xs"
                value={cfFilterProduct}
                onChange={(e) => setCfFilterProduct(e.target.value.toUpperCase())}
              />
              <Button size="sm" variant="secondary" onClick={() => loadCfLicenses(cfFilterProduct)} disabled={cfBusy}>
                <RefreshCw className={`h-3.5 w-3.5 ${cfBusy ? 'animate-spin' : ''}`} /> Actualiser
              </Button>
            </div>
            {cfLicenses.length ? (
              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                <table className="w-full min-w-[880px] text-left text-sm">
                  <thead className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Product ID</th>
                      <th className="px-4 py-2.5 font-medium">Client</th>
                      <th className="px-4 py-2.5 font-medium">Formule & Mode</th>
                      <th className="px-4 py-2.5 font-medium">Activations</th>
                      <th className="px-4 py-2.5 font-medium">Réf. paiement</th>
                      <th className="px-4 py-2.5 font-medium">Expiration</th>
                      <th className="px-4 py-2.5 font-medium">Statut</th>
                      <th className="px-4 py-2.5 text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {cfLicenses.map((lic) => (
                      <tr key={lic.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-2.5 font-mono text-xs font-semibold">{lic.productId}</td>
                        <td className="px-4 py-2.5 text-xs">
                          <div className="font-medium text-slate-900 dark:text-slate-100">{lic.customerName}</div>
                          <div className="text-slate-500">{lic.customerEmail || '—'}</div>
                        </td>
                        <td className="px-4 py-2.5 text-xs">
                          <div>{LICENSE_PLAN_LABELS[lic.plan] || lic.plan}</div>
                          <div className="text-slate-500">{LICENSE_MODE_LABELS[lic.licenseMode] || lic.licenseMode}</div>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-xs tabular-nums">{lic.activations ?? 0} / {lic.maxDevices}</td>
                        <td className="px-4 py-2.5 font-mono text-xs text-slate-600 dark:text-slate-300">{lic.paymentReference || '—'}</td>
                        <td className="px-4 py-2.5 font-mono text-xs">{lic.expiresAt ? dateFr(lic.expiresAt) : 'À vie'}</td>
                        <td className="px-4 py-2.5"><StatusLabel label={lic.status} /></td>
                        <td className="px-4 py-2.5">
                          <div className="flex justify-end gap-1.5">
                            <Button size="sm" variant="secondary" onClick={() => openCloudQuotaModal(lic)}>Quotas Cloud</Button>
                            {lic.status === 'active' && canWrite && (
                              <Button
                                size="sm"
                                variant="danger"
                                onClick={() => setRevokeModal({ kind: 'cf', id: lic.id, label: `${lic.productId} · ${lic.customerName}` })}
                              >
                                Révoquer
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState title="Aucune licence retournée" description="Cliquez sur Actualiser pour interroger Cloudflare D1." />
            )}
          </div>
        )
      )}

      {/* TAB 3: Product Cloud & Collaboration Policies */}
      {tab === 'cf_policies' && (
        !workerConnected ? (
          <EmptyState title="Connexion Cloudflare requise" description="Connectez-vous au Worker pour lire et modifier les politiques Cloud & collaboration par Product ID." />
        ) : (
          <div className="space-y-3">
            <Button size="sm" variant="secondary" onClick={() => void loadCfApps()} disabled={cfBusy}>
              <RefreshCw className={`h-3.5 w-3.5 ${cfBusy ? 'animate-spin' : ''}`} /> Charger les applications D1
            </Button>
            {cfApps.length ? (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {cfApps.map((app) => (
                  <SectionCard
                    key={app.productId}
                    title={app.name || app.productId}
                    subtitle={`Product ID : ${app.productId} · Statut : ${app.status || 'active'}`}
                    action={
                      <Button size="sm" variant="secondary" onClick={() => openPolicyEditor(app.productId)}>
                        Politique Cloud & util.
                      </Button>
                    }
                  >
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {app.description || 'Cliquez sur « Politique Cloud & util. » pour lire et modifier la politique D1 exacte.'}
                    </p>
                  </SectionCard>
                ))}
              </div>
            ) : (
              <EmptyState title="Aucune application chargée" description="Actualisez la liste pour charger les Product IDs actifs dans Cloudflare D1." />
            )}
          </div>
        )
      )}

      {/* TAB 4: Trials (168h / 7 days) & Usage */}
      {tab === 'cf_trials' && (
        !workerConnected ? (
          <EmptyState title="Connexion Cloudflare requise" description="Connectez-vous au Worker pour consulter les essais 7 jours (168 h) et les quotas." />
        ) : (
          <div className="space-y-4">
            <Button size="sm" variant="secondary" onClick={loadCfTrialsAndUsage} disabled={cfBusy}>
              <RefreshCw className={`h-3.5 w-3.5 ${cfBusy ? 'animate-spin' : ''}`} /> Charger essais & quotas
            </Button>
            {cfTrials.length > 0 && (
              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                <table className="w-full min-w-[600px] text-left text-sm">
                  <thead className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Product ID</th>
                      <th className="px-4 py-2.5 font-medium">Durée serveur</th>
                      <th className="px-4 py-2.5 font-medium">Démarré</th>
                      <th className="px-4 py-2.5 font-medium">Expire</th>
                      <th className="px-4 py-2.5 font-medium">Statut</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {cfTrials.map((tr, i) => (
                      <tr key={i}>
                        <td className="px-4 py-2.5 font-mono text-xs">{String(tr.productId || '—')}</td>
                        <td className="px-4 py-2.5 text-xs font-medium">{trialDurationLabel(tr)}</td>
                        <td className="px-4 py-2.5 font-mono text-xs">{dateFr(String(tr.startedAt || ''))}</td>
                        <td className="px-4 py-2.5 font-mono text-xs">{dateFr(String(tr.expiresAt || ''))}</td>
                        <td className="px-4 py-2.5 text-xs">{String(tr.status || '—')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {cfUsage && (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <SectionCard title="Usage journalier (brut D1)">
                  <pre className="max-h-64 overflow-auto rounded-lg bg-slate-50 p-3 font-mono text-xs dark:bg-slate-800/60">
                    {JSON.stringify(cfUsage.usage, null, 2)}
                  </pre>
                </SectionCard>
                <SectionCard title="Quotas configurés (brut D1)">
                  <pre className="max-h-64 overflow-auto rounded-lg bg-slate-50 p-3 font-mono text-xs dark:bg-slate-800/60">
                    {JSON.stringify(cfUsage.quotas, null, 2)}
                  </pre>
                </SectionCard>
              </div>
            )}
          </div>
        )
      )}

      {/* TAB 5: Renewals & Inactive Clients */}
      {tab === 'renewals' && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <SectionCard
            title={`Licences à renouveler ou expirées (${expiringLicensesList.length})`}
            subtitle="Échéances dépassées ou dans les 30 prochains jours"
          >
            {expiringLicensesList.length === 0 ? (
              <p className="text-xs text-slate-500">Aucune licence à renouveler dans les 30 prochains jours.</p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {expiringLicensesList.map((l) => {
                  const cl = state.clients.find((c) => c.id === l.clientId);
                  const cleanPhone = (cl?.phone || '').replace(/[^\d]/g, '');
                  const expired = isLicenseExpiredDate(l.expiresAt, l.status);
                  return (
                    <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {l.productName} · <span className="font-mono">{l.number}</span>
                        </div>
                        <div className={expired ? 'text-rose-700 dark:text-rose-400' : 'text-amber-700 dark:text-amber-400'}>
                          {cl?.name || 'Client'} · {expired ? `Expirée le ${dateFr(l.expiresAt)}` : `Expire le ${dateFr(l.expiresAt)}`}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {cleanPhone && (
                          <a
                            href={`https://wa.me/${cleanPhone}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                          >
                            <MessageSquare className="h-3 w-3" /> WhatsApp
                          </a>
                        )}
                        {cl?.email && (
                          <a
                            href={`mailto:${cl.email}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                          >
                            <Mail className="h-3 w-3" /> E-mail
                          </a>
                        )}
                        {onOpenAssistant && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              onOpenAssistant(
                                `Rédige un message court et courtois (WhatsApp et e-mail) pour proposer le renouvellement de la licence ${l.productName} (${l.number}, formule ${LICENSE_PLAN_LABELS[l.type] || l.type}) du client ${cl?.name || ''}, ${expired ? `expirée le ${dateFr(l.expiresAt)}` : `qui expire le ${dateFr(l.expiresAt)}`}.`
                              )
                            }
                          >
                            <Sparkles className="h-3 w-3 text-blue-600 dark:text-blue-400" /> Relance IA
                          </Button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </SectionCard>

          <SectionCard
            title={`Clients inactifs depuis 180+ jours (${inactiveClientsList.length})`}
            subtitle="Clients actifs sans commande, facture ni ticket récent"
          >
            {inactiveClientsList.length === 0 ? (
              <p className="text-xs text-slate-500">Aucun client inactif détecté.</p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {inactiveClientsList.map((row) => {
                  const cleanPhone = (row.client.phone || '').replace(/[^\d]/g, '');
                  return (
                    <li key={row.client.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-slate-100">{row.client.name}</div>
                        <div className="text-slate-500">
                          Dernière activité : <span className="font-mono">{dateFr(row.last)}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {cleanPhone && (
                          <a
                            href={`https://wa.me/${cleanPhone}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                          >
                            <MessageSquare className="h-3 w-3" /> WhatsApp
                          </a>
                        )}
                        {onOpenAssistant && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              onOpenAssistant(
                                `Rédige un court message de reprise de contact chaleureux pour le client ${row.client.name} (dernière activité le ${dateFr(row.last)}), afin de prendre de ses nouvelles et proposer une mise à jour ou une nouvelle application.`
                              )
                            }
                          >
                            <Sparkles className="h-3 w-3 text-blue-600 dark:text-blue-400" /> Relance IA
                          </Button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </SectionCard>
        </div>
      )}

      {/* TAB 6: Live V3 Rules Verification & Reference */}
      {tab === 'rules' && (
        <div className="space-y-4">
          <SectionCard
            title="Vérification en direct des règles AppForge V3"
            subtitle="Contrôle automatique sur vos produits, licences, paiements confirmés et quotas Cloud"
          >
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {v3Checks.map((chk) => (
                <div
                  key={chk.id}
                  className={`flex items-start gap-2.5 rounded-lg border p-3 text-xs ${
                    chk.ok
                      ? 'border-emerald-200 bg-emerald-50/60 text-emerald-950 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200'
                      : 'border-rose-200 bg-rose-50/70 text-rose-950 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200'
                  }`}
                >
                  {chk.ok ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                  )}
                  <div>
                    <div className="font-semibold">{chk.label}</div>
                    <div className="mt-0.5 opacity-90">{chk.detail}</div>
                  </div>
                </div>
              ))}
            </div>
          </SectionCard>

          <SectionCard title="Référentiel des règles AppForge V3 appliquées">
            <ul className="space-y-2.5 text-sm text-slate-600 dark:text-slate-300">
              <li><strong>1. Modes distincts des formules :</strong> <code className="font-mono text-xs">individual</code>, <code className="font-mono text-xs">collaborative</code> et <code className="font-mono text-xs">owner_master</code> sont gérés séparément du plan (<code className="font-mono text-xs">monthly</code>, <code className="font-mono text-xs">annual</code>, <code className="font-mono text-xs">lifetime</code>, <code className="font-mono text-xs">test_day</code>, <code className="font-mono text-xs">owner</code>). La formule <code className="font-mono text-xs">owner</code> impose <code className="font-mono text-xs">owner_master</code>.</li>
              <li><strong>2. Collaboration optionnelle par produit :</strong> une licence <code className="font-mono text-xs">collaborative</code> est refusée tant que le produit n’a pas Cloud + Workspace + Collaboration activés et <code className="font-mono text-xs">maxUsers ≥ 2</code>.</li>
              <li><strong>3. Essai automatique côté Worker :</strong> enregistrer une application dans Cloudflare D1 active l’éligibilité Trial ; le compteur ne démarre qu’à la première activation en ligne côté application cliente, et la durée affichée provient des horodatages serveur (<code className="font-mono text-xs">startedAt</code> / <code className="font-mono text-xs">expiresAt</code>). L’essai n’est pas une licence commerciale à créer manuellement.</li>
              <li><strong>4. Quotas Cloud par licence :</strong> valeur par défaut 100 Mio et 10 000 req/jour (bornes serveur : 1 024 o à 1 Gio, 1 à 100 000 req/jour).</li>
              <li><strong>5. Paiement confirmé obligatoire :</strong> une licence client exige une référence de paiement confirmé. Un paiement encore en attente ou rejeté bloque l’émission.</li>
              <li><strong>6. Plafond d’appareils :</strong> 1 à 10 appareils maximum par licence (borné par la politique produit D1).</li>
              <li><strong>7. Sécurité des secrets & coffre PIN/biométrie :</strong> les codes de licence bruts ne sont jamais stockés en clair après émission ; l’éventuel enregistrement local du jeton <code className="font-mono text-xs">ADMIN_API_TOKEN</code> est chiffré en AES-GCM 256 (PBKDF2 210 000 itérations, code PIN 4 chiffres avec effacement au 5ᵉ échec, et clé biométrique non exportable) et oubliable en 1 clic.</li>
            </ul>
          </SectionCard>
        </div>
      )}

      {/* Modals */}
      {newLocalOpen && (
        <NewLocalLicenseModal
          state={state}
          onClose={() => setNewLocalOpen(false)}
          onSubmit={async (d) => {
            const ok = await onCreateLocalLicense(d);
            if (ok) setNewLocalOpen(false);
          }}
        />
      )}

      {newCfLicenseOpen && (
        <NewCfLicenseModal
          state={state}
          cfApps={cfApps}
          onClose={() => setNewCfLicenseOpen(false)}
          onNotify={notify}
          onSubmit={async (payload, localLink) => {
            const created = await createCfLicense(cfSession, payload);
            setIssuedCodeModal({
              code: created.code,
              customer: created.customerName,
              productId: created.productId,
              mode: created.licenseMode,
              plan: created.plan,
            });
            // Optionally mirror tracking dossier in Firebase (WITHOUT raw secret code!)
            if (localLink.productId && localLink.clientId) {
              const matchedProd = state.products.find((p) => p.id === localLink.productId);
              const isTestDay = payload.plan === 'test_day';
              await onCreateLocalLicense({
                productId: localLink.productId,
                clientId: localLink.clientId,
                invoiceId: localLink.invoiceId,
                paymentReference: payload.paymentReference,
                cfLicenseId: created.id,
                type: payload.plan === 'owner' ? 'owner' : (payload.plan as LicensePlan),
                licenseMode: payload.licenseMode,
                maxDevices: String(payload.maxDevices),
                cloudEnabled: matchedProd ? Boolean(matchedProd.cloudEnabled) : payload.licenseMode === 'collaborative',
                cloudQuotaBytes: String(isTestDay ? DEFAULT_TRIAL_CLOUD_BYTES : DEFAULT_LICENSE_CLOUD_BYTES),
                cloudRequestsDay: String(isTestDay ? DEFAULT_TRIAL_REQUESTS_DAY : DEFAULT_LICENSE_REQUESTS_DAY),
                workerSynced: true,
                notes: `Émise via Cloudflare D1 (ID ${created.id})`,
              });
            }
            setNewCfLicenseOpen(false);
            await loadCfLicenses();
          }}
        />
      )}

      {issuedCodeModal && (
        <Modal open title="Code de licence émis (affichage unique)" onClose={() => setIssuedCodeModal(null)} size="md">
          <div className="space-y-4">
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>Copiez et transmettez ce code maintenant : Cloudflare ne stocke que son empreinte chiffrée et ne pourra plus l’afficher en clair.</span>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center dark:border-slate-700 dark:bg-slate-800">
              <div className="text-xs text-slate-500">{issuedCodeModal.productId} · {issuedCodeModal.customer} · {LICENSE_MODE_LABELS[issuedCodeModal.mode as LicenseMode] || issuedCodeModal.mode}</div>
              <div className="mt-2 select-all font-mono text-xl font-bold tracking-wider text-slate-900 dark:text-slate-100">{issuedCodeModal.code}</div>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                variant="primary"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(issuedCodeModal.code);
                    notify('Code copié dans le presse-papiers.', 'ok');
                  } catch {
                    notify('Sélectionnez et copiez le code manuellement.', 'info');
                  }
                }}
              >
                <Copy className="h-4 w-4" /> Copier le code
              </Button>
              <Button variant="secondary" onClick={() => setIssuedCodeModal(null)}>J’ai sauvegardé le code</Button>
            </div>
          </div>
        </Modal>
      )}

      {policyEdit && (
        <PolicyModal
          policy={policyEdit}
          onClose={() => setPolicyEdit(null)}
          onSave={async (next) => {
            const err = validateProductPolicy(next);
            if (err) { notify(err, 'err'); return; }
            try {
              const saved = await updateCfAppPolicy(cfSession, next);
              notify(`Politique ${saved.productId} enregistrée sur Cloudflare D1.`, 'ok');
              setPolicyEdit(null);
            } catch (e) {
              notify(e instanceof Error ? e.message : 'Erreur sauvegarde politique.', 'err');
            }
          }}
        />
      )}

      {newCfAppOpen && (
        <NewCfAppModal
          onClose={() => setNewCfAppOpen(false)}
          onCreate={async (d) => {
            try {
              await createCfApp(cfSession, d);
              notify(`Application ${d.productId} créée sur Cloudflare D1.`, 'ok');
              setNewCfAppOpen(false);
              await loadCfApps();
            } catch (e) {
              notify(e instanceof Error ? e.message : 'Erreur création application.', 'err');
            }
          }}
        />
      )}

      {cloudQuotaModal && (
        <CloudQuotaModal
          label={cloudQuotaModal.label}
          initial={cloudQuotaModal.data}
          onClose={() => setCloudQuotaModal(null)}
          onSave={async (next) => {
            try {
              await updateCfLicenseCloud(cfSession, cloudQuotaModal.cfId, next);
              const mirrored = state.licenses.find((l) => l.cfLicenseId === cloudQuotaModal.cfId);
              if (mirrored) {
                await onUpdateLocalLicense(
                  mirrored.id,
                  { cloudEnabled: next.enabled, cloudQuotaBytes: next.maxBytes, cloudRequestsDay: next.requestsDay },
                  'Quotas Cloud synchronisés depuis Cloudflare D1'
                );
              }
              notify('Droits & quotas Cloud mis à jour sur Cloudflare D1.', 'ok');
              setCloudQuotaModal(null);
            } catch (e) {
              notify(e instanceof Error ? e.message : 'Erreur mise à jour quotas.', 'err');
            }
          }}
        />
      )}

      {revokeModal && (
        <RevokeModal
          label={revokeModal.label}
          onClose={() => setRevokeModal(null)}
          onConfirm={async (reason) => {
            if (revokeModal.kind === 'cf') {
              try {
                await revokeCfLicense(cfSession, revokeModal.id);
                const mirrored = state.licenses.find((l) => l.cfLicenseId === revokeModal.id);
                if (mirrored && mirrored.status !== 'révoquée') {
                  await onUpdateLocalLicense(mirrored.id, { status: 'révoquée', revokeReason: reason }, `Révoquée sur Cloudflare D1 : ${reason}`);
                }
                notify('Licence révoquée sur Cloudflare D1.', 'ok');
                setRevokeModal(null);
                await loadCfLicenses();
              } catch (e) {
                notify(e instanceof Error ? e.message : 'Erreur révocation.', 'err');
              }
            } else {
              const ok = await onUpdateLocalLicense(revokeModal.id, { status: 'révoquée', revokeReason: reason }, `Révoquée : ${reason}`);
              if (ok) { setRevokeModal(null); setLocalDetail(null); }
            }
          }}
        />
      )}

      {localDetail && (
        <LocalLicenseDetailModal
          lic={localDetail}
          clientName={clientName(localDetail.clientId)}
          canWrite={canWrite}
          onClose={() => setLocalDetail(null)}
          onPrint={() => onPrintLicense(localDetail)}
          onUpdate={async (patch, msg) => {
            const ok = await onUpdateLocalLicense(localDetail.id, patch, msg);
            if (ok) setLocalDetail(null);
          }}
          onRevoke={() => setRevokeModal({ kind: 'local', id: localDetail.id, label: localDetail.number })}
        />
      )}

      {saveVaultOpen && (cfSession.mode === 'bearer' || cfSession.mode === 'owner_master') && (
        <SaveVaultModal
          hasExistingVault={vaultMeta.hasVault}
          bioCaps={bioCaps}
          onClose={() => setSaveVaultOpen(false)}
          onSave={async (pin, enableBio) => {
            const payload: VaultSecretPayload = {
              mode: cfSession.mode as 'bearer' | 'owner_master',
              bearerToken: cfSession.bearerToken.trim(),
              ownerToken: cfSession.ownerToken.trim(),
              installationId: cfSession.installationId.trim(),
              workerUrl: cfSession.workerUrl.trim(),
            };
            let meta = await saveVaultWithPin(member.uid, payload, pin);
            if (enableBio && bioCaps.ready) {
              try {
                meta = await enableBiometricForVault(member.uid, payload, {
                  email: member.email,
                  name: member.name,
                });
                notify('Jeton chiffré enregistré avec code PIN 4 chiffres + biométrie.', 'ok');
              } catch (bioErr) {
                notify(
                  bioErr instanceof Error
                    ? `Jeton enregistré avec PIN 4 chiffres (${bioErr.message})`
                    : 'Jeton enregistré avec PIN 4 chiffres.',
                  'info'
                );
              }
            } else {
              notify('Jeton chiffré enregistré avec code PIN 4 chiffres.', 'ok');
            }
            setVaultMeta(meta);
            setSaveVaultOpen(false);
          }}
        />
      )}

      <ConfirmModal
        open={confirmForgetOpen}
        title="Oublier le jeton enregistré ?"
        message="Le jeton chiffré et la clé biométrique seront effacés définitivement de cet appareil, et la session Worker active sera déconnectée."
        confirmLabel="Oublier le jeton"
        danger
        onCancel={() => setConfirmForgetOpen(false)}
        onConfirm={() => void handleForgetToken()}
      />
    </div>
  );
}

function NewLocalLicenseModal({
  state,
  onClose,
  onSubmit,
}: {
  state: WorkspaceState;
  onClose: () => void;
  onSubmit: (d: {
    productId: string;
    clientId: string;
    paymentReference?: string;
    type: LicensePlan;
    licenseMode: LicenseMode;
    maxDevices: string;
    cloudEnabled: boolean;
    cloudQuotaBytes: string;
    cloudRequestsDay: string;
    notes?: string;
  }) => Promise<void>;
}) {
  const firstProd = state.products.find((p) => p.status === 'actif');
  const [f, setF] = useState({
    productId: firstProd?.id || '',
    clientId: state.clients[0]?.id || '',
    type: 'annual' as LicensePlan,
    licenseMode: 'individual' as LicenseMode,
    maxDevices: String(Math.min(firstProd?.maxDevices || 10, 3)),
    paymentReference: '',
    cloudEnabled: firstProd ? Boolean(firstProd.cloudEnabled) : true,
    cloudQuotaMb: '100',
    cloudRequestsDay: '10000',
    notes: '',
  });
  const [busy, setBusy] = useState(false);

  const selectedProd = state.products.find((p) => p.id === f.productId);
  const manualPlans = LICENSE_PLANS.filter((p) => p.value !== 'essai 7 jours');
  const isInternalPlan = f.type === 'owner' || f.type === 'test_day';

  return (
    <Modal open title="Nouveau dossier licence (suivi Firebase)" subtitle="Les essais 7 jours (168 h) sont gérés automatiquement côté Worker Cloudflare V3. Pour émettre un code réel, utilisez l’onglet Cloudflare D1." onClose={onClose} size="md">
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            await onSubmit({
              productId: f.productId,
              clientId: f.clientId,
              type: f.type,
              licenseMode: f.type === 'owner' ? 'owner_master' : f.licenseMode,
              maxDevices: f.maxDevices,
              paymentReference: f.paymentReference,
              cloudEnabled: f.cloudEnabled,
              cloudQuotaBytes: String(Math.round((Number(f.cloudQuotaMb) || 100) * 1024 * 1024)),
              cloudRequestsDay: f.cloudRequestsDay,
              notes: f.notes,
            });
          } finally { setBusy(false); }
        }}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Application *">
            <Select
              required
              value={f.productId}
              onChange={(e) => {
                const prod = state.products.find((p) => p.id === e.target.value);
                setF({
                  ...f,
                  productId: e.target.value,
                  cloudEnabled: prod ? Boolean(prod.cloudEnabled) : f.cloudEnabled,
                  maxDevices: String(Math.min(Number(f.maxDevices) || 1, prod?.maxDevices || 10)),
                });
              }}
            >
              <option value="">— Choisir —</option>
              {state.products.filter((p) => p.status === 'actif').map((p) => (
                <option key={p.id} value={p.id}>{p.identifiant} — {p.name}</option>
              ))}
            </Select>
          </Field>
          <Field label="Client *">
            <Select required value={f.clientId} onChange={(e) => setF({ ...f, clientId: e.target.value })}>
              <option value="">— Choisir —</option>
              {state.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
          <Field label="Formule">
            <Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as LicensePlan })}>
              {manualPlans.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
            </Select>
          </Field>
          <Field label="Mode d’accès V3">
            <Select
              value={f.type === 'owner' ? 'owner_master' : f.licenseMode}
              disabled={f.type === 'owner'}
              onChange={(e) => setF({ ...f, licenseMode: e.target.value as LicenseMode })}
            >
              {LICENSE_MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
            </Select>
          </Field>
          <Field label={`Appareils max (1–${selectedProd?.maxDevices || 10})`}>
            <Input type="number" min={1} max={selectedProd?.maxDevices || 10} value={f.maxDevices} onChange={(e) => setF({ ...f, maxDevices: e.target.value })} />
          </Field>
          <Field label={isInternalPlan ? 'Réf. paiement (optionnelle en interne)' : 'Réf. paiement confirmé *'}>
            <Input required={!isInternalPlan} placeholder="Ex : MVOLA-..." value={f.paymentReference} onChange={(e) => setF({ ...f, paymentReference: e.target.value })} />
          </Field>
          <Field label="Quota Cloud (Mio)"><Input type="number" min={1} max={1024} value={f.cloudQuotaMb} onChange={(e) => setF({ ...f, cloudQuotaMb: e.target.value })} /></Field>
          <Field label="Requêtes Cloud / jour"><Input type="number" min={1} max={100000} value={f.cloudRequestsDay} onChange={(e) => setF({ ...f, cloudRequestsDay: e.target.value })} /></Field>
        </div>
        <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
          <input type="checkbox" checked={f.cloudEnabled} onChange={(e) => setF({ ...f, cloudEnabled: e.target.checked })} />
          Droit Cloud autorisé
        </label>
        <Field label="Notes"><Textarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>Annuler</Button>
          <Button type="submit" variant="primary" disabled={busy}>{busy ? 'Création…' : 'Créer le dossier'}</Button>
        </div>
      </form>
    </Modal>
  );
}

function NewCfLicenseModal({
  state,
  cfApps,
  onClose,
  onNotify,
  onSubmit,
}: {
  state: WorkspaceState;
  cfApps: CfApp[];
  onClose: () => void;
  onNotify: (text: string, kind?: 'ok' | 'err' | 'info') => void;
  onSubmit: (
    payload: { productId: string; customerName: string; customerEmail?: string; plan: 'test_day' | 'monthly' | 'annual' | 'lifetime' | 'owner'; licenseMode: LicenseMode; maxDevices: number; paymentReference: string },
    localLink: { productId: string; clientId: string; invoiceId?: string }
  ) => Promise<void>;
}) {
  const confirmedPayments = state.payments.filter((p) => p.status === 'confirmé');
  const [selectedClientId, setSelectedClientId] = useState(state.clients[0]?.id || '');
  const [productId, setProductId] = useState(cfApps[0]?.productId || state.products[0]?.identifiant || '');
  const [customerName, setCustomerName] = useState(state.clients[0]?.name || '');
  const [customerEmail, setCustomerEmail] = useState(state.clients[0]?.email || '');
  const [plan, setPlan] = useState<'test_day' | 'monthly' | 'annual' | 'lifetime' | 'owner'>('annual');
  const [licenseMode, setLicenseMode] = useState<LicenseMode>('individual');
  const [maxDevices, setMaxDevices] = useState('3');
  const [paymentReference, setPaymentReference] = useState('');
  const [invoiceId, setInvoiceId] = useState('');
  const [busy, setBusy] = useState(false);

  const isInternalPlan = plan === 'owner' || plan === 'test_day';
  const effectiveMode: LicenseMode = plan === 'owner' ? 'owner_master' : licenseMode;
  const matchedProd = state.products.find((p) => p.identifiant.toUpperCase() === productId.toUpperCase());
  const matchedCfApp = cfApps.find((a) => a.productId.toUpperCase() === productId.toUpperCase());
  const productCap = Math.min(10, Math.max(1, matchedProd?.maxDevices ?? matchedCfApp?.maxDevices ?? 10));

  return (
    <Modal open title="Émettre une vraie licence sur Cloudflare D1" subtitle="Applique les règles V3 : paiement confirmé obligatoire pour les licences client, mode collaboratif vérifié côté serveur." onClose={onClose} size="md">
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const reqDevices = Math.round(Number(maxDevices) || 1);
          if (reqDevices < 1 || reqDevices > productCap) {
            onNotify(`Plafond V3 dépassé : appareils autorisés entre 1 et ${productCap}.`, 'err');
            return;
          }
          if (matchedProd) {
            const err = validateLicenseEmission({
              product: matchedProd,
              plan,
              licenseMode: effectiveMode,
              maxDevices: reqDevices,
              paymentReference,
            });
            if (err) {
              onNotify(err, 'err');
              return;
            }
          } else if (!isInternalPlan && !paymentReference.trim()) {
            onNotify('Règle V3 : une référence de paiement confirmé est obligatoire pour une licence client.', 'err');
            return;
          } else if (effectiveMode === 'owner_master' && plan !== 'owner') {
            onNotify('Le mode OWNER MASTER exige la formule interne « owner ».', 'err');
            return;
          }

          if (!isInternalPlan) {
            const refClean = paymentReference.trim().toLowerCase();
            const matchingPays = state.payments.filter(
              (p) => p.reference.trim().toLowerCase() === refClean || p.number.trim().toLowerCase() === refClean
            );
            if (matchingPays.length > 0 && !matchingPays.some((p) => p.status === 'confirmé')) {
              onNotify('Règle V3 : cette référence correspond à un paiement non confirmé (en attente ou rejeté).', 'err');
              return;
            }
          }

          setBusy(true);
          try {
            await onSubmit(
              {
                productId: productId.toUpperCase(),
                customerName,
                customerEmail,
                plan,
                licenseMode: effectiveMode,
                maxDevices: reqDevices,
                paymentReference: paymentReference.trim(),
              },
              { productId: matchedProd?.id || '', clientId: selectedClientId, invoiceId }
            );
          } catch (err) {
            onNotify(err instanceof Error ? err.message : 'Erreur lors de l’émission Cloudflare.', 'err');
          } finally { setBusy(false); }
        }}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Product ID Cloudflare *">
            <Input required value={productId} onChange={(e) => setProductId(e.target.value.toUpperCase())} placeholder="Ex : CPV_PRO" list="cf-apps-list" />
            <datalist id="cf-apps-list">
              {cfApps.map((a) => <option key={a.productId} value={a.productId}>{a.name}</option>)}
            </datalist>
          </Field>
          <Field label="Client (suivi Firebase)">
            <Select
              value={selectedClientId}
              onChange={(e) => {
                setSelectedClientId(e.target.value);
                const c = state.clients.find((x) => x.id === e.target.value);
                if (c) { setCustomerName(c.name); setCustomerEmail(c.email); }
              }}
            >
              <option value="">— Libre —</option>
              {state.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
          <Field label="Nom du titulaire *"><Input required value={customerName} onChange={(e) => setCustomerName(e.target.value)} /></Field>
          <Field label="E-mail"><Input type="email" value={customerEmail} onChange={(e) => setCustomerEmail(e.target.value)} /></Field>
          <Field label="Formule commerciale">
            <Select value={plan} onChange={(e) => setPlan(e.target.value as typeof plan)}>
              <option value="monthly">Mensuelle (30 j)</option>
              <option value="annual">Annuelle (365 j)</option>
              <option value="lifetime">À vie</option>
              <option value="test_day">Test interne (1 j)</option>
              <option value="owner">OWNER MASTER (interne)</option>
            </Select>
          </Field>
          <Field label="Mode d’accès V3">
            <Select
              value={effectiveMode}
              disabled={plan === 'owner'}
              onChange={(e) => setLicenseMode(e.target.value as LicenseMode)}
            >
              <option value="individual">Individuelle</option>
              <option value="collaborative">Collaborative (Workspace)</option>
              <option value="owner_master">OWNER MASTER</option>
            </Select>
          </Field>
          <Field label={`Appareils max (1–${productCap})`}>
            <Input type="number" min={1} max={productCap} value={maxDevices} onChange={(e) => setMaxDevices(e.target.value)} />
          </Field>
          <Field label="Pré-remplir depuis paiement confirmé">
            <Select
              value=""
              onChange={(e) => {
                const p = confirmedPayments.find((x) => x.id === e.target.value);
                if (p) {
                  setPaymentReference(p.reference || p.number);
                  setInvoiceId(p.invoiceId);
                  if (p.clientId) {
                    setSelectedClientId(p.clientId);
                    const c = state.clients.find((x) => x.id === p.clientId);
                    if (c) { setCustomerName(c.name); setCustomerEmail(c.email); }
                  }
                }
              }}
            >
              <option value="">— Choisir un paiement confirmé —</option>
              {confirmedPayments.map((p) => (
                <option key={p.id} value={p.id}>{p.number} · {p.reference || p.method}</option>
              ))}
            </Select>
          </Field>
        </div>

        {matchedProd && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-300">
            Politique catalogue <strong>{matchedProd.identifiant}</strong> : {matchedProd.cloudEnabled ? 'Cloud oui' : 'Cloud non'} · {matchedProd.collaborationEnabled ? `Collaboration (${matchedProd.maxUsers} util.)` : 'Mono-utilisateur'} · max {matchedProd.maxDevices} app.
          </div>
        )}

        <Field
          label={isInternalPlan ? 'Référence interne / note (optionnelle)' : 'Référence paiement confirmé *'}
          hint={isInternalPlan ? 'Facultatif pour test_day ou OWNER MASTER.' : 'Obligatoire côté Cloudflare pour les licences client.'}
        >
          <Input required={!isInternalPlan} value={paymentReference} onChange={(e) => setPaymentReference(e.target.value)} placeholder="Ex : MVOLA-..." />
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>Annuler</Button>
          <Button type="submit" variant="primary" disabled={busy}>{busy ? 'Émission…' : 'Émettre la licence'}</Button>
        </div>
      </form>
    </Modal>
  );
}

function PolicyModal({
  policy,
  onClose,
  onSave,
}: {
  policy: CfAppPolicy;
  onClose: () => void;
  onSave: (p: Omit<CfAppPolicy, 'updatedAt'>) => Promise<void>;
}) {
  const [f, setF] = useState({
    productId: policy.productId,
    cloudEnabled: policy.cloudEnabled,
    workspaceEnabled: policy.workspaceEnabled,
    collaborationEnabled: policy.collaborationEnabled,
    maxUsers: policy.maxUsers,
    maxDevices: policy.maxDevices,
  });
  const [busy, setBusy] = useState(false);

  return (
    <Modal open title={`Politique Cloud V3 — ${policy.productId}`} onClose={onClose} size="md">
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try { await onSave(f); } finally { setBusy(false); }
        }}
      >
        <div className="space-y-2.5">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={f.cloudEnabled}
              onChange={(e) => {
                const checked = e.target.checked;
                setF({ ...f, cloudEnabled: checked, ...(checked ? {} : { collaborationEnabled: false }) });
              }}
            />
            Cloud autorisé pour cette application
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={f.workspaceEnabled}
              onChange={(e) => {
                const checked = e.target.checked;
                setF({ ...f, workspaceEnabled: checked, ...(checked ? {} : { collaborationEnabled: false }) });
              }}
            />
            Espace de travail partagé (Workspace)
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={f.collaborationEnabled}
              onChange={(e) => {
                const checked = e.target.checked;
                setF({
                  ...f,
                  collaborationEnabled: checked,
                  ...(checked ? { cloudEnabled: true, workspaceEnabled: true, maxUsers: Math.max(2, f.maxUsers) } : {}),
                });
              }}
            />
            Mode collaboratif multi-utilisateur (Owner / Editor / Viewer)
          </label>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Utilisateurs max (1–100)">
            <Input type="number" min={1} max={100} value={f.maxUsers} onChange={(e) => setF({ ...f, maxUsers: Number(e.target.value) })} />
          </Field>
          <Field label="Appareils max (1–10)">
            <Input type="number" min={1} max={10} value={f.maxDevices} onChange={(e) => setF({ ...f, maxDevices: Number(e.target.value) })} />
          </Field>
        </div>
        <p className="text-xs text-slate-500">La collaboration exige Cloud + Workspace activés et au moins 2 utilisateurs max.</p>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Annuler</Button>
          <Button type="submit" variant="primary" disabled={busy}>{busy ? 'Enregistrement…' : 'Enregistrer sur D1'}</Button>
        </div>
      </form>
    </Modal>
  );
}

function NewCfAppModal({
  onClose,
  onCreate,
}: {
  onClose: () => void;
  onCreate: (d: { productId: string; name: string; description: string }) => Promise<void>;
}) {
  const [f, setF] = useState({ productId: '', name: '', description: '' });
  const [busy, setBusy] = useState(false);
  return (
    <Modal open title="Créer une application dans Cloudflare D1" onClose={onClose} size="sm">
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try { await onCreate(f); } finally { setBusy(false); }
        }}
      >
        <Field label="Product ID *"><Input required placeholder="Ex : MON_APP" value={f.productId} onChange={(e) => setF({ ...f, productId: e.target.value.toUpperCase() })} /></Field>
        <Field label="Nom *"><Input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Description"><Textarea rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Annuler</Button>
          <Button type="submit" variant="primary" disabled={busy}>{busy ? 'Création…' : 'Créer'}</Button>
        </div>
      </form>
    </Modal>
  );
}

function CloudQuotaModal({
  label,
  initial,
  onClose,
  onSave,
}: {
  label: string;
  initial: CfCloudEntitlements;
  onClose: () => void;
  onSave: (d: CfCloudEntitlements) => Promise<void>;
}) {
  const [enabled, setEnabled] = useState(initial.enabled);
  const [mb, setMb] = useState(String(Math.max(1, Math.round(initial.maxBytes / (1024 * 1024)))));
  const [reqDay, setReqDay] = useState(String(initial.requestsDay));
  const [busy, setBusy] = useState(false);

  return (
    <Modal open title="Droits & quotas Cloud (Cloudflare D1)" subtitle={label} onClose={onClose} size="sm">
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            await onSave({
              enabled,
              maxBytes: Math.min(1073741824, Math.max(1024, Math.round((Number(mb) || 1) * 1024 * 1024))),
              requestsDay: Math.min(100000, Math.max(1, Math.round(Number(reqDay) || 1))),
            });
          } finally { setBusy(false); }
        }}
      >
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          Cloud activé pour cette licence
        </label>
        <Field label="Quota stockage (Mio, max 1024)">
          <Input type="number" min={1} max={1024} value={mb} onChange={(e) => setMb(e.target.value)} />
        </Field>
        <Field label="Requêtes par jour (1–100 000)">
          <Input type="number" min={1} max={100000} value={reqDay} onChange={(e) => setReqDay(e.target.value)} />
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>Annuler</Button>
          <Button type="submit" variant="primary" disabled={busy}>{busy ? 'Enregistrement…' : 'Mettre à jour'}</Button>
        </div>
      </form>
    </Modal>
  );
}

function RevokeModal({
  label,
  onClose,
  onConfirm,
}: {
  label: string;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void>;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal open title={`Révoquer — ${label}`} onClose={onClose} size="sm">
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try { await onConfirm(reason); } finally { setBusy(false); }
        }}
      >
        <Field label="Motif de révocation *">
          <Textarea required rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Annuler</Button>
          <Button type="submit" variant="danger" disabled={busy}>{busy ? 'Révocation…' : 'Révoquer'}</Button>
        </div>
      </form>
    </Modal>
  );
}

function LocalLicenseDetailModal({
  lic,
  clientName,
  canWrite,
  onClose,
  onPrint,
  onUpdate,
  onRevoke,
}: {
  lic: LicenseRecord;
  clientName: string;
  canWrite: boolean;
  onClose: () => void;
  onPrint: () => void;
  onUpdate: (patch: Partial<Pick<LicenseRecord, 'status' | 'expiresAt' | 'maxDevices' | 'cloudEnabled' | 'notes'>>, comment: string) => Promise<void>;
  onRevoke: () => void;
}) {
  const [notes, setNotes] = useState(lic.notes || '');
  const [expiresAt, setExpiresAt] = useState(lic.expiresAt || '');
  return (
    <Modal open title={`${lic.number} — ${lic.productName}`} subtitle={`${clientName} · ${LICENSE_MODE_LABELS[lic.licenseMode]} · ${LICENSE_PLAN_LABELS[lic.type] || lic.type}`} onClose={onClose} size="md">
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 text-xs">
          <div><span className="text-slate-500">Référence :</span> <span className="font-mono font-semibold">{lic.licenseKey}</span></div>
          <div><span className="text-slate-500">Statut :</span> <StatusLabel label={lic.status} /></div>
          <div><span className="text-slate-500">Émise :</span> {dateFr(lic.issuedAt)}</div>
          <div><span className="text-slate-500">Paiement :</span> {lic.paymentReference || 'Interne'}</div>
          <div><span className="text-slate-500">Cloud :</span> {lic.cloudEnabled ? `${formatBytes(lic.cloudQuotaBytes)} · ${lic.cloudRequestsDay} req/j` : 'Désactivé'}</div>
          <div><span className="text-slate-500">Appareils max :</span> {lic.maxDevices}</div>
        </div>
        {canWrite && (
          <div className="space-y-3 border-t border-slate-200 pt-3 dark:border-slate-800">
            <Field label="Expiration (vide = à vie)"><Input type="date" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} /></Field>
            <Field label="Notes"><Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="primary" onClick={() => onUpdate({ expiresAt, notes }, 'Mise à jour dossier')}>Enregistrer</Button>
              {lic.status === 'active' && (
                <Button size="sm" variant="secondary" onClick={() => onUpdate({ status: 'suspendue' }, 'Suspendue manuellement')}>Suspendre</Button>
              )}
              {lic.status === 'suspendue' && (
                <Button size="sm" variant="secondary" onClick={() => onUpdate({ status: 'active' }, 'Réactivée')}>Réactiver</Button>
              )}
              {lic.status !== 'révoquée' && (
                <Button size="sm" variant="danger" onClick={onRevoke}>Révoquer</Button>
              )}
              <Button size="sm" variant="ghost" onClick={onPrint}><Printer className="h-3.5 w-3.5" /> Certificat</Button>
            </div>
          </div>
        )}
        <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
          <div className="mb-1 text-xs font-semibold text-slate-500">Historique</div>
          <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-300">
            {(lic.history || []).map((h, i) => (
              <li key={i}>{dateFr(h.at)} — {h.stage} {h.comment ? `· ${h.comment}` : ''} {h.by ? `(${h.by})` : ''}</li>
            ))}
          </ul>
        </div>
      </div>
    </Modal>
  );
}

function SaveVaultModal({
  hasExistingVault,
  bioCaps,
  onClose,
  onSave,
}: {
  hasExistingVault: boolean;
  bioCaps: BiometricCapabilities;
  onClose: () => void;
  onSave: (pin: string, enableBiometric: boolean) => Promise<void>;
}) {
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [enableBio, setEnableBio] = useState(bioCaps.ready);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  return (
    <Modal
      open
      title={hasExistingVault ? 'Changer le code PIN (4 chiffres)' : 'Enregistrer le jeton avec PIN & biométrie'}
      subtitle="Chiffrement local AES-GCM 256 (PBKDF2 210 000 itérations). Le jeton n’est jamais sauvegardé en clair."
      onClose={onClose}
      size="sm"
    >
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setErr('');
          if (!isValidPin4(pin)) {
            setErr('Le code PIN doit contenir exactement 4 chiffres.');
            return;
          }
          if (pin !== confirmPin) {
            setErr('Les deux codes PIN ne correspondent pas.');
            return;
          }
          setBusy(true);
          try {
            await onSave(pin, enableBio);
          } catch (submitErr) {
            setErr(submitErr instanceof Error ? submitErr.message : 'Erreur d’enregistrement.');
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="grid grid-cols-2 gap-3">
          <Field label="Code PIN (4 chiffres) *">
            <Input
              type="password"
              inputMode="numeric"
              maxLength={4}
              pattern="\d{4}"
              required
              autoComplete="new-password"
              placeholder="••••"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              className="text-center font-mono text-base tracking-[0.4em]"
            />
          </Field>
          <Field label="Confirmer le PIN *">
            <Input
              type="password"
              inputMode="numeric"
              maxLength={4}
              pattern="\d{4}"
              required
              autoComplete="new-password"
              placeholder="••••"
              value={confirmPin}
              onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              className="text-center font-mono text-base tracking-[0.4em]"
            />
          </Field>
        </div>

        <label className={`flex items-start gap-2 rounded-lg border p-3 text-xs ${bioCaps.ready ? 'border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-800/40' : 'border-slate-200 bg-slate-50/50 opacity-70 dark:border-slate-800'}`}>
          <input
            type="checkbox"
            checked={bioCaps.ready && enableBio}
            disabled={!bioCaps.ready}
            onChange={(e) => setEnableBio(e.target.checked)}
            className="mt-0.5"
          />
          <div>
            <div className="flex items-center gap-1.5 font-medium text-slate-900 dark:text-slate-100">
              <Fingerprint className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              Activer aussi le déverrouillage biométrique
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              {bioCaps.ready
                ? 'Utilise Touch ID, Face ID, Windows Hello ou empreinte digitale avec clé matérielle non exportable.'
                : bioCaps.reason || 'Non détecté sur cet appareil.'}
            </div>
          </div>
        </label>

        {err && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
            {err}
          </div>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Annuler</Button>
          <Button type="submit" variant="primary" disabled={busy || pin.length !== 4 || confirmPin.length !== 4}>
            <Lock className="h-3.5 w-3.5" /> {busy ? 'Chiffrement…' : 'Enregistrer'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

