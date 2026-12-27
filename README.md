# rlff-download.

## Publicités et espace administrateur

- Page publique de partenariat : `/publicite`
- Tableau de bord privé : `/admin`
- Les campagnes sont stockées dans `data/ads.json` sur la branche GitHub configurée.
- Les compteurs d'impressions et de clics sont actuellement conservés en mémoire et sont remis à zéro lorsque le serveur redémarre.

### Variables d'environnement à configurer dans Render

- `ADMIN_PASSWORD` : mot de passe privé et long pour `/admin`.
- `ADMIN_COOKIE_SECRET` : longue chaîne aléatoire secrète utilisée pour signer la session.
- `GITHUB_TOKEN` : jeton GitHub avec accès **Contents: Read and write** uniquement au dépôt `bensalincha-hub/rlff-download`.
- `GITHUB_OWNER` : `bensalincha-hub` (valeur par défaut).
- `GITHUB_REPO` : `rlff-download` (valeur par défaut).
- `GITHUB_BRANCH` : `main` (valeur par défaut).

Ne partage jamais ces secrets. Le jeton GitHub reste côté serveur et n'est jamais envoyé au navigateur.
