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


import { Routes } from '@angular/router';
import { Home } from './home/home';
import { LoggedOut } from './logged-out/logged-out';
import { casAuthGuard } from './core/cas-auth.guard';
import { syntheseGuard } from './core/synthese.guard';
import { privacyideaGuard } from './core/privacyidea.guard';

/**
 * Table des routes de l'application.
 *
 * - Publiques : accueil (point de départ de la connexion CAS), informations RGPD, confirmation de
 *   déconnexion.
 * - `synthese` (plusieurs modules déployés), `cas/users`, `cas/users/:username` et `journal` : exigent une session
 *   (`casAuthGuard`), profils admin et consultation. `synthese` renvoie vers `cas/users` quand CAS est seul.
 * - `privacyidea/*` (jetons, défis, journal d'audit) : module optionnel, renvoie vers `cas/users` s'il n'est pas déployé.
 * - Les adresses de la 1.x (`users`, `users/:username`) redirigent vers `cas/...` pour ne pas casser les favoris.
 * - Toute autre URL redirige vers l'accueil.
 *
 * Les gardes ne servent qu'à guider la navigation : l'autorisation réelle est appliquée par le
 * module BFF sur chaque appel `/api` et `/bff`. Les pages hors accueil et déconnexion sont chargées
 * à la demande (`loadComponent`) pour alléger le bundle initial.
 */
export const routes: Routes = [
  { path: '', component: Home, title: 'Accueil - MIAM' },
  { path: 'informations', loadComponent: () => import('./informations/informations').then((m) => m.Informations), title: 'Informations personnelles - MIAM' },
  { path: 'deconnexion', component: LoggedOut, title: 'Déconnexion réussie - MIAM' },
  { path: 'synthese', title: 'Synthèse - MIAM', loadComponent: () => import('./synthese/synthese').then((m) => m.Synthese), canActivate: [casAuthGuard, syntheseGuard] },
  { path: 'users', redirectTo: 'cas/users', pathMatch: 'full' },
  { path: 'users/:username', redirectTo: 'cas/users/:username' },
  { path: 'cas/users', title: 'Utilisateurs - MIAM', loadComponent: () => import('./user-list/user-list').then((m) => m.UserList), canActivate: [casAuthGuard] },
  { path: 'cas/users/:username', title: 'Détail utilisateur - MIAM', loadComponent: () => import('./user-details/user-details').then((m) => m.UserDetails), canActivate: [casAuthGuard] },
  {
    path: 'privacyidea',
    title: 'privacyIDEA - MIAM',
    loadComponent: () => import('./privacyidea/privacyidea-shell').then((m) => m.PrivacyideaShell),
    canActivate: [casAuthGuard, privacyideaGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'tokens' },
      { path: 'tokens', title: 'Jetons privacyIDEA - MIAM', loadComponent: () => import('./privacyidea/pi-tokens').then((m) => m.PiTokens) },
      { path: 'challenges', title: 'Défis en cours privacyIDEA - MIAM', loadComponent: () => import('./privacyidea/pi-challenges').then((m) => m.PiChallengesPage) },
      { path: 'audit', title: "Journal d'audit privacyIDEA - MIAM", loadComponent: () => import('./privacyidea/pi-audit').then((m) => m.PiAudit) },
    ],
  },
  { path: 'journal', title: "Journal d'activité - MIAM", loadComponent: () => import('./journal/journal').then((m) => m.Journal), canActivate: [casAuthGuard] },
  { path: '**', redirectTo: '' },
];
