import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Boxes,
  Compass,
  FolderKanban,
  KeyRound,
  ReceiptText,
  Search,
  Sparkles,
  UserCheck,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { formatMoney, invoiceDue } from '../domain/domain';
import type { RouteId, WorkspaceState } from '../types';

interface SearchResultItem {
  id: string;
  category: string;
  title: string;
  subtitle: string;
  route: RouteId;
  icon: React.ComponentType<{ className?: string }>;
}

export function CommandPalette({
  open,
  state,
  onClose,
  onNavigate,
}: {
  open: boolean;
  state: WorkspaceState;
  onClose: () => void;
  onNavigate: (r: RouteId) => void;
}) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const cur = state.config.currency || 'Ar';

  useEffect(() => {
    if (open) {
      setQuery('');
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open]);

  const results = useMemo<SearchResultItem[]>(() => {
    const q = query.trim().toLowerCase();
    const items: SearchResultItem[] = [];
    const match = (...fields: Array<string | number | undefined>) =>
      !q || fields.some((f) => String(f || '').toLowerCase().includes(q));

    state.clients.forEach((c) => {
      if (match(c.name, c.contact, c.email, c.phone, c.type)) {
        items.push({
          id: `cli-${c.id}`,
          category: 'Clients',
          title: c.name,
          subtitle: [c.type, c.contact, c.phone].filter(Boolean).join(' · '),
          route: 'crm',
          icon: Users,
        });
      }
    });

    state.leads.forEach((l) => {
      if (match(l.name, l.company, l.stage, l.source, l.need)) {
        items.push({
          id: `lead-${l.id}`,
          category: 'Prospects',
          title: l.company || l.name,
          subtitle: `${l.stage} · ${formatMoney(l.estimatedValue, cur)}`,
          route: 'crm',
          icon: UserCheck,
        });
      }
    });

    state.blueprints.forEach((b) => {
      if (match(b.number, b.appName, b.productCode, b.status)) {
        items.push({
          id: `bp-${b.id}`,
          category: 'Conception guidée',
          title: `${b.number} · ${b.appName}`,
          subtitle: `${b.status} · ${formatMoney(b.estimatedPrice, cur)}`,
          route: 'conception',
          icon: Compass,
        });
      }
    });

    const clientName = (id?: string) => state.clients.find((c) => c.id === id)?.name || '';

    state.quotes.forEach((qt) => {
      const cName = clientName(qt.clientId);
      if (match(qt.number, cName, qt.status, qt.notes)) {
        items.push({
          id: `qt-${qt.id}`,
          category: 'Devis',
          title: `${qt.number}${cName ? ` · ${cName}` : ''}`,
          subtitle: `${qt.status} · ${formatMoney(qt.total, cur)}`,
          route: 'ventes',
          icon: ReceiptText,
        });
      }
    });

    state.orders.forEach((o) => {
      const cName = clientName(o.clientId);
      if (match(o.number, cName, o.quoteNumber, o.status)) {
        items.push({
          id: `ord-${o.id}`,
          category: 'Commandes',
          title: `${o.number}${cName ? ` · ${cName}` : ''}`,
          subtitle: `${o.status} · ${formatMoney(o.total, cur)}`,
          route: 'ventes',
          icon: ReceiptText,
        });
      }
    });

    state.invoices.forEach((inv) => {
      const cName = clientName(inv.clientId);
      if (match(inv.number, cName, inv.type)) {
        items.push({
          id: `inv-${inv.id}`,
          category: 'Factures',
          title: `${inv.number}${cName ? ` · ${cName}` : ''}`,
          subtitle: `${inv.type} · Solde dû : ${formatMoney(invoiceDue(state, inv), cur)}`,
          route: 'ventes',
          icon: ReceiptText,
        });
      }
    });

    state.projects.forEach((p) => {
      const cName = clientName(p.clientId);
      if (match(p.number, p.name, p.stage, p.assignee, cName)) {
        items.push({
          id: `prj-${p.id}`,
          category: 'Projets',
          title: `${p.number} · ${p.name}`,
          subtitle: `${p.stage}${cName ? ` · ${cName}` : ''}`,
          route: 'projets',
          icon: FolderKanban,
        });
      }
    });

    state.licenses.forEach((lic) => {
      const cName = clientName(lic.clientId);
      if (match(lic.number, lic.productName, lic.productCode, cName, lic.licenseKey, lic.status)) {
        items.push({
          id: `lic-${lic.id}`,
          category: 'Licences V3',
          title: `${lic.number} · ${lic.productCode}`,
          subtitle: `${cName || 'Client'} · ${lic.status}`,
          route: 'licences',
          icon: KeyRound,
        });
      }
    });

    state.products.forEach((pr) => {
      if (match(pr.identifiant, pr.name, pr.category, pr.type)) {
        items.push({
          id: `prd-${pr.id}`,
          category: 'Catalogue',
          title: `${pr.identifiant} · ${pr.name}`,
          subtitle: `${pr.type} · ${formatMoney(pr.price, cur)}`,
          route: 'catalogue',
          icon: Boxes,
        });
      }
    });

    state.operations.forEach((op) => {
      if (match(op.number, op.title, op.status, op.priority, op.assignee)) {
        items.push({
          id: `op-${op.id}`,
          category: 'Opérations & SAV',
          title: `${op.number} · ${op.title}`,
          subtitle: `${op.status} · Priorité ${op.priority}`,
          route: 'operations',
          icon: Wrench,
        });
      }
    });

    return items.slice(0, 32);
  }, [query, state, cur]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/60 p-4 pt-[10vh] backdrop-blur-xs">
      <div className="fixed inset-0" onClick={onClose} />
      <div className="relative z-10 w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <Search className="h-4 w-4 shrink-0 text-slate-400" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              if (e.key === 'Enter' && results[0]) {
                onNavigate(results[0].route);
                onClose();
              }
            }}
            placeholder="Rechercher partout : client, prospect, conception, devis, facture, licence V3, projet…"
            className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer la recherche"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-2">
          {results.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
              Aucun résultat pour « {query} ».
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {results.map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => {
                        onNavigate(item.route);
                        onClose();
                      }}
                      className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left transition hover:bg-slate-50 dark:hover:bg-slate-800/60"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          <Icon className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                            {item.title}
                          </div>
                          <div className="truncate text-xs text-slate-500 dark:text-slate-400">
                            {item.subtitle}
                          </div>
                        </div>
                      </div>
                      <span className="shrink-0 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {item.category}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-4 py-2 text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-900/80 dark:text-slate-400">
          <span className="inline-flex items-center gap-1">
            <Sparkles className="h-3 w-3" /> Entrée pour ouvrir le 1er résultat · Échap pour fermer
          </span>
          <button
            type="button"
            onClick={() => {
              onNavigate('guide');
              onClose();
            }}
            className="font-medium text-blue-600 hover:underline dark:text-blue-400"
          >
            Ouvrir le Guide utilisateur
          </button>
        </div>
      </div>
    </div>
  );
}
