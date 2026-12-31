# Guide d'utilisation de TimeTracking

TimeTracking suit le temps passé sur vos activités de travail : tickets JIRA ou tâches génériques (« Gestion mail », « Réunion d'équipe »…). Il se pilote surtout au clavier et reste discrètement dans la zone de notification de Windows.

**Sommaire**

1. [Installation et premiers pas](#1-installation-et-premiers-pas)
2. [Démarrer, changer et arrêter une activité](#2-démarrer-changer-et-arrêter-une-activité)
3. [Calendrier](#3-calendrier)
4. [Corriger les créneaux](#4-corriger-les-créneaux)
5. [Tableau et export](#5-tableau-et-export)
6. [Catalogue des activités](#6-catalogue-des-activités)
7. [Envoi des temps vers JIRA](#7-envoi-des-temps-vers-jira)
8. [Absences, veille et oublis](#8-absences-veille-et-oublis)
9. [Notifications et rappels](#9-notifications-et-rappels)
10. [Sauvegardes](#10-sauvegardes)
11. [Réglages](#11-réglages)
12. [Tous les raccourcis](#12-tous-les-raccourcis)
13. [Données et dépannage](#13-données-et-dépannage)

---

## 1. Installation et premiers pas

- Lancez l'installateur `TimeTracking_…_x64-setup.exe` (installation pour votre compte, sans droits administrateur) ou le `.msi`. Si SmartScreen affiche « Windows a protégé votre ordinateur », cliquez sur « Informations complémentaires » puis « Exécuter quand même » : l'installateur n'est pas signé.
- Au premier lancement, TimeTracking s'ajoute au **démarrage de Windows**. Il démarre alors réduit dans la zone de notification. Ce comportement se désactive dans Réglages.
- L'application vit dans la **zone de notification**, près de l'horloge (au besoin, cliquez sur `^` pour afficher les icônes cachées). Fermer la fenêtre la masque seulement. Pour quitter, utilisez « Quitter » dans le menu de l'icône (clic droit).
- Relancer TimeTracking alors qu'il tourne déjà ramène simplement sa fenêtre au premier plan.

Vocabulaire :

- une **activité** est ce sur quoi vous travaillez. Elle a un nom obligatoire (une référence JIRA comme `IVLIS-123` y est reconnue), une description facultative et une couleur ;
- un **créneau** est une période passée sur une activité, du début à la fin. Il peut porter une **note** (« revue avec l'équipe produit »). Une seule activité est en cours à la fois : en démarrer une arrête la précédente.

## 2. Démarrer, changer et arrêter une activité

### Le lanceur

`Ctrl+Alt+Espace`, depuis n'importe quelle application, ouvre le lanceur au centre de l'écran.

- Champ vide : il affiche les **favoris** (numérotés de 1 à 9), puis les **dernières activités**.
- En tapant, la recherche porte sur le nom, la référence JIRA et la description.
- `↑` `↓` puis `Entrée` démarre l'activité sélectionnée.
- `Maj+Entrée` crée une **nouvelle** activité avec le texte saisi et la démarre. `Tab` permet d'abord de saisir sa description.
- `Alt+1` … `Alt+9` démarre un favori, `Ctrl+D` ajoute l'activité sélectionnée aux favoris ou l'en retire.
- `Échap` ferme le lanceur.

### Les autres moyens

- **Raccourcis globaux** : `Ctrl+Alt+S` arrête l'activité en cours, `Ctrl+Alt+R` reprend la dernière, `Ctrl+Alt+F1` … `F9` démarre le favori n° 1 à 9, `Ctrl+Alt+T` affiche la fenêtre principale.
- **Icône de la zone de notification** : son infobulle indique l'activité en cours et sa durée. Son menu propose « Arrêter », « Démarrer une activité… », les favoris, les activités récentes, « Ouvrir TimeTracking » et « Quitter ».
- **Bandeau de la fenêtre principale** : activité en cours, chronomètre, boutons « Arrêter » et « Changer d'activité… ». Le champ sous le nom saisit la note du créneau en cours.

## 3. Calendrier

L'onglet **Calendrier** affiche la journée (`J`) ou la semaine (`S`).

- Chaque en-tête de jour donne son total. Le panneau de droite donne le total de la période et la **répartition par activité** (durée et pourcentage).
- `←` `→` passent à la période précédente ou suivante, `A` revient à aujourd'hui, le champ « Aller au » saute à une date. Cliquer sur un jour de la semaine ouvre ce jour.
- Le créneau en cours s'allonge en temps réel. Un créneau qui passe minuit compte pour chacun des deux jours.

## 4. Corriger les créneaux

Dans le calendrier :

- glisser un créneau le déplace, tirer son bord haut ou bas change le début ou la fin (par pas de 5 minutes) ;
- glisser sur une zone vide, le bouton « + Créneau » ou la touche `N` saisit un créneau oublié ;
- cliquer sur un créneau (ou `Entrée` quand il a le focus) ouvre la fenêtre d'édition : activité (recherche ou création), jour, heures, note, **Supprimer**, **Scinder…**. Le créneau en cours s'y modifie aussi : décocher « En cours » l'arrête à l'heure de fin indiquée ;
- `Suppr` sur un créneau qui a le focus le supprime.

Deux créneaux ne peuvent pas se chevaucher. Si une modification en créerait un, TimeTracking liste les créneaux en cause et propose de les **ajuster** : un voisin recouvert est supprimé, un voisin qui englobe la saisie est coupé en deux, un voisin qui déborde est raccourci.

Chaque modification peut être annulée avec `Ctrl+Z` (jusqu'aux 50 dernières) ou avec « Annuler » dans le message affiché en bas de la fenêtre. Démarrer ou arrêter une activité vide cet historique.

## 5. Tableau et export

L'onglet **Tableau** (`T`) liste les créneaux d'une période : cette semaine, la semaine dernière, ce mois, le mois dernier ou des dates au choix. Chaque ligne indique sa durée, et le total est en pied de tableau.

- Le filtre (`Ctrl+F`) cherche dans le nom, la référence JIRA, la description et la note, sans tenir compte des accents ni de la casse. `Échap` le vide.
- « Regrouper » par activité ou par jour affiche des sous-totaux et la part de chaque groupe. Un clic sur l'en-tête Date, Durée ou Activité trie la liste.
- Cliquer sur une ligne (ou `Entrée`) ouvre la fenêtre d'édition. `Suppr` supprime la ligne, `↑` `↓` passent d'une ligne à l'autre, `N` saisit un créneau, `Ctrl+Z` annule.
- **Exporter CSV** produit un fichier qui s'ouvre directement dans Excel (séparateur `;`). **Exporter Excel** produit un classeur `.xlsx` avec trois feuilles : les créneaux, le total par activité et le total par jour. Seuls les créneaux filtrés sont exportés. Le bouton « Ouvrir » du message ouvre le fichier enregistré.

Les durées ne sont jamais arrondies : elles sont affichées et exportées à la minute près.

## 6. Catalogue des activités

L'onglet **Activités** (`C`) liste toutes les activités avec leur temps total, leur nombre de créneaux et leur dernière utilisation. On peut trier par nom, temps ou date, et chercher (`Ctrl+F`).

- ☆ / ★ ajoute une activité aux favoris ou l'en retire. Le panneau « Favoris » fixe leur ordre (boutons ↑ ↓, ou `Alt+↑` `Alt+↓`), qui détermine les raccourcis `Ctrl+Alt+F1` … `F9` et `Alt+1` … `Alt+9` dans le lanceur.
- « Modifier… » change le nom (la référence JIRA est recalculée), la description, le ticket JIRA sur lequel envoyer ses temps (section 7) et la couleur : automatique, une des huit teintes de la palette ou une couleur libre.
- « Fusionner… » regroupe des doublons : leurs créneaux sont rattachés à l'activité choisie, puis ils sont supprimés. Cette opération ne peut pas être annulée.
- « Archiver » retire une activité du lanceur, des favoris et de la recherche, sans toucher à ses créneaux. « Afficher les archivées » permet de les retrouver.
- « Supprimer » n'est proposé que pour une activité sans aucun créneau (une faute de frappe, par exemple).

## 7. Envoi des temps vers JIRA

TimeTracking peut envoyer vos temps dans **JIRA Cloud** (`…atlassian.net`), sous forme de **worklogs** : un par créneau terminé, avec son heure de début, sa durée exacte et sa note en commentaire. Rien n'est envoyé sans votre action.

### Configurer le compte (une seule fois)

Dans **Réglages › JIRA** :

1. l'**adresse du site**, par exemple `https://entreprise.atlassian.net` ;
2. votre **adresse e-mail Atlassian** ;
3. un **jeton d'API** : le lien « créer un jeton d'API » ouvre la page de votre compte Atlassian où le créer, puis collez-le et cliquez sur « Enregistrer ». Il est rangé dans le Gestionnaire d'identification Windows, jamais dans les données ni dans les sauvegardes de TimeTracking, et n'est plus réaffiché. « Oublier le jeton » le supprime.

« Tester la connexion » vérifie le tout et affiche le nom du compte.

### Sur quel ticket part le temps d'un créneau ?

Dans cet ordre :

1. le ticket **associé à ce créneau** ;
2. sinon, le ticket **associé à son activité** ;
3. sinon, la **référence dans le nom** de l'activité (`IVLIS-123 export PDF` → `IVLIS-123`).

Une activité sans ticket (« Support client V2 », « Gestion mail »…) reste **hors JIRA**. Pour envoyer ses temps, associez-lui un ticket :

- pour **toute l'activité** (tous ses créneaux, passés et à venir) : « Modifier… » dans le catalogue, champ « Ticket JIRA pour l'envoi des temps » ;
- pour **un seul créneau** : champ « Ticket JIRA de ce créneau » de la fenêtre d'édition. `Ctrl+Z` annule ;
- ou directement depuis l'onglet JIRA, bouton « Associer un ticket… » d'une ligne, qui propose les deux.

### L'onglet JIRA

Il liste, jour par jour, les créneaux de la période choisie (aujourd'hui, cette semaine, la semaine dernière, ce mois ou une période personnalisée) avec leur état :

| État | Signification | À l'envoi |
| --- | --- | --- |
| **À envoyer** | jamais envoyé | le worklog est ajouté |
| **Envoyé** | identique à ce qui est dans JIRA, avec la date d'envoi | rien |
| **Modifié depuis l'envoi** | horaires, note, activité ou ticket changés après l'envoi | le worklog est mis à jour, déplacé sur le nouveau ticket, ou retiré si le créneau n'a plus de ticket |
| **Supprimé depuis l'envoi** | créneau supprimé après l'envoi | le worklog est retiré de JIRA |
| **Sans ticket** | aucun ticket : voir ci-dessus | rien |
| **Moins d'une minute** | trop court pour JIRA | rien |
| **En cours** | pas encore terminé | rien |

Les lignes qui changeront quelque chose dans JIRA sont **cochées** ; décochez celles à garder pour plus tard, puis cliquez sur **« Envoyer à JIRA »**. L'avancement s'affiche en bas ; un échec est expliqué sous sa ligne, et les autres créneaux partent quand même. Cliquer sur le nom d'une activité ouvre la fenêtre d'édition du créneau.

Bon à savoir :

- les observateurs du ticket ne reçoivent pas de courriel pour chaque worklog, et l'estimation restante du ticket est ajustée comme dans JIRA ;
- un worklog supprimé à la main dans JIRA est recréé au prochain envoi d'un créneau modifié ;
- après une restauration de sauvegarde, TimeTracking se souvient de ce qui avait été envoyé à la date de la sauvegarde.

## 8. Absences, veille et oublis

### Absence devant le PC

Quand vous quittez votre poste sans arrêter l'activité, TimeTracking s'en aperçoit :

- dès que la session est **verrouillée** (`Win+L`) ;
- ou après **10 minutes sans clavier ni souris** (durée réglable).

À votre retour, si l'absence a duré au moins cette durée, la fenêtre principale s'ouvre sur « Absence de … » :

- **Retirer ces … min** : l'activité est arrêtée au moment du départ et reprend au retour. Le temps d'absence n'est donc pas compté. `Ctrl+Z`, dans le calendrier ou le tableau, annule ce choix ;
- **Arrêter l'activité à …** : l'activité s'arrête au moment du départ ;
- **Garder ce temps** : l'absence faisait partie du travail (réunion, appel…).

La détection se désactive, ou sa durée se règle (1 à 240 minutes), dans Réglages › Absences.

### PC éteint, mis en veille, application fermée

Si une activité est restée en cours alors que TimeTracking ne tournait plus, il propose au retour de l'arrêter à l'heure du dernier signe de vie (relevé chaque minute), à une autre heure, ou de la garder en cours.

## 9. Notifications et rappels

Deux notifications Windows facultatives, dans Réglages › Notifications :

- **Signaler chaque changement d'activité** fait hors de la fenêtre principale (raccourci global, lanceur, menu de l'icône) : « ▶ IVLIS-123 », « « Gestion mail » arrêtée après 1 h 05 ». C'est une confirmation utile quand on change d'activité au clavier sans regarder.
- **Rappeler l'activité en cours** toutes les 1 à 8 heures : « Toujours sur « IVLIS-123 » ? ». Ce rappel aide à ne pas laisser tourner une activité terminée.

Si aucune notification n'apparaît, vérifiez dans Windows (Paramètres › Système › Notifications) que celles de TimeTracking sont autorisées et que le mode « Ne pas déranger » est désactivé.

## 10. Sauvegardes

- Une **copie quotidienne** des données est faite automatiquement dans le dossier des sauvegardes (`%APPDATA%\app.timetracking.desktop\backups`). Les 14 dernières sont conservées (réglable de 1 à 365).
- **Sauvegarder maintenant…** enregistre une copie où vous voulez, par exemple sur un disque réseau ou OneDrive.
- **Restaurer…**, sur une sauvegarde de la liste, ou **Restaurer depuis un fichier…** remplace toutes les données (créneaux, activités, réglages) par celles de la sauvegarde. Une copie des données actuelles est faite juste avant (`avant-restauration-….db` dans le dossier des sauvegardes) : une restauration faite par erreur se rattrape donc en restaurant cette copie.
- **Ouvrir le dossier** affiche les sauvegardes dans l'Explorateur.

Pour changer de PC : sur l'ancien, « Sauvegarder maintenant… » ; sur le nouveau, après installation, « Restaurer depuis un fichier… ».

## 11. Réglages

- **Apparence** : thème comme Windows, clair ou sombre.
- **Absences** et **Notifications** : voir les sections 8 et 9.
- **Démarrage** : lancer TimeTracking avec Windows, réduit dans la zone de notification.
- **Raccourcis clavier globaux** : « Modifier », puis tapez la nouvelle combinaison (`Échap` annule). Elle doit comporter Ctrl, Alt ou Win, sauf pour les touches F1 à F24. Les raccourcis existants sont suspendus pendant la saisie. Une combinaison déjà attribuée à une autre action est refusée. Si Windows la refuse parce qu'une autre application l'utilise, l'ancienne est conservée et un message invite à en choisir une autre. « Par défaut » rétablit la combinaison d'origine, « Désactiver » supprime le raccourci.
  > Sur un clavier AZERTY, `Ctrl+Alt` équivaut à `AltGr` : `Ctrl+Alt+chiffre` empêcherait de taper `~ # { [ | \ ^ @ ]`. Ces combinaisons sont acceptées, avec un avertissement.
- **Touches de la fenêtre principale** (`J`, `S`, `A`, `←` `→`, `T`, `C`, `N`, `Suppr`, `Ctrl+Z`, `Ctrl+F`) : même principe. `Entrée`, `Échap`, `Tab` et `↑` `↓` gardent leur rôle dans les listes et les dialogues. Ces touches ne s'appliquent pas pendant la saisie dans un champ.
- **JIRA** : avec l'adresse du site (par exemple `https://entreprise.atlassian.net`), les références comme `IVLIS-123` deviennent des liens qui ouvrent le ticket dans le navigateur (bandeau, tableau, catalogue, répartition du calendrier). L'adresse e-mail et le jeton d'API servent à l'envoi des temps (voir la section 7).
- **Sauvegardes** : voir la section 10.
- **À propos** : version, dossiers des données et des journaux (bouton « Ouvrir »).

## 12. Tous les raccourcis

Valeurs par défaut, modifiables dans Réglages.

| Raccourci global            | Action                            |
| --------------------------- | --------------------------------- |
| `Ctrl+Alt+Espace`           | Ouvrir ou fermer le lanceur       |
| `Ctrl+Alt+S`                | Arrêter l'activité en cours       |
| `Ctrl+Alt+R`                | Reprendre la dernière activité    |
| `Ctrl+Alt+F1` … `F9`        | Démarrer le favori n° 1 à 9       |
| `Ctrl+Alt+T`                | Afficher la fenêtre principale    |

| Fenêtre principale | Action                                         |
| ------------------ | ---------------------------------------------- |
| `J` / `S`          | Calendrier, vue Jour / Semaine                 |
| `←` / `→`          | Période précédente / suivante                  |
| `A`                | Revenir à aujourd'hui                          |
| `T`                | Tableau                                        |
| `C`                | Catalogue des activités                        |
| `N`                | Saisir un créneau                              |
| `Suppr`            | Supprimer le créneau sélectionné               |
| `Ctrl+Z`           | Annuler la dernière modification               |
| `Ctrl+F`           | Rechercher (tableau, catalogue)                |

| Lanceur               | Action                                              |
| --------------------- | --------------------------------------------------- |
| `↑` `↓` puis `Entrée` | Démarrer l'activité sélectionnée                    |
| `Maj+Entrée`          | Créer et démarrer une activité avec le texte saisi  |
| `Tab`                 | Saisir la description de la nouvelle activité       |
| `Alt+1` … `Alt+9`     | Démarrer un favori                                  |
| `Ctrl+D`              | Ajouter aux favoris ou en retirer                   |
| `Échap`               | Fermer                                              |

## 13. Données et dépannage

| Élément              | Emplacement                                             |
| -------------------- | ------------------------------------------------------- |
| Base de données      | `%APPDATA%\app.timetracking.desktop\timetracking.db`    |
| Sauvegardes          | `%APPDATA%\app.timetracking.desktop\backups`            |
| Journaux             | `%LOCALAPPDATA%\app.timetracking.desktop\logs`          |

Les données restent sur ce PC. TimeTracking ne se connecte à Internet que lorsque vous le demandez, pour envoyer vos temps à JIRA (section 7) ou tester la connexion. Les liens JIRA s'ouvrent simplement dans votre navigateur.

**L'envoi vers JIRA échoue.** Le message s'affiche sous la ligne concernée. « JIRA refuse l'adresse e-mail ou le jeton » : vérifiez l'adresse e-mail Atlassian et créez un nouveau jeton (les jetons expirent). « Ticket introuvable » : le ticket n'existe pas ou vous n'y avez pas accès. « Vous n'avez pas le droit de saisir du temps » : la saisie du temps n'est pas permise sur ce projet. Après correction, il suffit de renvoyer : rien n'est envoyé deux fois.

**Un raccourci global ne fonctionne pas.** Réglages › Raccourcis clavier globaux indique pour chacun « actif » ou l'erreur rencontrée. Une autre application utilise sans doute la combinaison : choisissez-en une autre.

**L'icône n'apparaît pas près de l'horloge.** Elle est peut-être dans les icônes cachées (`^`). Pour l'afficher en permanence : Paramètres Windows › Personnalisation › Barre des tâches › Autres icônes de la barre d'état système.

**Une absence n'a pas été proposée.** Vérifiez que l'option est cochée dans Réglages › Absences et que l'absence a duré au moins la durée réglée. Une activité démarrée pendant l'absence n'est pas concernée. Après une mise en veille, c'est la fenêtre « Activité restée en cours » qui s'affiche.

**Signaler un problème.** Réglages › À propos › Journaux › « Ouvrir » : joignez le fichier journal à votre signalement, avec la version affichée.
