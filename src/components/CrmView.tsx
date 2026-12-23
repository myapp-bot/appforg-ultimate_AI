import React, { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Download, Mail, MessageSquare, Plus, Share2, Sparkles } from 'lucide-react';
import {
  buildCsv,
  can,
  dateFr,
  downloadTextFile,
  formatMoney,
  invoiceDue,
  invoiceNet,
  invoicePaid,
  LEAD_CLOSED,
  LEAD_STAGES,
  LICENSE_MODE_LABELS,
  LICENSE_PLAN_LABELS,
  round2,
} from '../domain/domain';
import type { ClientRecord, LeadRecord, LeadStage, MemberRecord, WorkspaceState } from '../types';
import {
  Button,
  EmptyState,
  Field,
  Input,
  Modal,
  SearchBar,
  StatusLabel,
  TabBar,
  Textarea,
  Select,
} from './ui';

export function CrmView({
  state,
  member,
  onCreateLead,
  onMoveLead,
  onConvertLead,
  onCreateClient,
  onUpdateClient,
  onNewQuoteForClient,
  onStartBlueprint,
  onShareClient,
}: {
  state: WorkspaceState;
  member: MemberRecord;
  onCreateLead: (d: { name: string; company: string; email: string; phone: string; need: string; source: string; estimatedValue: string }) => Promise<boolean>;
  onMoveLead: (id: string, stage: LeadStage) => Promise<void>;
  onConvertLead: (id: string) => Promise<void>;
  onCreateClient: (d: { type: 'entreprise' | 'particulier'; name: string; contact: string; email: string; phone: string; nif: string; stat: string; address: string }) => Promise<boolean>;
  onUpdateClient: (id: string, d: { type: 'entreprise' | 'particulier'; name: string; contact: string; email: string; phone: string; nif: string; stat: string; address: string; archived?: boolean }) => Promise<boolean>;
  onNewQuoteForClient: (clientId: string) => void;
  onStartBlueprint?: (preset: { leadId?: string; clientId?: string }) => void;
  onShareClient?: (client: ClientRecord) => void;
}) {
  const canWrite = can(member.role, 'crm', 'w');
  const cur = state.config.currency || 'Ar';
  const [tab, setTab] = useState<'prospects' | 'clients'>('prospects');
  const [leadView, setLeadView] = useState<'kanban' | 'list'>('kanban');
  const [q, setQ] = useState('');
  const [leadStageFilter, setLeadStageFilter] = useState('tous');
  const [leadSourceFilter, setLeadSourceFilter] = useState('');
  const [leadSort, setLeadSort] = useState<'recent' | 'value_desc' | 'value_asc' | 'name'>('recent');
  const [clientTypeFilter, setClientTypeFilter] = useState<'tous' | 'entreprise' | 'particulier'>('tous');
  const [balanceFilter, setBalanceFilter] = useState<'tous' | 'due' | 'clean'>('tous');
  const [clientSort, setClientSort] = useState<'name' | 'ca_desc' | 'due_desc' | 'recent'>('name');
  const [showArchived, setShowArchived] = useState(false);

  const [leadModalOpen, setLeadModalOpen] = useState(false);
  const [clientModal, setClientModal] = useState<{ open: boolean; editing: ClientRecord | null }>({ open: false, editing: null });
  const [detailClient, setDetailClient] = useState<ClientRecord | null>(null);

  const clientStats = (clientId: string) => {
    const invs = state.invoices.filter((i) => i.clientId === clientId);
    const invoiced = round2(invs.reduce((s, i) => s + invoiceNet(state, i), 0));
    const paid = round2(invs.reduce((s, i) => s + invoicePaid(state, i.id), 0));
    const due = round2(invs.reduce((s, i) => s + invoiceDue(state, i), 0));
    return { invoiced, paid, due };
  };

  const leadSources = useMemo(
    () => [...new Set(state.leads.map((l) => l.source).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr')),
    [state.leads]
  );

  const filteredLeads = useMemo(() => {
    const term = q.trim().toLowerCase();
    const list = state.leads.filter((l) => {
      if (leadStageFilter !== 'tous' && l.stage !== leadStageFilter) return false;
      if (leadSourceFilter && l.source !== leadSourceFilter) return false;
      if (!term) return true;
      return [l.name, l.company, l.email, l.phone, l.source, l.need, l.stage]
        .join(' ')
        .toLowerCase()
        .includes(term);
    });
    return [...list].sort((a, b) => {
      if (leadSort === 'value_desc') return (b.estimatedValue || 0) - (a.estimatedValue || 0);
      if (leadSort === 'value_asc') return (a.estimatedValue || 0) - (b.estimatedValue || 0);
      if (leadSort === 'name') return (a.company || a.name).localeCompare(b.company || b.name, 'fr');
      return b.createdDay.localeCompare(a.createdDay);
    });
  }, [state.leads, q, leadStageFilter, leadSourceFilter, leadSort]);

  const filteredClients = useMemo(() => {
    const term = q.trim().toLowerCase();
    const list = state.clients.filter((c) => {
      if (!showArchived && c.archived) return false;
      if (clientTypeFilter !== 'tous' && c.type !== clientTypeFilter) return false;
      if (balanceFilter !== 'tous') {
        const due = clientStats(c.id).due;
        if (balanceFilter === 'due' && due <= 0.005) return false;
        if (balanceFilter === 'clean' && due > 0.005) return false;
      }
      if (!term) return true;
      return [c.number, c.name, c.contact, c.email, c.phone, c.nif, c.stat, c.address]
        .join(' ')
        .toLowerCase()
        .includes(term);
    });
    return [...list].sort((a, b) => {
      if (clientSort === 'ca_desc') return clientStats(b.id).invoiced - clientStats(a.id).invoiced;
      if (clientSort === 'due_desc') return clientStats(b.id).due - clientStats(a.id).due;
      if (clientSort === 'recent') return b.number.localeCompare(a.number);
      return a.name.localeCompare(b.name, 'fr');
    });
  }, [state.clients, state.invoices, state.payments, state.credits, q, showArchived, clientTypeFilter, balanceFilter, clientSort]);

  const exportClientsCsv = () => {
    const csv = buildCsv(
      ['Numéro', 'Type', 'Nom', 'Contact', 'E-mail', 'Téléphone', 'NIF', 'STAT', 'Adresse', 'Archivé'],
      filteredClients.map((c) => [c.number, c.type, c.name, c.contact, c.email, c.phone, c.nif, c.stat, c.address, c.archived ? 'Oui' : 'Non'])
    );
    downloadTextFile('appforge-clients.csv', csv, 'text/csv;charset=utf-8');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TabBar
          active={tab}
          onChange={(t) => { setTab(t); setQ(''); }}
          tabs={[
            { id: 'prospects', label: 'Prospects', count: state.leads.filter((l) => !l.clientId).length },
            { id: 'clients', label: 'Clients', count: state.clients.filter((c) => !c.archived).length },
          ]}
        />
        <div className="flex flex-wrap items-center gap-2">
          {tab === 'prospects' && (
            <TabBar
              active={leadView}
              onChange={setLeadView}
              tabs={[
                { id: 'kanban', label: 'Kanban' },
                { id: 'list', label: 'Liste' },
              ]}
            />
          )}
          {tab === 'clients' && (
            <Button variant="secondary" size="sm" onClick={exportClientsCsv}>
              <Download className="h-3.5 w-3.5" /> CSV
            </Button>
          )}
          {canWrite && (
            <>
              <Button variant="secondary" size="sm" onClick={() => setClientModal({ open: true, editing: null })}>
                <Plus className="h-3.5 w-3.5" /> Client
              </Button>
              <Button variant="primary" size="sm" onClick={() => setLeadModalOpen(true)}>
                <Plus className="h-3.5 w-3.5" /> Prospect
              </Button>
            </>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-2">
          <SearchBar
            value={q}
            onChange={setQ}
            placeholder={tab === 'prospects' ? 'Rechercher nom, société, source, étape…' : 'Rechercher nom, numéro, NIF, tél…'}
          />
          {tab === 'prospects' ? (
            <>
              <Select aria-label="Étape prospect" className="w-auto" value={leadStageFilter} onChange={(e) => setLeadStageFilter(e.target.value)}>
                <option value="tous">Toutes étapes</option>
                {LEAD_STAGES.map((st) => <option key={st} value={st}>{st}</option>)}
              </Select>
              <Select aria-label="Source prospect" className="w-auto" value={leadSourceFilter} onChange={(e) => setLeadSourceFilter(e.target.value)}>
                <option value="">Toutes sources</option>
                {leadSources.map((src) => <option key={src} value={src}>{src}</option>)}
              </Select>
              <Select aria-label="Tri prospects" className="w-auto" value={leadSort} onChange={(e) => setLeadSort(e.target.value as typeof leadSort)}>
                <option value="recent">Tri : Plus récents</option>
                <option value="value_desc">Tri : Valeur décroissante</option>
                <option value="value_asc">Tri : Valeur croissante</option>
                <option value="name">Tri : Nom A→Z</option>
              </Select>
            </>
          ) : (
            <>
              <Select aria-label="Type client" className="w-auto" value={clientTypeFilter} onChange={(e) => setClientTypeFilter(e.target.value as typeof clientTypeFilter)}>
                <option value="tous">Tous types</option>
                <option value="entreprise">Entreprise</option>
                <option value="particulier">Particulier</option>
              </Select>
              <Select aria-label="Solde client" className="w-auto" value={balanceFilter} onChange={(e) => setBalanceFilter(e.target.value as typeof balanceFilter)}>
                <option value="tous">Tous soldes</option>
                <option value="due">Avec solde dû</option>
                <option value="clean">Soldé (0 dû)</option>
              </Select>
              <Select aria-label="Tri clients" className="w-auto" value={clientSort} onChange={(e) => setClientSort(e.target.value as typeof clientSort)}>
                <option value="name">Tri : Nom A→Z</option>
                <option value="ca_desc">Tri : CA décroissant</option>
                <option value="due_desc">Tri : Solde dû décroissant</option>
                <option value="recent">Tri : Plus récents</option>
              </Select>
              <label className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
                Archivés
              </label>
            </>
          )}
        </div>
        <div className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
          {tab === 'prospects'
            ? `${filteredLeads.length} prospect(s) · Potentiel : ${formatMoney(filteredLeads.reduce((s, x) => s + (x.estimatedValue || 0), 0), cur)}`
            : `${filteredClients.length} client(s) · Dû total : ${formatMoney(filteredClients.reduce((s, c) => s + clientStats(c.id).due, 0), cur)}`}
        </div>
      </div>

      {tab === 'prospects' ? (
        leadView === 'kanban' ? (
          <div className="grid grid-flow-col auto-cols-[260px] gap-3 overflow-x-auto pb-3">
            {LEAD_STAGES.map((stage) => {
              const items = filteredLeads.filter((l) => l.stage === stage);
              const stageIdx = LEAD_STAGES.indexOf(stage);
              return (
                <div key={stage} className="rounded-xl border border-slate-200 bg-slate-100/70 p-2.5 dark:border-slate-800 dark:bg-slate-900/60">
                  <div className="mb-2 flex items-center justify-between px-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
                    <span>{stage}</span>
                    <span className="font-mono tabular-nums text-slate-500">{items.length}</span>
                  </div>
                  <div className="space-y-2">
                    {items.map((l) => {
                      const closed = LEAD_CLOSED.includes(l.stage);
                      const converted = state.clients.find((c) => c.id === l.clientId);
                      return (
                        <div key={l.id} className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">{l.name}</div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {l.company || 'Particulier'}
                            {l.source ? ` · ${l.source}` : ''}
                          </div>
                          {l.estimatedValue ? (
                            <div className="mt-1 font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                              Est. {formatMoney(l.estimatedValue, cur)}
                            </div>
                          ) : null}
                          {l.need && <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300 line-clamp-3">{l.need}</p>}
                          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                            {converted ? (
                              <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                                Client {converted.number}
                              </span>
                            ) : canWrite ? (
                              <Button size="sm" variant="secondary" onClick={() => onConvertLead(l.id)}>
                                Convertir
                              </Button>
                            ) : null}
                            {onStartBlueprint && can(member.role, 'conception', 'w') && (
                              <Button
                                size="sm"
                                variant="ghost"
                                title="Lancer la conception guidée"
                                onClick={() => onStartBlueprint({ leadId: l.id, clientId: l.clientId || undefined })}
                              >
                                <Sparkles className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                              </Button>
                            )}
                            {canWrite && !closed && (
                              <div className="ml-auto flex gap-1">
                                <button
                                  type="button"
                                  disabled={stageIdx <= 0}
                                  onClick={() => onMoveLead(l.id, LEAD_STAGES[stageIdx - 1])}
                                  aria-label="Étape précédente"
                                  className="rounded border border-slate-200 p-1 text-slate-500 hover:bg-slate-50 disabled:opacity-30 dark:border-slate-700 dark:hover:bg-slate-800"
                                >
                                  <ArrowLeft className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  disabled={stageIdx >= LEAD_STAGES.length - 1}
                                  onClick={() => onMoveLead(l.id, LEAD_STAGES[stageIdx + 1])}
                                  aria-label="Étape suivante"
                                  className="rounded border border-slate-200 p-1 text-slate-500 hover:bg-slate-50 disabled:opacity-30 dark:border-slate-700 dark:hover:bg-slate-800"
                                >
                                  <ArrowRight className="h-3 w-3" />
                                </button>
                              </div>
                            )}
                          </div>
                          {canWrite && !closed && (
                            <Select
                              className="mt-2 py-1 text-xs"
                              value={l.stage}
                              onChange={(e) => onMoveLead(l.id, e.target.value as LeadStage)}
                              aria-label="Changer d’étape"
                            >
                              {LEAD_STAGES.map((st) => (
                                <option key={st} value={st}>{st}</option>
                              ))}
                            </Select>
                          )}
                        </div>
                      );
                    })}
                    {!items.length && <p className="py-4 text-center text-xs text-slate-400">Vide</p>}
                  </div>
                </div>
              );
            })}
          </div>
        ) : filteredLeads.length ? (
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Prospect</th>
                  <th className="px-4 py-2.5 font-medium">Contact</th>
                  <th className="px-4 py-2.5 font-medium">Source</th>
                  <th className="px-4 py-2.5 text-right font-medium">Valeur est.</th>
                  <th className="px-4 py-2.5 font-medium">Étape</th>
                  <th className="px-4 py-2.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredLeads.map((l) => (
                  <LeadRow
                    key={l.id}
                    lead={l}
                    cur={cur}
                    canWrite={canWrite}
                    canDesign={can(member.role, 'conception', 'w')}
                    onConvert={onConvertLead}
                    onMove={onMoveLead}
                    onStartBlueprint={onStartBlueprint}
                  />
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title="Aucun prospect trouvé" description="Créez un prospect pour alimenter votre pipeline commercial." />
        )
      ) : filteredClients.length ? (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <tr>
                <th className="px-4 py-2.5 font-medium">Client</th>
                <th className="px-4 py-2.5 font-medium">Contact</th>
                <th className="px-4 py-2.5 font-medium">NIF / STAT</th>
                <th className="px-4 py-2.5 text-right font-medium">CA net</th>
                <th className="px-4 py-2.5 text-right font-medium">Solde dû</th>
                <th className="px-4 py-2.5 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredClients.map((c) => {
                const st = clientStats(c.id);
                return (
                  <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-2.5">
                      <button
                        type="button"
                        onClick={() => setDetailClient(c)}
                        className="text-left font-semibold text-slate-900 hover:text-blue-600 dark:text-slate-100 dark:hover:text-blue-400"
                      >
                        {c.name}
                      </button>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {c.number} · {c.type}{c.archived ? ' · archivé' : ''}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-xs text-slate-600 dark:text-slate-300">
                      <div>{c.contact || '—'}</div>
                      <div className="text-slate-500">{[c.email, c.phone].filter(Boolean).join(' · ') || '—'}</div>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs text-slate-600 dark:text-slate-300">
                      {[c.nif, c.stat].filter(Boolean).join(' / ') || '—'}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatMoney(st.invoiced, cur)}</td>
                    <td className={`px-4 py-2.5 text-right font-mono tabular-nums ${st.due > 0.005 ? 'text-amber-700 dark:text-amber-400 font-medium' : ''}`}>
                      {formatMoney(st.due, cur)}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex justify-end gap-1.5">
                        {onShareClient && (
                          <Button size="sm" variant="ghost" title="Partager fiche client" onClick={() => onShareClient(c)}>
                            <Share2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                        <Button size="sm" variant="ghost" onClick={() => setDetailClient(c)}>Fiche 360°</Button>
                        {canWrite && (
                          <Button size="sm" variant="secondary" onClick={() => setClientModal({ open: true, editing: c })}>
                            Modifier
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState title="Aucun client" description="Convertissez un prospect ou ajoutez un client manuellement." />
      )}

      {leadModalOpen && (
        <LeadFormModal
          onClose={() => setLeadModalOpen(false)}
          onSubmit={async (d) => {
            const ok = await onCreateLead(d);
            if (ok) setLeadModalOpen(false);
          }}
        />
      )}

      {clientModal.open && (
        <ClientFormModal
          editing={clientModal.editing}
          onClose={() => setClientModal({ open: false, editing: null })}
          onSubmit={async (d) => {
            const ok = clientModal.editing
              ? await onUpdateClient(clientModal.editing.id, d)
              : await onCreateClient(d);
            if (ok) setClientModal({ open: false, editing: null });
          }}
        />
      )}

      {detailClient && (
        <Client360Modal
          client={detailClient}
          state={state}
          canWriteCrm={canWrite}
          canWriteSales={can(member.role, 'ventes', 'w')}
          canWriteDesign={can(member.role, 'conception', 'w')}
          onClose={() => setDetailClient(null)}
          onNewQuote={() => {
            onNewQuoteForClient(detailClient.id);
            setDetailClient(null);
          }}
          onStartBlueprint={
            onStartBlueprint
              ? () => {
                  onStartBlueprint({ clientId: detailClient.id });
                  setDetailClient(null);
                }
              : undefined
          }
          onShareClient={onShareClient ? () => onShareClient(detailClient) : undefined}
          onToggleArchive={async () => {
            const ok = await onUpdateClient(detailClient.id, { ...detailClient, archived: !detailClient.archived });
            if (ok) setDetailClient(null);
          }}
        />
      )}
    </div>
  );
}

function LeadRow({
  lead,
  cur,
  canWrite,
  canDesign,
  onConvert,
  onMove,
  onStartBlueprint,
}: {
  lead: LeadRecord;
  cur: string;
  canWrite: boolean;
  canDesign: boolean;
  onConvert: (id: string) => Promise<void>;
  onMove: (id: string, stage: LeadStage) => Promise<void>;
  onStartBlueprint?: (preset: { leadId?: string; clientId?: string }) => void;
}) {
  return (
    <tr className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
      <td className="px-4 py-2.5">
        <div className="font-semibold text-slate-900 dark:text-slate-100">{lead.name}</div>
        <div className="text-xs text-slate-500">{lead.company || 'Particulier'}</div>
      </td>
      <td className="px-4 py-2.5 text-xs text-slate-600 dark:text-slate-300">
        {[lead.email, lead.phone].filter(Boolean).join(' · ') || '—'}
      </td>
      <td className="px-4 py-2.5 text-xs text-slate-600 dark:text-slate-300">{lead.source || '—'}</td>
      <td className="px-4 py-2.5 text-right font-mono tabular-nums">{lead.estimatedValue ? formatMoney(lead.estimatedValue, cur) : '—'}</td>
      <td className="px-4 py-2.5">
        {canWrite && !LEAD_CLOSED.includes(lead.stage) ? (
          <Select value={lead.stage} onChange={(e) => onMove(lead.id, e.target.value as LeadStage)} className="w-40 py-1 text-xs">
            {LEAD_STAGES.map((st) => <option key={st} value={st}>{st}</option>)}
          </Select>
        ) : (
          <StatusLabel label={lead.stage} />
        )}
      </td>
      <td className="px-4 py-2.5 text-right">
        <div className="inline-flex items-center gap-1.5">
          {onStartBlueprint && canDesign && (
            <Button
              size="sm"
              variant="ghost"
              title="Lancer la conception guidée"
              onClick={() => onStartBlueprint({ leadId: lead.id, clientId: lead.clientId || undefined })}
            >
              <Sparkles className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" /> Concevoir
            </Button>
          )}
          {!lead.clientId && canWrite ? (
            <Button size="sm" variant="secondary" onClick={() => onConvert(lead.id)}>Convertir</Button>
          ) : lead.clientId ? (
            <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">Converti</span>
          ) : null}
        </div>
      </td>
    </tr>
  );
}

function LeadFormModal({
  onClose,
  onSubmit,
}: {
  onClose: () => void;
  onSubmit: (d: { name: string; company: string; email: string; phone: string; need: string; source: string; estimatedValue: string }) => Promise<void>;
}) {
  const [f, setF] = useState({ name: '', company: '', email: '', phone: '', need: '', source: '', estimatedValue: '' });
  const [busy, setBusy] = useState(false);
  return (
    <Modal open title="Nouveau prospect" onClose={onClose} size="md">
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try { await onSubmit(f); } finally { setBusy(false); }
        }}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Nom du contact *"><Input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Entreprise"><Input value={f.company} onChange={(e) => setF({ ...f, company: e.target.value })} /></Field>
          <Field label="E-mail"><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
          <Field label="Téléphone"><Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
          <Field label="Source"><Input placeholder="Facebook, bouche-à-oreille…" value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })} /></Field>
          <Field label="Valeur estimée"><Input type="number" min="0" step="any" value={f.estimatedValue} onChange={(e) => setF({ ...f, estimatedValue: e.target.value })} /></Field>
        </div>
        <Field label="Besoin"><Textarea rows={3} value={f.need} onChange={(e) => setF({ ...f, need: e.target.value })} /></Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>Annuler</Button>
          <Button type="submit" variant="primary" disabled={busy}>{busy ? 'Création…' : 'Créer le prospect'}</Button>
        </div>
      </form>
    </Modal>
  );
}

function ClientFormModal({
  editing,
  onClose,
  onSubmit,
}: {
  editing: ClientRecord | null;
  onClose: () => void;
  onSubmit: (d: { type: 'entreprise' | 'particulier'; name: string; contact: string; email: string; phone: string; nif: string; stat: string; address: string }) => Promise<void>;
}) {
  const [f, setF] = useState({
    type: editing?.type || ('entreprise' as 'entreprise' | 'particulier'),
    name: editing?.name || '',
    contact: editing?.contact || '',
    email: editing?.email || '',
    phone: editing?.phone || '',
    nif: editing?.nif || '',
    stat: editing?.stat || '',
    address: editing?.address || '',
  });
  const [busy, setBusy] = useState(false);
  return (
    <Modal open title={editing ? `Modifier ${editing.name}` : 'Nouveau client'} onClose={onClose} size="md">
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try { await onSubmit(f); } finally { setBusy(false); }
        }}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Type">
            <Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as 'entreprise' | 'particulier' })}>
              <option value="entreprise">Entreprise</option>
              <option value="particulier">Particulier</option>
            </Select>
          </Field>
          <Field label="Nom / Raison sociale *"><Input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Contact"><Input value={f.contact} onChange={(e) => setF({ ...f, contact: e.target.value })} /></Field>
          <Field label="E-mail"><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
          <Field label="Téléphone"><Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
          <Field label="NIF"><Input value={f.nif} onChange={(e) => setF({ ...f, nif: e.target.value })} /></Field>
          <Field label="Numéro STAT"><Input value={f.stat} onChange={(e) => setF({ ...f, stat: e.target.value })} /></Field>
        </div>
        <Field label="Adresse"><Textarea rows={2} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>Annuler</Button>
          <Button type="submit" variant="primary" disabled={busy}>{busy ? 'Enregistrement…' : 'Enregistrer'}</Button>
        </div>
      </form>
    </Modal>
  );
}

