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

import { describe, expect, it } from 'vitest';
import { ModulesService } from './modules.service';

describe('ModulesService', () => {
  it('par défaut (aucun module déclaré dans env.js) : CAS seul, arrivée directe sur la gestion CAS', () => {
    const service = new ModulesService();
    expect(service.modules).toEqual(['cas']);
    expect(service.has('cas')).toBe(true);
    expect(service.has('privacyidea')).toBe(false);
    expect(service.hasSynthese).toBe(false);
    expect(service.landingUrl()).toBe('/cas/users');
  });

  it('avec CAS et privacyIDEA : arrivée sur la synthèse', () => {
    const service = new ModulesService();
    // La liste est lue à la construction : on la remplace pour simuler un déploiement à deux modules.
    Object.defineProperty(service, 'modules', { value: ['cas', 'privacyidea'] });
    expect(service.has('privacyidea')).toBe(true);
    expect(service.hasSynthese).toBe(true);
    expect(service.landingUrl()).toBe('/synthese');
  });
});
