import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  History,
  Loader2,
  MessageSquarePlus,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { dateTimeFr } from '../domain/domain';
import { buildWorkspaceAiContext, chatWithAiAssistant } from '../lib/ai';
import { deleteAiConversation, listAiConversations, saveAiConversation } from '../lib/store';
import type { AiChatMessage, AiConversationRecord, WorkspaceState } from '../types';
import { Button, Input, Textarea } from './ui';

const QUICK_PROMPTS = [
  {
    label: 'Qualifier un besoin client',
    prompt: 'Donne-moi une grille de 8 questions de découverte essentielles à poser à un prospect PME pour bien cadrer son application avant de chiffrer.',
  },
  {
    label: 'Relancer impayés & devis',
    prompt: 'Rédige deux modèles courts et professionnels (WhatsApp + e-mail) pour relancer poliment mes devis expirés et factures impayées.',
  },
  {
    label: 'Choisir offre & licence V3',
    prompt: 'Explique-moi comment recommander entre Standard, Pro et Premium / Entreprise, et quand activer une licence individuelle vs collaborative Workspace V3.',
  },
  {
    label: 'Transformer une idée en offre',
    prompt: 'Comment packager une application métier sur mesure réalisée pour un premier client en produit réutilisable au catalogue AppForge V3 ?',
  },
];

function formatTranscriptMarkdown(messages: AiChatMessage[], title?: string): string {
  const head = title ? `# ${title}\n\n` : '';
  return (
    head +
    messages
      .map((m) => `### ${m.role === 'user' ? 'Vous' : 'Assistant IA'}\n${m.content}`)
      .join('\n\n')
  );
}

