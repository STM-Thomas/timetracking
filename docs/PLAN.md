# TimeTracking : solutions envisagées et plan de projet

> Document de cadrage, version 2 (17/12/2026) : décisions ajoutées au §10.
> Objectif : un outil de suivi du temps de travail sur Windows 11, piloté au clavier, avec des vues calendrier et un tableau récapitulatif.

---

## 1. Rappel des besoins

| # | Besoin | Priorité |
|---|--------|----------|
| B1 | Démarrer une nouvelle activité | MVP |
| B2 | Redémarrer une activité déjà faite : favoris, dernières activités, recherche | MVP |
| B3 | Arrêter l'activité en cours | MVP |
| B4 | Vue calendrier **jour** | MVP |
| B5 | Vue calendrier **semaine** | MVP |
| B6 | Vue calendrier des **semaines passées** (navigation dans l'historique) | MVP |
| B7 | Récapitulatif dans les vues calendrier : total par jour et total sur la période affichée | MVP |
| B8 | Catalogue de toutes les activités (voir §5.4 et décision Q1) | Lot 5 |
| B9 | Modifier une activité depuis les vues calendrier | MVP |
| B10 | Tableau de toutes les saisies sur une plage de dates | MVP |

**Contraintes**

| # | Contrainte |
|---|------------|
| C1 | Une activité a un **nom** (obligatoire) et une **description** (facultative) |
| C2 | Le nom peut contenir une référence JIRA (`IVLIS-123`) ou être générique (`gestion mail`, `génération build`) |
| C3 | Démarrer une activité **arrête automatiquement** l'activité en cours |
| C4 | Fonctionne sous **Windows 11** |
| C5 | Peut **démarrer avec Windows** |
| C6 | **Raccourcis clavier personnalisables** pour démarrer et arrêter, et si possible pour les autres actions |

---

## 2. Solutions possibles

### Option A : utiliser un outil existant (sans développement)

| Outil | Points forts | Limites par rapport aux besoins |
|-------|--------------|---------------------------------|
| **Toggl Track** (cloud, version gratuite) | Très abouti, vue calendrier, rapports, extension JIRA | Données dans le cloud (à vérifier avec la politique de l'entreprise), raccourcis globaux limités, l'application de bureau Windows est moins mise en avant |
| **Clockify** (cloud, version gratuite) | Gratuit et complet, vue calendrier, rapports | Données dans le cloud, raccourcis limités, interface surtout web |
| **Kimai** (open source, à héberger soi-même) | Données maîtrisées, rapports riches | Il faut un serveur (PHP/MySQL), interface web, pas de raccourcis globaux natifs |
| **ManicTime** (Windows, local) | Local, suivi automatique de l'activité du PC, calendrier | Licence Pro payante pour certaines fonctions, modèle « tags » différent, raccourcis limités |

**Verdict** : c'est la solution la plus rapide (utilisable dès aujourd'hui), mais aucun de ces outils ne réunit à la fois **les raccourcis globaux personnalisables**, un **lanceur rapide au clavier**, le **stockage local** et une saisie centrée sur JIRA. À tester une journée avant de lancer le développement, pour confirmer le besoin.

### Option B : développer une application de bureau sur mesure (recommandé)

Plusieurs technologies sont possibles :

| Technologie | Taille et mémoire | Vues calendrier | Raccourcis globaux, démarrage auto, zone de notification | Avis |
|-------------|-------------------|-----------------|----------------------------------------------------------|------|
| **B1. Tauri 2** (cœur Rust + interface web React/TypeScript) + SQLite | ~10 Mo, peu de RAM | Excellentes (FullCalendar, bibliothèques web) | Plugins officiels : `global-shortcut`, `autostart`, `tray`, `single-instance` | ⭐ **Recommandé** |
| **B2. .NET 8 + WPF** (C#) + SQLite | ~60 Mo, peu de RAM | Moyennes : composant calendrier à écrire soi-même ou à acheter (Syncfusion, DevExpress…) | `RegisterHotKey` en natif, clé de registre `Run`, `NotifyIcon` | Très bonne alternative si l'on préfère C# |
| **B3. Electron** + React + SQLite | ~150 Mo, RAM élevée | Excellentes | Natif (`globalShortcut`, `setLoginItemSettings`) | Fonctionne bien, mais lourd pour un outil qui tourne en permanence |
| **B4. Python + PySide6** | ~80 Mo une fois packagé | Moyennes (à écrire soi-même) | Possible, mais les raccourcis globaux passent par des bibliothèques tierces | Prototypage rapide, packaging et finition moins bons |

### Option C : application web locale avec une icône dans la zone de notification

Un petit serveur local et un navigateur pour l'interface. C'est simple, mais les raccourcis globaux et le démarrage automatique demandent quand même un composant natif. **Non retenue**.

### Recommandation

**Option B1 : Tauri 2 + React/TypeScript + SQLite.**

- Application légère qui peut tourner en tâche de fond toute la journée.
- Démarrage avec Windows, raccourcis globaux, icône dans la zone de notification et instance unique sont tous couverts par des plugins officiels et maintenus.
- L'écosystème web offre des vues calendrier riches (glisser-déposer, redimensionnement) avec FullCalendar (licence MIT pour les vues jour/semaine et l'interaction) et des tableaux puissants avec TanStack Table.
- Toutes les données restent locales, dans un seul fichier SQLite facile à sauvegarder.
- Installateur MSI ou EXE (NSIS) généré automatiquement par GitHub Actions.

> Si vous préférez rester 100 % C#/.NET (compétences de l'équipe, maintenance), l'option B2 est tout à fait viable. Le plan ci-dessous reste valable en remplaçant les briques techniques (voir §9).

---

## 3. Architecture cible (option B1)

```
┌──────────────────────────────── Application Tauri ───────────────────────────────┐
│                                                                                  │
│  Interface (WebView2) : React + TypeScript + Vite                                │
│   ├─ Lanceur rapide (fenêtre popup façon « Spotlight »)                          │
│   ├─ Vue Jour / Semaine / Historique (FullCalendar timeGrid)                     │
│   ├─ Vue Tableau (tableau maison) + export CSV et Excel                          │
│   ├─ Catalogue des activités / favoris                                           │
│   └─ Paramètres (raccourcis, démarrage auto, URL JIRA, sauvegardes…)             │
│                 │  invoke() / événements                                         │
│  Cœur Rust ─────┴──────────────────────────────────────────────────────────────  │
│   ├─ Service de suivi : start / stop / switch (transactionnel)                   │
│   ├─ Accès aux données : rusqlite + migrations                                   │
│   ├─ Gestionnaire de raccourcis globaux (plugin global-shortcut)                 │
│   ├─ Icône de notification : menu (favoris, arrêter, ouvrir) + infobulle         │
│   ├─ Démarrage auto (plugin autostart → HKCU\…\Run)                              │
│   ├─ Battement de cœur (heartbeat) et reprise après arrêt brutal                 │
│   └─ Sauvegardes automatiques de la base                                         │
│                                                                                  │
│  Données : %APPDATA%\app.timetracking.desktop\timetracking.db (SQLite, WAL)     │
└──────────────────────────────────────────────────────────────────────────────────┘
```

La logique métier (règle « une seule activité en cours », calculs de durée, découpage à minuit) vit dans le **cœur Rust**. Elle est ainsi testée unitairement et l'interface n'est qu'une couche d'affichage.

---

## 4. Modèle de données

On distingue l'**activité** (la chose sur laquelle on travaille, réutilisable) de la **saisie de temps** (un créneau début → fin pour une activité).

```sql
-- Catalogue des activités réutilisables
CREATE TABLE activity (
  id            INTEGER PRIMARY KEY,
  name          TEXT    NOT NULL CHECK (length(trim(name)) > 0),   -- C1
  description   TEXT,                                              -- C1
  jira_key      TEXT,          -- extrait du nom, ex. "IVLIS-123" (C2), NULL si générique
  name_key      TEXT    NOT NULL,   -- nom en minuscules, espaces réduits (unicité)
  favorite_rank INTEGER,       -- position dans les favoris (NULL = non favori) → Ctrl+Alt+F1..F9
  color         TEXT,          -- couleur dans le calendrier
  archived      INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT    NOT NULL,
  last_used_at  TEXT
);
CREATE UNIQUE INDEX ux_activity_name_key ON activity(name_key) WHERE archived = 0;

-- Créneaux de temps
CREATE TABLE time_entry (
  id          INTEGER PRIMARY KEY,
  activity_id INTEGER NOT NULL REFERENCES activity(id),
  started_at  TEXT NOT NULL,   -- ISO 8601 UTC
  ended_at    TEXT,            -- NULL = en cours
  note        TEXT,            -- commentaire propre à ce créneau (facultatif)
  CHECK (ended_at IS NULL OR ended_at > started_at)
);
-- C3 garanti par la base : au plus UNE saisie en cours
CREATE UNIQUE INDEX ux_time_entry_one_running ON time_entry((ended_at IS NULL)) WHERE ended_at IS NULL;
CREATE INDEX ix_entry_start ON time_entry(started_at);

CREATE TABLE setting (key TEXT PRIMARY KEY, value TEXT NOT NULL);   -- raccourcis, options…
CREATE TABLE heartbeat (id INTEGER PRIMARY KEY CHECK (id = 1), at TEXT NOT NULL);
```

**Règles métier**

- **Démarrer** (C3) : en une seule transaction, on ferme la saisie en cours (`ended_at = now`), on crée la nouvelle et on met à jour `last_used_at`.
- **Référence JIRA** (C2) : détectée avec la regex `\b[A-Z][A-Z0-9]+-\d+\b`. Elle s'affiche comme un lien si une URL JIRA est configurée (`https://<jira>/browse/IVLIS-123`) : réglage « JIRA » (lot 5), ouvert dans le navigateur par défaut.
- **Dates** : stockées en UTC et affichées en heure locale. Le passage heure d'été/heure d'hiver est donc géré naturellement.
- **Créneau à cheval sur minuit** : un seul enregistrement en base, découpé seulement à l'affichage et dans les totaux journaliers.
- **Chevauchements** : interdits lors d'une modification (message d'erreur avec proposition d'ajuster le créneau voisin).

---

## 5. Fonctionnalités détaillées

### 5.1 Démarrer et arrêter (B1, B2, B3, C3)

- **Lanceur rapide** : fenêtre popup centrée, appelée par un raccourci global.
  - Champ de saisie avec recherche floue sur le nom, la clé JIRA et la description.
  - Champ vide : affiche d'abord les **favoris** (numérotés 1 à 9), puis les **dernières activités**.
  - `Entrée` démarre l'activité sélectionnée. `Shift+Entrée` crée une **nouvelle** activité avec le texte saisi (avec possibilité d'ajouter une description).
  - `Échap` ferme la fenêtre.
