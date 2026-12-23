import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  BarChart3,
  Boxes,
  FolderKanban,
  HardDrive,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Palette,
  ReceiptText,
  RefreshCw,
  ScrollText,
  Settings,
  Sparkles,
  Sun,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import {
  APP_VERSION,
  can,
  DEFAULT_WORKER_URL,
  defaultCompanyConfig,
  DomainError,
  uid,
  type ValidatedBackup,
} from './domain/domain';
import {
  applyAppearanceToDocument,
  loadLocalAppearance,
  saveLocalAppearance,
} from './lib/appearance';
import { exportBackupToLocalAndDownloads, getAutoBackupEnabled, saveLocalBrowserBackup } from './lib/backup';
import { auth, googleProvider, testConnection } from './lib/firebase';
import {
  addInvite,
  advanceProject,
  confirmPayment,
  convertLead,
  createBlueprint,
  createClient,
  createCredit,
  createInvoice,
  createLead,
  createLicenseRecord,
  createOperation,
  createOrderFromQuote,
  createPayment,
  createProduct,
  createProject,
  createQuote,
  deleteBlueprint,
  duplicateQuote,
  importBackupToFirestore,
  loadUserAppearance,
  loadWorkspace,
  moveLead,
  rejectPayment,
  removeInvite,
  resolveCurrentMember,
  saveCompanyConfig,
  saveUserAppearance,
  seedDemoWorkspace,
  setOrderStatus,
  setQuoteStatus,
  updateBlueprint,
  updateClient,
  updateDraftQuote,
  updateLicenseRecord,
  updateMemberRole,
  updateOperation,
  updateProduct,
  updateProject,
} from './lib/store';
import type {
  CfSession,
  CompanyConfig,
  MemberRecord,
  QuoteRecord,
  ResourceKey,
  Role,
  RouteId,
  UserAppearancePref,
  WorkspaceState,
} from './types';
import { AdminView } from './components/AdminView';
import { AiAssistantDrawer } from './components/AiAssistantDrawer';
import { AppearanceModal } from './components/AppearancePanel';
import { AuditView } from './components/AuditView';
import { BlueprintView } from './components/BlueprintView';
import { CatalogueView } from './components/CatalogueView';
import { CrmView } from './components/CrmView';
import { DashboardView } from './components/DashboardView';
import { LicensesView } from './components/LicensesView';
import { OperationsView } from './components/OperationsView';
import { PrintModal, type PrintPayload } from './components/PrintModal';
import { ProjectsView } from './components/ProjectsView';
import { QuoteModal } from './components/QuoteModal';
import { ReportingView } from './components/ReportingView';
import { SalesView } from './components/SalesView';
import { AppErrorBoundary, Button, ConfirmModal, SkeletonRows, ToastContainer, type ToastMessage } from './components/ui';

