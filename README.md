# Budget 2027 — Suivi Budgétaire Interactif

Application web interactive de suivi budgétaire 2027 avec calcul en cascade, vue tableau complète, vue focus mensuelle (mobile), sauvegarde locale automatique et synchronisation GitHub.

## Fonctionnalités

- **Indicateurs 100% modifiables** : modifiez n'importe quel montant, renommez les libellés de revenus/dépenses en cliquant dessus, ajoutez (`+ Ligne`) ou supprimez (`✕`) des lignes.
- **Mémorisation automatique des données** :
  - **Local (`localStorage`)** : chaque modification est enregistrée instantanément dans votre navigateur.
  - **Synchronisation GitHub (`Sync & Données`)** : connectez votre dépôt GitHub et un *Personal Access Token* pour sauvegarder automatiquement vos données dans `data/budget-data.json` et les retrouver sur tous vos appareils.
  - **Sauvegarde JSON & Export CSV** : exportez/importez vos données à tout moment au format `.json` ou `.csv`.
- **Actualisation automatique via GitHub Pages** : chaque modification poussée sur la branche `main` redéploie automatiquement le site grâce au workflow `.github/workflows/deploy.yml`.

## Déploiement sur GitHub & GitHub Pages

1. Créez un dépôt sur GitHub (par exemple `budget-2027`) et poussez ce projet sur la branche `main`.
2. Dans votre dépôt GitHub, allez dans **Settings → Pages → Build and deployment → Source** et sélectionnez **GitHub Actions**.
3. Votre application sera automatiquement publiée à l'adresse `https://<votre-utilisateur>.github.io/<nom-du-depot>/` et s'actualisera à chaque modification.
