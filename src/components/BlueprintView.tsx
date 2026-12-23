import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Boxes,
  Check,
  Copy,
  Download,
  FolderKanban,
  Loader2,
  Plus,
  Printer,
  ReceiptText,
  Save,
  Share2,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import {
  BLUEPRINT_AUTH_MODES,
  BLUEPRINT_DELIVERABLES,
  BLUEPRINT_MODULES,
  BLUEPRINT_NAVIGATION,
  BLUEPRINT_PLATFORMS,
  BLUEPRINT_PREMIUM_FEATURES,
  BLUEPRINT_SECTOR_PRESETS,
  BLUEPRINT_SECTORS,
  BLUEPRINT_SECURITY_RULES,
  BLUEPRINT_STORAGE_MODES,
  BLUEPRINT_TYPOGRAPHIES,
  BLUEPRINT_VISUAL_STYLES,
  buildBlueprintFromLead,
  buildBlueprintPrompt,
  buildQuoteLinesFromBlueprint,
  computeCompleteness,
  defaultBlueprintSpec,
  estimateBlueprintPrice,
  normalizeBlueprintPolicy,
  parseBlueprintSpec,
  type PromptFormat,
} from '../domain/blueprint';
import { analyzeBriefWithAi, refinePromptWithAi } from '../lib/ai';
import {
  can,
  dateFr,
  downloadTextFile,
  formatMoney,
  isoDay,
  normalizeProductCode,
} from '../domain/domain';
import type {
  BlueprintRecord,
  BlueprintSpec,
  BlueprintStatus,
  MemberRecord,
  WorkspaceState,
} from '../types';
import {
  Button,
  ConfirmModal,
  EmptyState,
  Field,
  Input,
  SearchBar,
  SectionCard,
  Select,
  StatusLabel,
  TabBar,
  Textarea,
} from './ui';

const STEPS = [
  { id: 0, label: '1. Besoin & identité' },
  { id: 1, label: '2. Plateformes & V3' },
  { id: 2, label: '3. Modules & métier' },
  { id: 3, label: '4. Design & Premium' },
  { id: 4, label: '5. Sécurité & devis' },
  { id: 5, label: '6. Prompt IA & actions' },
];

function toggleItem(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((x) => x !== value) : [...list, value];
}

