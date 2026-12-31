import { useEffect, useId, useState, type FormEvent } from "react";
import {
  clearJiraToken,
  getJiraAccount,
  onPreferencesChanged,
  openApiTokenPage,
  setJiraAccount,
  testJira,
  type JiraAccount,
} from "../api";
import { useTauriEvent } from "../hooks/useTauriEvent";

/**
 * Compte JIRA Cloud pour l'envoi des temps : adresse e-mail Atlassian et
 * jeton d'API (rangé dans le Gestionnaire d'identification Windows, jamais
 * réaffiché), avec un test de connexion.
 */
export function JiraAccountSettings() {
  const [account, setAccount] = useState<JiraAccount | null>(null);
  const [email, setEmail] = useState("");
  const [token, setToken] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const ids = useId();

  const load = () => {
    getJiraAccount()
      .then((a) => {
        setAccount(a);
        setEmail(a.email ?? "");
      })
      .catch((e: unknown) => setMessage({ ok: false, text: String(e) }));
  };
  useEffect(load, []);
  useTauriEvent(onPreferencesChanged, load);

  const run = (action: () => Promise<string>) => {
    setBusy(true);
    setMessage(null);
    action()
      .then((text) => setMessage({ ok: true, text }))
      .catch((e: unknown) => setMessage({ ok: false, text: String(e) }))
      .finally(() => setBusy(false));
  };

  const save = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      const saved = await setJiraAccount(email, token.trim() || null);
      setAccount(saved);
      setEmail(saved.email ?? "");
      setToken("");
      return "Enregistré";
    });
  };

  const changed = email.trim() !== (account?.email ?? "") || token.trim() !== "";

  return (
    <form className="jira-account" onSubmit={save} aria-label="Compte JIRA">
      <h3>Envoi des temps (JIRA Cloud)</h3>
      <label className="field">
        <span className="field-label">Adresse e-mail Atlassian</span>
        <input
          type="email"
          autoComplete="username"
          placeholder="prenom.nom@entreprise.fr"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </label>
      <div className="field">
        <label className="field-label" htmlFor={`${ids}-token`}>
          Jeton d'API
        </label>
        <input
          id={`${ids}-token`}
          aria-describedby={`${ids}-token-hint`}
          type="password"
          autoComplete="off"
          placeholder={account?.hasToken ? "•••••••• (enregistré)" : "collez le jeton ici"}
          value={token}
          onChange={(e) => setToken(e.target.value)}
        />
        <span className="field-hint" id={`${ids}-token-hint`}>
          Créé sur votre compte Atlassian (
          <button
            type="button"
            className="link-button"
            onClick={() => void openApiTokenPage().catch(() => undefined)}
          >
            créer un jeton d'API
          </button>
          ). Il est rangé dans le Gestionnaire d'identification Windows, pas dans les données de
          TimeTracking.
        </span>
      </div>
      <div className="button-row">
        <button type="submit" disabled={busy || !changed}>
          Enregistrer
        </button>
        <button
          type="button"
          disabled={busy || !account?.baseUrl || !account.email || !account.hasToken}
          onClick={() => run(async () => `Connecté en tant que ${await testJira()}`)}
        >
          Tester la connexion
        </button>
        {account?.hasToken && (
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              run(async () => {
                setAccount(await clearJiraToken());
                return "Jeton supprimé";
              })
            }
          >
            Oublier le jeton
          </button>
        )}
      </div>
      {message && (
        <p className={message.ok ? "ok" : "error"} role={message.ok ? "status" : "alert"}>
          {message.ok ? `✓ ${message.text}` : message.text}
        </p>
      )}
    </form>
  );
}