function Client360Modal({
  client,
  state,
  canWriteCrm,
  canWriteSales,
  canWriteDesign,
  onClose,
  onNewQuote,
  onStartBlueprint,
  onShareClient,
  onToggleArchive,
}: {
  client: ClientRecord;
  state: WorkspaceState;
  canWriteCrm: boolean;
  canWriteSales: boolean;
  canWriteDesign: boolean;
  onClose: () => void;
  onNewQuote: () => void;
  onStartBlueprint?: () => void;
  onShareClient?: () => void;
  onToggleArchive: () => Promise<void>;
}) {
  const cur = state.config.currency || 'Ar';
  const quotes = state.quotes.filter((q) => q.clientId === client.id);
  const invoices = state.invoices.filter((i) => i.clientId === client.id);
  const projects = state.projects.filter((p) => p.clientId === client.id);
  const licenses = state.licenses.filter((l) => l.clientId === client.id);
  const ops = state.operations.filter((o) => o.clientId === client.id);
  const invoiced = round2(invoices.reduce((s, i) => s + invoiceNet(state, i), 0));
  const paid = round2(invoices.reduce((s, i) => s + invoicePaid(state, i.id), 0));
  const due = round2(invoices.reduce((s, i) => s + invoiceDue(state, i), 0));
  const cleanPhone = client.phone.replace(/[^\d]/g, '');

  return (
    <Modal open title={client.name} subtitle={`${client.number} · ${client.type}${client.archived ? ' · archivé' : ''}`} onClose={onClose} size="xl">
      <div className="space-y-5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
            <div className="text-xs text-slate-500">CA net facturé</div>
            <div className="mt-1 font-mono text-lg font-semibold tabular-nums">{formatMoney(invoiced, cur)}</div>
          </div>
          <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
            <div className="text-xs text-slate-500">Encaissé confirmé</div>
            <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">{formatMoney(paid, cur)}</div>
          </div>
          <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
            <div className="text-xs text-slate-500">Solde dû</div>
            <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-amber-700 dark:text-amber-400">{formatMoney(due, cur)}</div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
          {client.email && (
            <a href={`mailto:${client.email}`} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800">
              <Mail className="h-3.5 w-3.5" /> {client.email}
            </a>
          )}
          {cleanPhone && (
            <a
              href={`https://wa.me/${cleanPhone}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              <MessageSquare className="h-3.5 w-3.5" /> WhatsApp ({client.phone})
            </a>
          )}
          <div className="ml-auto flex flex-wrap gap-2">
            {onShareClient && (
              <Button size="sm" variant="secondary" onClick={onShareClient}>
                <Share2 className="h-3.5 w-3.5" /> Partager fiche
              </Button>
            )}
            {onStartBlueprint && canWriteDesign && (
              <Button size="sm" variant="secondary" onClick={onStartBlueprint}>
                <Sparkles className="h-3.5 w-3.5" /> Concevoir
              </Button>
            )}
            {canWriteSales && <Button size="sm" variant="primary" onClick={onNewQuote}>+ Devis</Button>}
            {canWriteCrm && (
              <Button size="sm" variant="secondary" onClick={onToggleArchive}>
                {client.archived ? 'Restaurer' : 'Archiver'}
              </Button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <h3 className="mb-2 text-xs font-semibold text-slate-500">Devis ({quotes.length})</h3>
            {quotes.length ? (
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-xs dark:divide-slate-800 dark:border-slate-800">
                {quotes.map((q) => (
                  <li key={q.id} className="flex items-center justify-between px-3 py-2">
                    <span className="font-mono">{q.number}</span>
                    <StatusLabel label={q.status} />
                    <span className="font-mono tabular-nums">{formatMoney(q.total, cur)}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="text-xs text-slate-400">Aucun devis.</p>}
          </div>
          <div>
            <h3 className="mb-2 text-xs font-semibold text-slate-500">Licences ({licenses.length})</h3>
            {licenses.length ? (
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-xs dark:divide-slate-800 dark:border-slate-800">
                {licenses.map((l) => (
                  <li key={l.id} className="flex items-center justify-between px-3 py-2">
                    <span>{l.productCode} · {LICENSE_PLAN_LABELS[l.type] || l.type} · {LICENSE_MODE_LABELS[l.licenseMode]}</span>
                    <StatusLabel label={l.status} />
                  </li>
                ))}
              </ul>
            ) : <p className="text-xs text-slate-400">Aucune licence liée.</p>}
          </div>
          <div>
            <h3 className="mb-2 text-xs font-semibold text-slate-500">Projets ({projects.length})</h3>
            {projects.length ? (
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-xs dark:divide-slate-800 dark:border-slate-800">
                {projects.map((p) => (
                  <li key={p.id} className="flex items-center justify-between px-3 py-2">
                    <span>{p.name}</span>
                    <span className="text-slate-500">{p.stage}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="text-xs text-slate-400">Aucun projet.</p>}
          </div>
          <div>
            <h3 className="mb-2 text-xs font-semibold text-slate-500">Opérations & Support ({ops.length})</h3>
            {ops.length ? (
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-xs dark:divide-slate-800 dark:border-slate-800">
                {ops.map((o) => (
                  <li key={o.id} className="flex items-center justify-between px-3 py-2">
                    <span>{o.number} · {o.title}</span>
                    <span className="text-slate-500">{dateFr(o.createdDay)}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="text-xs text-slate-400">Aucun ticket.</p>}
          </div>
        </div>
      </div>
    </Modal>
  );
}