- **Icône dans la zone de notification** : l'infobulle affiche l'activité en cours et le temps écoulé. Le menu contient les favoris, les dernières activités, « Arrêter » et « Ouvrir ».
- **Bandeau en haut de la fenêtre principale** : activité en cours, chronomètre et bouton Arrêter.
- **Notification Windows** (facultative) à chaque changement d'activité.
- Réalisé au lot 6 : la notification n'est envoyée que si le changement vient d'un raccourci global, du lanceur ou du menu de l'icône (fenêtre principale pas au premier plan). Un **rappel** facultatif (« Toujours sur X ? ») est envoyé toutes les N heures d'une même activité. Les deux sont désactivés par défaut.

### 5.2 Vues calendrier (B4, B5, B6, B7, B9)

- Un seul composant (FullCalendar `timeGridDay` / `timeGridWeek`) avec :
  - une bascule **Jour / Semaine** ;
  - une navigation ◀ ▶ et « Aujourd'hui » ;
  - un sélecteur de date pour aller directement à une semaine passée (B6) ;
  - un affichage limité aux heures ouvrées par défaut (ex. 7 h–20 h), réglable.
- **Récapitulatif (B7)** :
  - total de chaque jour dans l'en-tête de colonne (ex. `Lun 14/12 · 7 h 42`) ;
  - total de la période dans un panneau latéral, avec une **ventilation par activité** (durée et pourcentage) ;
  - prise en compte en temps réel du créneau en cours.
