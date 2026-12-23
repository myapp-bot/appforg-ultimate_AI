import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Download, ExternalLink, Mail, MessageCircle, Send, Share2 } from 'lucide-react';
import {
  buildMailtoUrl,
  buildWhatsAppUrl,
  downloadTextFile,
  findLinkedBlueprintForQuote,
  formatDocumentShareText,
  getShareTitle,
  resolveShareRecipient,
  type SharePayload,
} from '../lib/share';
import type { WorkspaceState } from '../types';
import { Button, Field, Input, Modal, Textarea } from './ui';

export function ShareModal({
  payload,
  state,
  onClose,
}: {
  payload: SharePayload | null;
  state: WorkspaceState;
  onClose: () => void;
}) {
  const [compact, setCompact] = useState(false);
  const [includeAnnex, setIncludeAnnex] = useState(true);
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [customText, setCustomText] = useState('');
  const [copied, setCopied] = useState(false);
  const [messengerNotice, setMessengerNotice] = useState(false);

  const linkedBlueprint = useMemo(() => {
    if (!payload || payload.kind !== 'quote') return undefined;
    return findLinkedBlueprintForQuote(state, payload.item);
  }, [payload, state]);

  useEffect(() => {
    if (!payload) return;
    const rec = resolveShareRecipient(payload, state);
    setPhone(rec.phone);
    setEmail(rec.email);
    setCopied(false);
    setMessengerNotice(false);
    if (payload.kind === 'quote') {
      const bp = findLinkedBlueprintForQuote(state, payload.item);
      setIncludeAnnex(Boolean(bp && payload.item.includeBlueprintAnnex !== false));
    } else {
      setIncludeAnnex(false);
    }
  }, [payload, state]);

  useEffect(() => {
    if (!payload) return;
    setCustomText(
      formatDocumentShareText(payload, state, {
        compact,
        includeAnnex,
      })
    );
  }, [payload, state, compact, includeAnnex]);

  if (!payload) return null;

  const title = getShareTitle(payload);
  const waHref = buildWhatsAppUrl(phone, customText);
  const mailHref = buildMailtoUrl(email, `${state.config.name || 'AppForge Studio'} — ${title}`, customText);
  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(customText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Clipboard fallback unavailable
    }
  };

  const handleNativeShare = async () => {
    if (!canNativeShare) return;
    try {
      await navigator.share({
        title,
        text: customText,
      });
    } catch {
      // Cancelled by user
    }
  };

  return (
    <Modal
      open={Boolean(payload)}
      onClose={onClose}
      size="lg"
      title={`Partager — ${title}`}
      subtitle="Copiez le message formaté ou envoyez-le directement via WhatsApp, Messenger ou e-mail."
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-800/40">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Format :</span>
            <button
              type="button"
              onClick={() => setCompact(false)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                !compact
                  ? 'btn-accent-primary shadow-xs'
                  : 'bg-white text-slate-700 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700'
              }`}
            >
              Détaillé
            </button>
            <button
              type="button"
              onClick={() => setCompact(true)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                compact
                  ? 'btn-accent-primary shadow-xs'
                  : 'bg-white text-slate-700 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700'
              }`}
            >
              Court (chat)
            </button>
          </div>

          {payload.kind === 'quote' && linkedBlueprint && (
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                checked={includeAnnex}
                onChange={(e) => setIncludeAnnex(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300"
              />
              Inclure annexe CDC ({linkedBlueprint.number})
            </label>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Téléphone WhatsApp du destinataire">
            <Input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+261 34 00 000 00"
            />
          </Field>
          <Field label="E-mail du destinataire">
            <Input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="client@entreprise.mg"
            />
          </Field>
        </div>

        <Field label="Message prêt à envoyer (modifiable)">
          <Textarea
            rows={10}
            value={customText}
            onChange={(e) => setCustomText(e.target.value)}
            className="font-sans text-xs leading-relaxed"
          />
        </Field>

        {messengerNotice && (
          <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-blue-200">
            Texte copié dans le presse-papiers. Collez-le (<kbd className="font-mono font-semibold">Ctrl+V</kbd>) dans votre conversation Messenger ouverte.
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" onClick={copyText}>
              {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
              {copied ? 'Copié' : 'Copier texte'}
            </Button>

            <a
              href={waHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-600 px-3.5 py-2 text-sm font-medium text-white shadow-xs transition hover:bg-emerald-700"
            >
              <MessageCircle className="h-4 w-4" /> WhatsApp
              <ExternalLink className="h-3.5 w-3.5 opacity-80" />
            </a>

            <a
              href="https://www.messenger.com/"
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                void navigator.clipboard?.writeText(customText).catch(() => undefined);
                setMessengerNotice(true);
              }}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white shadow-xs transition hover:bg-blue-700"
            >
              <Send className="h-4 w-4" /> Copier & Messenger
              <ExternalLink className="h-3.5 w-3.5 opacity-80" />
            </a>

            <a
              href={mailHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-xs transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              <Mail className="h-4 w-4" /> E-mail
            </a>

            {canNativeShare && (
              <Button variant="secondary" onClick={handleNativeShare}>
                <Share2 className="h-4 w-4" /> Appareil
              </Button>
            )}

            <Button
              variant="ghost"
              onClick={() =>
                downloadTextFile(
                  `${title.toLowerCase().replace(/[^a-z0-9]+/gi, '-')}.txt`,
                  customText
                )
              }
            >
              <Download className="h-4 w-4" /> .txt
            </Button>
          </div>

          <Button variant="secondary" onClick={onClose}>
            Fermer
          </Button>
        </div>
      </div>
    </Modal>
  );
}
