#!/usr/bin/env node
'use strict';

/**
 * Serveur privacyIDEA FACTICE pour essayer MIAM manuellement, sans Docker ni instance réelle : les mêmes jetons
 * fictifs et le même journal que les tests du BFF, gardés en mémoire (un redémarrage remet tout à zéro).
 *
 * Il répond à ce dont MIAM a besoin : authentification du compte de service, liste des jetons, défis, journal
 * d'audit, et les cinq écritures (désactiver, activer, remettre à zéro, désassigner, supprimer).
 *
 * Ce n'est PAS privacyIDEA : il ne détecte donc pas un comportement réel différent de l'API. Il sert à vérifier
 * l'interface, les confirmations, les notifications et le journal de MIAM. Écoute uniquement sur 127.0.0.1.
 *
 * Usage : npm run privacyidea:factice            (port 8080, ou PI_FAKE_PORT)
 */
const { startFakePrivacyidea, SERVICE } = require('../server/test/fake-privacyidea');

const port = Number(process.env.PI_FAKE_PORT) || 8080;

void startFakePrivacyidea({ port, ttlSeconds: 3600 * 8 })
  .then((fake) => {
    console.log(`Serveur privacyIDEA factice : ${fake.url}`);
    console.log('');
    console.log('À mettre dans le .env de la racine (puis redémarrer `npm run bff`) :');
    console.log('  MIAM_MODULES=cas,privacyidea');
    console.log(`  PRIVACYIDEA_BASE_URL=${fake.url}`);
    console.log(`  PRIVACYIDEA_USERNAME=${SERVICE.username}`);
    console.log(`  PRIVACYIDEA_PASSWORD=${SERVICE.password}`);
    console.log('  PRIVACYIDEA_REALM=utilisateurs');
    console.log('  (et retirer PRIVACYIDEA_CA_FILE / PRIVACYIDEA_TLS_SERVERNAME : le serveur factice est en HTTP)');
    console.log('');
    console.log('Ctrl+C pour arrêter. Les données sont en mémoire : un redémarrage remet les 5 jetons d\'origine.');
    process.on('SIGINT', () => {
      void fake.close().then(() => process.exit(0));
    });
  })
  .catch((error) => {
    console.error('Impossible de démarrer le serveur privacyIDEA factice :', error);
    process.exitCode = 1;
  });
