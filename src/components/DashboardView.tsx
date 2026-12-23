import React, { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  can,
  computeKpis,
  dateFr,
  dateTimeFr,
  formatMoney,
  invoiceDue,
  LEAD_STAGES,
  monthlySeries,
} from '../domain/domain';
import type { MemberRecord, RouteId, WorkspaceState } from '../types';
import { Button, KpiCard, SectionCard } from './ui';

export function DashboardView({
  state,
  member,
  onNavigate,
}: {
  state: WorkspaceState;
  member: MemberRecord;
  onNavigate: (r: RouteId) => void;
}) {
  const cur = state.config.currency || 'Ar';
  const k = useMemo(() => computeKpis(state), [state]);
  const series = useMemo(() => monthlySeries(state, 6), [state]);
  const delta = k.ventesPrec ? ((k.ventesMois - k.ventesPrec) / k.ventesPrec) * 100 : null;
  const funnel = useMemo(
    () =>
      LEAD_STAGES.filter((s) => s !== 'Perdu').map((stage) => ({
        stage,
        count: state.leads.filter((l) => l.stage === stage).length,
      })),
    [state.leads]
  );

  const clientName = (id?: string) => state.clients.find((c) => c.id === id)?.name || '—';

  const alerts: Array<{ text: string; action: () => void; tone: 'bad' | 'warn' }> = [
    ...k.overdueInvoices.map((i) => ({
      text: `Facture ${i.number} impayée (${formatMoney(invoiceDue(state, i), cur)}) · ${clientName(i.clientId)} · échue le ${dateFr(i.dueDate)}`,
      action: () => onNavigate('ventes'),
      tone: 'bad' as const,
    })),
    ...k.expiredQuotes.map((q) => ({
      text: `Devis ${q.number} expiré (${dateFr(q.validUntil)}) · ${clientName(q.clientId)}`,
      action: () => onNavigate('ventes'),
      tone: 'warn' as const,
    })),
    ...k.lateClientProjects.map((p) => ({
      text: `Projet client ${p.name} en retard (échéance ${dateFr(p.deadline)})`,
      action: () => onNavigate('projets'),
      tone: 'bad' as const,
    })),
    ...k.expiringLicenses.map((l) => ({
      text: `Licence ${l.number} (${l.productCode}) expire le ${dateFr(l.expiresAt)}`,
      action: () => onNavigate('licences'),
      tone: 'warn' as const,
    })),
  ];

  return (
    <div className="space-y-6">

      {/* Parcours de commercialisation (6 étapes) */}
      <SectionCard
        title="Parcours de commercialisation complet"
        subtitle="Du besoin identifié au devis annexé, paiement validé, projet livré et licence AppForge V3 active"
        action={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => onNavigate('guide')}>
              Guide parcours
            </Button>
            {can(member.role, 'reporting', 'r') && (
              <Button size="sm" variant="secondary" onClick={() => onNavigate('reporting')}>
                Statistiques & BI →
              </Button>
            )}
          </div>
        }
      >
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          {[
            {
              label: '1. Prospects & CRM',
              hint: 'Qualification du besoin',
              count: state.leads.filter((l) => !l.clientId).length,
              route: 'crm' as RouteId,
              cardClass: 'border-sky-200 bg-sky-50/70 hover:border-sky-400 dark:border-sky-900/60 dark:bg-sky-950/30',
              textClass: 'text-sky-700 dark:text-sky-300',
            },
            {
              label: '2. Conception guidée',
              hint: 'Cahier des charges + IA',
              count: state.blueprints.length,
              route: 'conception' as RouteId,
              cardClass: 'border-violet-200 bg-violet-50/70 hover:border-violet-400 dark:border-violet-900/60 dark:bg-violet-950/30',
              textClass: 'text-violet-700 dark:text-violet-300',
            },
            {
              label: '3. Devis + Annexe CDC',
              hint: 'Chiffrage & partage',
              count: k.devisAttente,
              route: 'ventes' as RouteId,
              cardClass: 'border-amber-200 bg-amber-50/70 hover:border-amber-400 dark:border-amber-900/60 dark:bg-amber-950/30',
              textClass: 'text-amber-700 dark:text-amber-300',
            },
            {
              label: '4. Commande & Paiement',
              hint: 'Acompte & validation',
              count: k.commandesEnCours,
              route: 'ventes' as RouteId,
              cardClass: 'border-orange-200 bg-orange-50/70 hover:border-orange-400 dark:border-orange-900/60 dark:bg-orange-950/30',
              textClass: 'text-orange-700 dark:text-orange-300',
            },
            {
              label: '5. Livraison Circuit B',
              hint: 'Réalisation & recette',
              count: k.projetsProduction,
              route: 'projets' as RouteId,
              cardClass: 'border-indigo-200 bg-indigo-50/70 hover:border-indigo-400 dark:border-indigo-900/60 dark:bg-indigo-950/30',
              textClass: 'text-indigo-700 dark:text-indigo-300',
            },
            {
              label: '6. Licences V3 & SAV',
              hint: 'Activation Cloudflare D1',
              count: k.licencesActives,
              route: 'licences' as RouteId,
              cardClass: 'border-emerald-200 bg-emerald-50/70 hover:border-emerald-400 dark:border-emerald-900/60 dark:bg-emerald-950/30',
              textClass: 'text-emerald-700 dark:text-emerald-300',
            },
          ].map((step) => (
            <button
              key={step.label}
              type="button"
              onClick={() => onNavigate(step.route)}
              className={`rounded-xl border px-3 py-2.5 text-left transition-colors ${step.cardClass}`}
            >
              <div className={`text-[11px] font-semibold ${step.textClass}`}>{step.label}</div>
              <div className="mt-0.5 font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">{step.count}</div>
              <div className="truncate text-[10px] text-slate-500 dark:text-slate-400">{step.hint}</div>
            </button>
          ))}
        </div>

        {/* Prochaines actions immédiates dans le parcours */}
        {(() => {
          const bpSansDevis = state.blueprints.filter(
            (b) => b.status === 'validé client' && !b.quoteId && !state.quotes.some((q) => q.blueprintId === b.id)
          ).length;
          const devisAcceptesSansCmd = state.quotes.filter(
            (q) => q.status === 'accepté' && !state.orders.some((o) => o.quoteId === q.id)
          ).length;
          const actions: Array<{ label: string; route: RouteId }> = [];
          if (bpSansDevis > 0) actions.push({ label: `${bpSansDevis} cahier(s) validé(s) à convertir en devis avec annexe`, route: 'conception' });
          if (devisAcceptesSansCmd > 0) actions.push({ label: `${devisAcceptesSansCmd} devis accepté(s) prêt(s) pour bon de commande`, route: 'ventes' });
          if (k.paiementsAttenteCount > 0) actions.push({ label: `${k.paiementsAttenteCount} paiement(s) en attente de validation Direction`, route: 'ventes' });
          if (actions.length === 0) return null;
          return (
            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Actions recommandées :</span>
              {actions.map((act) => (
                <button
                  key={act.label}
                  type="button"
                  onClick={() => onNavigate(act.route)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-blue-400 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:text-blue-300"
                >
                  {act.label} →
                </button>
              ))}
            </div>
          );
        })()}
      </SectionCard>

      {/* Primary financial KPIs */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard
          label="Chiffre d’affaires net"
          value={formatMoney(k.ca, cur)}
          sub="Factures émises moins avoirs"
          onClick={() => onNavigate('reporting')}
        />
        <KpiCard
          label="Ventes du mois"
          value={formatMoney(k.ventesMois, cur)}
          sub={delta === null ? 'Aucune donnée le mois précédent' : `${delta >= 0 ? '+' : ''}${delta.toFixed(1)} % vs mois précédent`}
          onClick={() => onNavigate('ventes')}
        />
        <KpiCard
          label="Encaissements confirmés"
          value={formatMoney(k.encaisse, cur)}
          sub={`Ce mois : ${formatMoney(k.encaisseMois, cur)}`}
          tone="ok"
          onClick={() => onNavigate('ventes')}
        />
        <KpiCard
          label="Impayés (échéance dépassée)"
          value={formatMoney(k.impayes, cur)}
          sub={`Créances totales : ${formatMoney(k.creances, cur)}`}
          tone={k.impayes > 0 ? 'bad' : k.creances > 0 ? 'warn' : 'neutral'}
          onClick={() => onNavigate('ventes')}
        />
      </div>

      {/* Operational KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <KpiCard
          label="Devis en attente"
          value={k.devisAttente}
          sub={k.devisExpires ? `${k.devisExpires} expiré(s)` : 'Aucun expiré'}
          tone={k.devisExpires > 0 ? 'warn' : 'neutral'}
          onClick={() => onNavigate('ventes')}
        />
        <KpiCard
          label="Commandes en cours"
          value={k.commandesEnCours}
          sub={`${k.paiementsAttenteCount} paiement(s) à valider`}
          tone={k.paiementsAttenteCount > 0 ? 'warn' : 'neutral'}
          onClick={() => onNavigate('ventes')}
        />
        <KpiCard
          label="Projets clients actifs"
          value={k.projetsProduction}
          sub={k.projetsRetard ? `${k.projetsRetard} en retard` : 'Dans les délais'}
          tone={k.projetsRetard > 0 ? 'bad' : 'neutral'}
          onClick={() => onNavigate('projets')}
        />
        <KpiCard
          label="Applications actives"
          value={k.appsCommercialisees}
          sub={`${k.ticketsOuverts} ticket(s) ouvert(s)`}
          onClick={() => onNavigate('catalogue')}
        />
        <KpiCard
          label="Licences suivies actives"
          value={k.licencesActives}
          sub={`${k.licencesCollab} collab. · ${k.licencesExpirant} exp. (30 j)`}
          tone={k.licencesExpirant > 0 ? 'warn' : 'neutral'}
          onClick={() => onNavigate('licences')}
        />
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <SectionCard
          title="Facturation vs Encaissements (6 mois)"
          subtitle="Comparaison mensuelle entre montants facturés nets et paiements confirmés"
          className="lg:col-span-2"
        >
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={series} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.25)" />
                <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} width={70} />
                <Tooltip
                  formatter={(v) => formatMoney(Number(v), cur)}
                  contentStyle={{ borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12 }}
                />
                <Bar dataKey="facturé" name="Facturé net" fill="#2563eb" radius={[4, 4, 0, 0]} />
                <Bar dataKey="encaissé" name="Encaissé" fill="#16a34a" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </SectionCard>

        <SectionCard
          title="Pipeline commercial"
          subtitle={`Taux de conversion prospect → client : ${k.conversionRate} %`}
        >
          <div className="space-y-2.5">
            {funnel.map((row) => {
              const max = Math.max(1, ...funnel.map((f) => f.count));
              return (
                <div key={row.stage}>
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span className="text-slate-600 dark:text-slate-300">{row.stage}</span>
                    <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">{row.count}</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div
                      className="h-full rounded-full bg-blue-600 dark:bg-blue-500"
                      style={{ width: `${(row.count / max) * 100}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          {k.latePersonalProjects.length > 0 && (
            <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
              Note : {k.latePersonalProjects.length} projet(s) interne(s) hors échéance ne sont pas comptés dans les retards clients.
            </p>
          )}
        </SectionCard>
      </div>

      {/* Alerts & Recent Audit */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <SectionCard title="Alertes actives" subtitle="Échéances clients, devis expirés, licences à renouveler">
          {alerts.length ? (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {alerts.slice(0, 8).map((a, i) => (
                <li key={i} className="py-2.5">
                  <button
                    type="button"
                    onClick={a.action}
                    className={`text-left text-sm hover:underline ${
                      a.tone === 'bad' ? 'text-rose-700 dark:text-rose-400' : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {a.text}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500 dark:text-slate-400">Aucune alerte en cours.</p>
          )}
        </SectionCard>

        <SectionCard
          title="Dernières opérations"
          subtitle="Extrait du journal d’audit immuable"
          action={
            can(member.role, 'journal', 'r') ? (
              <Button size="sm" variant="ghost" onClick={() => onNavigate('journal')}>
                Voir tout
              </Button>
            ) : undefined
          }
        >
          {state.audit.length ? (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {state.audit.slice(0, 6).map((a) => (
                <li key={a.id} className="py-2 text-sm">
                  <div className="text-slate-800 dark:text-slate-200">
                    <span className="font-medium">{a.action}</span> — {a.label}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {a.user} · {a.role} · {dateTimeFr(a.at)}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500 dark:text-slate-400">Aucune opération visible pour votre profil.</p>
          )}
        </SectionCard>
      </div>
    </div>
  );
}