- **Modification (B9)** :
  - glisser-déposer pour déplacer un créneau, redimensionner pour changer le début ou la fin ;
  - un clic ouvre une fenêtre d'édition : activité (avec recherche ou création), heures, note, supprimer, **scinder** ;
  - un glisser sur une zone vide crée un **créneau manuel** (oubli de démarrage) ;
  - deux créneaux ne se chevauchent jamais : une modification qui en créerait un est refusée, avec la liste des créneaux en cause et la possibilité d'**ajuster les voisins** (raccourcis, coupés en deux ou supprimés) ;
  - annulation possible avec `Ctrl+Z` (50 dernières modifications ; démarrer ou arrêter une activité vide cet historique).

### 5.3 Vue tableau (B10)

- Filtre par plage de dates (raccourcis : cette semaine, semaine dernière, ce mois, mois dernier, personnalisé) et par texte (activité, JIRA, description, note ; sans tenir compte des accents ni de la casse).
- Colonnes : date, début, fin, durée, activité, clé JIRA, description, note.
- **Regroupement** facultatif par activité ou par jour, avec sous-totaux, et total général en pied de tableau.
- Modification directe dans le tableau, ou via la même fenêtre d'édition que le calendrier.
- **Export CSV** (compatible Excel, séparateur `;`, UTF-8 avec BOM), et export Excel en option.
- Réalisé au lot 4 : tri par date, durée ou activité ; un créneau qui passe minuit est coupé en deux lignes ; l'export reprend les créneaux filtrés. Le CSV contient les créneaux et une ligne de total. Le fichier Excel (rust_xlsxwriter) contient trois feuilles : « Créneaux », « Par activité » et « Par jour », avec de vraies dates et durées et des totaux. Le tableau est fait maison : avec un seul tableau et une centaine de lignes par semaine, TanStack Table n'apportait pas assez pour justifier la dépendance.

