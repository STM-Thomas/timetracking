# TimeTracking

Outil de bureau pour Windows 11 qui sert à suivre le temps passé sur ses activités de travail (tickets JIRA ou tâches génériques). Il se pilote au clavier et propose des vues calendrier (jour, semaine, historique) ainsi qu'un tableau récapitulatif.

📄 Cadrage, solutions étudiées, décisions et plan de réalisation : [docs/PLAN.md](docs/PLAN.md)

## Utilisation

TimeTracking tourne en permanence dans la **zone de notification**, près de l'horloge. Fermer la fenêtre la masque seulement : pour quitter, utilisez « Quitter » dans le menu de l'icône.

| Raccourci global     | Action                                                         |
| -------------------- | -------------------------------------------------------------- |
| `Ctrl+Alt+Espace`    | Ouvrir le lanceur : rechercher, démarrer ou créer une activité |
| `Ctrl+Alt+S`         | Arrêter l'activité en cours                                    |
| `Ctrl+Alt+R`         | Reprendre la dernière activité                                 |
| `Ctrl+Alt+F1` … `F9` | Démarrer le favori n° 1 à 9                                    |
| `Ctrl+Alt+T`         | Afficher la fenêtre principale                                 |

Dans le lanceur :

| Touche                | Action                                                       |
| --------------------- | ------------------------------------------------------------ |
| `↑` `↓` puis `Entrée` | Démarrer l'activité sélectionnée                             |
| `Maj+Entrée`          | Créer et démarrer une activité avec le texte saisi           |
| `Tab`                 | Saisir la description d'une nouvelle activité                |
| `Alt+1` … `Alt+9`     | Démarrer un favori                                           |
| `Ctrl+D`              | Ajouter l'activité sélectionnée aux favoris, ou l'en retirer |
| `Échap`               | Fermer                                                       |

**Calendrier** (fenêtre principale) : vue Jour ou Semaine. Chaque en-tête de jour affiche son total, et un panneau latéral donne le total de la période et la répartition par activité. Pour remonter dans les semaines passées, utilisez les flèches ou le champ « Aller au ». Un créneau qui passe minuit compte pour chacun des deux jours. Le créneau en cours s'allonge en temps réel.

| Touche    | Action                           |
| --------- | -------------------------------- |
| `J` / `S` | Vue Jour / vue Semaine           |
| `←` / `→` | Période précédente / suivante    |
| `A`       | Revenir à aujourd'hui            |
| `N`       | Saisir un créneau passé          |
| `Ctrl+Z`  | Annuler la dernière modification |

Cliquer sur un jour dans la vue Semaine ouvre ce jour.

**Modifier les créneaux** directement dans le calendrier :

- glisser un créneau pour le déplacer, tirer son bord haut ou bas pour changer le début ou la fin (par pas de 5 minutes) ;
- glisser sur une zone vide, ou utiliser le bouton « + Créneau », pour saisir un créneau oublié ;
- cliquer sur un créneau (ou `Entrée` quand il a le focus) ouvre la fenêtre d'édition : activité (recherche ou création), jour, heures, note, **Supprimer**, **Scinder…**. Le créneau en cours s'y modifie aussi ; décocher « En cours » l'arrête à l'heure de fin indiquée ;
- `Suppr` sur un créneau qui a le focus le supprime.

Deux créneaux ne peuvent pas se chevaucher. Si une modification en créerait un, TimeTracking liste les créneaux en cause et propose de les **ajuster** : un voisin recouvert est supprimé, un voisin qui englobe la saisie est coupé en deux, un voisin qui déborde est raccourci. Chaque modification peut être annulée (`Ctrl+Z` ou « Annuler » dans le message affiché en bas de la fenêtre).

**Tableau** (onglet « Tableau », touche `T`) : liste tous les créneaux d'une période (cette semaine, semaine dernière, ce mois, mois dernier, ou personnalisée), avec la durée de chacun et le total en pied de tableau.

- Le champ de filtre (`Ctrl+F`) cherche dans le nom, la clé JIRA, la description et la note, sans tenir compte des accents ni de la casse. `Échap` le vide.
- « Regrouper » par activité ou par jour affiche des sous-totaux et la part de chaque groupe. Un clic sur l'en-tête Date, Durée ou Activité trie la liste.
- Cliquer sur une ligne (ou `Entrée`) ouvre la même fenêtre d'édition que le calendrier. `Suppr` supprime la ligne, `↑` `↓` passent d'une ligne à l'autre, `N` saisit un créneau et `Ctrl+Z` annule.
- **Exporter CSV** produit un fichier qui s'ouvre directement dans Excel (séparateur `;`, UTF-8). **Exporter Excel** produit un classeur `.xlsx` avec trois feuilles : les créneaux, le total par activité et le total par jour. Seuls les créneaux filtrés sont exportés. Une fois le fichier enregistré, le bouton « Ouvrir » du message l'ouvre.

- Démarrer une activité **arrête automatiquement** celle en cours.
- Une référence JIRA (`IVLIS-123`) dans le nom est reconnue et mise en évidence.
- Si le PC est éteint ou mis en veille, ou si l'application s'arrête alors qu'une activité est en cours, TimeTracking propose au retour de l'arrêter à l'heure du dernier signe de vie, à une autre heure, ou de la garder en cours.
- Le démarrage avec Windows est activé au premier lancement. On peut le désactiver dans **Réglages**.

Les données sont stockées dans `%APPDATA%\app.timetracking.desktop\timetracking.db` (SQLite) et les journaux dans `%LOCALAPPDATA%\app.timetracking.desktop\logs`.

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
