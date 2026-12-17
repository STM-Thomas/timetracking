import type { MouseEvent } from "react";
import { openJira, type Activity } from "../api";
import { usePreferences } from "../preferences/context";

interface Props {
  activity: Pick<Activity, "name" | "jiraKey">;
  /**
   * Faire de la référence JIRA un lien vers le ticket, si une adresse JIRA
   * est configurée. À éviter là où un clic sur le nom a déjà un autre sens
   * (créneaux du calendrier, listes du lanceur).
   */
  link?: boolean;
}

/** Nom d'une activité, avec sa référence JIRA mise en évidence. */
export function ActivityName({ activity, link = false }: Props) {
  const { jiraBaseUrl } = usePreferences();
  const { name, jiraKey } = activity;
  const index = jiraKey ? name.indexOf(jiraKey) : -1;
  if (!jiraKey || index < 0) return <span className="activity-name">{name}</span>;

  const open = (e: MouseEvent) => {
    // Le lien ne doit ni naviguer dans la fenêtre, ni ouvrir la ligne qui le contient.
    e.preventDefault();
    e.stopPropagation();
    openJira(jiraKey).catch(() => {
      // Adresse retirée entre-temps : rien à ouvrir.
    });
  };
  const key =
    link && jiraBaseUrl ? (
      <a
        className="jira-key jira-link"
        href={`${jiraBaseUrl}/browse/${jiraKey}`}
        title={`Ouvrir ${jiraKey} dans JIRA`}
        onClick={open}
        onKeyDown={(e) => e.key === "Enter" && e.stopPropagation()}
      >
        {jiraKey}
      </a>
    ) : (
      <span className="jira-key">{jiraKey}</span>
    );
  return (
    <span className="activity-name">
      {name.slice(0, index)}
      {key}
      {name.slice(index + jiraKey.length)}
    </span>
  );
}