### 5.4 Catalogue des activités (B8)

- Liste de toutes les activités avec : temps total, dernière utilisation, favori ★, couleur, archivage.
- Renommage, fusion de doublons, tri des favoris (l'ordre détermine les raccourcis 1 à 9).
- Réalisé au lot 5 : onglet « Activités ». La couleur est soit automatique, soit l'une des huit teintes de la palette (enregistrée sous la forme `series-N` pour suivre le thème clair ou sombre), soit une couleur libre `#rrggbb`. Une activité sans aucun créneau peut être supprimée. La fusion rattache les créneaux à l'activité conservée, qui reprend au besoin la description, la couleur et la place dans les favoris du doublon. Elle est définitive et vide l'historique d'annulation. Archiver retire des favoris.

### 5.5 Raccourcis clavier (C6)

Valeurs par défaut proposées, toutes modifiables dans les Paramètres (capture de la combinaison et détection des conflits) :

| Action | Raccourci global par défaut |
|--------|-----------------------------|
| Ouvrir le lanceur rapide (démarrer / rechercher) | `Ctrl+Alt+Espace` |
| Arrêter l'activité en cours | `Ctrl+Alt+S` |
| Reprendre la dernière activité | `Ctrl+Alt+R` |
| Démarrer le favori n° 1…9 | `Ctrl+Alt+F1` … `Ctrl+Alt+F9` |
| Afficher la fenêtre principale (vue Jour) | `Ctrl+Alt+T` |

> Les favoris n'utilisent **pas** `Ctrl+Alt+1…9` : sur un clavier AZERTY, `Ctrl+Alt` équivaut à `AltGr`, et `AltGr+chiffre` sert à taper ``~ # { [ | \ ` ^ @ ]``. Ces raccourcis globaux auraient empêché de taper ces caractères. Dans le lanceur, `Alt+1…9` démarre aussi les favoris.

Raccourcis **internes à l'application** (également personnalisables) : `J` vue Jour, `S` vue Semaine, `A` aujourd'hui, `N` nouveau créneau, `T` tableau, `←`/`→` période précédente ou suivante, `Ctrl+F` recherche, `Suppr` supprimer le créneau sélectionné, `Ctrl+Z` annuler.

Si un raccourci global est déjà pris par une autre application, l'enregistrement échoue : un message s'affiche et propose d'en choisir un autre.

Réalisé au lot 5 :

- pendant la saisie d'une combinaison, les raccourcis globaux sont suspendus, pour qu'une combinaison déjà attribuée soit capturée au lieu de déclencher son action ;
- une combinaison globale doit comporter Ctrl, Alt ou Win, sauf pour les touches de fonction ;
- les lettres sont prises selon la disposition du clavier (A reste A en AZERTY), les autres touches selon leur position ;
- `Ctrl+Alt+chiffre` (et `E`, `=`, `)`) est accepté avec un avertissement (AltGr en AZERTY) ;
- les touches internes s'appliquent hors des champs de saisie. `Entrée`, `Échap`, `Tab` et `↑` `↓` restent réservées. Le catalogue a sa touche, `C`.

### 5.6 Démarrage avec Windows (C5)

- Case à cocher dans les Paramètres, gérée par le plugin `autostart` (clé `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`, sans droits administrateur).
- L'application démarre **réduite dans la zone de notification** (argument `--minimized`).
- **Instance unique** : relancer l'application ramène la fenêtre existante au premier plan.

### 5.7 Fiabilité

- **Heartbeat** enregistré toutes les 60 s. Au démarrage, si une saisie est restée « en cours » et que le dernier heartbeat est ancien (PC éteint, plantage), une fenêtre propose de l'arrêter à l'heure du dernier heartbeat, de la garder en cours ou de choisir une autre heure de fin.
- **Veille ou verrouillage de session** (option) : lors du verrouillage, proposition d'arrêter l'activité. Au retour, si l'inactivité a dépassé X minutes, proposition de retirer ce temps.
- **Sauvegardes** : copie quotidienne de la base dans `%APPDATA%\app.timetracking.desktop\backups` (les N dernières sont conservées), et export ou restauration manuels.

Réalisé au lot 6 :

- **Absences** : l'état de la session est relevé toutes les 5 s (API Windows `WTSQuerySessionInformation` pour le verrouillage, `GetLastInputInfo` pour l'inactivité ; c'est le seul code `unsafe` du projet). Le verrouillage commence une absence aussitôt, l'inactivité après X minutes (10 par défaut, réglable). Comme une question posée pendant le verrouillage ne serait pas vue, elle l'est **au retour** : retirer l'absence (l'activité s'arrête au départ et reprend au retour, annulable), arrêter l'activité au départ, ou garder ce temps. Une veille est laissée à la reprise par signe de vie, pour ne pas poser deux questions. La logique de détection est dans le cœur (`presence.rs`) et testée ; hors Windows, l'état peut être simulé par un fichier (variable `TIMETRACKING_PRESENCE_FILE`) pour les essais.
- **Sauvegardes** : `VACUUM INTO` (copie cohérente et compacte, écrite à côté puis renommée), une fois par jour au premier signe de vie, 14 conservées par défaut. La restauration vérifie le fichier (base TimeTracking, version de schéma), copie d'abord les données actuelles (`avant-restauration-….db`), puis remplace le contenu par l'API de sauvegarde de SQLite, sans fermer la base, et applique les migrations. Raccourcis, thème et fenêtres sont ensuite rechargés.
- **Thème** clair, sombre ou comme Windows : couleurs en `light-dark()` dans la feuille de style, et thème natif des fenêtres (barre de titre).
- Page **À propos** dans les Réglages (version, dossiers des données et des journaux, composants) et **guide d'utilisation** : [docs/GUIDE.md](GUIDE.md).
- Version **1.0.0**.

### 5.8 Envoi des temps vers JIRA (lots 7 et 8)

Décidé le 31/12/2026 (voir Q8 à Q11) :

- **JIRA Cloud** (`https://<site>.atlassian.net`), API REST v3. Authentification par **adresse e-mail + jeton d'API** Atlassian. Le jeton est rangé dans le **Gestionnaire d'identification Windows**, jamais dans la base : il ne se retrouve ni dans les sauvegardes ni dans les exports.
- **Un worklog par créneau** terminé : début exact, durée exacte en secondes, **note du créneau en commentaire**. Le créneau en cours et ceux de moins d'une minute ne sont pas envoyés.
- **Ticket d'un créneau** : celui associé au créneau, sinon celui associé à l'activité, sinon la référence détectée dans le nom de l'activité. Une activité sans ticket (« Support client V2 ») reste **hors JIRA par défaut** ; on peut l'associer à un ticket (ex. `IVLIS-456`) **pour toute l'activité** ou **pour un seul créneau**.
- **Jamais d'envoi automatique** : un onglet « JIRA » récapitule les créneaux d'une période avec leur état (à envoyer, envoyé, modifié depuis l'envoi, supprimé depuis l'envoi, sans ticket, trop court) ; on coche, on envoie. Un créneau modifié après l'envoi met à jour son worklog (supprimé puis recréé s'il change de ticket) ; un créneau supprimé propose la suppression du worklog.
- La base garde, pour chaque envoi, l'identifiant du worklog et une copie de ce qui a été envoyé (ticket, début, durée, commentaire) : c'est ce qui permet de savoir ce qui a changé depuis, y compris après une annulation (Ctrl+Z) ou une restauration de sauvegarde.
- **Rappels** (lot 8), au choix : début de journée, fin de journée, début de semaine, fin de semaine, pour les créneaux pas encore envoyés.

