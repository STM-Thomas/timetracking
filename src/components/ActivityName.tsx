import type { Activity } from "../api";

/** Nom d'une activité, avec sa référence JIRA mise en évidence. */
export function ActivityName({ activity }: { activity: Pick<Activity, "name" | "jiraKey"> }) {
  const { name, jiraKey } = activity;
  const index = jiraKey ? name.indexOf(jiraKey) : -1;
  if (!jiraKey || index < 0) return <span className="activity-name">{name}</span>;
  return (
    <span className="activity-name">
      {name.slice(0, index)}
      <span className="jira-key">{jiraKey}</span>
      {name.slice(index + jiraKey.length)}
    </span>
  );
}
