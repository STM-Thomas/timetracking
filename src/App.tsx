import { useEffect, useState } from "react";
import { getAppInfo, type AppInfo } from "./api";

export default function App() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getAppInfo()
      .then(setInfo)
      .catch((e: unknown) => setError(String(e)));
  }, []);

  return (
    <main className="app">
      <h1>TimeTracking</h1>
      <p className="subtitle">Suivi du temps de travail</p>
      {info && <p className="version">Version {info.version}</p>}
      {error && (
        <p className="error" role="alert">
          Cœur de l'application injoignable : {error}
        </p>
      )}
    </main>
  );
}
