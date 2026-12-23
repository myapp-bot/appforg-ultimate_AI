import { auth } from './firebase';
import { computeKpis, formatMoney, inactiveClients } from '../domain/domain';
import type { AiChatMessage, BlueprintSpec, WorkspaceState } from '../types';

export type { AiChatMessage };

export interface AiBlueprintSuggestion extends Partial<BlueprintSpec> {
  discoveryQuestions?: string[];
  salesPitch?: string;
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) {
    throw new Error('Reconnectez-vous avec Google pour utiliser l’assistant IA.');
  }
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const headers = await getAuthHeaders();
  const resp = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  let data: Record<string, unknown> = {};
  try {
    data = (await resp.json()) as Record<string, unknown>;
  } catch {
    // non-JSON response
  }
  if (!resp.ok) {
    throw new Error(String(data.error || `Erreur serveur (${resp.status})`));
  }
  return data as T;
}

export async function analyzeBriefWithAi(params: {
  brief: string;
  clientContext?: string;
  currency: string;
}): Promise<AiBlueprintSuggestion> {
  const res = await postJson<{ blueprint: AiBlueprintSuggestion }>('/api/ai/blueprint-analyze', params);
  return res.blueprint;
}

export async function refinePromptWithAi(params: {
  basePrompt: string;
  format: 'ai_build' | 'ai_tech' | 'client_spec';
  instruction?: string;
}): Promise<string> {
  const res = await postJson<{ text: string }>('/api/ai/blueprint-prompt', params);
  return res.text;
}

export async function chatWithAiAssistant(params: {
  messages: AiChatMessage[];
  workspaceContext: string;
}): Promise<string> {
  const res = await postJson<{ reply: string }>('/api/ai/assistant', params);
  return res.reply;
}

/** Build a secret-free commercial snapshot for the AI assistant */
export function buildWorkspaceAiContext(state: WorkspaceState): string {
  const cur = state.config.currency || 'Ar';
  const k = computeKpis(state);
  const inactive = inactiveClients(state, new Date(), 180);
  const openLeads = state.leads
    .filter((l) => !l.clientId && l.stage !== 'Perdu')
    .slice(0, 6)
    .map((l) => `- ${l.company || l.name} (${l.stage}${l.need ? ` : ${l.need.slice(0, 80)}` : ''})`)
    .join('\n');
  const activeApps = state.products
    .filter((p) => p.status === 'actif')
    .slice(0, 8)
    .map((p) => `- ${p.name} [${p.identifiant}] ${formatMoney(p.price, cur)} (Cloud:${p.cloudEnabled ? 'oui' : 'non'}, Collab:${p.collaborationEnabled ? 'oui' : 'non'})`)
    .join('\n');
  const expiring = k.expiringLicenses
    .slice(0, 5)
    .map((l) => `- ${l.productCode} (${l.number}) expire le ${l.expiresAt}`)
    .join('\n');

  return [
    `Entreprise : ${state.config.name || 'AppForge Studio Business Ultimate'} | Devise : ${cur} | TVA : ${state.config.taxRate}% | Acompte défaut : ${state.config.defaultDepositPct}%`,
    `KPIs : CA net ${formatMoney(k.ca, cur)}, Encaissé ${formatMoney(k.encaisse, cur)}, Impayés ${formatMoney(k.impayes, cur)}, Créances ${formatMoney(k.creances, cur)}`,
    `Pipeline : ${state.leads.filter((l) => !l.clientId).length} prospects actifs, ${k.devisAttente} devis envoyés (${k.devisExpires} expirés), ${k.commandesEnCours} commandes en cours, ${state.blueprints.length} conceptions guidées`,
    `Licences & rétention : ${k.licencesActives} actives (${k.licencesCollab} collaboratives), ${k.licencesExpirant} expirant sous 30j, ${inactive.length} clients inactifs (+180j)`,
    openLeads ? `Prospects récents :\n${openLeads}` : '',
    activeApps ? `Catalogue actif :\n${activeApps}` : '',
    expiring ? `Licences à renouveler :\n${expiring}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}
