import { useSyncExternalStore } from "react";

/*
 * How Forma looks and moves: follow the computer, or what was chosen in Settings. The choice is
 * kept in this browser. `index.html` puts the theme on the page before anything is drawn, so a
 * dark page never flashes light; its few lines must agree with `themeOf`.
 */

/** Festive is the dark theme dressed for the holidays: pine, cranberry and gold, with snow. */
export const LOOKS = ["system", "light", "dark", "festive"] as const;
export type Look = (typeof LOOKS)[number];
export type Theme = "light" | "dark";

const LOOK_KEY = "forma.look";
const MOTION_KEY = "forma.motion";
const DARK = "(prefers-color-scheme: dark)";
const LESS = "(prefers-reduced-motion: reduce)";

const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const keep = (key: string, value: string | null) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Without storage it lasts until the page is closed.
  }
};

/**
 * From December 1 to January 15 Forma is festive until something else is chosen. A choice made in
 * Settings is kept, System included, so it holds through the season. `index.html` has the same
 * dates.
 */
export const inSeason = (day: Date) =>
  day.getMonth() === 11 || (day.getMonth() === 0 && day.getDate() <= 15);
export const lookOf = (kept: string | null, day: Date): Look =>
  LOOKS.find((l) => l === kept) ?? (inSeason(day) ? "festive" : "system");

const readLook = (): Look => lookOf(read(LOOK_KEY), new Date());
export const themeOf = (look: Look, darkComputer: boolean): Theme =>
  look === "dark" || look === "festive" || (look === "system" && darkComputer) ? "dark" : "light";

let look: Look = "system";
let theme: Theme = "light";
let less = false;
const listeners = new Set<() => void>();

function apply() {
  theme = themeOf(look, window.matchMedia(DARK).matches);
  const root = document.documentElement;
  root.dataset.theme = theme;
  if (look === "festive") root.dataset.festive = "";
  else delete root.dataset.festive;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute(
      "content",
      look === "festive" ? "#0f1a16" : theme === "dark" ? "#141416" : "#f6f6f3",
    );
  for (const tell of listeners) tell();
}

/** Reads what was chosen, as at the start or after it was deleted. */
export function readChoices() {
  look = readLook();
  setLess(read(MOTION_KEY) === "less");
  apply();
}

/** Reads what was chosen, and follows the computer and other tabs from here on. */
export function startLook() {
  readChoices();
  window.matchMedia(DARK).addEventListener("change", apply);
  window.addEventListener("storage", (e) => {
    if (e.key === null || e.key === LOOK_KEY || e.key === MOTION_KEY) readChoices();
  });
}

export function setLook(next: Look) {
  look = next;
  keep(LOOK_KEY, next);
  apply();
}

/** Whether things should change without moving, by the computer's setting or Forma's own. */
export const reduceMotion = () => less || window.matchMedia(LESS).matches;

export function setLessMotion(next: boolean) {
  keep(MOTION_KEY, next ? "less" : null);
  setLess(next);
  for (const tell of listeners) tell();
}

const held = new Set<CSSMediaRule>();

/** The stylesheet already says what to do with less motion; choosing it here has it always hold. */
function setLess(next: boolean) {
  if (next === less) return;
  less = next;
  if (!next) {
    for (const rule of held) rule.media.mediaText = LESS;
    held.clear();
    return;
  }
  const visit = (rules: CSSRuleList) => {
    for (const rule of rules) {
      if (rule instanceof CSSMediaRule && rule.media.mediaText === LESS) {
        rule.media.mediaText = "all";
        held.add(rule);
      }
      if ("cssRules" in rule) visit(rule.cssRules as CSSRuleList);
    }
  };
  for (const sheet of document.styleSheets) visit(sheet.cssRules);
}

const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => listeners.delete(tell);
};
export const useLook = () => useSyncExternalStore(subscribe, () => look);
export const useTheme = () => useSyncExternalStore(subscribe, () => theme);
export const useLessMotion = () => useSyncExternalStore(subscribe, () => less);
