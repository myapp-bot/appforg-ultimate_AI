import React, { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { buildCsv, dateTimeFr, downloadTextFile, isoDay } from '../domain/domain';
import type { WorkspaceState } from '../types';
import { Button, EmptyState, Pagination, SearchBar, Select } from './ui';

export function AuditView({ state }: { state: WorkspaceState }) {
  const [q, setQ] = useState('');
  const [entity, setEntity] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const entities = useMemo(
    () => [...new Set(state.audit.map((a) => a.entity).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr')),
    [state.audit]
  );

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return state.audit.filter((a) => {
      if (entity && a.entity !== entity) return false;
      if (!term) return true;
      return [a.user, a.role, a.action, a.entity, a.label, a.details]
        .some((v) => String(v || '').toLowerCase().includes(term));
    });
  }, [state.audit, q, entity]);

  const rows = filtered.slice((page - 1) * pageSize, page * pageSize);

  const exportCsv = () => {
    const csv = buildCsv(
      ['Horodatage', 'Utilisateur', 'Rôle', 'Action', 'Entité', 'Libellé', 'Détails'],
      filtered.map((a) => [a.at, a.user, a.role, a.action, a.entity, a.label, a.details || ''])
    );
    downloadTextFile(`journal-audit-${isoDay()}.csv`, csv, 'text/csv;charset=utf-8;');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <SearchBar
            value={q}
            onChange={(v) => {
              setQ(v);
              setPage(1);
            }}
            placeholder="Action, utilisateur, libellé…"
          />
          <Select
            value={entity}
            onChange={(e) => {
              setEntity(e.target.value);
              setPage(1);
            }}
            className="w-44"
          >
            <option value="">Toutes les entités</option>
            {entities.map((en) => (
              <option key={en} value={en}>{en}</option>
            ))}
          </Select>
        </div>
        <Button variant="secondary" size="sm" onClick={exportCsv}>
          <Download className="h-3.5 w-3.5" /> CSV ({filtered.length})
        </Button>
      </div>

      {filtered.length === 0 ? (
        <EmptyState title="Aucune entrée d’audit" description="Toutes les créations, validations et modifications sensibles sont journalisées de façon immuable." />
      ) : (
        <>
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3 font-medium">Date / Heure</th>
                  <th className="px-4 py-3 font-medium">Utilisateur</th>
                  <th className="px-4 py-3 font-medium">Entité</th>
                  <th className="px-4 py-3 font-medium">Action</th>
                  <th className="px-4 py-3 font-medium">Libellé</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {rows.map((a) => (
                  <tr key={a.id}>
                    <td className="px-4 py-2.5 font-mono whitespace-nowrap tabular-nums text-slate-500">{dateTimeFr(a.at)}</td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-slate-800 dark:text-slate-200">{a.user}</div>
                      <div className="text-[11px] text-slate-500">{a.role}</div>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-slate-600 dark:text-slate-400">{a.entity}</td>
                    <td className="px-4 py-2.5 font-medium text-slate-800 dark:text-slate-200">{a.action}</td>
                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">
                      <div>{a.label}</div>
                      {a.details && <div className="mt-0.5 text-[11px] text-slate-500">{a.details}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={page} totalItems={filtered.length} pageSize={pageSize} onPage={setPage} />
        </>
      )}
    </div>
  );
}
