/*
 * Déclencheur MFA de l'environnement de test : un compte portant l'attribut memberOf (compte d'annuaire)
 * passe par le TOTP (mfa-gauth), un compte sans cet attribut reste en authentification simple.
 */
def run(final Object... args) {
    def principal = args[2].getPrincipal()
    def memberOf = principal.getAttributes().get("memberOf")
    def logger = args[4]

    if (memberOf == null || memberOf.isEmpty()) {
        logger.debug("[{}] : pas d'attribut memberOf - authentification simple", principal.getId())
        return null
    }
    logger.info("[{}] : memberOf présent - déclenchement MFA [mfa-gauth]", principal.getId())
    return "mfa-gauth"
}