Réalisé au lot 7 :

- **Schéma v2** : colonnes `activity.ticket` et `time_entry.ticket` (tickets associés à la main), table `jira_worklog` (identifiant du worklog et copie de ce qui a été envoyé). Un déclencheur SQLite rend orphelin le worklog d'un créneau supprimé, quelle que soit la façon dont il disparaît ; l'annulation (Ctrl+Z) le lui rend.
- **Cœur** (`store/worklog.rs`) : état de chaque créneau et action à mener (créer, mettre à jour, déplacer vers un autre ticket, supprimer), calculés sans réseau et testés ; corps des requêtes au format de l'API v3 (commentaire en ADF) et messages d'erreur lisibles (`jira.rs`).
- **Application** : client HTTP `reqwest` avec le TLS et le proxy du système, authentification e-mail + jeton (Basic), un seul nouvel essai après une limite de débit (429), `notifyUsers=false` et `adjustEstimate=auto`. Les envois sont faits un par un ; chaque créneau est relu juste avant son envoi. Le jeton est dans le Gestionnaire d'identification Windows (crate `keyring`) ; hors Windows, dans un fichier du dossier des données, pour les essais.
- **Interface** : onglet « JIRA » (période, état et action de chaque ligne, cases à cocher, avancement, échecs sous chaque ligne), dialogue « Associer un ticket » (créneau ou activité), champs « Ticket JIRA » dans les fenêtres d'édition d'un créneau et d'une activité, section « Envoi des temps » dans les Réglages (e-mail, jeton, test de connexion).
- Version **1.1.0**.

