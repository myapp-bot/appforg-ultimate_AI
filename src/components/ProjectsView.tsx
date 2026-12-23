import React, { useMemo, useState } from 'react';
import { ArrowRight, Plus } from 'lucide-react';
import {
  can,
  checkProjectStageGuard,
  dateFr,
  formatMoney,
  isoDay,
  orderSummary,
  PROJECT_STAGES,
} from '../domain/domain';
import type { MemberRecord, ProjectRecord, WorkspaceState } from '../types';
import {
  Button,
  EmptyState,
  Field,
  Input,
  Modal,
  SearchBar,
  Select,
  StatusLabel,
  TabBar,
  Textarea,
} from './ui';

export function ProjectsView({
  state,
  member,
  onCreateProject,
  onUpdateProject,
  onAdvanceProject,
}: {
  state: WorkspaceState;
  member: MemberRecord;
  onCreateProject: (d: {
    name: string;
    personal: boolean;
    clientId?: string;
    orderId?: string;
    deadline?: string;
    assignee?: string;
    notes?: string;
  }) => Promise<boolean>;
  onUpdateProject: (
    id: string,
    patch: { name?: string; clientId?: string; orderId?: string; deadline?: string; assignee?: string; notes?: string }
  ) => Promise<boolean>;
  onAdvanceProject: (id: string, comment: string) => Promise<boolean>;
}) {
  const cur = state.config.currency || 'Ar';
  const canWrite = can(member.role, 'projets', 'w');
  const today = isoDay();

  const [scope, setScope] = useState<'client' | 'personal'>('client');
  const [q, setQ] = useState('');
  const [stageFilter, setStageFilter] = useState('tous');
  const [healthFilter, setHealthFilter] = useState<'tous' | 'late' | 'blocked' | 'ontime'>('tous');
  const [assigneeFilter, setAssigneeFilter] = useState('');
  const [sortBy, setSortBy] = useState<'recent' | 'progress_desc' | 'deadline_asc' | 'name'>('recent');
  const [createOpen, setCreateOpen] = useState(false);
  const [selected, setSelected] = useState<ProjectRecord | null>(null);

  // Create form
  const [name, setName] = useState('');
  const [personal, setPersonal] = useState(false);
  const [clientId, setClientId] = useState('');
  const [orderId, setOrderId] = useState('');
  const [deadline, setDeadline] = useState('');
  const [assignee, setAssignee] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const clientName = (id?: string) => state.clients.find((c) => c.id === id)?.name || '—';
  const orderNumber = (id?: string) => state.orders.find((o) => o.id === id)?.number || '—';

  const assignees = useMemo(
    () => [...new Set(state.projects.map((p) => p.assignee).filter((x): x is string => Boolean(x)))].sort((a, b) => a.localeCompare(b, 'fr')),
    [state.projects]
  );

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    const list = state.projects.filter((p) => {
      if ((scope === 'personal') !== p.personal) return false;
      if (stageFilter !== 'tous' && p.stage !== stageFilter) return false;
      if (assigneeFilter && p.assignee !== assigneeFilter) return false;
      const idx = PROJECT_STAGES.indexOf(p.stage);
      const isLate =
        Boolean(p.deadline) &&
        p.deadline < today &&
        (p.personal ? p.stage !== 'Maintenance' : !['Maintenance', 'Solde reçu'].includes(p.stage));
      const nextStage = idx < PROJECT_STAGES.length - 1 ? PROJECT_STAGES[idx + 1] : null;
      const blocked = Boolean(nextStage && checkProjectStageGuard(state, p, nextStage));
      if (healthFilter === 'late' && !isLate) return false;
      if (healthFilter === 'blocked' && !blocked) return false;
      if (healthFilter === 'ontime' && (isLate || blocked)) return false;
      if (!term) return true;
      return [p.number, p.name, p.stage, p.assignee, clientName(p.clientId), orderNumber(p.orderId)]
        .some((v) => String(v || '').toLowerCase().includes(term));
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'progress_desc') return PROJECT_STAGES.indexOf(b.stage) - PROJECT_STAGES.indexOf(a.stage);
      if (sortBy === 'deadline_asc') return (a.deadline || '9999-12-31').localeCompare(b.deadline || '9999-12-31');
      if (sortBy === 'name') return a.name.localeCompare(b.name, 'fr');
      return b.number.localeCompare(a.number);
    });
  }, [state, scope, q, stageFilter, healthFilter, assigneeFilter, sortBy, today]);

  const availableOrders = useMemo(
    () => (clientId ? state.orders.filter((o) => o.clientId === clientId) : []),
    [state.orders, clientId]
  );

  // Keep modal synchronized with refreshed workspace state
  const liveSelected = selected ? state.projects.find((p) => p.id === selected.id) || selected : null;

  const openCreate = () => {
    setName('');
    setPersonal(scope === 'personal');
    setClientId(state.clients[0]?.id || '');
    setOrderId('');
    setDeadline('');
    setAssignee(member.name);
    setNotes('');
    setCreateOpen(true);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TabBar
          active={scope}
          onChange={(s) => { setScope(s); setStageFilter('tous'); }}
          tabs={[
            { id: 'client', label: 'Projets clients (Circuit B)', count: state.projects.filter((p) => !p.personal).length },
            { id: 'personal', label: 'Projets internes / perso', count: state.projects.filter((p) => p.personal).length },
          ]}
        />
        <div className="flex flex-wrap items-center gap-2">
          <SearchBar value={q} onChange={setQ} placeholder="Projet, client, étape…" />
          {canWrite && (
            <Button variant="primary" size="sm" onClick={openCreate}>
              <Plus className="h-3.5 w-3.5" /> Nouveau projet
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-2">
          <Select aria-label="Étape projet" className="w-auto" value={stageFilter} onChange={(e) => setStageFilter(e.target.value)}>
            <option value="tous">Toutes étapes</option>
            {PROJECT_STAGES.map((st) => <option key={st} value={st}>{st}</option>)}
          </Select>
          <Select aria-label="Santé projet" className="w-auto" value={healthFilter} onChange={(e) => setHealthFilter(e.target.value as typeof healthFilter)}>
            <option value="tous">Tout état</option>
            <option value="late">En retard</option>
            <option value="blocked">Bloqué (garde financière)</option>
            <option value="ontime">Dans les délais</option>
          </Select>
          <Select aria-label="Responsable" className="w-auto" value={assigneeFilter} onChange={(e) => setAssigneeFilter(e.target.value)}>
            <option value="">Tous responsables</option>
            {assignees.map((a) => <option key={a} value={a}>{a}</option>)}
          </Select>
          <Select aria-label="Tri projets" className="w-auto" value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)}>
            <option value="recent">Tri : Plus récents</option>
            <option value="progress_desc">Tri : Avancement %</option>
            <option value="deadline_asc">Tri : Échéance proche</option>
            <option value="name">Tri : Nom A→Z</option>
          </Select>
        </div>
        <div className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
          {filtered.length} projet(s) affiché(s)
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title={scope === 'client' ? 'Aucun projet client' : 'Aucun projet interne'}
          description={
            scope === 'client'
              ? 'Les projets clients suivent le Circuit B (12 étapes) avec blocage acompte et solde net après avoirs.'
              : 'Les projets personnels / R&D ne sont pas soumis aux blocages financiers et ne faussent pas les retards clients.'
          }
          action={
            canWrite ? (
              <Button variant="primary" onClick={openCreate}>
                <Plus className="h-4 w-4" /> Créer un projet
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((pr) => {
            const idx = PROJECT_STAGES.indexOf(pr.stage);
            const pct = Math.round(((idx + 1) / PROJECT_STAGES.length) * 100);
            const isLate =
              Boolean(pr.deadline) &&
              pr.deadline < today &&
              (pr.personal ? pr.stage !== 'Maintenance' : !['Maintenance', 'Solde reçu'].includes(pr.stage));
            const nextStage = idx < PROJECT_STAGES.length - 1 ? PROJECT_STAGES[idx + 1] : null;
            const guardErr = nextStage ? checkProjectStageGuard(state, pr, nextStage) : null;

            return (
              <button
                key={pr.id}
                type="button"
                onClick={() => setSelected(pr)}
                className="flex flex-col rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-blue-400 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-blue-600"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-mono text-[11px] text-slate-500">{pr.number}</div>
                    <h3 className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-slate-100">{pr.name}</h3>
                  </div>
                  <StatusLabel label={isLate ? 'En retard' : pr.stage} />
                </div>

                <div className="mt-2 space-y-1 text-xs text-slate-500 dark:text-slate-400">
                  {!pr.personal && <div>Client : <span className="text-slate-700 dark:text-slate-200">{clientName(pr.clientId)}</span></div>}
                  {!pr.personal && <div>Commande : <span className="font-mono">{pr.orderId ? orderNumber(pr.orderId) : 'Non liée'}</span></div>}
                  {pr.assignee && <div>Responsable : {pr.assignee}</div>}
                  {pr.deadline && (
                    <div className={isLate ? 'font-medium text-rose-600 dark:text-rose-400' : ''}>
                      Échéance : <span className="font-mono tabular-nums">{dateFr(pr.deadline)}</span>
                    </div>
                  )}
                </div>

                <div className="mt-3">
                  <div className="mb-1 flex justify-between text-[11px] text-slate-500">
                    <span>{pr.stage}</span>
                    <span className="font-mono tabular-nums">{pct} %</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div className="h-full rounded-full bg-blue-600" style={{ width: `${pct}%` }} />
                  </div>
                </div>

                {guardErr && (
                  <p className="mt-2.5 text-[11px] text-amber-700 dark:text-amber-400">
                    Garde ({nextStage}) : {guardErr}
                  </p>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Création */}
      <Modal open={createOpen} title="Nouveau projet" onClose={() => setCreateOpen(false)} size="md">
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setSaving(true);
            const ok = await onCreateProject({
              name,
              personal,
              clientId: personal ? undefined : clientId,
              orderId: personal ? undefined : orderId || undefined,
              deadline,
              assignee,
              notes,
            });
            setSaving(false);
            if (ok) setCreateOpen(false);
          }}
        >
          <Field label="Nom du projet">
            <Input value={name} onChange={(e) => setName(e.target.value)} required />
          </Field>

          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={personal}
              onChange={(e) => setPersonal(e.target.checked)}
              className="rounded border-slate-300"
            />
            Projet interne / personnel (sans client ni blocage financier)
          </label>

          {!personal && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Client">
                <Select
                  value={clientId}
                  onChange={(e) => {
                    setClientId(e.target.value);
                    setOrderId('');
                  }}
                  required
                >
                  <option value="">Sélectionner…</option>
                  {state.clients.filter((c) => !c.archived).map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Commande liée (optionnel)">
                <Select value={orderId} onChange={(e) => setOrderId(e.target.value)}>
                  <option value="">Aucune pour l’instant</option>
                  {availableOrders.map((o) => (
                    <option key={o.id} value={o.id}>{o.number} — {formatMoney(o.total, cur)}</option>
                  ))}
                </Select>
              </Field>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Échéance">
              <Input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
            </Field>
            <Field label="Responsable">
              <Input value={assignee} onChange={(e) => setAssignee(e.target.value)} />
            </Field>
          </div>
          <Field label="Notes">
            <Textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>Annuler</Button>
            <Button type="submit" variant="primary" disabled={saving}>Créer</Button>
          </div>
        </form>
      </Modal>

      {/* Détail & édition */}
      {liveSelected && (
        <ProjectDetailModal
          project={liveSelected}
          state={state}
          canWrite={canWrite}
          onClose={() => setSelected(null)}
          onUpdate={onUpdateProject}
          onAdvance={onAdvanceProject}
        />
      )}
    </div>
  );
}

function ProjectDetailModal({
  project,
  state,
  canWrite,
  onClose,
  onUpdate,
  onAdvance,
}: {
  project: ProjectRecord;
  state: WorkspaceState;
  canWrite: boolean;
  onClose: () => void;
  onUpdate: (
    id: string,
    patch: { name?: string; clientId?: string; orderId?: string; deadline?: string; assignee?: string; notes?: string }
  ) => Promise<boolean>;
  onAdvance: (id: string, comment: string) => Promise<boolean>;
}) {
  const cur = state.config.currency || 'Ar';
  const [name, setName] = useState(project.name);
  const [clientId, setClientId] = useState(project.clientId || '');
  const [orderId, setOrderId] = useState(project.orderId || '');
  const [deadline, setDeadline] = useState(project.deadline || '');
  const [assignee, setAssignee] = useState(project.assignee || '');
  const [notes, setNotes] = useState(project.notes || '');
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);

  const idx = PROJECT_STAGES.indexOf(project.stage);
  const pct = Math.round(((idx + 1) / PROJECT_STAGES.length) * 100);
  const nextStage = idx < PROJECT_STAGES.length - 1 ? PROJECT_STAGES[idx + 1] : null;
  const guardErr = nextStage ? checkProjectStageGuard(state, project, nextStage) : null;
  const fin = !project.personal && project.orderId ? (() => {
    try {
      return orderSummary(state, project.orderId!);
    } catch {
      return null;
    }
  })() : null;

  const clientOrders = clientId ? state.orders.filter((o) => o.clientId === clientId) : state.orders;

  return (
    <Modal
      open
      title={`${project.number} · ${project.name}`}
      subtitle={project.personal ? 'Projet interne / personnel' : `Étape actuelle : ${project.stage} (${pct} %)`}
      onClose={onClose}
      size="lg"
    >
      <div className="space-y-5">
        {/* Progression */}
        <div>
          <div className="mb-1.5 flex justify-between text-xs text-slate-600 dark:text-slate-400">
            <span>Circuit B — {idx + 1} / {PROJECT_STAGES.length}</span>
            <span className="font-mono tabular-nums">{pct} %</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div className="h-full rounded-full bg-blue-600" style={{ width: `${pct}%` }} />
          </div>
        </div>

        {/* Synthèse financière */}
        {fin && (
          <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs sm:grid-cols-4 dark:border-slate-800 dark:bg-slate-800/40">
            <div>
              <div className="text-slate-500">Total net (après avoirs)</div>
              <div className="mt-0.5 font-mono font-semibold tabular-nums">{formatMoney(fin.netTotal, cur)}</div>
            </div>
            <div>
              <div className="text-slate-500">Acompte requis</div>
              <div className="mt-0.5 font-mono font-semibold tabular-nums">{formatMoney(fin.depositRequired, cur)}</div>
            </div>
            <div>
              <div className="text-slate-500">Encaissé confirmé</div>
              <div className="mt-0.5 font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                {formatMoney(fin.paid, cur)}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Solde net restant</div>
              <div className="mt-0.5 font-mono font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                {formatMoney(fin.unpaidTotal, cur)}
              </div>
            </div>
          </div>
        )}

        {/* Avancer étape */}
        {nextStage && canWrite && (
          <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
            <div className="mb-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
              Prochaine étape : {nextStage}
            </div>
            {guardErr && (
              <p className="mb-2 text-xs text-rose-600 dark:text-rose-400">Blocage : {guardErr}</p>
            )}
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Commentaire de passage (optionnel)…"
              />
              <Button
                variant="primary"
                disabled={busy || Boolean(guardErr)}
                onClick={async () => {
                  setBusy(true);
                  const ok = await onAdvance(project.id, comment);
                  setBusy(false);
                  if (ok) setComment('');
                }}
              >
                <ArrowRight className="h-3.5 w-3.5" /> Passer à « {nextStage} »
              </Button>
            </div>
          </div>
        )}

        {/* Édition (inclut liaison commande après création !) */}
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            await onUpdate(project.id, {
              name,
              clientId: project.personal ? undefined : clientId,
              orderId: project.personal ? undefined : orderId,
              deadline,
              assignee,
              notes,
            });
            setBusy(false);
          }}
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Nom">
              <Input value={name} onChange={(e) => setName(e.target.value)} disabled={!canWrite} required />
            </Field>
            <Field label="Responsable">
              <Input value={assignee} onChange={(e) => setAssignee(e.target.value)} disabled={!canWrite} />
            </Field>
            {!project.personal && (
              <>
                <Field label="Client">
                  <Select
                    value={clientId}
                    disabled={!canWrite}
                    onChange={(e) => {
                      setClientId(e.target.value);
                      setOrderId('');
                    }}
                  >
                    <option value="">—</option>
                    {state.clients.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Commande liée">
                  <Select value={orderId} disabled={!canWrite} onChange={(e) => setOrderId(e.target.value)}>
                    <option value="">Aucune</option>
                    {clientOrders.map((o) => (
                      <option key={o.id} value={o.id}>{o.number} — {formatMoney(o.total, cur)}</option>
                    ))}
                  </Select>
                </Field>
              </>
            )}
            <Field label="Échéance">
              <Input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} disabled={!canWrite} />
            </Field>
          </div>
          <Field label="Notes">
            <Textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} disabled={!canWrite} />
          </Field>
          {canWrite && (
            <div className="flex justify-end">
              <Button type="submit" variant="secondary" disabled={busy}>Enregistrer les modifications</Button>
            </div>
          )}
        </form>

        {/* Historique */}
        <div>
          <h3 className="mb-2 text-xs font-semibold text-slate-600 dark:text-slate-400">Historique des étapes</h3>
          <div className="max-h-48 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
            {[...(project.history || [])].reverse().map((h, i) => (
              <div key={i} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                <div>
                  <span className="font-medium text-slate-900 dark:text-slate-100">{h.stage}</span>
                  {h.comment && <span className="ml-2 text-slate-500">— {h.comment}</span>}
                </div>
                <span className="font-mono text-[11px] text-slate-400">
                  {dateFr(h.at)}{h.by ? ` · ${h.by}` : ''}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}
