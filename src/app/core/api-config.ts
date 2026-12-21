/**
 *  Ma-Moulinette - MIAM
 *  --------------
 *  Copyright (c) 2015-2026.
 *  Laurent HADJADJ <laurent_h@me.com>.
 *  SPDX-License-Identifier: AGPL-3.0-or-later.
 *  ---
 *  Vous pouvez obtenir une copie de la licence à l'adresse suivante :
 *  https://www.gnu.org/licenses/agpl-3.0.html
 */

/**
 * Configuration d'exécution côté navigateur : constantes dérivées de `window.__env` (script `env.js`)
 * et préfixe des appels vers le module BFF.
 *
 * Contrat : tout ce qui figure ici est PUBLIC (le navigateur ne détient aucun secret). Les valeurs
 * sont figées au chargement du module ; les changer exige de recharger la page.
 */

import { DEFAULT_CAS_BASE_URL } from './cas-defaults';

declare global {
  interface Window {
    /**
     * Paramètres publics posés par `env.js` avant le démarrage de l'application. Tous les champs
     * sont facultatifs : une valeur absente ou vide retombe sur le défaut de la constante concernée.
     */
    __env?: {
      prefixUrl?: string;
      /** Modules actifs (MIAM_MODULES côté BFF) ; absent = CAS seul. */
      modules?: string[];
      casBaseUrl?: string;
      logoUrl?: string;
      appAuthor?: string;
      appVersion?: string;
      privacyController?: string;
      privacyDpoContact?: string;
      privacyLegalBasis?: string;
      auditRetentionMonths?: number;
      environment?: 'DEV' | 'INT' | 'REC' | 'PRD';
    };
  }
}

/**
 * Proxy BFF (server/app.js), même origine - jamais de secret ici. Le
 * navigateur ne communique plus directement avec l'API Actuator du seveur CAS :
 * le BFF détient les identifiants HTTP Basic côté serveur et exige une
 * session valide (ouverte uniquement après validation réelle d'un ticket CAS)
 * avant de relayer quoi que ce soit. Voir l'audit de sécurité : l'ancien schéma
 * (identifiants actuator dans window.__env, servis sans authentification) permettait à
 * n'importe qui de contourner entièrement CAS/MFA.
 */
export const API_BASE_URL = '/api';

/**
 * Base CAS publique (login, logout, MFA) - toujours une valeur non secrète,
 * résolue au CHARGEMENT de la page via `window.__env` : `public/env.js`
 * (committé, valeurs de dev par défaut) en dev, route dynamique `/env.js`
 * servie par le BFF en déploiement (voir server/app.js) - la même image
 * sert donc dev/int/rec/prod sans rebuild, juste en changeant les variables
 * d'environnement du conteneur. Valeur vide = CAS à la racine du domaine (aucun
 * contexte) ; valeur absente = `DEFAULT_CAS_BASE_URL` (voir cas-defaults.ts).
 */
export const CAS_BASE_URL = window.__env?.casBaseUrl ?? DEFAULT_CAS_BASE_URL;

/**
 * Logo d'entreprise optionnel, affiché avant le logo MIAM dans l'en-tête de
 * marque (voir BrandHeader) - personnalisable par environnement, sans
 * rebuild, via la même mécanique que CAS_BASE_URL. Vide par défaut : aucun
 * logo d'entreprise n'est alors affiché, seul le logo MIAM reste visible.
 */
export const LOGO_URL = window.__env?.logoUrl || '';

/** Auteur affiché dans le pied de page - personnalisable par environnement, même mécanique que LOGO_URL. */
export const APP_AUTHOR = window.__env?.appAuthor || 'Laurent HADJADJ';
/** Version affichée dans le pied de page - personnalisable par environnement, même mécanique que LOGO_URL. */
export const APP_VERSION = window.__env?.appVersion || '2.0.0';

/**
 * Informations RGPD de la page /informations, renseignées par l'organisation qui déploie MIAM
 * (variables PRIVACY_* du BFF). Vides : formulations neutres renvoyant au DPO.
 */
export const PRIVACY_CONTROLLER = window.__env?.privacyController || '';
/** Contact du délégué à la protection des données (DPO), pour l'exercice des droits RGPD. */
export const PRIVACY_DPO_CONTACT = window.__env?.privacyDpoContact || '';
/** Base légale du traitement, affichée telle que fournie par l'organisation. */
export const PRIVACY_LEGAL_BASIS = window.__env?.privacyLegalBasis || '';
/** Durée de conservation du journal d'activité, en mois (AUDIT_RETENTION_MONTHS du BFF). */
export const AUDIT_RETENTION_MONTHS = window.__env?.auditRetentionMonths || 12;

/** Ajout d'un prefix utile avec Traefik + docker sur les infra d'entreprise. */
/** Modules déployés : `cas` toujours, `privacyidea` en option. Une valeur absente ou invalide retombe sur CAS seul. */
export const MODULES: readonly ('cas' | 'privacyidea')[] = (() => {
  const known = ['cas', 'privacyidea'] as const;
  const declared = window.__env?.modules;
  const active = known.filter((name) => Array.isArray(declared) && declared.includes(name));
  return active.includes('cas') ? active : ['cas'];
})();

export const PREFIX_URL = window.__env?.prefixUrl || '';

/** Environnement d'exécution : DEV (local), INT (intégration), REC (recette), PRD (production). */
export const ENVIRONMENT = (window.__env?.environment ?? 'DEV') as 'DEV' | 'INT' | 'REC' | 'PRD';