---

## 6. Plan de réalisation

Le découpage permet d'avoir un outil **utilisable au quotidien dès la fin du lot 1**, puis de l'enrichir.

| Lot | Contenu | Livrable | Charge estimée |
|-----|---------|----------|----------------|
| **0. Socle** ✅ | Projet Tauri 2 + React/TS + Vite, lint/format, tests (cargo test, Vitest), CI GitHub Actions `windows-latest` qui produit l'installateur MSI/NSIS | Installateur vide qui s'installe et se lance | 1 j |
| **1. Cœur et MVP de suivi** ✅ | Schéma SQLite + migrations, service start/stop/switch (C3), icône de notification + menu, lanceur rapide (favoris, dernières activités, recherche, création), raccourcis globaux **par défaut**, démarrage auto, instance unique, heartbeat + reprise | ✅ On peut suivre son temps au clavier | 4–5 j |
| **2. Vues calendrier** ✅ | Jour, Semaine et navigation dans l'historique, couleurs, totaux par jour et par période, ventilation par activité, créneau en cours en temps réel, découpage à minuit | Consultation complète | 3 j |
| **3. Modification** ✅ | Fenêtre d'édition, glisser-déposer et redimensionnement, création manuelle, scission, suppression, contrôle des chevauchements, annulation | Correction des oublis directement dans le calendrier | 3 j |
| **4. Tableau et export** ✅ | Vue tableau filtrable et regroupable, sous-totaux, modification, export CSV et Excel | Récapitulatifs pour les rapports et imputations | 2 j |
| **5. Personnalisation** ✅ | Écran Paramètres : raccourcis personnalisables (capture + conflits), raccourcis internes, catalogue des activités (favoris, ordre, couleurs, archivage, fusion), URL JIRA | Outil adapté à chacun | 2–3 j |
| **6. Finitions** ✅ | Détection du verrouillage et de l'inactivité, sauvegardes automatiques, thème clair/sombre, notifications, page « À propos », documentation utilisateur | Version 1.0 | 2–3 j |
| **7. Envoi vers JIRA** ✅ | Connexion à JIRA Cloud (e-mail + jeton dans le coffre Windows, test), tickets associés à une activité ou à un créneau, onglet récapitulatif, envoi, mise à jour et suppression des worklogs (§5.8) | Les temps arrivent dans JIRA sans ressaisie | 3–4 j |
| **8. Rappels d'envoi** | Rappels au choix (début ou fin de journée, début ou fin de semaine) des créneaux non envoyés | Plus d'oubli d'imputation | 1 j |

