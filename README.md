# TimeTracking

Outil de bureau pour Windows 11 qui sert à suivre le temps passé sur ses activités de travail (tickets JIRA ou tâches génériques). Il se pilote au clavier et propose des vues calendrier (jour, semaine, historique) ainsi qu'un tableau récapitulatif.

📄 Cadrage, solutions étudiées, décisions et plan de réalisation : [docs/PLAN.md](docs/PLAN.md)

## Technologies

- **Tauri 2** : application de bureau légère qui utilise WebView2 sous Windows
- **React 19 + TypeScript + Vite** pour l'interface (`src/`)
- **Rust** pour le cœur métier (`crates/timetracking-core/`) et l'application (`src-tauri/`)
- **SQLite** pour le stockage local (à partir du lot 1)

## Organisation du dépôt

```
src/                        Interface React (Vitest pour les tests)
src-tauri/                  Application Tauri : fenêtres, commandes, configuration, icônes
crates/timetracking-core/   Règles métier en Rust pur, testables sans interface
docs/                       Documentation du projet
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
