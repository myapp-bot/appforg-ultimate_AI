import React, { useMemo, useState } from 'react';
import { ExternalLink, Plus } from 'lucide-react';
import { can, dateFr, DELIVERY_STEPS, isoDay, isValidSafeUrl } from '../domain/domain';
import type {
  MemberRecord,
  OperationKind,
  OperationPriority,
  OperationRecord,
  OperationStatus,
  WorkspaceState,
} from '../types';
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

const PRIORITIES: OperationPriority[] = ['basse', 'normale', 'haute', 'critique'];
const STATUSES: OperationStatus[] = ['ouvert', 'en cours', 'en attente', 'résolu', 'livré', 'fermé'];

export function OperationsView({
  state,
  member,
  onCreate,
  onUpdate,
}: {
  state: WorkspaceState;
  member: MemberRecord;
  onCreate: (d: {
    kind: OperationKind;
    title: string;
    description: string;
    priority: OperationPriority;
    clientId?: string;
    productId?: string;
    licenseId?: string;
    orderId?: string;
    projectId?: string;
    version?: string;
    downloadUrl?: string;
    assignee?: string;
    dueDate?: string;
  }) => Promise<boolean>;
  onUpdate: (
    id: string,
    patch: Partial<{
      status: OperationStatus;
      priority: OperationPriority;
      assignee: string;
      resolution: string;
      version: string;
      downloadUrl: string;
      dueDate: string;
    }>
  ) => Promise<boolean>;
}) {
  const canWrite = can(member.role, 'operations', 'w');
  const [tab, setTab] = useState<OperationKind>('production');
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [clientFilter, setClientFilter] = useState('');
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [sortBy, setSortBy] = useState<'recent' | 'priority_desc' | 'due_asc'>('recent');
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<OperationRecord | null>(null);
  const [saving, setSaving] = useState(false);

  // Create form
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<OperationPriority>('normale');
  const [clientId, setClientId] = useState('');
  const [productId, setProductId] = useState('');
  const [licenseId, setLicenseId] = useState('');
  const [orderId, setOrderId] = useState('');
  const [projectId, setProjectId] = useState('');
  const [version, setVersion] = useState('');
  const [downloadUrl, setDownloadUrl] = useState('');
  const [assignee, setAssignee] = useState('');
  const [dueDate, setDueDate] = useState('');

  const clientName = (id?: string) => state.clients.find((c) => c.id === id)?.name || '';
  const productName = (id?: string) => state.products.find((p) => p.id === id)?.name || '';

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    const today = isoDay();
    const prioRank: Record<OperationPriority, number> = { critique: 4, haute: 3, normale: 2, basse: 1 };
    const list = state.operations.filter((o) => {
      if (o.kind !== tab) return false;
      if (statusFilter && o.status !== statusFilter) return false;
      if (priorityFilter && o.priority !== priorityFilter) return false;
      if (clientFilter && o.clientId !== clientFilter) return false;
      if (overdueOnly) {
        if (!(o.dueDate && o.dueDate < today && !['résolu', 'livré', 'fermé'].includes(o.status))) return false;
      }
      if (!term) return true;
      return [o.number, o.title, o.version, o.assignee, clientName(o.clientId), productName(o.productId)]
        .some((v) => String(v || '').toLowerCase().includes(term));
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'priority_desc') return (prioRank[b.priority] || 0) - (prioRank[a.priority] || 0);
      if (sortBy === 'due_asc') return (a.dueDate || '9999-12-31').localeCompare(b.dueDate || '9999-12-31');
      return b.number.localeCompare(a.number);
    });
  }, [state.operations, state.clients, state.products, tab, q, statusFilter, priorityFilter, clientFilter, overdueOnly, sortBy]);

  const openCreate = () => {
    setTitle('');
    setDescription('');
    setPriority('normale');
    setClientId('');
    setProductId('');
    setLicenseId('');
    setOrderId('');
    setProjectId('');
    setVersion('');
    setDownloadUrl('');
    setAssignee(member.name);
    setDueDate('');
    setCreateOpen(true);
  };

  const tabMeta: Record<OperationKind, { label: string; empty: string; newLabel: string }> = {
    production: { label: 'Production & versions', empty: 'Aucune release ou tâche de production.', newLabel: 'Nouvelle version' },
    livraison: { label: 'Livraisons', empty: 'Aucune livraison suivie.', newLabel: 'Nouvelle livraison' },
    support: { label: 'Support & incidents', empty: 'Aucun ticket de support ouvert.', newLabel: 'Nouveau ticket' },
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TabBar
          active={tab}
          onChange={setTab}
          tabs={(['production', 'livraison', 'support'] as OperationKind[]).map((k) => ({
            id: k,
            label: tabMeta[k].label,
            count: state.operations.filter((o) => o.kind === k).length,
          }))}
        />
        <div className="flex flex-wrap items-center gap-2">
          <SearchBar value={q} onChange={setQ} placeholder="Titre, n°, version…" />
          {canWrite && (
            <Button variant="primary" size="sm" onClick={openCreate}>
              <Plus className="h-3.5 w-3.5" /> {tabMeta[tab].newLabel}
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-2">
          <Select aria-label="Statut opération" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="w-auto">
            <option value="">Tous statuts</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </Select>
          <Select aria-label="Priorité opération" value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)} className="w-auto">
            <option value="">Toutes priorités</option>
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </Select>
          <Select aria-label="Client opération" value={clientFilter} onChange={(e) => setClientFilter(e.target.value)} className="w-40">
            <option value="">Tous clients</option>
            {state.clients.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </Select>
          <label className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
            <input type="checkbox" checked={overdueOnly} onChange={(e) => setOverdueOnly(e.target.checked)} />
            En retard uniquement
          </label>
          <Select aria-label="Tri opérations" value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)} className="w-auto">
            <option value="recent">Tri : Plus récents</option>
            <option value="priority_desc">Tri : Priorité</option>
            <option value="due_asc">Tri : Échéance proche</option>
          </Select>
        </div>
        <div className="font-mono tabular-nums text-slate-600 dark:text-slate-300">{filtered.length} élément(s)</div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title={tabMeta[tab].empty}
          description="Suivez les releases applicatives, livraisons clients et demandes de support reliées aux licences et commandes."
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3 font-medium">Réf.</th>
                <th className="px-4 py-3 font-medium">Titre</th>
                <th className="px-4 py-3 font-medium">Lien</th>
                <th className="px-4 py-3 font-medium">Priorité</th>
                <th className="px-4 py-3 font-medium">Statut</th>
                <th className="px-4 py-3 font-medium">Échéance</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {filtered.map((op) => (
                <tr key={op.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-3">
                    <div className="font-mono text-xs font-medium">{op.number}</div>
                    {op.version && <div className="font-mono text-[11px] text-slate-500">v{op.version}</div>}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900 dark:text-slate-100">{op.title}</div>
                    {op.assignee && <div className="text-xs text-slate-500">{op.assignee}</div>}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
                    <div>{clientName(op.clientId) || '—'}</div>
                    {productName(op.productId) && <div className="text-[11px]">{productName(op.productId)}</div>}
                  </td>
                  <td className="px-4 py-3">
                    <StatusLabel label={op.priority} />
                  </td>
                  <td className="px-4 py-3">
                    <StatusLabel label={op.status} />
                  </td>
                  <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-500">
                    {dateFr(op.dueDate)}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-1.5">
                      {op.downloadUrl && isValidSafeUrl(op.downloadUrl) && (
                        <a
                          href={op.downloadUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/40"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                      <Button size="sm" variant="secondary" onClick={() => setEditing(op)}>
                        {canWrite ? 'Gérer' : 'Voir'}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Création */}
      <Modal open={createOpen} title={tabMeta[tab].newLabel} onClose={() => setCreateOpen(false)} size="lg">
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setSaving(true);
            const ok = await onCreate({
              kind: tab,
              title,
              description,
              priority,
              clientId: clientId || undefined,
              productId: productId || undefined,
              licenseId: licenseId || undefined,
              orderId: orderId || undefined,
              projectId: projectId || undefined,
              version: version || undefined,
              downloadUrl: downloadUrl || undefined,
              assignee: assignee || undefined,
              dueDate: dueDate || undefined,
            });
            setSaving(false);
            if (ok) setCreateOpen(false);
          }}
        >
          <Field label="Titre">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} required />
          </Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="Priorité">
              <Select value={priority} onChange={(e) => setPriority(e.target.value as OperationPriority)}>
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </Select>
            </Field>
            <Field label="Version (si release)">
              <Input value={version} onChange={(e) => setVersion(e.target.value)} placeholder="3.1.0" />
            </Field>
            <Field label="Échéance">
              <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </Field>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Client">
              <Select value={clientId} onChange={(e) => setClientId(e.target.value)}>
                <option value="">Aucun</option>
                {state.clients.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </Select>
            </Field>
            <Field label="Application / Produit">
              <Select value={productId} onChange={(e) => setProductId(e.target.value)}>
                <option value="">Aucun</option>
                {state.products.map((p) => (
                  <option key={p.id} value={p.id}>{p.identifiant} — {p.name}</option>
                ))}
              </Select>
            </Field>
            <Field label="Licence liée">
              <Select value={licenseId} onChange={(e) => setLicenseId(e.target.value)}>
                <option value="">Aucune</option>
                {state.licenses.map((l) => (
                  <option key={l.id} value={l.id}>{l.number} — {l.productCode}</option>
                ))}
              </Select>
            </Field>
            <Field label="Commande liée">
              <Select value={orderId} onChange={(e) => setOrderId(e.target.value)}>
                <option value="">Aucune</option>
                {state.orders.map((o) => (
                  <option key={o.id} value={o.id}>{o.number}</option>
                ))}
              </Select>
            </Field>
            <Field label="Projet lié">
              <Select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                <option value="">Aucun</option>
                {state.projects.map((p) => (
                  <option key={p.id} value={p.id}>{p.number} — {p.name}</option>
                ))}
              </Select>
            </Field>
            <Field label="Assigné à">
              <Input value={assignee} onChange={(e) => setAssignee(e.target.value)} />
            </Field>
          </div>
          <Field label="URL de téléchargement / livrable (https)">
            <Input value={downloadUrl} onChange={(e) => setDownloadUrl(e.target.value)} placeholder="https://…" />
          </Field>
          <Field label="Description">
            <Textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>Annuler</Button>
            <Button type="submit" variant="primary" disabled={saving}>Créer</Button>
          </div>
        </form>
      </Modal>

      {/* Édition */}
      {editing && (
        <OperationDetailModal
          op={editing}
          canWrite={canWrite}
          onClose={() => setEditing(null)}
          onSave={async (patch) => {
            const ok = await onUpdate(editing.id, patch);
            if (ok) setEditing(null);
          }}
        />
      )}
    </div>
  );
}

function OperationDetailModal({
  op,
  canWrite,
  onClose,
  onSave,
}: {
  op: OperationRecord;
  canWrite: boolean;
  onClose: () => void;
  onSave: (patch: {
    status: OperationStatus;
    priority: OperationPriority;
    assignee: string;
    resolution: string;
    version: string;
    downloadUrl: string;
    dueDate: string;
  }) => Promise<void>;
}) {
  const [status, setStatus] = useState<OperationStatus>(op.status);
  const [priority, setPriority] = useState<OperationPriority>(op.priority);
  const [assignee, setAssignee] = useState(op.assignee || '');
  const [version, setVersion] = useState(op.version || '');
  const [downloadUrl, setDownloadUrl] = useState(op.downloadUrl || '');
  const [dueDate, setDueDate] = useState(op.dueDate || '');
  const [resolution, setResolution] = useState(op.resolution || '');
  const [busy, setBusy] = useState(false);

  return (
    <Modal open title={`${op.number} · ${op.title}`} subtitle={`Type : ${op.kind}`} onClose={onClose} size="md">
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          await onSave({ status, priority, assignee, resolution, version, downloadUrl, dueDate });
          setBusy(false);
        }}
      >
        {op.description && (
          <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
            {op.description}
          </p>
        )}
        {op.kind === 'livraison' && (
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
            <div className="mb-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
              Parcours guidé de livraison (8 étapes)
            </div>
            <ol className="grid grid-cols-2 gap-1 text-[11px] text-slate-600 sm:grid-cols-4 dark:text-slate-300">
              {DELIVERY_STEPS.map((step, idx) => (
                <li key={step} className="truncate">
                  <span className="mr-1 font-mono text-slate-400">{idx + 1}.</span>
                  {step}
                </li>
              ))}
            </ol>
            <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
              Renseignez le lien APK / sources avant le contrôle technique et consignez le PV de recette dans la résolution avant clôture.
            </p>
          </div>
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Statut">
            <Select value={status} disabled={!canWrite} onChange={(e) => setStatus(e.target.value as OperationStatus)}>
              {STATUSES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </Select>
          </Field>
          <Field label="Priorité">
            <Select value={priority} disabled={!canWrite} onChange={(e) => setPriority(e.target.value as OperationPriority)}>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </Select>
          </Field>
          <Field label="Assigné à">
            <Input value={assignee} disabled={!canWrite} onChange={(e) => setAssignee(e.target.value)} />
          </Field>
          <Field label="Échéance">
            <Input type="date" value={dueDate} disabled={!canWrite} onChange={(e) => setDueDate(e.target.value)} />
          </Field>
          <Field label="Version">
            <Input value={version} disabled={!canWrite} onChange={(e) => setVersion(e.target.value)} />
          </Field>
          <Field label="URL livrable">
            <Input value={downloadUrl} disabled={!canWrite} onChange={(e) => setDownloadUrl(e.target.value)} />
          </Field>
        </div>
        <Field label="Résolution / compte-rendu">
          <Textarea rows={3} value={resolution} disabled={!canWrite} onChange={(e) => setResolution(e.target.value)} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Fermer</Button>
          {canWrite && (
            <Button type="submit" variant="primary" disabled={busy}>Mettre à jour</Button>
          )}
        </div>
      </form>
    </Modal>
  );
}
