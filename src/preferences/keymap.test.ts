import { describe, expect, it } from "vitest";
import {
  acceleratorOf,
  comboOf,
  DEFAULT_KEYMAP,
  formatKey,
  keyHint,
  keymapOverrides,
  keyProblem,
  matches,
  resolveKeymap,
} from "./keymap";

const key = (
  key: string,
  mods: Partial<Record<"ctrl" | "alt" | "shift" | "meta", boolean>> = {},
) => ({
  key,
  code: "",
  ctrlKey: mods.ctrl ?? false,
  altKey: mods.alt ?? false,
  shiftKey: mods.shift ?? false,
  metaKey: mods.meta ?? false,
});

describe("touches internes", () => {
  it("décrit un appui", () => {
    expect(comboOf(key("j"))).toBe("J");
    expect(comboOf(key("z", { ctrl: true }))).toBe("Ctrl+Z");
    expect(comboOf(key("Z", { ctrl: true, shift: true }))).toBe("Ctrl+Z");
    expect(comboOf(key("ArrowLeft", { shift: true }))).toBe("Shift+ArrowLeft");
    expect(comboOf(key(" "))).toBe("Space");
    expect(comboOf(key("Control", { ctrl: true }))).toBeNull();
    expect(comboOf(key("Dead"))).toBeNull();
  });

  it("reconnaît les touches par défaut et personnalisées", () => {
    expect(matches(DEFAULT_KEYMAP, "undo", key("z", { ctrl: true }))).toBe(true);
    expect(matches(DEFAULT_KEYMAP, "undo", key("z", { ctrl: true, alt: true }))).toBe(false);
    expect(matches(DEFAULT_KEYMAP, "dayView", key("J"))).toBe(true);
    expect(matches(DEFAULT_KEYMAP, "dayView", key("j", { ctrl: true }))).toBe(false);

    const keymap = resolveKeymap({ undo: "Ctrl+Y", today: null, inconnue: "X" });
    expect(matches(keymap, "undo", key("y", { ctrl: true }))).toBe(true);
    expect(matches(keymap, "undo", key("z", { ctrl: true }))).toBe(false);
    expect(matches(keymap, "today", key("a"))).toBe(false);
    expect(keymap).not.toHaveProperty("inconnue");
    expect(keymapOverrides(keymap)).toEqual({ undo: "Ctrl+Y", today: null });
    expect(keymapOverrides(DEFAULT_KEYMAP)).toEqual({});
  });

  it("refuse une touche réservée ou déjà prise", () => {
    expect(keyProblem(DEFAULT_KEYMAP, "today", "Enter")).toMatch(/réservée/);
    expect(keyProblem(DEFAULT_KEYMAP, "today", "J")).toBe(
      "J est déjà utilisée pour « Calendrier, vue Jour »",
    );
    expect(keyProblem(DEFAULT_KEYMAP, "today", "A")).toBeNull();
    expect(keyProblem(DEFAULT_KEYMAP, "today", "G")).toBeNull();
  });

  it("affiche les touches en français", () => {
    expect(formatKey("Ctrl+Alt+Space")).toBe("Ctrl+Alt+Espace");
    expect(formatKey("Shift+Delete")).toBe("Maj+Suppr");
    expect(formatKey("ArrowLeft")).toBe("←");
    expect(formatKey("Super+KeyQ")).toBe("Win+Q");
    expect(keyHint(DEFAULT_KEYMAP, "search")).toBe(" (Ctrl+F)");
    expect(keyHint({ ...DEFAULT_KEYMAP, search: null }, "search")).toBe("");
  });
});

describe("raccourcis globaux", () => {
  it("prend les lettres selon la disposition et le reste selon la position", () => {
    // AZERTY : la touche A est à l'emplacement de Q.
    expect(acceleratorOf({ ...key("a", { ctrl: true, alt: true }), code: "KeyQ" })).toBe(
      "Ctrl+Alt+A",
    );
    // AltGr+E donne « € » : la position désigne alors la lettre.
    expect(acceleratorOf({ ...key("€", { ctrl: true, alt: true }), code: "KeyE" })).toBe(
      "Ctrl+Alt+E",
    );
    // AZERTY : « & » sur la touche 1.
    expect(acceleratorOf({ ...key("&", { ctrl: true, shift: true }), code: "Digit1" })).toBe(
      "Ctrl+Shift+1",
    );
    expect(acceleratorOf({ ...key(" ", { alt: true, meta: true }), code: "Space" })).toBe(
      "Alt+Super+Space",
    );
    expect(acceleratorOf({ ...key("F5"), code: "F5" })).toBe("F5");
    expect(acceleratorOf({ ...key("Alt", { alt: true }), code: "AltLeft" })).toBeNull();
    expect(acceleratorOf({ ...key("²", { ctrl: true }), code: "IntlBackslash" })).toBeNull();
  });
});
