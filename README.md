# TimeTracking

Outil de bureau pour Windows 11 qui sert à suivre le temps passé sur ses activités de travail (tickets JIRA ou tâches génériques). Il se pilote au clavier et propose des vues calendrier (jour, semaine, historique) ainsi qu'un tableau récapitulatif.

📄 Cadrage, solutions étudiées, décisions et plan de réalisation : [docs/PLAN.md](docs/PLAN.md)

## Utilisation

📘 **Guide d'utilisation complet : [docs/GUIDE.md](docs/GUIDE.md)**

TimeTracking tourne en permanence dans la **zone de notification**, près de l'horloge. Fermer la fenêtre la masque seulement : pour quitter, utilisez « Quitter » dans le menu de l'icône.

| Raccourci global     | Action                                                         |
| -------------------- | -------------------------------------------------------------- |
| `Ctrl+Alt+Espace`    | Ouvrir le lanceur : rechercher, démarrer ou créer une activité |
| `Ctrl+Alt+S`         | Arrêter l'activité en cours                                    |
| `Ctrl+Alt+R`         | Reprendre la dernière activité                                 |
| `Ctrl+Alt+F1` … `F9` | Démarrer le favori n° 1 à 9                                    |
| `Ctrl+Alt+T`         | Afficher la fenêtre principale                                 |

En bref :

- démarrer une activité **arrête automatiquement** celle en cours. Une référence JIRA (`IVLIS-123`) dans le nom est reconnue et peut devenir un lien vers le ticket ;
- la fenêtre principale propose un **calendrier** (jour, semaine, historique, totaux et répartition par activité) où l'on corrige les créneaux à la souris, un **tableau** filtrable et regroupable exportable en CSV ou Excel, et le **catalogue** des activités (favoris, couleurs, archivage, fusion) ;
- au retour devant le PC (session verrouillée ou inactivité), TimeTracking propose de **retirer le temps d'absence**. Après un arrêt du PC, il propose d'arrêter l'activité restée en cours ;
- l'onglet **JIRA** envoie les temps dans JIRA Cloud (un worklog par créneau, la note en commentaire), après validation, et met à jour ou retire les worklogs des créneaux modifiés ou supprimés depuis. Une activité sans référence dans son nom peut être associée à un ticket, en entier ou pour un seul créneau ;
- les données sont **sauvegardées chaque jour** et se restaurent depuis les Réglages ;
- les **Réglages** permettent aussi de changer les raccourcis, le thème (clair, sombre ou comme Windows), les notifications et le démarrage avec Windows.

Les données sont stockées dans `%APPDATA%\app.timetracking.desktop\timetracking.db` (SQLite), les sauvegardes dans le sous-dossier `backups` et les journaux dans `%LOCALAPPDATA%\app.timetracking.desktop\logs`.

## Technologies

- **Tauri 2** : application de bureau légère qui utilise WebView2 sous Windows
- **React 19 + TypeScript + Vite** pour l'interface (`src/`)
- **Rust** pour le cœur métier (`crates/timetracking-core/`) et l'application (`src-tauri/`)
- **SQLite** (rusqlite, embarqué) pour le stockage local

## Organisation du dépôt

```
src/                        Interface React (Vitest pour les tests)
src-tauri/                  Application Tauri : fenêtres, commandes, configuration, icônes
crates/timetracking-core/   Règles métier en Rust pur, testables sans interface
docs/                       Plan du projet et guide d'utilisation
.github/workflows/ci.yml    CI : contrôles, tests, puis installateurs Windows (MSI et EXE)
```

## Prérequis (poste Windows 11)

1. [Rust](https://rustup.rs/) (toolchain stable, cible MSVC)
2. [Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/), charge de travail « Développement Desktop en C++ »
3. [Node.js 22](https://nodejs.org/)
4. WebView2 : déjà présent sous Windows 11

## Commandes

```bash
npm install            # dépendances de l'interface
npm run tauri dev      # lance l'application en mode développement (rechargement à chaud)
npm run tauri build    # produit les installateurs dans target/release/bundle/{msi,nsis}
```

Contrôles qualité (également exécutés par la CI) :

```bash
npm run lint && npm run typecheck && npm test && npm run format:check
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

## Installateurs

À chaque push, la CI GitHub Actions construit sous Windows un installateur **MSI** et un installateur **EXE (NSIS)**. L'installateur EXE installe l'application pour l'utilisateur courant, sans droits administrateur. Les deux sont téléchargeables dans l'artefact `timetracking-windows` de l'exécution.
