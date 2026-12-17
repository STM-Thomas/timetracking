import { invoke } from "@tauri-apps/api/core";

/**
 * Point d'entrée unique vers les commandes du cœur Rust.
 * Chaque commande exposée par `src-tauri` a ici sa fonction typée,
 * ce qui permet de la simuler facilement dans les tests.
 */
export interface AppInfo {
  version: string;
}

export function getAppInfo(): Promise<AppInfo> {
  return invoke<AppInfo>("app_info");
}
