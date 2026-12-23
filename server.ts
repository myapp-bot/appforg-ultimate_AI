import express from 'express';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const isProd = process.env.NODE_ENV === 'production';
const PORT = Number(process.env.PORT) || 3000;

// Load public Firebase config strictly for verifying caller ID tokens
const firebaseConfigPath = path.resolve(__dirname, 'firebase-applet-config.json');
let firebaseApiKey = '';
if (fs.existsSync(firebaseConfigPath)) {
  try {
    const parsed = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf-8'));
    firebaseApiKey = String(parsed.apiKey || '');
  } catch {
    firebaseApiKey = '';
  }
}

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const MODEL_ID = 'gemini-helium';

// Simple per-user sliding-window rate limit (25 requests / 60s)
const rateBuckets = new Map<string, number[]>();
function allowRate(uid: string): boolean {
  const now = Date.now();
  const windowMs = 60_000;
  const maxReqs = 25;
  const prev = (rateBuckets.get(uid) || []).filter((ts) => now - ts < windowMs);
  if (prev.length >= maxReqs) {
    rateBuckets.set(uid, prev);
    return false;
  }
  prev.push(now);
  rateBuckets.set(uid, prev);
  return true;
}

interface VerifiedUser {
  uid: string;
  email: string;
}

async function verifyFirebaseUser(req: express.Request): Promise<VerifiedUser | null> {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  const idToken = header.slice(7).trim();
  if (!idToken || idToken.length > 4096) return null;
  if (!firebaseApiKey) return null;

  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
        signal: AbortSignal.timeout(8000),
      }
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      users?: Array<{ localId?: string; email?: string; emailVerified?: boolean; disabled?: boolean }>;
    };
    const u = data.users?.[0];
    if (!u || !u.localId || !u.email || u.disabled || !u.emailVerified) return null;
    return { uid: u.localId, email: u.email.toLowerCase() };
  } catch {
    return null;
  }
}

function cleanText(v: unknown, maxLen: number): string {
  return String(v ?? '').trim().slice(0, maxLen);
}

function handleAiError(res: express.Response, err: unknown) {
  const msg = err instanceof Error ? err.message : String(err);
  const statusMatch = (err as { status?: number })?.status;
  if (!process.env.GEMINI_API_KEY) {
    res.status(503).json({
      error: 'La clé Gemini côté serveur n’est pas encore configurée dans Settings > Secrets.',
    });
    return;
  }
  if (statusMatch === 429 || msg.includes('RESOURCE_EXHAUSTED')) {
    res.status(429).json({
      error: 'Quota Gemini atteint temporairement. Patientez quelques instants ou vérifiez votre forfait dans Settings > Secrets.',
    });
    return;
  }
  if (statusMatch === 403 || statusMatch === 400 && msg.includes('API_KEY_INVALID')) {
    res.status(502).json({
      error: 'Clé API Gemini invalide ou refusée. Vérifiez la configuration dans Settings > Secrets.',
    });
    return;
  }
  console.error('[AI API Error]', msg.slice(0, 300));
  res.status(500).json({ error: 'L’assistant IA n’a pas pu répondre pour le moment. Réessayez.' });
}

const VALID_SECTORS = [
  'Commerce / Boutique / POS',
  'Gestion de stock & logistique',
  'Santé / Pharmacie / Clinique',
  'Éducation / École / Formation',
  'Restaurant / Hôtel / Tourisme',
  'Immobilier / Location',
  'Services / Agence / Freelance',
  'Finance / Microfinance / Caisse',
  'Industrie / Production',
  'Association / ONG / Église',
  'Autre métier',
];

const VALID_MODULE_IDS = [
  'dashboard',
  'crm',
  'catalog',
  'sales',
  'payments',
  'projects',
  'licenses_v3',
  'support',
  'reporting',
  'print',
  'rbac',
  'audit',
  'alerts',
];

const VALID_PLATFORMS = [
  'Web SPA (React + TypeScript + Vite)',
  'PWA installable (mobile & bureau)',
  'Android (APK / API 29)',
  'Bureau / Windows',
  'API Backend / Express',
  'Hors-ligne prioritaire (sync différée)',
];

const VALID_STORAGE = [
  'Local uniquement (localStorage / IndexedDB)',
  'Firebase Firestore + Auth',
  'Cloudflare D1 + R2 (Worker V3)',
  'Hybride (Firebase métier + Cloudflare V3 licences/Cloud)',
];