interface NavItem {
  id: RouteId;
  label: string;
  category: string;
  res: ResourceKey;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_GROUPS: Array<{ category: string; items: NavItem[] }> = [
  {
    category: 'Pilotage',
    items: [
      { id: 'dashboard', label: 'Vue d’ensemble', category: 'Pilotage', res: 'dashboard', icon: LayoutDashboard },
      { id: 'reporting', label: 'Statistiques & BI', category: 'Pilotage', res: 'reporting', icon: BarChart3 },
    ],
  },
  {
    category: 'Commerce & Offres',
    items: [
      { id: 'crm', label: 'Clients & Prospects', category: 'Commerce & Offres', res: 'crm', icon: Users },
      { id: 'conception', label: 'Studio de conception', category: 'Commerce & Offres', res: 'conception', icon: Sparkles },
      { id: 'catalogue', label: 'Catalogue Produits', category: 'Commerce & Offres', res: 'catalogue', icon: Boxes },
      { id: 'ventes', label: 'Devis & Facturation', category: 'Commerce & Offres', res: 'ventes', icon: ReceiptText },
    ],
  },
  {
    category: 'Livraison & Licences',
    items: [
      { id: 'projets', label: 'Projets sur mesure', category: 'Livraison & Licences', res: 'projets', icon: FolderKanban },
      { id: 'licences', label: 'Licences & Cloud V3', category: 'Livraison & Licences', res: 'licences', icon: KeyRound },
      { id: 'operations', label: 'Livraisons & Support', category: 'Livraison & Licences', res: 'operations', icon: Wrench },
    ],
  },
  {
    category: 'Gouvernance',
    items: [
      { id: 'admin', label: 'Paramètres & Sauvegardes', category: 'Gouvernance', res: 'admin', icon: Settings },
      { id: 'journal', label: 'Journal d’audit', category: 'Gouvernance', res: 'journal', icon: ScrollText },
    ],
  },
];

const NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((g) => g.items);

const EMPTY_STATE: WorkspaceState = {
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

function friendlyErrorMessage(err: unknown): string {
  if (err instanceof DomainError) return err.message;
  if (err instanceof Error) {
    try {
      const parsed = JSON.parse(err.message);
      if (parsed && typeof parsed.error === 'string') {
        if (parsed.error.toLowerCase().includes('permission') || parsed.error.toLowerCase().includes('insufficient')) {
          return 'Accès refusé par les règles de sécurité de la base de données.';
        }
        return parsed.error;
      }
    } catch {
      // plain Error
    }
    return err.message;
  }
  return 'Une erreur inattendue est survenue.';
}

export default function App() {
  const [appearance, setAppearance] = useState<UserAppearancePref>(() => {
    const initial = loadLocalAppearance();
    applyAppearanceToDocument(initial);
    return initial;
  });
  const dark = appearance.themeMode === 'dark';
  const [appearanceOpen, setAppearanceOpen] = useState(false);

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [member, setMember] = useState<MemberRecord | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');

  const [state, setState] = useState<WorkspaceState>(EMPTY_STATE);
  const [loadingData, setLoadingData] = useState(false);
  const [route, setRoute] = useState<RouteId>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // AppForge V3 Cloudflare credentials live STRICTLY in React memory (never persisted!)
  const [cfSession, setCfSession] = useState<CfSession>({
    mode: 'bearer',
    bearerToken: '',
    ownerToken: '',
    installationId: '',
    workerUrl: DEFAULT_WORKER_URL,
  });

  // Global modals
  const [quoteModal, setQuoteModal] = useState<{
    open: boolean;
    editing: QuoteRecord | null;
    defaultClientId?: string;
    presetLines?: Array<{ productId: string; designation: string; qty: string; price: string; discount: string }>;
    presetNotes?: string;
    fromBlueprintId?: string;
  }>({
    open: false,
    editing: null,
  });
  const [blueprintPreset, setBlueprintPreset] = useState<{ leadId?: string; clientId?: string }>({});
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [aiInitialPrompt, setAiInitialPrompt] = useState('');
  const [printPayload, setPrintPayload] = useState<PrintPayload>(null);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const notify = useCallback((text: string, kind: 'ok' | 'err' | 'info' = 'ok') => {
    const id = uid();
    setToasts((prev) => [...prev.slice(-3), { id, text, kind }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Theme & font application + localStorage sync
  useEffect(() => {
    applyAppearanceToDocument(appearance);
    saveLocalAppearance(appearance);
  }, [appearance]);

  const handleAppearanceChange = useCallback(
    (next: UserAppearancePref) => {
      setAppearance(next);
      if (member && member.active) {
        void saveUserAppearance(member.uid, next).catch(() => {
          // Non-blocking background sync
        });
      }
    },
    [member]
  );

  // Connectivity probe once on mount
  useEffect(() => {
    void testConnection();
  }, []);

  const refresh = useCallback(
    async (activeMember?: MemberRecord | null) => {
      const m = activeMember ?? member;
      if (!m || !m.active) return;
      setLoadingData(true);
      try {
        const next = await loadWorkspace(m);
        setState(next);
        if (
          getAutoBackupEnabled() &&
          next.clients.length + next.products.length + next.quotes.length + next.licenses.length + next.blueprints.length > 0
        ) {
          saveLocalBrowserBackup(next);
        }
        setCfSession((prev) => ({
          ...prev,
          workerUrl: prev.workerUrl && prev.workerUrl !== DEFAULT_WORKER_URL
            ? prev.workerUrl
            : next.config.workerUrl || DEFAULT_WORKER_URL,
        }));
      } catch (err) {
        notify(friendlyErrorMessage(err), 'err');
      } finally {
        setLoadingData(false);
      }
    },
    [member, notify]
  );

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setUser(fbUser);
      setAuthError('');
      if (!fbUser) {
        setMember(null);
        setState(EMPTY_STATE);
        // Clear any in-memory Cloudflare admin tokens on sign-out
        setCfSession((prev) => ({ ...prev, mode: 'bearer', bearerToken: '', ownerToken: '', installationId: '' }));
        setAuthReady(true);
        return;
      }
      try {
        const resolved = await resolveCurrentMember(fbUser);
        setMember(resolved);
        if (resolved && resolved.active) {
          const firstPermitted = NAV_ITEMS.find((n) => can(resolved.role, n.res, 'r'))?.id || 'dashboard';
          setRoute((curr) => {
            const currItem = NAV_ITEMS.find((n) => n.id === curr);
            return currItem && can(resolved.role, currItem.res, 'r') ? curr : firstPermitted;
          });
          void loadUserAppearance(resolved.uid)
            .then((remotePref) => {
              if (remotePref) setAppearance(remotePref);
            })
            .catch(() => {
              // Keep local appearance on network hiccup
            });
          await refresh(resolved);
        } else {
          setState(EMPTY_STATE);
        }
      } catch (err) {
        setAuthError(friendlyErrorMessage(err));
        setMember(null);
      } finally {
        setAuthReady(true);
      }
    });
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSignIn = async () => {
    setAuthBusy(true);
    setAuthError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(friendlyErrorMessage(err));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    setConfirmSignOut(false);
    try {
      await signOut(auth);
    } catch (err) {
      notify(friendlyErrorMessage(err), 'err');
    }
  };

  const runAction = useCallback(
    async (fn: () => Promise<void>, successMsg?: string): Promise<boolean> => {
      try {
        await fn();
        if (successMsg) notify(successMsg, 'ok');
        await refresh();
        return true;
      } catch (err) {
        notify(friendlyErrorMessage(err), 'err');
        return false;
      }
    },
    [notify, refresh]
  );

  const visibleGroups = useMemo(
    () =>
      member
        ? NAV_GROUPS.map((g) => ({
            category: g.category,
            items: g.items.filter((n) => can(member.role, n.res, 'r')),
          })).filter((g) => g.items.length > 0)
        : [],
    [member]
  );
  const visibleNav = useMemo(() => visibleGroups.flatMap((g) => g.items), [visibleGroups]);
  const currentNav = visibleNav.find((n) => n.id === route) || visibleNav[0];
  const mobileQuickNav = visibleNav.slice(0, 4);

  // Loading gate
  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6 dark:bg-slate-950">
        <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 text-sm font-semibold text-slate-900 dark:text-slate-100">AppForge Studio Business Ultimate</div>
          <SkeletonRows rows={3} />
        </div>
      </div>
    );
  }

  // Signed-out screen
  if (!user) {
    return (
      <AppErrorBoundary>
        <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6 dark:bg-slate-950">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-8 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="accent-bg flex h-9 w-9 shrink-0 items-center justify-center rounded-lg font-mono text-sm font-bold text-white">
                  AF
                </div>
                <div>
                  <h1 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    AppForge Studio Business Ultimate
                  </h1>
                  <p className="text-xs text-slate-500 dark:text-slate-400">CRM, facturation & licences V3</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleAppearanceChange({ ...appearance, themeMode: dark ? 'light' : 'dark' })}
                aria-label="Basculer le thème"
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>
            </div>

            <p className="mt-6 text-sm text-slate-600 dark:text-slate-300">
              Connectez-vous avec votre compte Google vérifié pour accéder à l’espace de gestion commerciale et à l’administration des licences Cloudflare V3.
            </p>

            {authError && (
              <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200">
                {authError}
              </div>
            )}

            <div className="mt-6">
              <Button variant="primary" className="w-full py-2.5" disabled={authBusy} onClick={() => void handleSignIn()}>
                {authBusy ? 'Connexion en cours…' : 'Se connecter avec Google'}
              </Button>
            </div>
          </div>
        </div>
      </AppErrorBoundary>
    );
  }

  // Unauthorized or deactivated account screen
  if (!member || !member.active) {
    return (
      <AppErrorBoundary>
        <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6 dark:bg-slate-950">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-8 dark:border-slate-800 dark:bg-slate-900">
            <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              {member && !member.active ? 'Compte désactivé' : 'En attente d’autorisation'}
            </h1>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
              {member && !member.active
                ? 'Votre accès a été suspendu par un administrateur. Contactez la direction pour réactiver votre compte.'
                : `L’adresse ${user.email || 'connectée'} n’est pas encore invitée dans cet espace. Demandez à l’administrateur de l’ajouter dans l’onglet Équipe & invitations.`}
            </p>
            <div className="mt-6 flex justify-end">
              <Button variant="secondary" onClick={() => void handleSignOut()}>
                <LogOut className="h-4 w-4" /> Se déconnecter
              </Button>
            </div>
          </div>
        </div>
      </AppErrorBoundary>
    );
  }

  const navigate = (next: RouteId) => {
    setRoute(next);
    setMobileMenuOpen(false);
  };

  return (
    <AppErrorBoundary>
      <div className="flex min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
        {/* Desktop Sidebar */}
        <aside className="hidden w-[260px] shrink-0 flex-col border-r border-slate-200 bg-white lg:flex dark:border-slate-800 dark:bg-slate-900">
          <div className="flex h-16 items-center gap-2.5 border-b border-slate-200 px-5 dark:border-slate-800">
            <div className="accent-bg flex h-8 w-8 shrink-0 items-center justify-center rounded-lg font-mono text-xs font-bold text-white">
              AF
            </div>
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                {state.config.name || 'AppForge Studio Business Ultimate'}
              </div>
              <div className="flex items-center gap-1.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                <span>Business Ultimate · V3</span>
                <span className="rounded bg-blue-100 px-1.5 py-0.2 font-mono text-[10px] font-semibold text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                  {APP_VERSION}
                </span>
              </div>
            </div>
          </div>

          <nav className="flex-1 space-y-4 overflow-y-auto px-3 py-4" aria-label="Navigation principale">
            {visibleGroups.map((group) => (
              <div key={group.category} className="space-y-0.5">
                <div className="px-3 pb-1 text-[11px] font-semibold text-slate-400 dark:text-slate-500">
                  {group.category}
                </div>
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = currentNav?.id === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigate(item.id)}
                      className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors ${
                        active
                          ? 'nav-accent-active font-semibold'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>

          <div className="border-t border-slate-200 p-4 dark:border-slate-800">
            <div className="truncate text-xs font-medium text-slate-900 dark:text-slate-100">{member.name}</div>
            <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">{member.role}</div>
            <div className="mt-3 flex items-center gap-1.5">
              <Button size="sm" variant="secondary" className="flex-1" onClick={() => setConfirmSignOut(true)}>
                <LogOut className="h-3.5 w-3.5" /> Quitter
              </Button>
              <button
                type="button"
                title="Personnaliser thème & police"
                onClick={() => setAppearanceOpen(true)}
                aria-label="Personnaliser thème et police"
                className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Palette className="h-4 w-4" />
              </button>
              <button
                type="button"
                title={dark ? 'Passer au thème clair' : 'Passer au thème sombre'}
                onClick={() => handleAppearanceChange({ ...appearance, themeMode: dark ? 'light' : 'dark' })}
                aria-label="Basculer le thème"
                className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>
            </div>
          </div>
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <div className="fixed inset-0 bg-slate-950/60" onClick={() => setMobileMenuOpen(false)} />
            <div className="relative z-10 flex w-72 max-w-[82vw] flex-col bg-white dark:bg-slate-900">
              <div className="flex h-14 items-center justify-between border-b border-slate-200 px-4 dark:border-slate-800">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="truncate text-sm font-semibold">
                    {state.config.name || 'AppForge Studio Business Ultimate'}
                  </span>
                  <span className="shrink-0 rounded bg-blue-100 px-1.5 py-0.2 font-mono text-[10px] font-semibold text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                    {APP_VERSION}
                  </span>
                </div>
                <button type="button" onClick={() => setMobileMenuOpen(false)} aria-label="Fermer le menu">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <nav className="flex-1 space-y-4 overflow-y-auto px-3 py-3">
                {visibleGroups.map((group) => (
                  <div key={group.category} className="space-y-0.5">
                    <div className="px-3 pb-1 text-[11px] font-semibold text-slate-400 dark:text-slate-500">
                      {group.category}
                    </div>
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const active = currentNav?.id === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => navigate(item.id)}
                          className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium ${
                            active
                              ? 'nav-accent-active font-semibold'
                              : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                          }`}
                        >
                          <Icon className="h-4 w-4 shrink-0" />
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                ))}
              </nav>
              <div className="border-t border-slate-200 p-4 dark:border-slate-800">
                <div className="text-xs font-medium">{member.name}</div>
                <div className="text-[11px] text-slate-500">{member.role}</div>
                <div className="mt-3 flex gap-2">
                  <Button size="sm" variant="secondary" className="flex-1" onClick={() => setConfirmSignOut(true)}>
                    <LogOut className="h-3.5 w-3.5" /> Quitter
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => setAppearanceOpen(true)}>
                    <Palette className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => handleAppearanceChange({ ...appearance, themeMode: dark ? 'light' : 'dark' })}
                  >
                    {dark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Main Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur lg:h-16 lg:px-6 dark:border-slate-800 dark:bg-slate-900/95">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Ouvrir le menu"
                className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="min-w-0">
                {currentNav && (
                  <div className="hidden text-[11px] text-slate-400 sm:block dark:text-slate-500">
                    {currentNav.category}
                  </div>
                )}
                <h1 className="truncate text-base font-semibold text-slate-900 dark:text-slate-100">
                  {currentNav?.label || 'AppForge Studio Business Ultimate'}
                </h1>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {can(member.role, 'admin', 'r') && (
                <Button
                  size="sm"
                  variant="secondary"
                  title="Sauvegarder localement et exporter vers Download/Backup"
                  onClick={async () => {
                    try {
                      const res = await exportBackupToLocalAndDownloads(state);
                      notify(
                        res.delivery === 'directory'
                          ? `Sauvegarde locale + enregistrée dans le dossier « ${res.folderName} ».`
                          : `Sauvegarde locale + téléchargée (Backup-${res.snapshot.filename}) dans Téléchargements.`,
                        'ok'
                      );
                    } catch (err) {
                      notify(friendlyErrorMessage(err), 'err');
                    }
                  }}
                >
                  <HardDrive className="h-3.5 w-3.5" />
                  <span className="hidden md:inline">Sauvegarder</span>
                </Button>
              )}
              <Button
                size="sm"
                variant="secondary"
                title="Personnaliser le thème, la couleur et la police"
                onClick={() => setAppearanceOpen(true)}
              >
                <Palette className="h-3.5 w-3.5" />
                <span className="hidden xl:inline">Apparence</span>
              </Button>
              <Button
                size="sm"
                variant="primary"
                onClick={() => setAiDrawerOpen(true)}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Assistant IA</span>
              </Button>
              <Button size="sm" variant="secondary" disabled={loadingData} onClick={() => void refresh()}>
                <RefreshCw className={`h-3.5 w-3.5 ${loadingData ? 'animate-spin' : ''}`} />
                <span className="hidden md:inline">Actualiser</span>
              </Button>
            </div>
          </header>

          <main className="flex-1 overflow-x-hidden p-4 pb-24 lg:p-6 lg:pb-8">
            <div className="mx-auto max-w-[1440px]">
              {loadingData && !state.clients.length && !state.products.length ? (
                <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                  <SkeletonRows rows={6} />
                </div>
              ) : currentNav?.id === 'dashboard' ? (
                <DashboardView
                  state={state}
                  member={member}
                  onNavigate={navigate}
                />
              ) : currentNav?.id === 'crm' ? (
                <CrmView
                  state={state}
                  member={member}
                  onCreateLead={(d) => runAction(() => createLead(member, d), 'Prospect créé.')}
                  onMoveLead={async (id, stage) => {
                    await runAction(() => moveLead(member, state, id, stage), `Prospect déplacé vers « ${stage} ».`);
                  }}
                  onConvertLead={async (id) => {
                    await runAction(() => convertLead(member, state, id), 'Prospect converti en client.');
                  }}
                  onCreateClient={(d) =>
                    runAction(async () => {
                      await createClient(member, d);
                    }, 'Client créé.')
                  }
                  onUpdateClient={(id, d) => runAction(() => updateClient(member, id, d), 'Client mis à jour.')}
                  onNewQuoteForClient={(clientId) => setQuoteModal({ open: true, editing: null, defaultClientId: clientId })}
                  onStartBlueprint={(preset) => {
                    setBlueprintPreset(preset);
                    setRoute('conception');
                  }}
                />
              ) : currentNav?.id === 'conception' ? (
                <BlueprintView
                  state={state}
                  member={member}
                  initialLeadId={blueprintPreset.leadId}
                  initialClientId={blueprintPreset.clientId}
                  onClearPreset={() => setBlueprintPreset({})}
                  onSaveBlueprint={async (existingId, payload) => {
                    try {
                      if (existingId) {
                        await updateBlueprint(member, existingId, payload);
                        notify('Dossier de conception mis à jour.', 'ok');
                        await refresh();
                        const existing = state.blueprints.find((b) => b.id === existingId);
                        return { id: existingId, number: existing?.number || 'CDC' };
                      }
                      const created = await createBlueprint(member, payload);
                      notify(`Dossier ${created.number} enregistré.`, 'ok');
                      await refresh();
                      return created;
                    } catch (err) {
                      notify(friendlyErrorMessage(err), 'err');
                      return null;
                    }
                  }}
                  onDeleteBlueprint={async (id, label) => {
                    await runAction(() => deleteBlueprint(member, id, label), 'Dossier supprimé.');
                  }}
                  onCreateQuoteFromBlueprint={({ blueprintId, clientId, notes, lines }) => {
                    setQuoteModal({
                      open: true,
                      editing: null,
                      defaultClientId: clientId || undefined,
                      presetLines: lines,
                      presetNotes: notes,
                      fromBlueprintId: blueprintId,
                    });
                  }}
                  onCreateProjectFromBlueprint={async ({ id, name, clientId, notes }) => {
                    try {
                      const newProjectId = await createProject(member, state, { name, personal: false, clientId, notes });
                      await updateBlueprint(member, id, { status: 'en projet', projectId: newProjectId });
                      notify('Projet Circuit B créé depuis la conception.', 'ok');
                      await refresh();
                      return newProjectId;
                    } catch (err) {
                      notify(friendlyErrorMessage(err), 'err');
                      return null;
                    }
                  }}
                  onCreateProductFromBlueprint={async (bp) => {
                    try {
                      const newProductId = await createProduct(member, state, {
                        identifiant: bp.identifiant,
                        name: bp.name,
                        type: 'sur mesure',
                        category: 'Conception guidée',
                        price: bp.price,
                        cloudEnabled: bp.cloudEnabled,
                        workspaceEnabled: bp.workspaceEnabled,
                        collaborationEnabled: bp.collaborationEnabled,
                        maxUsers: bp.maxUsers,
                        maxDevices: bp.maxDevices,
                        description: bp.description,
                        status: 'actif',
                      });
                      await updateBlueprint(member, bp.id, { productId: newProductId });
                      notify('Application ajoutée au catalogue V3.', 'ok');
                      await refresh();
                      return newProductId;
                    } catch (err) {
                      notify(friendlyErrorMessage(err), 'err');
                      return null;
                    }
                  }}
                  onPrintBlueprint={(item) => setPrintPayload({ kind: 'blueprint', item })}
                  onOpenAssistant={(prompt) => {
                    setAiInitialPrompt(prompt);
                    setAiDrawerOpen(true);
                  }}
                  notify={notify}
                />
              ) : currentNav?.id === 'catalogue' ? (
                <CatalogueView
                  state={state}
                  member={member}
                  onCreate={(d) =>
                    runAction(async () => {
                      await createProduct(member, state, d);
                    }, 'Produit ajouté au catalogue.')
                  }
                  onUpdate={(id, d) => runAction(() => updateProduct(member, id, d), 'Produit mis à jour.')}
                />
              ) : currentNav?.id === 'ventes' ? (
                <SalesView
                  state={state}
                  member={member}
                  onNewQuote={() => setQuoteModal({ open: true, editing: null })}
                  onEditQuote={(q) => setQuoteModal({ open: true, editing: q })}
                  onDuplicateQuote={async (id) => {
                    await runAction(() => duplicateQuote(member, state, id), 'Devis dupliqué en brouillon.');
                  }}
                  onSetQuoteStatus={async (id, status) => {
                    await runAction(() => setQuoteStatus(member, state, id, status), `Devis passé à « ${status} ».`);
                  }}
                  onCreateOrderFromQuote={async (quoteId) => {
                    await runAction(() => createOrderFromQuote(member, state, quoteId), 'Commande créée.');
                  }}
                  onSetOrderStatus={async (id, status) => {
                    await runAction(() => setOrderStatus(member, state, id, status), `Commande passée à « ${status} ».`);
                  }}
                  onCreateInvoice={(d) => runAction(() => createInvoice(member, state, d), 'Facture émise.')}
                  onCreateCredit={(d) => runAction(() => createCredit(member, state, d), 'Avoir émis.')}
                  onCreatePayment={(d) => runAction(() => createPayment(member, state, d), 'Paiement enregistré en attente.')}
                  onConfirmPayment={async (id) => {
                    await runAction(() => confirmPayment(member, state, id), 'Paiement confirmé.');
                  }}
                  onRejectPayment={(id, reason) => runAction(() => rejectPayment(member, state, id, reason), 'Paiement rejeté.')}
                  onPrint={(payload) => setPrintPayload(payload)}
                />
              ) : currentNav?.id === 'projets' ? (
                <ProjectsView
                  state={state}
                  member={member}
                  onCreateProject={(d) =>
                    runAction(async () => {
                      await createProject(member, state, d);
                    }, 'Projet créé.')
                  }
                  onUpdateProject={(id, patch) => runAction(() => updateProject(member, state, id, patch), 'Projet mis à jour.')}
                  onAdvanceProject={(id, comment) => runAction(() => advanceProject(member, state, id, comment), 'Étape avancée.')}
                />
              ) : currentNav?.id === 'licences' ? (
                <LicensesView
                  state={state}
                  member={member}
                  cfSession={cfSession}
                  onCfSessionChange={setCfSession}
                  onSaveWorkerUrl={
                    can(member.role, 'admin', 'w')
                      ? (nextUrl) =>
                          runAction(
                            () => saveCompanyConfig(member, { ...state.config, workerUrl: nextUrl.trim() }),
                            'URL du Worker enregistrée.'
                          )
                      : undefined
                  }
                  onCreateLocalLicense={(d) =>
                    runAction(async () => {
                      await createLicenseRecord(member, state, d);
                    }, 'Dossier licence enregistré.')
                  }
                  onUpdateLocalLicense={(id, patch, comment) =>
                    runAction(() => updateLicenseRecord(member, state, id, patch, comment), 'Licence mise à jour.')
                  }
                  onPrintLicense={(item) => setPrintPayload({ kind: 'license', item })}
                  onOpenAssistant={(prompt) => {
                    setAiInitialPrompt(prompt);
                    setAiDrawerOpen(true);
                  }}
                  notify={notify}
                />
              ) : currentNav?.id === 'operations' ? (
                <OperationsView
                  state={state}
                  member={member}
                  onCreate={(d) => runAction(() => createOperation(member, d), 'Élément créé.')}
                  onUpdate={(id, patch) => runAction(() => updateOperation(member, id, patch), 'Mise à jour enregistrée.')}
                />
              ) : currentNav?.id === 'reporting' ? (
                <ReportingView state={state} />
              ) : currentNav?.id === 'admin' ? (
                <AdminView
                  state={state}
                  member={member}
                  appearance={appearance}
                  onChangeAppearance={handleAppearanceChange}
                  onSaveConfig={(next: CompanyConfig) => runAction(() => saveCompanyConfig(member, next), 'Paramètres enregistrés.')}
                  onAddInvite={(d: { email: string; name: string; role: Role }) => runAction(() => addInvite(member, d), 'Invitation ajoutée.')}
                  onRemoveInvite={async (email) => {
                    await runAction(() => removeInvite(member, email), 'Invitation retirée.');
                  }}
                  onUpdateMember={(target, patch) => runAction(() => updateMemberRole(member, target, patch), 'Profil membre mis à jour.')}
                  onImportBackup={(backup: ValidatedBackup) =>
                    runAction(async () => {
                      await importBackupToFirestore(member, backup);
                    }, 'Sauvegarde importée.')
                  }
                  onSeedDemo={async () => {
                    await runAction(() => seedDemoWorkspace(member, state), 'Données [Démo] chargées.');
                  }}
                  notify={notify}
                />
              ) : currentNav?.id === 'journal' ? (
                <AuditView state={state} />
              ) : null}
            </div>
          </main>
        </div>

        {/* Mobile Bottom Navigation */}
        <nav
          aria-label="Navigation rapide"
          className="fixed inset-x-0 bottom-0 z-30 flex h-14 items-center justify-around border-t border-slate-200 bg-white lg:hidden dark:border-slate-800 dark:bg-slate-900"
        >
          {mobileQuickNav.map((item) => {
            const Icon = item.icon;
            const active = currentNav?.id === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                className={`flex flex-1 flex-col items-center justify-center gap-0.5 py-1 text-[10px] font-medium ${
                  active ? 'accent-text font-semibold' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span className="truncate max-w-[72px]">{item.label.split(' ')[0]}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="flex flex-1 flex-col items-center justify-center gap-0.5 py-1 text-[10px] font-medium text-slate-500 dark:text-slate-400"
          >
            <Menu className="h-4 w-4" />
            <span>Plus</span>
          </button>
        </nav>

        {/* Global Modals & Toasts */}
        {quoteModal.open && (
          <QuoteModal
            open={quoteModal.open}
            state={state}
            editing={quoteModal.editing}
            defaultClientId={quoteModal.defaultClientId}
            presetLines={quoteModal.presetLines}
            presetNotes={quoteModal.presetNotes}
            onClose={() => setQuoteModal({ open: false, editing: null })}
            onSave={async (data) => {
              if (quoteModal.editing) {
                return runAction(() => updateDraftQuote(member, state, quoteModal.editing!.id, data), 'Devis brouillon mis à jour.');
              }
              try {
                const newQuoteId = await createQuote(member, state, data);
                if (quoteModal.fromBlueprintId) {
                  await updateBlueprint(member, quoteModal.fromBlueprintId, { status: 'devis créé', quoteId: newQuoteId });
                }
                notify('Devis créé.', 'ok');
                await refresh();
                return true;
              } catch (err) {
                notify(friendlyErrorMessage(err), 'err');
                return false;
              }
            }}
          />
        )}

        <AiAssistantDrawer
          open={aiDrawerOpen}
          memberUid={member.uid}
          state={state}
          initialPrompt={aiInitialPrompt}
          onClearInitialPrompt={() => setAiInitialPrompt('')}
          onClose={() => setAiDrawerOpen(false)}
          notify={notify}
        />

        <AppearanceModal
          open={appearanceOpen}
          pref={appearance}
          onChange={handleAppearanceChange}
          onClose={() => setAppearanceOpen(false)}
        />

        <PrintModal payload={printPayload} state={state} onClose={() => setPrintPayload(null)} />

        <ConfirmModal
          open={confirmSignOut}
          title="Se déconnecter ?"
          message="Votre session Google sera fermée et les jetons d’administration Cloudflare en mémoire seront effacés."
          confirmLabel="Se déconnecter"
          onCancel={() => setConfirmSignOut(false)}
          onConfirm={() => void handleSignOut()}
        />

        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </div>
    </AppErrorBoundary>
  );
}