export function AiAssistantDrawer({
  open,
  memberUid,
  state,
  initialPrompt,
  onClearInitialPrompt,
  onClose,
  notify,
}: {
  open: boolean;
  memberUid: string;
  state: WorkspaceState;
  initialPrompt?: string;
  onClearInitialPrompt?: () => void;
  onClose: () => void;
  notify: (text: string, kind?: 'ok' | 'err' | 'info') => void;
}) {
  const [view, setView] = useState<'chat' | 'history'>('chat');
  const [activeConvId, setActiveConvId] = useState<string | undefined>(undefined);
  const [activeTitle, setActiveTitle] = useState<string>('');
  const [messages, setMessages] = useState<AiChatMessage[]>([]);
  const [historyList, setHistoryList] = useState<AiConversationRecord[]>([]);
  const [historySearch, setHistorySearch] = useState('');
  const [loadingHistory, setLoadingHistory] = useState(false);

  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const markCopied = (key: string, text: string, label: string) => {
    void navigator.clipboard?.writeText(text);
    setCopiedKey(key);
    notify(label, 'ok');
    setTimeout(() => {
      setCopiedKey((curr) => (curr === key ? null : curr));
    }, 2000);
  };

  const refreshHistory = useCallback(async () => {
    if (!memberUid) return;
    setLoadingHistory(true);
    try {
      const items = await listAiConversations(memberUid);
      setHistoryList(items);
    } catch {
      // Keep quiet on passive load; chat remains usable
    } finally {
      setLoadingHistory(false);
    }
  }, [memberUid]);

  useEffect(() => {
    if (open && memberUid) {
      void refreshHistory();
    }
  }, [open, memberUid, refreshHistory]);

  useEffect(() => {
    if (view === 'chat') {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, busy, view]);

  const startNewConversation = () => {
    setActiveConvId(undefined);
    setActiveTitle('');
    setMessages([]);
    setError('');
    setView('chat');
  };

  const loadConversation = (conv: AiConversationRecord) => {
    setActiveConvId(conv.id);
    setActiveTitle(conv.title);
    setMessages(conv.messages);
    setError('');
    setView('chat');
  };

  const sendMessage = async (textToSend: string) => {
    const clean = textToSend.trim();
    if (!clean || busy) return;
    setView('chat');
    setError('');
    setInput('');
    const nowIso = new Date().toISOString();
    const userMsg: AiChatMessage = { role: 'user', content: clean, at: nowIso };
    const nextHistory: AiChatMessage[] = [...messages, userMsg];
    const derivedTitle = activeTitle || clean.slice(0, 90);
    setMessages(nextHistory);
    setBusy(true);

    try {
      const reply = await chatWithAiAssistant({
        messages: nextHistory,
        workspaceContext: buildWorkspaceAiContext(state),
      });
      const completed: AiChatMessage[] = [
        ...nextHistory,
        { role: 'assistant', content: reply, at: new Date().toISOString() },
      ];
      setMessages(completed);

      // Persist conversation to Firebase Firestore
      if (memberUid) {
        try {
          const saved = await saveAiConversation(memberUid, {
            id: activeConvId,
            title: derivedTitle,
            messages: completed,
          });
          setActiveConvId(saved.id);
          setActiveTitle(saved.title);
          setHistoryList((prev) => [saved, ...prev.filter((c) => c.id !== saved.id)]);
        } catch {
          // Do not fail visible reply if background Firestore save encounters a transient error
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur de l’assistant IA.');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (open && initialPrompt && initialPrompt.trim()) {
      const p = initialPrompt.trim();
      onClearInitialPrompt?.();
      startNewConversation();
      void sendMessage(p);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialPrompt]);

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return historyList;
    return historyList.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.preview.toLowerCase().includes(q) ||
        c.messages.some((m) => m.content.toLowerCase().includes(q))
    );
  }, [historyList, historySearch]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="fixed inset-0 bg-slate-950/45 backdrop-blur-[1px]" onClick={onClose} />
      <aside
        role="dialog"
        aria-label="Assistant IA AppForge Studio Business Ultimate"
        className="relative z-10 flex h-full w-full max-w-lg flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        {/* Header */}
        <div className="border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="accent-bg flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white">
                <Sparkles className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <h2 className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Assistant IA commercial
                </h2>
                <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                  Historique synchronisé Firebase · réponses copiables
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                title="Nouvelle conversation"
                onClick={startNewConversation}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <MessageSquarePlus className="h-4 w-4" />
                <span className="hidden sm:inline">Nouveau</span>
              </button>
              <button
                type="button"
                aria-label="Fermer l’assistant"
                onClick={onClose}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Segmented view switch + Copy full chat */}
          <div className="mt-2.5 flex items-center justify-between gap-2">
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setView('chat')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  view === 'chat'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                Discussion
              </button>
              <button
                type="button"
                onClick={() => {
                  setView('history');
                  void refreshHistory();
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  view === 'history'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                <History className="h-3.5 w-3.5" />
                <span>Historique ({historyList.length})</span>
              </button>
            </div>

            {view === 'chat' && messages.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  markCopied(
                    'all-chat',
                    formatTranscriptMarkdown(messages, activeTitle || 'Conversation Assistant IA'),
                    'Toute la conversation copiée.'
                  )
                }
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                {copiedKey === 'all-chat' ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                <span>{copiedKey === 'all-chat' ? 'Copié' : 'Tout copier'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Body */}
        {view === 'history' ? (
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            <Input
              value={historySearch}
              onChange={(e) => setHistorySearch(e.target.value)}
              placeholder="Rechercher dans l’historique IA…"
            />

            {loadingHistory && historyList.length === 0 ? (
              <div className="flex items-center gap-2 py-8 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin" /> Chargement de l’historique Firebase…
              </div>
            ) : filteredHistory.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                {historyList.length === 0
                  ? 'Aucune conversation archivée pour le moment. Vos échanges sont automatiquement sauvegardés dans Firebase dès la première réponse.'
                  : 'Aucune conversation ne correspond à votre recherche.'}
              </div>
            ) : (
              <div className="space-y-2">
                {filteredHistory.map((conv) => {
                  const isCurrent = conv.id === activeConvId;
                  return (
                    <div
                      key={conv.id}
                      className={`rounded-xl border p-3 transition-colors ${
                        isCurrent
                          ? 'border-blue-400 bg-blue-50/50 dark:border-blue-700 dark:bg-blue-950/30'
                          : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => loadConversation(conv)}
                        className="w-full text-left"
                      >
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 line-clamp-1">
                          {conv.title}
                        </div>
                        {conv.preview && (
                          <div className="mt-1 text-[11px] text-slate-600 dark:text-slate-400 line-clamp-2">
                            {conv.preview}
                          </div>
                        )}
                      </button>
                      <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                        <span>
                          {conv.messageCount} msg · {dateTimeFr(conv.updatedAtIso)}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              markCopied(
                                `hist-${conv.id}`,
                                formatTranscriptMarkdown(conv.messages, conv.title),
                                'Conversation copiée.'
                              )
                            }
                            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            {copiedKey === `hist-${conv.id}` ? (
                              <Check className="h-3 w-3 text-emerald-600" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            <span>Copier</span>
                          </button>
                          <button
                            type="button"
                            title="Supprimer cette conversation"
                            onClick={async () => {
                              try {
                                await deleteAiConversation(memberUid, conv.id);
                                setHistoryList((prev) => prev.filter((c) => c.id !== conv.id));
                                if (activeConvId === conv.id) startNewConversation();
                                notify('Conversation supprimée.', 'info');
                              } catch (err) {
                                notify(err instanceof Error ? err.message : 'Suppression impossible.', 'err');
                              }
                            }}
                            className="rounded p-1 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {messages.length === 0 ? (
              <div className="space-y-4">
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-300">
                  Posez vos questions commerciales ou collez un besoin client : chaque échange est sauvegardé dans votre historique Firebase et toutes les réponses sont copiables en un clic.
                </div>
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Raccourcis utiles</div>
                  {QUICK_PROMPTS.map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => void sendMessage(item.prompt)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-left text-xs font-medium text-slate-700 transition-colors hover:border-blue-400 hover:bg-blue-50/50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-blue-700 dark:hover:bg-blue-950/30"
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((m, idx) => {
                const msgKey = `msg-${idx}`;
                const isCopied = copiedKey === msgKey;
                return (
                  <div key={idx} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
                    <div
                      className={`max-w-[92%] whitespace-pre-wrap rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                        m.role === 'user'
                          ? 'btn-accent-primary text-white'
                          : 'border border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-100'
                      }`}
                    >
                      {m.content}
                    </div>
                    <div className="mt-1 flex items-center gap-2 px-1">
                      <button
                        type="button"
                        onClick={() =>
                          markCopied(
                            msgKey,
                            m.content,
                            m.role === 'assistant' ? 'Réponse IA copiée.' : 'Message copié.'
                          )
                        }
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                      >
                        {isCopied ? (
                          <>
                            <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                            <span className="text-emerald-600 dark:text-emerald-400">Copié</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            <span>{m.role === 'assistant' ? 'Copier la réponse' : 'Copier'}</span>
                          </>
                        )}
                      </button>
                      {m.at && (
                        <span className="text-[10px] text-slate-400">{dateTimeFr(m.at)}</span>
                      )}
                    </div>
                  </div>
                );
              })
            )}

            {busy && (
              <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
                Réflexion en cours…
              </div>
            )}

            {error && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200">
                {error}
              </div>
            )}
            <div ref={endRef} />
          </div>
        )}

        {/* Composer */}
        <form
          className="border-t border-slate-200 p-3 dark:border-slate-800"
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage(input);
          }}
        >
          <div className="flex items-end gap-2">
            <Textarea
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Demandez une relance, un chiffrage, des questions client…"
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void sendMessage(input);
                }
              }}
            />
            <Button type="submit" variant="primary" size="sm" disabled={busy || !input.trim()} className="h-10 px-3">
              <Send className="h-4 w-4" />
            </Button>
          </div>
        </form>
      </aside>
    </div>
  );
}