export function BlueprintView({
  state,
  member,
  initialLeadId,
  initialClientId,
  onClearPreset,
  onSaveBlueprint,
  onDeleteBlueprint,
  onCreateQuoteFromBlueprint,
  onCreateProjectFromBlueprint,
  onCreateProductFromBlueprint,
  onPrintBlueprint,
  onShareBlueprint,
  onOpenAssistant,
  notify,
}: {
  state: WorkspaceState;
  member: MemberRecord;
  initialLeadId?: string;
  initialClientId?: string;
  onClearPreset?: () => void;
  onSaveBlueprint: (
    existingId: string | null,
    payload: {
      appName: string;
      productCode?: string;
      status: BlueprintStatus;
      leadId?: string;
      clientId?: string;
      productId?: string;
      projectId?: string;
      quoteId?: string;
      estimatedPrice: number;
      specJson: string;
    }
  ) => Promise<{ id: string; number: string } | null>;
  onDeleteBlueprint: (id: string, label: string) => Promise<void>;
  onCreateQuoteFromBlueprint: (data: {
    blueprintId: string;
    clientId: string;
    notes: string;
    lines: Array<{ productId: string; designation: string; qty: string; price: string; discount: string }>;
  }) => void;
  onCreateProjectFromBlueprint: (bp: {
    id: string;
    name: string;
    clientId?: string;
    notes: string;
  }) => Promise<string | null>;
  onCreateProductFromBlueprint: (bp: {
    id: string;
    identifiant: string;
    name: string;
    price: number;
    cloudEnabled: boolean;
    workspaceEnabled: boolean;
    collaborationEnabled: boolean;
    maxUsers: number;
    maxDevices: number;
    description: string;
  }) => Promise<string | null>;
  onPrintBlueprint?: (bp: BlueprintRecord) => void;
  onShareBlueprint?: (bp: BlueprintRecord) => void;
  onOpenAssistant?: (initialPrompt: string) => void;
  notify: (text: string, kind?: 'ok' | 'err' | 'info') => void;
}) {
  const cur = state.config.currency || 'Ar';
  const canWrite = can(member.role, 'conception', 'w');
  const isAdmin = can(member.role, 'admin', 'w');

  const [mode, setMode] = useState<'list' | 'wizard'>(initialLeadId || initialClientId ? 'wizard' : 'list');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('tous');
  const [offerFilter, setOfferFilter] = useState('tous');
  const [linkFilter, setLinkFilter] = useState<'tous' | 'sans_devis' | 'avec_devis' | 'en_projet'>('tous');
  const [sortBy, setSortBy] = useState<'recent' | 'price_desc' | 'price_asc' | 'completeness_desc' | 'name'>('recent');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const [status, setStatus] = useState<BlueprintStatus>('brouillon');
  const [leadId, setLeadId] = useState(initialLeadId || '');
  const [clientId, setClientId] = useState(initialClientId || '');
  const [productId, setProductId] = useState('');
  const [projectId, setProjectId] = useState('');
  const [quoteId, setQuoteId] = useState('');
  const [customModuleInput, setCustomModuleInput] = useState('');
  const [promptFormat, setPromptFormat] = useState<PromptFormat>('ai_build');
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<BlueprintRecord | null>(null);
  const [aiBrief, setAiBrief] = useState('');
  const [aiAnalyzing, setAiAnalyzing] = useState(false);
  const [aiQuestions, setAiQuestions] = useState<string[]>([]);
  const [aiPitch, setAiPitch] = useState('');
  const [aiRefining, setAiRefining] = useState(false);
  const [refinedPrompt, setRefinedPrompt] = useState<Record<string, string>>({});

  const [spec, setSpec] = useState<BlueprintSpec>(() => {
    if (initialLeadId) {
      const lead = state.leads.find((l) => l.id === initialLeadId);
      if (lead) return defaultBlueprintSpec(buildBlueprintFromLead(lead, state));
    }
    if (initialClientId) {
      const cli = state.clients.find((c) => c.id === initialClientId);
      if (cli) {
        return defaultBlueprintSpec({
          appName: `${cli.name} App`,
          audience: cli.name,
          productCode: normalizeProductCode(cli.name).slice(0, 20),
        });
      }
    }
    return defaultBlueprintSpec();
  });

  const clientObj = state.clients.find((c) => c.id === clientId);
  const leadObj = state.leads.find((l) => l.id === leadId);

  const suggestedPrice = useMemo(() => estimateBlueprintPrice(spec), [spec]);
  const completeness = useMemo(() => computeCompleteness(spec), [spec]);
  const promptText = useMemo(
    () =>
      buildBlueprintPrompt(spec, promptFormat, {
        companyName: state.config.name,
        currency: cur,
        workerUrl: state.config.workerUrl,
        client: clientObj,
        lead: leadObj,
      }),
    [spec, promptFormat, state.config.name, cur, state.config.workerUrl, clientObj, leadObj]
  );

  const filteredList = useMemo(() => {
    const term = search.trim().toLowerCase();
    const list = state.blueprints.filter((b) => {
      if (statusFilter !== 'tous' && b.status !== statusFilter) return false;
      const parsed = parseBlueprintSpec(b.specJson);
      if (offerFilter !== 'tous' && parsed.offerTier !== offerFilter) return false;
      const linkedQuote = state.quotes.find((q) => q.id === b.quoteId || q.blueprintId === b.id);
      if (linkFilter === 'sans_devis' && linkedQuote) return false;
      if (linkFilter === 'avec_devis' && !linkedQuote) return false;
      if (linkFilter === 'en_projet' && !b.projectId) return false;
      if (!term) return true;
      const cliName = state.clients.find((c) => c.id === b.clientId)?.name || '';
      const leadName = state.leads.find((l) => l.id === b.leadId)?.company || '';
      return [b.number, b.appName, b.productCode, b.status, cliName, leadName, parsed.sector, parsed.offerTier].some((v) =>
        String(v || '').toLowerCase().includes(term)
      );
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'price_desc') return (b.estimatedPrice || 0) - (a.estimatedPrice || 0);
      if (sortBy === 'price_asc') return (a.estimatedPrice || 0) - (b.estimatedPrice || 0);
      if (sortBy === 'completeness_desc') {
        return computeCompleteness(parseBlueprintSpec(b.specJson)).score - computeCompleteness(parseBlueprintSpec(a.specJson)).score;
      }
      if (sortBy === 'name') return a.appName.localeCompare(b.appName);
      return b.number.localeCompare(a.number);
    });
  }, [state.blueprints, state.clients, state.leads, state.quotes, search, statusFilter, offerFilter, linkFilter, sortBy]);

  const startNew = (lead?: string, client?: string) => {
    setEditingId(null);
    setStep(0);
    setStatus('brouillon');
    setLeadId(lead || '');
    setClientId(client || '');
    setProductId('');
    setProjectId('');
    setQuoteId('');
    setSpec(defaultBlueprintSpec());
    setMode('wizard');
  };

  const openExisting = (bp: BlueprintRecord) => {
    setEditingId(bp.id);
    setStep(0);
    setStatus(bp.status);
    setLeadId(bp.leadId || '');
    setClientId(bp.clientId || '');
    setProductId(bp.productId || '');
    setProjectId(bp.projectId || '');
    setQuoteId(bp.quoteId || '');
    setSpec(parseBlueprintSpec(bp.specJson));
    setMode('wizard');
  };

  const duplicateExisting = (bp: BlueprintRecord) => {
    const parsed = parseBlueprintSpec(bp.specJson);
    setEditingId(null);
    setStep(0);
    setStatus('brouillon');
    setLeadId(bp.leadId || '');
    setClientId(bp.clientId || '');
    setProductId('');
    setProjectId('');
    setQuoteId('');
    setSpec({ ...parsed, appName: `${parsed.appName} (variante)` });
    setMode('wizard');
    notify('Variante prête à adapter et enregistrer.', 'info');
  };

  const handleSave = async (nextStatus?: BlueprintStatus) => {
    if (!spec.appName.trim()) {
      notify('Renseignez le nom de l’application à l’étape 1.', 'err');
      setStep(0);
      return null;
    }
    setSaving(true);
    const effectivePrice = spec.estimatedPrice > 0 ? spec.estimatedPrice : suggestedPrice;
    const saved = await onSaveBlueprint(editingId, {
      appName: spec.appName.trim(),
      productCode: normalizeProductCode(spec.productCode || spec.appName),
      status: nextStatus || status,
      leadId,
      clientId,
      productId,
      projectId,
      quoteId,
      estimatedPrice: effectivePrice,
      specJson: JSON.stringify({ ...spec, estimatedPrice: effectivePrice }),
    });
    setSaving(false);
    if (saved) {
      setEditingId(saved.id);
      if (nextStatus) setStatus(nextStatus);
      onClearPreset?.();
    }
    return saved;
  };

  const activePromptText = refinedPrompt[promptFormat] || promptText;

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(activePromptText);
      notify('Prompt copié dans le presse-papiers.', 'ok');
    } catch {
      notify('Sélectionnez et copiez le texte manuellement.', 'info');
    }
  };

  const downloadPrompt = () => {
    const slug = normalizeProductCode(spec.productCode || spec.appName || 'CONCEPTION').toLowerCase();
    const suffix = promptFormat === 'client_spec' ? 'cahier-des-charges' : promptFormat === 'ai_tech' ? 'prompt-technique' : 'prompt-ia';
    downloadTextFile(`${slug}-${suffix}-${isoDay()}.md`, activePromptText, 'text/markdown;charset=utf-8;');
  };

  const handleAnalyzeBrief = async () => {
    if (aiBrief.trim().length < 10) {
      notify('Décrivez le besoin client en quelques mots (min. 10 caractères).', 'err');
      return;
    }
    setAiAnalyzing(true);
    try {
      const ctxParts = [
        clientObj ? `Client : ${clientObj.name} (${clientObj.type})` : '',
        leadObj ? `Prospect : ${leadObj.company || leadObj.name} — ${leadObj.need || ''}` : '',
      ].filter(Boolean);
      const suggestion = await analyzeBriefWithAi({
        brief: aiBrief.trim(),
        clientContext: ctxParts.join(' | '),
        currency: cur,
      });
      const { discoveryQuestions, salesPitch, ...specPatch } = suggestion;
      const merged = defaultBlueprintSpec({ ...spec, ...specPatch });
      const normalized = normalizeBlueprintPolicy(merged);
      setSpec({
        ...merged,
        cloudEnabled: normalized.cloudEnabled,
        maxUsers: normalized.maxUsers,
        maxDevices: normalized.maxDevices,
        productCode: normalizeProductCode(merged.productCode || merged.appName),
      });
      setAiQuestions(Array.isArray(discoveryQuestions) ? discoveryQuestions : []);
      setAiPitch(typeof salesPitch === 'string' ? salesPitch : '');
      setRefinedPrompt({});
      notify('Cahier des charges pré-rempli par l’assistant IA. Vérifiez chaque étape avant de valider.', 'ok');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Erreur lors de l’analyse IA.', 'err');
    } finally {
      setAiAnalyzing(false);
    }
  };

  const handleRefinePrompt = async () => {
    setAiRefining(true);
    try {
      const text = await refinePromptWithAi({
        basePrompt: promptText,
        format: promptFormat,
      });
      setRefinedPrompt((prev) => ({ ...prev, [promptFormat]: text }));
      notify('Document enrichi et optimisé par l’IA.', 'ok');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Impossible d’optimiser le prompt.', 'err');
    } finally {
      setAiRefining(false);
    }
  };

  const applyPreset = (presetOverrides: Partial<BlueprintSpec>, label: string) => {
    setSpec((prev) => {
      const next = defaultBlueprintSpec({
        ...prev,
        ...presetOverrides,
        productCode: normalizeProductCode(presetOverrides.productCode || presetOverrides.appName || prev.productCode),
      });
      return next;
    });
    setRefinedPrompt({});
    notify(`Modèle « ${label} » appliqué. Adaptez les détails au client.`, 'info');
  };

  const updateSpec = <K extends keyof BlueprintSpec>(key: K, value: BlueprintSpec[K]) => {
    setSpec((prev) => ({ ...prev, [key]: value }));
  };

  if (mode === 'list') {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Dossiers de conception guidée ({state.blueprints.length})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Identifiez le besoin client, le design, la navigation, les règles AppForge V3 et générez le prompt final relié aux devis et projets.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SearchBar value={search} onChange={setSearch} placeholder="Nom, code, client, secteur…" />
            {canWrite && (
              <Button variant="primary" size="sm" onClick={() => startNew()}>
                <Plus className="h-3.5 w-3.5" /> Nouvelle conception
              </Button>
            )}
          </div>
        </div>

        {/* Advanced filter & sort bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center gap-2">
            <Select aria-label="Statut conception" className="w-auto" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="tous">Tous statuts</option>
              <option value="brouillon">Brouillon</option>
              <option value="validé client">Validé client</option>
              <option value="devis créé">Devis créé</option>
              <option value="en projet">En projet</option>
            </Select>
            <Select aria-label="Gamme offre" className="w-auto" value={offerFilter} onChange={(e) => setOfferFilter(e.target.value)}>
              <option value="tous">Toutes offres</option>
              <option value="Starter Local">Starter Local</option>
              <option value="Business Pro">Business Pro</option>
              <option value="Multi-Utilisateurs Cloud">Multi-Utilisateurs Cloud</option>
              <option value="Sur-mesure Entreprise">Sur-mesure Entreprise</option>
            </Select>
            <Select aria-label="Liaison devis/projet" className="w-auto" value={linkFilter} onChange={(e) => setLinkFilter(e.target.value as typeof linkFilter)}>
              <option value="tous">Tout avancement</option>
              <option value="sans_devis">Sans devis associé</option>
              <option value="avec_devis">Avec devis / annexe</option>
              <option value="en_projet">Déjà en projet Circuit B</option>
            </Select>
            <Select aria-label="Tri conceptions" className="w-auto" value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)}>
              <option value="recent">Tri : Plus récents</option>
              <option value="price_desc">Tri : Budget décroissant</option>
              <option value="price_asc">Tri : Budget croissant</option>
              <option value="completeness_desc">Tri : Complétude %</option>
              <option value="name">Tri : Nom A→Z</option>
            </Select>
            {(statusFilter !== 'tous' || offerFilter !== 'tous' || linkFilter !== 'tous' || search) && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setSearch('');
                  setStatusFilter('tous');
                  setOfferFilter('tous');
                  setLinkFilter('tous');
                }}
              >
                Réinitialiser
              </Button>
            )}
          </div>
          <div className="font-mono text-slate-600 dark:text-slate-300 tabular-nums">
            {filteredList.length} dossier(s) · Total estimé : {formatMoney(filteredList.reduce((s, x) => s + (x.estimatedPrice || 0), 0), cur)}
          </div>
        </div>

        {filteredList.length === 0 ? (
          <EmptyState
            title="Aucun dossier de conception guidée"
            description="Créez votre première fiche guidée en 6 étapes pour cadrer une application client, estimer son prix et obtenir un prompt IA prêt à l’emploi."
            action={
              canWrite ? (
                <Button variant="primary" onClick={() => startNew()}>
                  <Sparkles className="h-4 w-4" /> Démarrer une conception guidée
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {filteredList.map((bp) => {
              const cliName = state.clients.find((c) => c.id === bp.clientId)?.name;
              const leadName = state.leads.find((l) => l.id === bp.leadId)?.company || state.leads.find((l) => l.id === bp.leadId)?.name;
              const linkedQuote = state.quotes.find((q) => q.id === bp.quoteId || q.blueprintId === bp.id);
              const parsed = parseBlueprintSpec(bp.specJson);
              const comp = computeCompleteness(parsed);
              return (
                <div
                  key={bp.id}
                  className="flex flex-col rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono text-[11px] text-slate-500">{bp.number} · {bp.productCode || '—'}</div>
                      <h3 className="mt-0.5 truncate text-sm font-semibold text-slate-900 dark:text-slate-100">{bp.appName}</h3>
                    </div>
                    <StatusLabel label={bp.status} />
                  </div>
                  <div className="mt-2 space-y-1 text-xs text-slate-500 dark:text-slate-400">
                    <div>Offre : <span className="text-slate-700 dark:text-slate-200">{parsed.offerTier}</span> · {parsed.modules.length + parsed.customModules.length} module(s)</div>
                    {(cliName || leadName) && <div>Client / prospect : <span className="text-slate-700 dark:text-slate-200">{cliName || leadName}</span></div>}
                    <div>Estimation : <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">{formatMoney(bp.estimatedPrice, cur)}</span></div>
                    <div>Créé le <span className="font-mono">{dateFr(bp.createdDay)}</span> · Complétude <span className="font-mono">{comp.score} %</span></div>
                    {linkedQuote && (
                      <div className="text-[11px] font-medium text-blue-700 dark:text-blue-300">
                        Annexe devis : {linkedQuote.number} ({linkedQuote.status})
                      </div>
                    )}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <Button size="sm" variant="primary" onClick={() => openExisting(bp)}>Ouvrir</Button>
                    {onPrintBlueprint && (
                      <Button size="sm" variant="ghost" title="Imprimer PDF" onClick={() => onPrintBlueprint(bp)}>
                        <Printer className="h-3.5 w-3.5" />
                      </Button>
                    )}
                    {onShareBlueprint && (
                      <Button size="sm" variant="ghost" title="Partager WhatsApp / Messenger / Texte" onClick={() => onShareBlueprint(bp)}>
                        <Share2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                    {canWrite && (
                      <Button size="sm" variant="secondary" onClick={() => duplicateExisting(bp)}>
                        <Copy className="h-3.5 w-3.5" /> Variante
                      </Button>
                    )}
                    {isAdmin && (
                      <Button size="sm" variant="ghost" title="Supprimer" onClick={() => setDeleteTarget(bp)}>
                        <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <ConfirmModal
          open={Boolean(deleteTarget)}
          title="Supprimer ce dossier de conception ?"
          message={`Le dossier ${deleteTarget?.number || ''} (${deleteTarget?.appName || ''}) sera supprimé définitivement.`}
          confirmLabel="Supprimer"
          danger
          onCancel={() => setDeleteTarget(null)}
          onConfirm={async () => {
            if (!deleteTarget) return;
            await onDeleteBlueprint(deleteTarget.id, `${deleteTarget.number} · ${deleteTarget.appName}`);
            setDeleteTarget(null);
          }}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-3 min-w-0">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              onClearPreset?.();
              setMode('list');
            }}
          >
            <ArrowLeft className="h-4 w-4" /> Dossiers
          </Button>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
              {spec.appName || 'Nouvelle conception guidée'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Complétude : <span className="font-mono font-semibold tabular-nums">{completeness.score} %</span> · Estimation :{' '}
              <span className="font-mono font-semibold tabular-nums">{formatMoney(spec.estimatedPrice > 0 ? spec.estimatedPrice : suggestedPrice, cur)}</span>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={status} onChange={(e) => setStatus(e.target.value as BlueprintStatus)} disabled={!canWrite} className="w-40 py-1.5 text-xs">
            <option value="brouillon">Brouillon</option>
            <option value="validé client">Validé client</option>
            <option value="devis créé">Devis créé</option>
            <option value="en projet">En projet</option>
          </Select>
          {canWrite && (
            <Button size="sm" variant="primary" disabled={saving} onClick={() => void handleSave()}>
              <Save className="h-3.5 w-3.5" /> {saving ? 'Sauvegarde…' : 'Enregistrer'}
            </Button>
          )}
        </div>
      </div>

      {/* Stepper */}
      <div className="flex gap-1 overflow-x-auto rounded-lg bg-slate-100 p-1 dark:bg-slate-800/80">
        {STEPS.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setStep(s.id)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
              step === s.id
                ? 'bg-white text-blue-700 shadow-sm dark:bg-slate-900 dark:text-blue-300'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>

      {/* Step Content */}
      <SectionCard>
        {step === 0 && (
          <div className="space-y-5">
            {/* AI Discovery Brief Analyzer */}
            <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-4 dark:border-blue-900/60 dark:bg-blue-950/25">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-blue-900 dark:text-blue-200">
                    <Sparkles className="h-3.5 w-3.5" /> Assistant IA — Identifier le besoin à partir d’un message client
                  </div>
                  <p className="mt-0.5 text-[11px] text-blue-800/80 dark:text-blue-300/80">
                    Collez un message WhatsApp, un e-mail ou vos notes de rendez-vous : l’IA pré-remplit les 6 étapes, les règles V3, les questions de découverte et un argumentaire commercial.
                  </p>
                </div>
              </div>
              <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
                <Textarea
                  rows={2}
                  value={aiBrief}
                  onChange={(e) => setAiBrief(e.target.value)}
                  placeholder="Ex. : Mon client tient 2 pharmacies à Antananarivo, veut gérer les lots/dates d’expiration, vendre en hors-ligne sur tablette, suivre les crédits et payer via MVola..."
                  className="bg-white dark:bg-slate-900"
                />
                <Button
                  variant="primary"
                  size="sm"
                  disabled={aiAnalyzing || !canWrite}
                  onClick={() => void handleAnalyzeBrief()}
                  className="shrink-0 self-end sm:self-stretch px-4"
                >
                  {aiAnalyzing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
                  {aiAnalyzing ? 'Analyse…' : 'Pré-remplir avec l’IA'}
                </Button>
              </div>
              {(aiQuestions.length > 0 || aiPitch) && (
                <div className="mt-3 grid grid-cols-1 gap-3 border-t border-blue-200/70 pt-3 md:grid-cols-2 dark:border-blue-900/60">
                  {aiQuestions.length > 0 && (
                    <div className="rounded-lg bg-white p-3 text-xs dark:bg-slate-900">
                      <div className="mb-1.5 font-semibold text-slate-800 dark:text-slate-100">
                        Questions de découverte à poser au client
                      </div>
                      <ul className="list-disc space-y-1 pl-4 text-slate-600 dark:text-slate-300">
                        {aiQuestions.map((q, idx) => (
                          <li key={idx}>{q}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {aiPitch && (
                    <div className="rounded-lg bg-white p-3 text-xs dark:bg-slate-900">
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-800 dark:text-slate-100">Argumentaire prêt à envoyer</span>
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard?.writeText(aiPitch);
                            notify('Argumentaire copié.', 'ok');
                          }}
                          className="text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-400"
                        >
                          Copier
                        </button>
                      </div>
                      <p className="text-slate-600 dark:text-slate-300">{aiPitch}</p>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Sector starter presets */}
            <div>
              <div className="mb-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                Démarrer depuis un modèle métier éprouvé
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                {BLUEPRINT_SECTOR_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyPreset(preset.overrides, preset.label)}
                    className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 text-left transition-colors hover:border-blue-400 hover:bg-blue-50/60 dark:border-slate-800 dark:bg-slate-800/40 dark:hover:border-blue-700 dark:hover:bg-blue-950/30"
                  >
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">{preset.label}</div>
                    <div className="mt-0.5 line-clamp-2 text-[10px] text-slate-500 dark:text-slate-400">{preset.summary}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Nom de l’application *">
                <Input
                  value={spec.appName}
                  onChange={(e) => {
                    const nextName = e.target.value;
                    updateSpec('appName', nextName);
                    if (!spec.productCode) updateSpec('productCode', normalizeProductCode(nextName).slice(0, 24));
                  }}
                  placeholder="Ex. PharmaGest Pro"
                />
              </Field>
              <Field label="Product ID Cloudflare V3" hint="Normalisé en majuscules">
                <Input
                  value={spec.productCode}
                  onChange={(e) => updateSpec('productCode', normalizeProductCode(e.target.value))}
                  placeholder="PHARMAGEST-PRO"
                />
              </Field>
              <Field label="Niveau d’offre / Premium">
                <Select value={spec.offerTier} onChange={(e) => updateSpec('offerTier', e.target.value as BlueprintSpec['offerTier'])}>
                  <option value="Standard">Standard</option>
                  <option value="Pro">Pro</option>
                  <option value="Premium / Entreprise">Premium / Entreprise</option>
                  <option value="Sur mesure">Sur mesure</option>
                </Select>
              </Field>
              <Field label="Prospect lié (CRM)">
                <Select
                  value={leadId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setLeadId(id);
                    const lead = state.leads.find((l) => l.id === id);
                    if (lead && !spec.objective) updateSpec('objective', lead.need || '');
                    if (lead?.clientId && !clientId) setClientId(lead.clientId);
                  }}
                >
                  <option value="">Aucun</option>
                  {state.leads.map((l) => (
                    <option key={l.id} value={l.id}>{l.company || l.name} ({l.stage})</option>
                  ))}
                </Select>
              </Field>
              <Field label="Client lié (CRM)">
                <Select value={clientId} onChange={(e) => setClientId(e.target.value)}>
                  <option value="">Aucun</option>
                  {state.clients.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Secteur d’activité">
                <Select value={spec.sector} onChange={(e) => updateSpec('sector', e.target.value)}>
                  {BLUEPRINT_SECTORS.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </Select>
              </Field>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Problème à résoudre">
                <Textarea rows={3} value={spec.problem} onChange={(e) => updateSpec('problem', e.target.value)} placeholder="Pertes de stock, facturation lente, suivi clients dispersé…" />
              </Field>
              <Field label="Objectif principal *">
                <Textarea rows={3} value={spec.objective} onChange={(e) => updateSpec('objective', e.target.value)} placeholder="Centraliser ventes, caisse et licences en temps réel sur mobile et PC…" />
              </Field>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Utilisateurs cibles *">
                <Input value={spec.audience} onChange={(e) => updateSpec('audience', e.target.value)} placeholder="Gérants, caissiers, commerciaux, direction…" />
              </Field>
              <div>
                <div className="mb-1 text-xs font-medium text-slate-600 dark:text-slate-300">Langues de l’interface</div>
                <div className="flex flex-wrap gap-2">
                  {['Français', 'Malagasy', 'English'].map((lang) => (
                    <button
                      key={lang}
                      type="button"
                      onClick={() => updateSpec('languages', toggleItem(spec.languages, lang))}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                        spec.languages.includes(lang)
                          ? 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-400'
                      }`}
                    >
                      {lang}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="space-y-5">
            <div>
              <div className="mb-2 text-xs font-semibold text-slate-800 dark:text-slate-200">Plateformes cibles</div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {BLUEPRINT_PLATFORMS.map((p) => {
                  const on = spec.platforms.includes(p);
                  return (
                    <label
                      key={p}
                      className={`flex cursor-pointer items-center gap-2.5 rounded-lg border p-3 text-xs ${
                        on
                          ? 'border-blue-500 bg-blue-50/70 text-blue-900 dark:bg-blue-950/40 dark:text-blue-200'
                          : 'border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <input type="checkbox" checked={on} onChange={() => updateSpec('platforms', toggleItem(spec.platforms, p))} />
                      <span>{p}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Stockage & synchronisation">
                <Select value={spec.storageMode} onChange={(e) => updateSpec('storageMode', e.target.value)}>
                  {BLUEPRINT_STORAGE_MODES.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Mode d’accès & licence AppForge V3">
                <Select
                  value={spec.licenseMode}
                  onChange={(e) => {
                    const next = e.target.value as BlueprintSpec['licenseMode'];
                    setSpec((prev) => ({
                      ...prev,
                      licenseMode: next,
                      cloudEnabled: next === 'collaborative' ? true : prev.cloudEnabled,
                      maxUsers: next === 'collaborative' ? Math.max(2, prev.maxUsers) : 1,
                    }));
                  }}
                >
                  <option value="none">Aucune licence</option>
                  <option value="trial_auto">Essai automatique Worker V3</option>
                  <option value="individual">Individuelle (Cloud optionnel)</option>
                  <option value="collaborative">Collaborative (Workspace Owner/Editor/Viewer)</option>
                  <option value="owner_master">OWNER MASTER (interne)</option>
                </Select>
              </Field>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 rounded-lg border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40">
              <Field label="Appareils max (1–10)">
                <Input
                  type="number"
                  min={1}
                  max={10}
                  value={spec.maxDevices}
                  onChange={(e) => updateSpec('maxDevices', Math.min(10, Math.max(1, Number(e.target.value) || 1)))}
                />
              </Field>
              <Field label="Utilisateurs max (1–100)">
                <Input
                  type="number"
                  min={spec.licenseMode === 'collaborative' ? 2 : 1}
                  max={100}
                  value={spec.maxUsers}
                  onChange={(e) => updateSpec('maxUsers', Math.min(100, Math.max(1, Number(e.target.value) || 1)))}
                />
              </Field>
              <label className="flex items-center gap-2 pt-5 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={spec.licenseMode === 'collaborative' ? true : spec.cloudEnabled}
                  disabled={spec.licenseMode === 'collaborative'}
                  onChange={(e) => updateSpec('cloudEnabled', e.target.checked)}
                />
                Cloud D1 autorisé
              </label>
              <label className="flex items-center gap-2 pt-5 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={spec.r2Attachments}
                  onChange={(e) => updateSpec('r2Attachments', e.target.checked)}
                />
                Pièces jointes chiffrées R2
              </label>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-5">
            <div>
              <div className="mb-2 text-xs font-semibold text-slate-800 dark:text-slate-200">Modules fonctionnels</div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {BLUEPRINT_MODULES.map((mod) => {
                  const on = spec.modules.includes(mod.id);
                  return (
                    <label
                      key={mod.id}
                      className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border p-3 text-xs ${
                        on
                          ? 'border-blue-500 bg-blue-50/70 text-blue-900 dark:bg-blue-950/40 dark:text-blue-200'
                          : 'border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <input type="checkbox" checked={on} onChange={() => updateSpec('modules', toggleItem(spec.modules, mod.id))} />
                        <span>{mod.label}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="mb-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">Modules sur mesure complémentaires</div>
              <div className="flex gap-2">
                <Input
                  value={customModuleInput}
                  onChange={(e) => setCustomModuleInput(e.target.value)}
                  placeholder="Ex. Gestion de tournées livreurs, QR code factures…"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      const v = customModuleInput.trim();
                      if (v) {
                        updateSpec('customModules', [...spec.customModules, v]);
                        setCustomModuleInput('');
                      }
                    }
                  }}
                />
                <Button
                  variant="secondary"
                  onClick={() => {
                    const v = customModuleInput.trim();
                    if (!v) return;
                    updateSpec('customModules', [...spec.customModules, v]);
                    setCustomModuleInput('');
                  }}
                >
                  Ajouter
                </Button>
              </div>
              {spec.customModules.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {spec.customModules.map((cm, idx) => (
                    <span
                      key={idx}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-800"
                    >
                      {cm}
                      <button
                        type="button"
                        onClick={() => updateSpec('customModules', spec.customModules.filter((_, i) => i !== idx))}
                        className="text-slate-400 hover:text-rose-600"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Données / entités principales">
                <Textarea rows={3} value={spec.entities} onChange={(e) => updateSpec('entities', e.target.value)} placeholder="Patients, ordonnances, lots expirant, caisses, fournisseurs…" />
              </Field>
              <Field label="Écrans prioritaires">
                <Textarea rows={3} value={spec.priorityScreens} onChange={(e) => updateSpec('priorityScreens', e.target.value)} placeholder="Caisse rapide tactile, alertes péremption, historique client…" />
              </Field>
            </div>
            <Field label="Règles métier clés *">
              <Textarea rows={3} value={spec.businessRules} onChange={(e) => updateSpec('businessRules', e.target.value)} placeholder="Ex. Blocage vente si stock insuffisant, acompte 30 % obligatoire avant production, remise plafonnée à 15 %…" />
            </Field>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Style visuel">
                <Select value={spec.visualStyle} onChange={(e) => updateSpec('visualStyle', e.target.value)}>
                  {BLUEPRINT_VISUAL_STYLES.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Typographie">
                <Select value={spec.typography} onChange={(e) => updateSpec('typography', e.target.value)}>
                  {BLUEPRINT_TYPOGRAPHIES.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Modèle de navigation">
                <Select value={spec.navigationPattern} onChange={(e) => updateSpec('navigationPattern', e.target.value)}>
                  {BLUEPRINT_NAVIGATION.map((n) => (
                    <option key={n} value={n}>{n}</option>
                  ))}
                </Select>
              </Field>
              <div className="grid grid-cols-3 gap-2">
                <Field label="Thème">
                  <Select value={spec.themeMode} onChange={(e) => updateSpec('themeMode', e.target.value as BlueprintSpec['themeMode'])}>
                    <option value="dual">Clair/Sombre</option>
                    <option value="clair">Clair</option>
                    <option value="sombre">Sombre</option>
                  </Select>
                </Field>
                <Field label="Densité">
                  <Select value={spec.density} onChange={(e) => updateSpec('density', e.target.value as BlueprintSpec['density'])}>
                    <option value="confortable">Confort</option>
                    <option value="compacte">Compact</option>
                  </Select>
                </Field>
                <Field label="Animations">
                  <Select value={spec.motionLevel} onChange={(e) => updateSpec('motionLevel', e.target.value as BlueprintSpec['motionLevel'])}>
                    <option value="sobres">Sobres</option>
                    <option value="dynamiques">Dynamiques</option>
                    <option value="minimales">Minimales</option>
                  </Select>
                </Field>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Couleur primaire">
                <div className="flex items-center gap-2">
                  <input type="color" value={spec.primaryColor} onChange={(e) => updateSpec('primaryColor', e.target.value)} className="h-9 w-12 rounded border border-slate-200 bg-transparent" />
                  <Input value={spec.primaryColor} onChange={(e) => updateSpec('primaryColor', e.target.value)} className="font-mono" />
                </div>
              </Field>
              <Field label="Couleur d’accent">
                <div className="flex items-center gap-2">
                  <input type="color" value={spec.accentColor} onChange={(e) => updateSpec('accentColor', e.target.value)} className="h-9 w-12 rounded border border-slate-200 bg-transparent" />
                  <Input value={spec.accentColor} onChange={(e) => updateSpec('accentColor', e.target.value)} className="font-mono" />
                </div>
              </Field>
            </div>

            <div>
              <div className="mb-2 text-xs font-semibold text-slate-800 dark:text-slate-200">Finitions Premium</div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {BLUEPRINT_PREMIUM_FEATURES.map((f) => {
                  const on = spec.premiumFeatures.includes(f);
                  return (
                    <label
                      key={f}
                      className={`flex cursor-pointer items-center gap-2.5 rounded-lg border p-2.5 text-xs ${
                        on
                          ? 'border-blue-500 bg-blue-50/70 text-blue-900 dark:bg-blue-950/40 dark:text-blue-200'
                          : 'border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <input type="checkbox" checked={on} onChange={() => updateSpec('premiumFeatures', toggleItem(spec.premiumFeatures, f))} />
                      <span>{f}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Authentification">
                <Select value={spec.authMode} onChange={(e) => updateSpec('authMode', e.target.value)}>
                  {BLUEPRINT_AUTH_MODES.map((a) => (
                    <option key={a} value={a}>{a}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Échéance cible">
                <Input type="date" value={spec.targetDeadline} onChange={(e) => updateSpec('targetDeadline', e.target.value)} />
              </Field>
            </div>

            <div>
              <div className="mb-2 text-xs font-semibold text-slate-800 dark:text-slate-200">Exigences sécurité & conformité</div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {BLUEPRINT_SECURITY_RULES.map((rule) => {
                  const on = spec.securityRules.includes(rule);
                  return (
                    <label key={rule} className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 p-2.5 text-xs dark:border-slate-700">
                      <input type="checkbox" checked={on} onChange={() => updateSpec('securityRules', toggleItem(spec.securityRules, rule))} className="mt-0.5" />
                      <span className="text-slate-700 dark:text-slate-300">{rule}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="mb-2 text-xs font-semibold text-slate-800 dark:text-slate-200">Livrables attendus</div>
              <div className="flex flex-wrap gap-2">
                {BLUEPRINT_DELIVERABLES.map((d) => {
                  const on = spec.deliverables.includes(d);
                  return (
                    <button
                      key={d}
                      type="button"
                      onClick={() => updateSpec('deliverables', toggleItem(spec.deliverables, d))}
                      className={`inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-medium ${
                        on
                          ? 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                          : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-400'
                      }`}
                    >
                      {on && <Check className="h-3 w-3" />} {d}
                    </button>
                  );
                })}
              </div>
            </div>

            <Field label="Critères d’acceptation *">
              <Textarea rows={3} value={spec.acceptanceCriteria} onChange={(e) => updateSpec('acceptanceCriteria', e.target.value)} placeholder="Scénarios à valider avant recette client (ex. créer devis, payer acompte MVola, valider facture, exporter CSV)…" />
            </Field>

            <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-3 dark:border-slate-800 dark:bg-slate-800/40">
              <div>
                <div className="text-xs text-slate-500">Estimation automatique</div>
                <div className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {formatMoney(suggestedPrice, cur)}
                </div>
                <button
                  type="button"
                  className="mt-1 text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-400"
                  onClick={() => updateSpec('estimatedPrice', suggestedPrice)}
                >
                  Appliquer au devis
                </button>
              </div>
              <Field label={`Prix retenu (${cur})`}>
                <Input
                  type="number"
                  min={0}
                  step="1000"
                  value={spec.estimatedPrice || ''}
                  placeholder={String(suggestedPrice)}
                  onChange={(e) => updateSpec('estimatedPrice', Number(e.target.value) || 0)}
                />
              </Field>
              <Field label="Note budget / modalités">
                <Input value={spec.budgetNote} onChange={(e) => updateSpec('budgetNote', e.target.value)} placeholder="Ex. 3 tranches : 30 / 40 / 30 %" />
              </Field>
            </div>
            <Field label="Notes complémentaires">
              <Textarea rows={2} value={spec.extraNotes} onChange={(e) => updateSpec('extraNotes', e.target.value)} />
            </Field>
          </div>
        )}

        {step === 5 && (
          <div className="space-y-4">
            {completeness.missing.length > 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                <strong>Complétude {completeness.score} %</strong> — éléments recommandés à compléter : {completeness.missing.join(', ')}.
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <TabBar
                active={promptFormat}
                onChange={setPromptFormat}
                tabs={[
                  { id: 'ai_build', label: 'Prompt complet IA' },
                  { id: 'ai_tech', label: 'Prompt technique' },
                  { id: 'client_spec', label: 'Cahier des charges client' },
                ]}
              />
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" disabled={aiRefining} onClick={() => void handleRefinePrompt()}>
                  {aiRefining ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                  {aiRefining ? 'Optimisation…' : 'Optimiser avec l’IA'}
                </Button>
                {refinedPrompt[promptFormat] && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      setRefinedPrompt((prev) => {
                        const next = { ...prev };
                        delete next[promptFormat];
                        return next;
                      })
                    }
                  >
                    Version brute
                  </Button>
                )}
                {onPrintBlueprint && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={async () => {
                      const saved = await handleSave();
                      if (!saved) return;
                      onPrintBlueprint({
                        id: saved.id,
                        number: saved.number,
                        appName: spec.appName.trim(),
                        productCode: normalizeProductCode(spec.productCode || spec.appName),
                        status,
                        leadId,
                        clientId,
                        productId,
                        projectId,
                        quoteId,
                        estimatedPrice: spec.estimatedPrice > 0 ? spec.estimatedPrice : suggestedPrice,
                        specJson: JSON.stringify(spec),
                        createdDay: isoDay(),
                      });
                    }}
                  >
                    <Printer className="h-3.5 w-3.5" /> Imprimer PDF
                  </Button>
                )}
                {onShareBlueprint && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={async () => {
                      const saved = await handleSave();
                      if (!saved) return;
                      onShareBlueprint({
                        id: saved.id,
                        number: saved.number,
                        appName: spec.appName.trim(),
                        productCode: normalizeProductCode(spec.productCode || spec.appName),
                        status,
                        leadId,
                        clientId,
                        productId,
                        projectId,
                        quoteId,
                        estimatedPrice: spec.estimatedPrice > 0 ? spec.estimatedPrice : suggestedPrice,
                        specJson: JSON.stringify(spec),
                        createdDay: isoDay(),
                      });
                    }}
                  >
                    <Share2 className="h-3.5 w-3.5" /> Partager
                  </Button>
                )}
                <Button size="sm" variant="primary" onClick={() => void copyPrompt()}>
                  <Copy className="h-3.5 w-3.5" /> Copier
                </Button>
                <Button size="sm" variant="secondary" onClick={downloadPrompt}>
                  <Download className="h-3.5 w-3.5" /> Télécharger .md
                </Button>
              </div>
            </div>

            {refinedPrompt[promptFormat] && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-1.5 text-[11px] text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200">
                Affichage de la version enrichie par l’IA. Vous pouvez revenir à la version brute à tout moment.
              </div>
            )}

            <Textarea
              readOnly
              rows={18}
              value={activePromptText}
              className="font-mono text-xs leading-relaxed"
            />

            {/* Parcours métier en 1 clic */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Relier au parcours métier AppForge
                </div>
                {onOpenAssistant && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenAssistant(
                        `Aide-moi à vendre l'application "${spec.appName || 'Projet client'}" (${spec.sector}, offre ${spec.offerTier}, estimation ${formatMoney(spec.estimatedPrice > 0 ? spec.estimatedPrice : suggestedPrice, cur)}). Propose un argumentaire commercial court, une stratégie d'acompte et les objections probables du client.`
                      )
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-400"
                  >
                    <Sparkles className="h-3 w-3" /> Préparer le pitch commercial avec l’IA
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!can(member.role, 'ventes', 'w')}
                  onClick={async () => {
                    const saved = await handleSave('devis créé');
                    if (!saved) return;
                    const lines = buildQuoteLinesFromBlueprint({
                      ...spec,
                      estimatedPrice: spec.estimatedPrice > 0 ? spec.estimatedPrice : suggestedPrice,
                    }).map((l) => ({ ...l, productId: '' }));
                    onCreateQuoteFromBlueprint({
                      blueprintId: saved.id,
                      clientId: clientId || state.clients[0]?.id || '',
                      notes: `Issu du dossier de conception guidée ${saved.number} (${spec.offerTier}).`.slice(0, 900),
                      lines,
                    });
                  }}
                >
                  <ReceiptText className="h-3.5 w-3.5" /> {quoteId ? 'Nouveau devis depuis dossier' : 'Créer un devis pré-rempli'}
                </Button>

                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!can(member.role, 'projets', 'w') || Boolean(projectId)}
                  onClick={async () => {
                    if (!clientId) {
                      notify('Liez un client à l’étape 1 avant de créer un projet client Circuit B.', 'err');
                      setStep(0);
                      return;
                    }
                    const saved = await handleSave('en projet');
                    if (!saved) return;
                    const newProjectId = await onCreateProjectFromBlueprint({
                      id: saved.id,
                      name: spec.appName.trim(),
                      clientId,
                      notes: `Issu du dossier ${saved.number} — ${spec.offerTier}. ${spec.objective}`.slice(0, 1900),
                    });
                    if (newProjectId) setProjectId(newProjectId);
                  }}
                >
                  <FolderKanban className="h-3.5 w-3.5" /> {projectId ? 'Projet déjà créé' : 'Créer projet (Circuit B)'}
                </Button>

                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!can(member.role, 'catalogue', 'w') || Boolean(productId)}
                  onClick={async () => {
                    const saved = await handleSave();
                    if (!saved) return;
                    const pol = normalizeBlueprintPolicy(spec);
                    const newProductId = await onCreateProductFromBlueprint({
                      id: saved.id,
                      identifiant: normalizeProductCode(spec.productCode || spec.appName),
                      name: spec.appName.trim(),
                      price: spec.estimatedPrice > 0 ? spec.estimatedPrice : suggestedPrice,
                      ...pol,
                      description: (spec.objective || spec.problem || `Application ${spec.offerTier}`).slice(0, 1400),
                    });
                    if (newProductId) setProductId(newProductId);
                  }}
                >
                  <Boxes className="h-3.5 w-3.5" /> {productId ? 'Produit enregistré' : 'Ajouter au catalogue V3'}
                </Button>
              </div>
            </div>
          </div>
        )}
      </SectionCard>

      {/* Wizard Navigation */}
      <div className="flex items-center justify-between">
        <Button variant="secondary" disabled={step === 0} onClick={() => setStep((s) => Math.max(0, s - 1))}>
          <ArrowLeft className="h-4 w-4" /> Étape précédente
        </Button>
        {step < STEPS.length - 1 ? (
          <Button variant="primary" onClick={() => setStep((s) => Math.min(STEPS.length - 1, s + 1))}>
            Étape suivante <ArrowRight className="h-4 w-4" />
          </Button>
        ) : (
          canWrite && (
            <Button variant="primary" disabled={saving} onClick={() => void handleSave('validé client')}>
              <Check className="h-4 w-4" /> Valider & enregistrer
            </Button>
          )
        )}
      </div>
    </div>
  );
}