**Total estimé : environ 17 à 20 jours de développement** pour une version 1.0 complète. Le lot 1 seul (environ 1 semaine) suffit déjà à remplacer un tableur.

### Évolutions possibles (après la 1.0)

- Objectif d'heures quotidien ou hebdomadaire avec jauge.
- Synchronisation entre plusieurs postes (dossier OneDrive ou serveur).
- Graphiques (répartition par projet JIRA, par semaine).

---

## 7. Stratégie de tests

- **Cœur Rust** : tests unitaires sur les règles (une seule saisie en cours, switch atomique, découpage à minuit, heure d'été, chevauchements, calcul des totaux).
- **Interface** : Vitest + Testing Library pour les composants (lanceur, totaux, formulaire d'édition).
- **Bout en bout** : WebdriverIO + `tauri-driver` sur la CI Windows pour les parcours clés (démarrer, basculer, arrêter, modifier).
- **Recette manuelle** sous Windows 11 : démarrage avec la session, raccourcis globaux, sortie de veille, plantage simulé.

---

## 8. Risques et points d'attention

| Risque | Mesure |
|--------|--------|
| Raccourci global déjà utilisé par une autre application | Détection à l'enregistrement, message clair, choix d'un autre raccourci |
| SmartScreen bloque un installateur non signé | Acceptable pour un usage personnel (« Exécuter quand même ») ; certificat de signature de code si diffusion en équipe |
| WebView2 absent | Présent par défaut sur Windows 11 ; l'installateur Tauri peut l'embarquer au besoin |
| Oubli d'arrêter une activité (soir, week-end) | Heartbeat + verrouillage + rappel facultatif (« Toujours sur X depuis 3 h ? ») : réalisés au lot 6 |
| Politique de l'entreprise (installation de logiciels, données) | Données 100 % locales, installation par utilisateur sans droits administrateur |

---

## 9. Variante .NET (si option B2 choisie)

| Brique | Équivalent .NET |
|--------|-----------------|
| Interface | WPF (.NET 8) + MVVM (CommunityToolkit.Mvvm) |
| Calendrier | Contrôle maison (grille horaire sur un Canvas) ou Syncfusion Scheduler (licence Community gratuite sous conditions) |
| Tableau | `DataGrid` WPF |
| Base de données | SQLite via Microsoft.Data.Sqlite + Dapper, ou EF Core |
| Raccourcis globaux | `RegisterHotKey` (P/Invoke) ou NHotkey |
| Zone de notification | H.NotifyIcon.Wpf |
| Démarrage auto | Clé de registre `HKCU\…\Run` |
| Installateur | MSIX ou Inno Setup / WiX |

Le lot 2 (calendrier) demande environ 2 à 3 jours de plus si le contrôle est développé sur mesure.

---

## 10. Décisions prises (17/12/2026)

| # | Question | Décision |
|---|----------|----------|
| Q1 | Besoin B8 « Affichage de l'ensemble des ac… » | **Catalogue de toutes les activités**, comme décrit au §5.4 |
| Q2 | Description ou note | La **description** reste attachée à l'activité (C1) et chaque **créneau** a sa propre **note** facultative (champ `time_entry.note`) |
| Q3 | Technologie | **Tauri 2 + React/TypeScript + SQLite** (option B1) |
| Q4 | JIRA | **Lien vers le ticket uniquement** pour l'instant. L'envoi des worklogs reste une évolution possible |
| Q5 | Arrondis | **Aucun arrondi** : les durées sont affichées et exportées à la minute près |
| Q6 | Pauses | **Pas d'activité « Pause » spéciale** : une pause est simplement une absence d'activité en cours |
| Q7 | Multi-postes | Non tranché. Hypothèse retenue : **un seul PC**, données locales |
| Q8 | Envoi des worklogs (31/12/2026) | Oui, vers **JIRA Cloud** (lots 7 et 8, §5.8) : cette décision complète Q4 |
| Q9 | Granularité | **Un worklog par créneau** |
| Q10 | Activités sans ticket | **Hors JIRA par défaut** ; association manuelle à un ticket, pour l'activité entière ou pour un seul créneau, au choix |
| Q11 | Rappels | Au choix : **fin de journée**, **fin de semaine**, **début de journée**, **début de semaine** |
