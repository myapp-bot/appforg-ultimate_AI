import React from 'react';
import { Check, Moon, Palette, RotateCcw, Sun, Type } from 'lucide-react';
import {
  ACCENT_PALETTES,
  DEFAULT_APPEARANCE,
  FONT_PRESETS,
  FONT_SCALES,
} from '../lib/appearance';
import type { AccentPalette, FontPreset, FontScale, UserAppearancePref } from '../types';
import { Button, Modal } from './ui';

export function AppearanceControls({
  pref,
  onChange,
}: {
  pref: UserAppearancePref;
  onChange: (next: UserAppearancePref) => void;
}) {
  return (
    <div className="space-y-5">
      {/* Mode Clair / Sombre */}
      <div>
        <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
          {pref.themeMode === 'dark' ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
          <span>Mode d’affichage</span>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          {[
            { id: 'light' as const, label: 'Thème clair', icon: Sun },
            { id: 'dark' as const, label: 'Thème sombre', icon: Moon },
          ].map((opt) => {
            const Icon = opt.icon;
            const active = pref.themeMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChange({ ...pref, themeMode: opt.id })}
                className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-xs font-medium transition-colors ${
                  active
                    ? 'nav-accent-active border-current'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Icon className="h-4 w-4" />
                  {opt.label}
                </span>
                {active && <Check className="h-4 w-4" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* Palette d'accentuation */}
      <div>
        <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
          <Palette className="h-3.5 w-3.5" />
          <span>Couleur d’accentuation</span>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {(Object.keys(ACCENT_PALETTES) as AccentPalette[]).map((key) => {
            const pal = ACCENT_PALETTES[key];
            const active = pref.accentPalette === key;
            const swatchBgClass =
              key === 'cobalt'
                ? 'bg-blue-600'
                : key === 'emerald'
                  ? 'bg-emerald-600'
                  : key === 'indigo'
                    ? 'bg-indigo-600'
                    : key === 'amber'
                      ? 'bg-amber-600'
                      : 'bg-rose-600';
            return (
              <button
                key={key}
                type="button"
                onClick={() => onChange({ ...pref, accentPalette: key })}
                className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs font-medium transition-colors ${
                  active
                    ? 'border-slate-900 bg-slate-50 text-slate-900 dark:border-slate-200 dark:bg-slate-800 dark:text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${swatchBgClass} text-white`}>
                  {active && <Check className="h-2.5 w-2.5" />}
                </span>
                <span className="truncate">{pal.label.split(' ')[0]}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Police typographique */}
      <div>
        <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
          <Type className="h-3.5 w-3.5" />
          <span>Police de caractères</span>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {(Object.keys(FONT_PRESETS) as FontPreset[]).map((key) => {
            const f = FONT_PRESETS[key];
            const active = pref.fontPreset === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => onChange({ ...pref, fontPreset: key })}
                className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                  active
                    ? 'nav-accent-active border-current'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold">{f.label}</div>
                  <div className="text-[11px] opacity-75">{f.subtitle}</div>
                </div>
                {active && <Check className="h-4 w-4 shrink-0" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* Taille du texte */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Taille du texte :</span>
          <div className="inline-flex rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
            {(Object.keys(FONT_SCALES) as FontScale[]).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => onChange({ ...pref, fontScale: s })}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  pref.fontScale === s
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {FONT_SCALES[s].label}
              </button>
            ))}
          </div>
        </div>

        <Button
          size="sm"
          variant="ghost"
          onClick={() => onChange(DEFAULT_APPEARANCE)}
        >
          <RotateCcw className="h-3.5 w-3.5" /> Réinitialiser
        </Button>
      </div>
    </div>
  );
}

export function AppearanceModal({
  open,
  pref,
  onChange,
  onClose,
}: {
  open: boolean;
  pref: UserAppearancePref;
  onChange: (next: UserAppearancePref) => void;
  onClose: () => void;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="md"
      title="Personnalisation thème & police"
      subtitle="Synchronisée sur votre compte Firebase et mémorisée instantanément sur cet appareil."
    >
      <AppearanceControls pref={pref} onChange={onChange} />
      <div className="mt-5 flex justify-end border-t border-slate-200 pt-3 dark:border-slate-800">
        <Button variant="primary" onClick={onClose}>
          Terminer
        </Button>
      </div>
    </Modal>
  );
}
