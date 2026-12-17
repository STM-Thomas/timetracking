import Launcher from "./launcher/Launcher";
import MainWindow from "./main-window/MainWindow";
import { PreferencesProvider } from "./preferences/PreferencesProvider";

/** Une seule page web pour deux fenêtres : le contenu dépend de la fenêtre. */
export default function App({ windowLabel }: { windowLabel: string }) {
  return (
    <PreferencesProvider>
      {windowLabel === "launcher" ? <Launcher /> : <MainWindow />}
    </PreferencesProvider>
  );
}
