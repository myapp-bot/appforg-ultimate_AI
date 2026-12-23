import React, { useMemo, useState } from 'react';
import { FileCheck2, Plus, Sparkles, Trash2 } from 'lucide-react';
import { addDaysIso, computeLines, formatMoney, isoDay } from '../domain/domain';
import { buildQuoteLinesFromBlueprint, parseBlueprintSpec } from '../domain/blueprint';
import type { QuoteRecord, WorkspaceState } from '../types';
import { Button, Field, Input, Modal, Select, Textarea } from './ui';

interface DraftLine {
  productId: string;
  designation: string;
  qty: string;
  price: string;
  discount: string;
}

export function QuoteModal({
  open,
  state,
  editing,
  defaultClientId,
  defaultBlueprintId,
  defaultIncludeAnnex,
  presetLines,
  presetNotes,
  onClose,
  onSave,
}: {
  open: boolean;
  state: WorkspaceState;
  editing: QuoteRecord | null;
  defaultClientId?: string;
  defaultBlueprintId?: string;
  defaultIncludeAnnex?: boolean;
  presetLines?: DraftLine[];
  presetNotes?: string;
  onClose: () => void;
  onSave: (data: {
    clientId: string;
    blueprintId?: string;
    includeBlueprintAnnex?: boolean;
    validUntil: string;
    paymentTerms: string;
    notes: string;
    depositPct: string;
    globalDiscount: string;
    taxRate: string;
    lines: Array<{ productId?: string | null; designation: string; qty: string; price: string; discount: string }>;
  }) => Promise<boolean>;
}) {
  const cur = state.config.currency || 'Ar';
  const [clientId, setClientId] = useState(
    editing?.clientId || defaultClientId || state.clients[0]?.id || ''
  );
  const initialBlueprintId = useMemo(() => {
    if (editing?.blueprintId) return editing.blueprintId;
    if (defaultBlueprintId) return defaultBlueprintId;
    if (editing) {
      const linked = state.blueprints.find((b) => b.quoteId === editing.id);
      if (linked) return linked.id;
    }
    return '';
  }, [editing, defaultBlueprintId, state.blueprints]);

  const [blueprintId, setBlueprintId] = useState(initialBlueprintId);
  const [includeBlueprintAnnex, setIncludeBlueprintAnnex] = useState<boolean>(
    editing
      ? editing.includeBlueprintAnnex ?? Boolean(initialBlueprintId)
      : defaultIncludeAnnex ?? Boolean(initialBlueprintId)
  );

  const [validUntil, setValidUntil] = useState(
    editing?.validUntil || addDaysIso(isoDay(), state.config.quoteValidityDays || 30)
  );
  const [depositPct, setDepositPct] = useState(
    String(editing ? editing.depositPct : state.config.defaultDepositPct ?? 30)
  );
  const [globalDiscount, setGlobalDiscount] = useState(String(editing?.globalDiscount ?? 0));
  const [taxRate, setTaxRate] = useState(
    String(editing ? editing.taxRate : state.config.taxRate ?? 0)
  );
  const [paymentTerms, setPaymentTerms] = useState(
    editing?.paymentTerms || state.config.defaultPaymentTerms || 'Acompte à la commande, solde à la livraison.'
  );
  const [notes, setNotes] = useState(editing?.notes || presetNotes || '');
  const [lines, setLines] = useState<DraftLine[]>(
    editing?.lines?.length
      ? editing.lines.map((l) => ({
          productId: l.productId || '',
          designation: l.designation,
          qty: String(l.qty),
          price: String(l.price),
          discount: String(l.discount || 0),
        }))
      : presetLines?.length
        ? presetLines
        : [{ productId: '', designation: '', qty: '1', price: '0', discount: '0' }]
  );
  const [saving, setSaving] = useState(false);

  const sortedBlueprints = useMemo(() => {
    return [...state.blueprints].sort((a, b) => {
      const aMatch = a.clientId && a.clientId === clientId ? 0 : 1;
      const bMatch = b.clientId && b.clientId === clientId ? 0 : 1;
      if (aMatch !== bMatch) return aMatch - bMatch;
      return b.number.localeCompare(a.number);
    });
  }, [state.blueprints, clientId]);

  const selectedBlueprint = useMemo(
    () => state.blueprints.find((b) => b.id === blueprintId) || null,
    [state.blueprints, blueprintId]
  );

  const liveCalc = useMemo(() => {
    try {
      return { ok: true as const, data: computeLines(lines, globalDiscount, taxRate) };
    } catch (e) {
      return { ok: false as const, error: e instanceof Error ? e.message : '' };
    }
  }, [lines, globalDiscount, taxRate]);

  const activeProducts = state.products.filter((p) => p.status === 'actif');

  const updateLine = (idx: number, patch: Partial<DraftLine>) => {
    setLines((prev) => prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  };

  const applyBlueprintLines = () => {
    if (!selectedBlueprint) return;
    const spec = parseBlueprintSpec(selectedBlueprint.specJson);
    const effectivePrice = selectedBlueprint.estimatedPrice || spec.estimatedPrice;
    const generated = buildQuoteLinesFromBlueprint({
      ...spec,
      estimatedPrice: effectivePrice,
    }).map((l) => ({ ...l, productId: '' }));
    if (generated.length) setLines(generated);
    if (!notes.trim()) {
      setNotes(`Devis accompagné du cahier des charges en annexe (${selectedBlueprint.number} — ${selectedBlueprint.appName}).`);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const ok = await onSave({
        clientId,
        blueprintId: blueprintId || undefined,
        includeBlueprintAnnex: Boolean(blueprintId && includeBlueprintAnnex),
        validUntil,
        paymentTerms,
        notes,
        depositPct,
        globalDiscount,
        taxRate,
        lines: lines.map((l) => ({
          productId: l.productId || null,
          designation: l.designation,
          qty: l.qty,
          price: l.price,
          discount: l.discount,
        })),
      });
      if (ok) onClose();
    } finally {
      setSaving(false);
    }
  };

  const depositVal = liveCalc.ok ? (liveCalc.data.total * (Number(depositPct) || 0)) / 100 : 0;

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={editing ? `Modifier le devis ${editing.number}${editing.revisions ? ` (rév. ${editing.revisions})` : ''}` : 'Nouveau devis'}
      subtitle="Les totaux, remises, TVA, acompte attendu et l’annexe cahier des charges sont gérés ici."
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Client *" className="sm:col-span-2">
            <Select value={clientId} onChange={(e) => setClientId(e.target.value)} required>
              <option value="">— Choisir —</option>
              {state.clients.filter((c) => !c.archived || c.id === clientId).map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </Select>
          </Field>
          <Field label="Valide jusqu’au">
            <Input type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
          </Field>
          <Field label="Acompte (%)">
            <Input type="number" min={0} max={100} step="any" value={depositPct} onChange={(e) => setDepositPct(e.target.value)} />
          </Field>
        </div>

        {/* Cahier des charges en annexe */}
        {state.blueprints.length > 0 && (
          <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-800/40">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100">
                <FileCheck2 className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                Cahier des charges associé (Annexe devis)
              </div>
              {selectedBlueprint && (
                <Button size="sm" variant="secondary" onClick={applyBlueprintLines}>
                  <Sparkles className="h-3.5 w-3.5" /> Charger les lignes chiffrées
                </Button>
              )}
            </div>
            <div className="mt-2.5 grid grid-cols-1 gap-3 md:grid-cols-12 md:items-center">
              <div className="md:col-span-7">
                <Select
                  aria-label="Cahier des charges associé"
                  value={blueprintId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setBlueprintId(nextId);
                    if (nextId) setIncludeBlueprintAnnex(true);
                  }}
                >
                  <option value="">— Aucun cahier des charges rattaché —</option>
                  {sortedBlueprints.map((bp) => {
                    const cli = state.clients.find((c) => c.id === bp.clientId);
                    return (
                      <option key={bp.id} value={bp.id}>
                        {bp.number} · {bp.appName} ({formatMoney(bp.estimatedPrice, cur)}){cli ? ` — ${cli.name}` : ''}
                      </option>
                    );
                  })}
                </Select>
              </div>
              <div className="md:col-span-5">
                <label className={`flex items-center gap-2 text-xs ${blueprintId ? 'text-slate-700 dark:text-slate-200' : 'text-slate-400'}`}>
                  <input
                    type="checkbox"
                    disabled={!blueprintId}
                    checked={Boolean(blueprintId && includeBlueprintAnnex)}
                    onChange={(e) => setIncludeBlueprintAnnex(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  Intégrer ce cahier des charges en annexe du devis (PDF & partage)
                </label>
              </div>
            </div>
          </div>
        )}

        <div>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Lignes du devis</h3>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setLines((prev) => [...prev, { productId: '', designation: '', qty: '1', price: '0', discount: '0' }])}
            >
              <Plus className="h-3.5 w-3.5" /> Ajouter une ligne
            </Button>
          </div>
          <div className="space-y-2">
            {lines.map((row, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 rounded-lg border border-slate-200 p-2 dark:border-slate-800">
                <div className="col-span-12 sm:col-span-3">
                  <Select
                    aria-label="Produit catalogue"
                    value={row.productId}
                    onChange={(e) => {
                      const prod = state.products.find((p) => p.id === e.target.value);
                      updateLine(idx, {
                        productId: e.target.value,
                        ...(prod ? { designation: prod.name, price: String(prod.price) } : {}),
                      });
                    }}
                  >
                    <option value="">— Libre —</option>
                    {activeProducts.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </Select>
                </div>
                <div className="col-span-12 sm:col-span-4">
                  <Input
                    placeholder="Désignation *"
                    value={row.designation}
                    onChange={(e) => updateLine(idx, { designation: e.target.value })}
                    required
                  />
                </div>
                <div className="col-span-4 sm:col-span-1">
                  <Input
                    type="number"
                    min="0"
                    step="any"
                    placeholder="Qté"
                    title="Quantité"
                    value={row.qty}
                    onChange={(e) => updateLine(idx, { qty: e.target.value })}
                    required
                  />
                </div>
                <div className="col-span-4 sm:col-span-2">
                  <Input
                    type="number"
                    min="0"
                    step="any"
                    placeholder="PU"
                    title="Prix unitaire"
                    value={row.price}
                    onChange={(e) => updateLine(idx, { price: e.target.value })}
                    required
                  />
                </div>
                <div className="col-span-3 sm:col-span-1">
                  <Input
                    type="number"
                    min="0"
                    max="100"
                    step="any"
                    placeholder="%"
                    title="Remise %"
                    value={row.discount}
                    onChange={(e) => updateLine(idx, { discount: e.target.value })}
                  />
                </div>
                <div className="col-span-1 flex items-center justify-center">
                  <button
                    type="button"
                    aria-label="Retirer la ligne"
                    disabled={lines.length <= 1}
                    onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                    className="rounded p-1 text-slate-400 hover:text-rose-600 disabled:opacity-30"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Remise globale (%)">
                <Input type="number" min={0} max={100} step="any" value={globalDiscount} onChange={(e) => setGlobalDiscount(e.target.value)} />
              </Field>
              <Field label="TVA (%)">
                <Input type="number" min={0} max={100} step="any" value={taxRate} onChange={(e) => setTaxRate(e.target.value)} />
              </Field>
            </div>
            <Field label="Conditions de paiement">
              <Textarea rows={2} value={paymentTerms} onChange={(e) => setPaymentTerms(e.target.value)} />
            </Field>
            <Field label="Notes internes / client">
              <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </Field>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm dark:border-slate-800 dark:bg-slate-800/40">
            <h4 className="mb-3 text-xs font-semibold text-slate-500 dark:text-slate-400">Récapitulatif en direct</h4>
            {liveCalc.ok ? (
              <div className="space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Sous-total</span>
                  <span className="font-mono tabular-nums">{formatMoney(liveCalc.data.subtotal, cur)}</span>
                </div>
                {liveCalc.data.discount > 0 && (
                  <div className="flex justify-between">
                    <span className="text-slate-600 dark:text-slate-400">Remise globale</span>
                    <span className="font-mono tabular-nums text-rose-600 dark:text-rose-400">- {formatMoney(liveCalc.data.discount, cur)}</span>
                  </div>
                )}
                {liveCalc.data.taxRate > 0 && (
                  <div className="flex justify-between">
                    <span className="text-slate-600 dark:text-slate-400">TVA ({liveCalc.data.taxRate} %)</span>
                    <span className="font-mono tabular-nums">{formatMoney(liveCalc.data.taxAmount, cur)}</span>
                  </div>
                )}
                <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-semibold dark:border-slate-700">
                  <span>Total TTC</span>
                  <span className="font-mono tabular-nums">{formatMoney(liveCalc.data.total, cur)}</span>
                </div>
                {Number(depositPct) > 0 && (
                  <div className="flex justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span>Acompte attendu ({depositPct} %)</span>
                    <span className="font-mono tabular-nums">{formatMoney(depositVal, cur)}</span>
                  </div>
                )}
                {blueprintId && includeBlueprintAnnex && selectedBlueprint && (
                  <div className="mt-2 border-t border-slate-200 pt-2 text-xs text-blue-700 dark:border-slate-700 dark:text-blue-300">
                    Annexe incluse : CDC {selectedBlueprint.number} ({selectedBlueprint.appName})
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">{liveCalc.error || 'Complétez les lignes pour voir le total.'}</p>
            )}
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
          <Button variant="secondary" onClick={onClose}>Annuler</Button>
          <Button type="submit" variant="primary" disabled={saving}>
            {saving ? 'Enregistrement…' : editing ? 'Enregistrer les modifications' : 'Créer le devis'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
