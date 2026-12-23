import React, { useMemo, useState } from 'react';
import {
  Download,
  KeyRound,
  Layers,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  agingReceivables,
  buildCsv,
  computeKpis,
  downloadTextFile,
  formatMoney,
  invoiceDue,
  invoiceNet,
  invoicePaid,
  isoDay,
  LICENSE_PLAN_LABELS,
  monthlySeries,
  round2,
} from '../domain/domain';
import type { WorkspaceState } from '../types';
import { Button, SectionCard } from './ui';

const PLAN_COLORS = ['#2563eb', '#10b981', '#8b5cf6', '#f59e0b', '#0ea5e9', '#ec4899'];
const METHOD_COLORS = ['#059669', '#2563eb', '#7c3aed', '#d97706', '#0891b2', '#e11d48'];

export function ReportingView({ state }: { state: WorkspaceState }) {
  const cur = state.config.currency || 'Ar';
  const [monthsRange, setMonthsRange] = useState<6 | 12>(12);

  const kpis = useMemo(() => computeKpis(state), [state]);
  const series = useMemo(() => monthlySeries(state, monthsRange), [state, monthsRange]);
  const aging = useMemo(() => agingReceivables(state), [state]);

  const collectionRate = kpis.ca > 0 ? Math.min(100, Math.round((kpis.encaisse / kpis.ca) * 100)) : 0;

  const pipelineValue = useMemo(
    () =>
      round2(
        state.leads
          .filter((l) => !l.clientId && l.stage !== 'Perdu')
          .reduce((acc, l) => acc + (Number(l.estimatedValue) || 0), 0)
      ),
    [state.leads]
  );

  const byPlan = useMemo(() => {
    const map = new Map<string, number>();
    for (const lic of state.licenses) {
      if (lic.status === 'révoquée') continue;
      const label = LICENSE_PLAN_LABELS[lic.type] || lic.type;
      map.set(label, (map.get(label) || 0) + 1);
    }
    return [...map.entries()]
      .map(([name, value], idx) => ({ name, value, color: PLAN_COLORS[idx % PLAN_COLORS.length] }))
      .sort((a, b) => b.value - a.value);
  }, [state.licenses]);

  const byPaymentMethod = useMemo(() => {
    const map = new Map<string, { method: string; total: number; count: number }>();
    for (const p of state.payments) {
      if (p.status !== 'confirmé') continue;
      const key = p.method || 'Autre';
      const curRow = map.get(key) || { method: key, total: 0, count: 0 };
      curRow.total = round2(curRow.total + (Number(p.amount) || 0));
      curRow.count += 1;
      map.set(key, curRow);
    }
    return [...map.values()]
      .sort((a, b) => b.total - a.total)
      .map((item, idx) => ({ ...item, color: METHOD_COLORS[idx % METHOD_COLORS.length] }));
  }, [state.payments]);

  const byClient = useMemo(() => {
    const map = new Map<string, { name: string; invoiced: number; paid: number; due: number; licenses: number }>();
    for (const c of state.clients) {
      map.set(c.id, { name: c.name, invoiced: 0, paid: 0, due: 0, licenses: 0 });
    }
    for (const inv of state.invoices) {
      const row = map.get(inv.clientId) || { name: 'Client supprimé', invoiced: 0, paid: 0, due: 0, licenses: 0 };
      row.invoiced = round2(row.invoiced + invoiceNet(state, inv));
      row.paid = round2(row.paid + invoicePaid(state, inv.id));
      row.due = round2(row.due + invoiceDue(state, inv));
      map.set(inv.clientId, row);
    }
    for (const l of state.licenses) {
      const row = map.get(l.clientId);
      if (row && l.status === 'active') row.licenses += 1;
    }
    return [...map.values()]
      .filter((r) => r.invoiced > 0 || r.licenses > 0)
      .sort((a, b) => b.invoiced - a.invoiced);
  }, [state]);

  const byProduct = useMemo(() => {
    const map = new Map<
      string,
      { code: string; name: string; revenue: number; activeLicenses: number; collabLicenses: number; cloudEnabled: boolean }
    >();
    for (const p of state.products) {
      map.set(p.id, {
        code: p.identifiant,
        name: p.name,
        revenue: 0,
        activeLicenses: 0,
        collabLicenses: 0,
        cloudEnabled: p.cloudEnabled,
      });
    }
    for (const o of state.orders) {
      for (const l of o.lines) {
        if (!l.productId) continue;
        const row = map.get(l.productId);
        if (row) row.revenue = round2(row.revenue + (Number(l.total) || 0));
      }
    }
    for (const lic of state.licenses) {
      const row = map.get(lic.productId);
      if (row && lic.status === 'active') {
        row.activeLicenses += 1;
        if (lic.licenseMode === 'collaborative') row.collabLicenses += 1;
      }
    }
    return [...map.values()].sort((a, b) => b.revenue - a.revenue || b.activeLicenses - a.activeLicenses);
  }, [state]);

  const maxClientInvoiced = Math.max(1, ...byClient.map((c) => c.invoiced));
  const totalAging = Math.max(1, round2(aging.current + aging.d1_30 + aging.d31_60 + aging.d60p));
  const totalPlans = byPlan.reduce((s, p) => s + p.value, 0);

  const exportAllCsv = () => {
    const csv = buildCsv(
      ['Mois', 'Facturé net', 'Encaissé confirmé', 'Écart'],
      series.map((s) => [s.month, s.facturé, s.encaissé, round2(s.facturé - s.encaissé)])
    );
    downloadTextFile(`statistiques-mensuel-${isoDay()}.csv`, csv, 'text/csv;charset=utf-8;');
  };

  const exportClientsCsv = () => {
    const csv = buildCsv(
      ['Client', 'Facturé net', 'Encaissé', 'Reste dû', 'Licences actives'],
      byClient.map((r) => [r.name, r.invoiced, r.paid, r.due, r.licenses])
    );
    downloadTextFile(`statistiques-clients-${isoDay()}.csv`, csv, 'text/csv;charset=utf-8;');
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Statistiques & Business Intelligence
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Analyse financière, recouvrement, pipeline commercial et parc licences AppForge V3
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setMonthsRange(6)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                monthsRange === 6
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              6 mois
            </button>
            <button
              type="button"
              onClick={() => setMonthsRange(12)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                monthsRange === 12
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              12 mois
            </button>
          </div>
          <Button variant="secondary" size="sm" onClick={exportAllCsv}>
            <Download className="h-3.5 w-3.5" /> CSV mensuel
          </Button>
          <Button variant="secondary" size="sm" onClick={exportClientsCsv}>
            <Download className="h-3.5 w-3.5" /> CSV clients
          </Button>
        </div>
      </div>

      {/* Colorful Premium KPI Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="overflow-hidden rounded-xl border border-blue-200/80 bg-gradient-to-br from-blue-50/90 via-white to-sky-50/60 p-4 dark:border-blue-900/60 dark:from-blue-950/40 dark:via-slate-900 dark:to-sky-950/30">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-xs font-medium text-blue-800 dark:text-blue-300">Chiffre d’affaires net</div>
              <div className="mt-1.5 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white">
                {formatMoney(kpis.ca, cur)}
              </div>
            </div>
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white">
              <TrendingUp className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400">
            <span>Ventes du mois : {formatMoney(kpis.ventesMois, cur)}</span>
            <span className="font-mono font-semibold text-blue-700 dark:text-blue-300">{state.invoices.length} fact.</span>
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-emerald-200/80 bg-gradient-to-br from-emerald-50/90 via-white to-teal-50/60 p-4 dark:border-emerald-900/60 dark:from-emerald-950/40 dark:via-slate-900 dark:to-teal-950/30">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-xs font-medium text-emerald-800 dark:text-emerald-300">Encaissements confirmés</div>
              <div className="mt-1.5 font-mono text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-300">
                {formatMoney(kpis.encaisse, cur)}
              </div>
            </div>
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white">
              <Wallet className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400">
            <span>Taux de recouvrement</span>
            <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-300">{collectionRate} %</span>
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-violet-200/80 bg-gradient-to-br from-violet-50/90 via-white to-indigo-50/60 p-4 dark:border-violet-900/60 dark:from-violet-950/40 dark:via-slate-900 dark:to-indigo-950/30">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-xs font-medium text-violet-800 dark:text-violet-300">Pipeline prospects & conceptions</div>
              <div className="mt-1.5 font-mono text-xl font-bold tabular-nums text-violet-800 dark:text-violet-200">
                {formatMoney(pipelineValue, cur)}
              </div>
            </div>
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-violet-600 text-white">
              <Layers className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400">
            <span>{state.blueprints.length} conception(s) guidée(s)</span>
            <span className="font-mono font-semibold text-violet-700 dark:text-violet-300">Conv. {kpis.conversionRate} %</span>
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-amber-200/80 bg-gradient-to-br from-amber-50/90 via-white to-orange-50/60 p-4 dark:border-amber-900/60 dark:from-amber-950/40 dark:via-slate-900 dark:to-orange-950/30">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-xs font-medium text-amber-800 dark:text-amber-300">Parc Licences AppForge V3</div>
              <div className="mt-1.5 font-mono text-xl font-bold tabular-nums text-amber-800 dark:text-amber-200">
                {kpis.licencesActives} actives
              </div>
            </div>
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-600 text-white">
              <KeyRound className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400">
            <span>{kpis.licencesCollab} collaboratives</span>
            <span className="font-mono font-semibold text-amber-700 dark:text-amber-300">
              {kpis.licencesExpirant} exp. (30 j)
            </span>
          </div>
        </div>
      </div>

      {/* Main Analytics Row: Revenue Area Chart + Licenses Donut */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <SectionCard
          title={`Dynamique Chiffre d’affaires vs Encaissements (${monthsRange} mois)`}
          subtitle="Courbes de facturation nette (Cobalt) et d’encaissements confirmés (Émeraude)."
          className="xl:col-span-2"
        >
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={series} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="biFactureGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#2563eb" stopOpacity={0.32} />
                    <stop offset="95%" stopColor="#2563eb" stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient id="biEncaisseGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.28)" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} width={72} />
                <Tooltip
                  formatter={(value) => formatMoney(Number(value), cur)}
                  contentStyle={{ borderRadius: 10, border: '1px solid #cbd5e1', fontSize: 12 }}
                />
                <Area
                  type="monotone"
                  dataKey="facturé"
                  name="Facturé net"
                  stroke="#2563eb"
                  strokeWidth={2.5}
                  fillOpacity={1}
                  fill="url(#biFactureGrad)"
                />
                <Area
                  type="monotone"
                  dataKey="encaissé"
                  name="Encaissé confirmé"
                  stroke="#10b981"
                  strokeWidth={2.5}
                  fillOpacity={1}
                  fill="url(#biEncaisseGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <tr>
                  <th className="py-2 pr-3 font-medium">Mois</th>
                  <th className="py-2 px-3 text-right font-medium">Facturé net</th>
                  <th className="py-2 px-3 text-right font-medium">Encaissé</th>
                  <th className="py-2 pl-3 text-right font-medium">Écart</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {series.map((row) => (
                  <tr key={row.month}>
                    <td className="py-1.5 pr-3 font-mono">{row.month}</td>
                    <td className="py-1.5 px-3 text-right font-mono tabular-nums text-blue-700 dark:text-blue-300">
                      {formatMoney(row.facturé, cur)}
                    </td>
                    <td className="py-1.5 px-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatMoney(row.encaissé, cur)}
                    </td>
                    <td className="py-1.5 pl-3 text-right font-mono tabular-nums text-slate-500">
                      {formatMoney(round2(row.facturé - row.encaissé), cur)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>

        <SectionCard
          title="Mix des Licences V3"
          subtitle={`${totalPlans} licence(s) active(s) ou en cours par formule commerciale`}
        >
          {byPlan.length === 0 ? (
            <p className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              Aucune licence enregistrée pour générer la répartition.
            </p>
          ) : (
            <div className="space-y-4">
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={byPlan}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={52}
                      outerRadius={80}
                      paddingAngle={3}
                    >
                      {byPlan.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(val) => `${Number(val)} licence(s)`} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                {byPlan.map((item) => {
                  const pct = totalPlans > 0 ? Math.round((item.value / totalPlans) * 100) : 0;
                  return (
                    <div key={item.name} className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                        <span
                          className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm"
                          style={{ backgroundColor: item.color }}
                        />
                        {item.name}
                      </span>
                      <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {item.value} <span className="text-slate-400">({pct} %)</span>
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </SectionCard>
      </div>

      {/* Payment Methods & Visual Receivables Aging */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <SectionCard
          title="Encaissements par mode de paiement"
          subtitle="Répartition des paiements validés selon le canal d’encaissement"
        >
          {byPaymentMethod.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              Aucun paiement confirmé pour le moment.
            </p>
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={byPaymentMethod} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.25)" />
                  <XAxis type="number" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis dataKey="method" type="category" width={110} tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip formatter={(val) => formatMoney(Number(val), cur)} />
                  <Bar dataKey="total" name="Montant encaissé" radius={[0, 6, 6, 0]}>
                    {byPaymentMethod.map((entry) => (
                      <Cell key={entry.method} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </SectionCard>

        <SectionCard
          title="Balance âgée des créances"
          subtitle="Suivi chromatique des montants restant dus par tranche de retard"
        >
          <div className="space-y-3.5 py-2">
            {[
              { label: 'À échoir (dans les délais)', val: aging.current, barClass: 'bg-blue-600', textClass: 'text-blue-700 dark:text-blue-300' },
              { label: 'Retard 1 à 30 jours', val: aging.d1_30, barClass: 'bg-amber-500', textClass: 'text-amber-700 dark:text-amber-300' },
              { label: 'Retard 31 à 60 jours', val: aging.d31_60, barClass: 'bg-orange-500', textClass: 'text-orange-700 dark:text-orange-300' },
              { label: 'Retard critique +60 jours', val: aging.d60p, barClass: 'bg-rose-600', textClass: 'text-rose-700 dark:text-rose-400' },
            ].map((bucket) => {
              const widthPct = Math.round((bucket.val / totalAging) * 100);
              return (
                <div key={bucket.label}>
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700 dark:text-slate-300">{bucket.label}</span>
                    <span className={`font-mono font-semibold tabular-nums ${bucket.textClass}`}>
                      {formatMoney(bucket.val, cur)}
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div
                      className={`h-full rounded-full transition-all ${bucket.barClass}`}
                      style={{ width: `${Math.max(bucket.val > 0 ? 3 : 0, widthPct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
            <span className="text-slate-500 dark:text-slate-400">Total des créances en cours</span>
            <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {formatMoney(kpis.creances, cur)}
            </span>
          </div>
        </SectionCard>
      </div>

      {/* Detailed Tables: By Client & By Application */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <SectionCard title="Chiffre d’affaires par client">
          {byClient.length === 0 ? (
            <p className="text-xs text-slate-500">Aucune donnée client facturée.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                  <tr>
                    <th className="py-2 pr-2 font-medium">Client</th>
                    <th className="py-2 px-2 text-right font-medium">Facturé</th>
                    <th className="py-2 px-2 text-right font-medium">Reste dû</th>
                    <th className="py-2 pl-2 text-right font-medium">Lic.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {byClient.slice(0, 15).map((r) => {
                    const share = Math.round((r.invoiced / maxClientInvoiced) * 100);
                    return (
                      <tr key={r.name}>
                        <td className="py-2 pr-2">
                          <div className="font-medium text-slate-800 dark:text-slate-200">{r.name}</div>
                          <div className="mt-1 h-1 w-28 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                            <div className="h-full rounded-full bg-blue-600" style={{ width: `${share}%` }} />
                          </div>
                        </td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums">{formatMoney(r.invoiced, cur)}</td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">
                          {formatMoney(Math.max(0, r.due), cur)}
                        </td>
                        <td className="py-2 pl-2 text-right font-mono tabular-nums">{r.licenses}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>

        <SectionCard title="Performance par application / produit">
          {byProduct.length === 0 ? (
            <p className="text-xs text-slate-500">Aucun produit dans le catalogue.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                  <tr>
                    <th className="py-2 pr-2 font-medium">Application</th>
                    <th className="py-2 px-2 text-right font-medium">Commandé</th>
                    <th className="py-2 px-2 text-right font-medium">Lic. actives</th>
                    <th className="py-2 pl-2 text-right font-medium">Collab.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {byProduct.map((p) => (
                    <tr key={p.code}>
                      <td className="py-2 pr-2">
                        <div className="font-medium text-slate-800 dark:text-slate-200">{p.name}</div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {p.code} · {p.cloudEnabled ? 'Cloud R2 actif' : 'Local'}
                        </div>
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                        {formatMoney(p.revenue, cur)}
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums">{p.activeLicenses}</td>
                      <td className="py-2 pl-2 text-right font-mono tabular-nums text-violet-700 dark:text-violet-300">
                        {p.collabLicenses}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      </div>
    </div>
  );
}