const BLUEPRINT_SCHEMA = {
  type: 'object',
  properties: {
    appName: { type: 'string', description: 'Nom commercial concis et professionnel de l’application.' },
    productCode: { type: 'string', description: 'Code technique majuscule avec tirets, ex: PHARMAGEST-PRO.' },
    sector: { type: 'string', enum: VALID_SECTORS },
    offerTier: { type: 'string', enum: ['Standard', 'Pro', 'Premium / Entreprise', 'Sur mesure'] },
    problem: { type: 'string', description: 'Problème métier précis du client (1 à 2 phrases).' },
    objective: { type: 'string', description: 'Objectif principal mesurable (1 à 2 phrases).' },
    audience: { type: 'string', description: 'Utilisateurs cibles (ex: gérants, caissiers, direction).' },
    languages: { type: 'array', items: { type: 'string', enum: ['Français', 'Malagasy', 'English'] } },
    platforms: { type: 'array', items: { type: 'string', enum: VALID_PLATFORMS } },
    storageMode: { type: 'string', enum: VALID_STORAGE },
    licenseMode: { type: 'string', enum: ['none', 'trial_auto', 'individual', 'collaborative', 'owner_master'] },
    cloudEnabled: { type: 'boolean' },
    r2Attachments: { type: 'boolean' },
    maxUsers: { type: 'integer' },
    maxDevices: { type: 'integer' },
    modules: { type: 'array', items: { type: 'string', enum: VALID_MODULE_IDS } },
    customModules: { type: 'array', items: { type: 'string' }, description: '3 à 6 modules métier spécifiques.' },
    entities: { type: 'string', description: 'Entités de données principales séparées par des virgules.' },
    businessRules: { type: 'string', description: 'Règles métier clés et garde-fous.' },
    priorityScreens: { type: 'string', description: 'Écrans prioritaires à livrer en premier.' },
    acceptanceCriteria: { type: 'string', description: 'Critères d’acceptation concrets pour valider la recette client.' },
    budgetNote: { type: 'string', description: 'Proposition d’échéancier (ex: 3 tranches 30/40/30 %).' },
    discoveryQuestions: {
      type: 'array',
      items: { type: 'string' },
      description: '4 à 6 questions pertinentes à poser au client pour affiner le besoin avant devis définitif.',
    },
    salesPitch: {
      type: 'string',
      description: 'Court argumentaire commercial (2-3 phrases) prêt à envoyer au client sur WhatsApp ou e-mail.',
    },
  },
  required: [
    'appName',
    'productCode',
    'sector',
    'offerTier',
    'problem',
    'objective',
    'audience',
    'languages',
    'platforms',
    'storageMode',
    'licenseMode',
    'cloudEnabled',
    'r2Attachments',
    'maxUsers',
    'maxDevices',
    'modules',
    'customModules',
    'entities',
    'businessRules',
    'priorityScreens',
    'acceptanceCriteria',
    'budgetNote',
    'discoveryQuestions',
    'salesPitch',
  ],
};

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  // Auth middleware for all AI routes
  app.use('/api/ai', async (req, res, next) => {
    const user = await verifyFirebaseUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentification Google requise pour utiliser l’assistant IA.' });
      return;
    }
    if (!allowRate(user.uid)) {
      res.status(429).json({ error: 'Trop de requêtes IA en une minute. Patientez quelques secondes.' });
      return;
    }
    (req as express.Request & { authUser?: VerifiedUser }).authUser = user;
    next();
  });

  // 1. Analyze raw client brief into a structured Conception guidée blueprint
  app.post('/api/ai/blueprint-analyze', async (req, res) => {
    try {
      const brief = cleanText(req.body?.brief, 4000);
      const clientContext = cleanText(req.body?.clientContext, 600);
      const currency = cleanText(req.body?.currency || 'Ar', 12) || 'Ar';
      if (brief.length < 10) {
        res.status(400).json({ error: 'Décrivez le besoin client en au moins 10 caractères.' });
        return;
      }

      const interaction = await ai.interactions.create({
        model: MODEL_ID,
        store: false,
        system_instruction:
          'Tu es un architecte produit et ingénieur avant-vente senior d’AppForge Studio Business Ultimate (spécialisé dans la conception et la commercialisation d’applications métier en Afrique / Madagascar et à l’international). ' +
          'À partir d’un brief client brut (parfois informel ou reçu sur WhatsApp), produis une spécification structurée complète en français conforme au schéma JSON demandé. ' +
          'Règles AppForge V3 impératives : si le mode de licence est "collaborative", mets cloudEnabled=true et maxUsers>=2 ; maxDevices est compris entre 1 et 10. ' +
          'Ne propose jamais de stocker de mot de passe ou de jeton admin en clair. ' +
          `La devise commerciale est ${currency}. Ajoute aussi des questions de découverte intelligentes et un court argumentaire commercial pour aider à conclure la vente.`,
        input: `${clientContext ? `Contexte prospect/client : ${clientContext}\n\n` : ''}Brief brut du besoin client :\n${brief}`,
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: BLUEPRINT_SCHEMA,
        },
      });

      const raw = interaction.output_text?.trim() || '{}';
      const parsed = JSON.parse(raw);
      res.json({ blueprint: parsed });
    } catch (err) {
      handleAiError(res, err);
    }
  });

  // 2. Refine & elevate the final prompt or client specification
  app.post('/api/ai/blueprint-prompt', async (req, res) => {
    try {
      const basePrompt = cleanText(req.body?.basePrompt, 16000);
      const format = cleanText(req.body?.format || 'ai_build', 20);
      const instruction = cleanText(req.body?.instruction, 600);
      if (basePrompt.length < 30) {
        res.status(400).json({ error: 'Le dossier de conception est trop court pour être optimisé.' });
        return;
      }

      const formatGuide =
        format === 'client_spec'
          ? 'Rédige un cahier des charges commercial clair, rassurant et prêt à envoyer à un dirigeant non technique pour validation et signature (sans jargon inutile).'
          : format === 'ai_tech'
            ? 'Rédige une spécification technique d’architecture précise, sans ambiguïté, orientée TypeScript/production, avec structure de données, API, tests et règles de sécurité.'
            : 'Rédige un prompt maître ultra-structuré, prêt à coller directement dans un outil de génération d’application IA pour obtenir une app complète, élégante, sécurisée et commercialisable dès le premier essai.';

      const interaction = await ai.interactions.create({
        model: MODEL_ID,
        store: false,
        system_instruction:
          'Tu es un directeur produit et architecte senior AppForge Studio Business Ultimate. ' +
          formatGuide +
          ' Conserve strictement toutes les règles AppForge V3 présentes dans le texte (durée d’essai issue du serveur, jetons admin uniquement en mémoire, paiement confirmé avant licence client, factures/audit immuables). ' +
          'N’invente pas de prix ni de faux chiffres. Réponds uniquement en Markdown propre en français.',
        input: `${instruction ? `Consigne spécifique de l’utilisateur : ${instruction}\n\n` : ''}Base à améliorer :\n${basePrompt}`,
        generation_config: { thinking_level: 'low' },
      });

      res.json({ text: interaction.output_text?.trim() || basePrompt });
    } catch (err) {
      handleAiError(res, err);
    }
  });

  // 3. Context-aware commercial & product assistant chat (stateless multi-turn)
  app.post('/api/ai/assistant', async (req, res) => {
    try {
      const rawMessages = Array.isArray(req.body?.messages) ? req.body.messages : [];
      const workspaceContext = cleanText(req.body?.workspaceContext, 3000);
      if (rawMessages.length === 0) {
        res.status(400).json({ error: 'Aucun message fourni.' });
        return;
      }

      const bounded: Array<{ role: 'user' | 'assistant'; content: string }> = rawMessages
        .slice(-12)
        .filter(
          (m: unknown): m is { role: 'user' | 'assistant'; content: string } =>
            Boolean(m && typeof m === 'object' && ((m as { role?: string }).role === 'user' || (m as { role?: string }).role === 'assistant'))
        )
        .map((m: { role: 'user' | 'assistant'; content: string }) => ({
          role: m.role,
          content: cleanText(m.content, 2500),
        }))
        .filter((m: { role: 'user' | 'assistant'; content: string }) => m.content.length > 0);

      if (bounded.length === 0 || bounded[bounded.length - 1].role !== 'user') {
        res.status(400).json({ error: 'Le dernier message doit provenir de l’utilisateur.' });
        return;
      }

      const conversationSteps = bounded.map((m: { role: 'user' | 'assistant'; content: string }) =>
        m.role === 'user'
          ? { type: 'user_input' as const, content: [{ type: 'text' as const, text: m.content }] }
          : { type: 'model_output' as const, content: [{ type: 'text' as const, text: m.content }] }
      );

      const interaction = await ai.interactions.create({
        model: MODEL_ID,
        store: false,
        system_instruction:
          'Tu es l’assistant IA commercial, produit et licences d’AppForge Studio Business Ultimate. ' +
          'Ton rôle est d’aider l’éditeur à transformer le besoin brut d’un client en une application commercialisée rentable : ' +
          '1) qualification du besoin et questions de découverte, ' +
          '2) recommandation d’offre (Standard / Pro / Premium / Sur mesure), chiffrage indicatif cohérent et structure d’acompte, ' +
          '3) rédaction de messages WhatsApp / e-mails professionnels (relances devis, factures impayées, renouvellements licences, clients inactifs), ' +
          '4) respect strict des règles AppForge V3 (Cloudflare Worker comme autorité des licences, durée d’essai toujours lue depuis le serveur, mode collaboratif Workspace exigeant Cloud+Workspace+maxUsers>=2, paiement confirmé avant licence client). ' +
          'Sois concis, concret, pragmatique et structuré en français. Ne demande jamais de clé API, mot de passe ou jeton admin. ' +
          (workspaceContext ? `\n\nContexte commercial actuel (résumé sans secrets) :\n${workspaceContext}` : ''),
        input: conversationSteps,
        generation_config: { thinking_level: 'low' },
      });

      res.json({ reply: interaction.output_text?.trim() || 'Je n’ai pas pu formuler de réponse.' });
    } catch (err) {
      handleAiError(res, err);
    }
  });

  if (isProd) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AppForge Studio Business Ultimate server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
