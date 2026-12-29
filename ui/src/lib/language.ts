/**
 * Which language the interface is in, and the one place a translation is fetched (#1039).
 *
 * `strings.ts` holds the English and answers for every key; this module decides whether
 * something is laid over it. A language is a file of its own under `languages/`, imported
 * when it is in force and never otherwise: a launch in English fetches nothing.
 *
 * **A change is drawn at once and nothing is reloaded.** A reload would cost every terminal
 * its screen and every box its unsaved text. `App` reads the whole store, so moving
 * `spokenLanguage` there renders the tree again, and `useSpokenTag` is for the few places a
 * render of `App` does not reach: a `memo`, and a `useMemo` that builds sentences. What was
 * said before the change keeps its language: a notice, and a message in a Thread.
 */

import { useWorkspace } from "./store";
import { speak, spokenTag, t, type StringKey, type Translation } from "./strings";

/** What a language file exports. */
export interface LanguageFile {
  LINES: Translation;
  /** The safety sentences a speaker has read, each with `readMark`'s mark of what was read. */
  READ: { readonly [K in StringKey]?: string };
}

/** Every language there is beside English: its own name for itself, and its file. */
export const LANGUAGES = {
  af: { name: "Afrikaans", load: () => import("./languages/af") },
  bg: { name: "Български", load: () => import("./languages/bg") },
  cs: { name: "Čeština", load: () => import("./languages/cs") },
  da: { name: "Dansk", load: () => import("./languages/da") },
  de: { name: "Deutsch", load: () => import("./languages/de") },
  el: { name: "Ελληνικά", load: () => import("./languages/el") },
  es: { name: "Español", load: () => import("./languages/es") },
  et: { name: "Eesti", load: () => import("./languages/et") },
  fi: { name: "Suomi", load: () => import("./languages/fi") },
  fr: { name: "Français", load: () => import("./languages/fr") },
  ga: { name: "Gaeilge", load: () => import("./languages/ga") },
  hr: { name: "Hrvatski", load: () => import("./languages/hr") },
  hu: { name: "Magyar", load: () => import("./languages/hu") },
  it: { name: "Italiano", load: () => import("./languages/it") },
  lt: { name: "Lietuvių", load: () => import("./languages/lt") },
  lv: { name: "Latviešu", load: () => import("./languages/lv") },
  mt: { name: "Malti", load: () => import("./languages/mt") },
  nb: { name: "Norsk bokmål", load: () => import("./languages/nb") },
  nl: { name: "Nederlands", load: () => import("./languages/nl") },
  pl: { name: "Polski", load: () => import("./languages/pl") },
  pt: { name: "Português", load: () => import("./languages/pt") },
  ro: { name: "Română", load: () => import("./languages/ro") },
  sk: { name: "Slovenčina", load: () => import("./languages/sk") },
  sl: { name: "Slovenščina", load: () => import("./languages/sl") },
  sv: { name: "Svenska", load: () => import("./languages/sv") },
  uk: { name: "Українська", load: () => import("./languages/uk") },
  "zh-Hans": { name: "简体中文", load: () => import("./languages/zh-Hans") },
} satisfies Record<string, { name: string; load: () => Promise<LanguageFile> }>;

type Tag = keyof typeof LANGUAGES;

/** What Settings holds: what the Mac says, English, or one language. */
export type LanguageChoice = "system" | "en" | Tag;

const has = (tag: string): tag is Tag => Object.hasOwn(LANGUAGES, tag);

/** The Mac's first language, as the web view reports it. */
const macLanguage = (): string => navigator.language;

/** The language a choice comes to. One there is no file for, or a word that is none, is English. */
export function languageFor(choice: string, mac: string = macLanguage()): "en" | Tag {
  let wanted = choice;
  if (choice === "system") {
    wanted = mac.toLowerCase().split("-")[0]!;
    // Chinese is two scripts: a bare `zh`, `Hans`, China and Singapore read the simplified one.
    if (wanted === "zh" && /^zh(-(hans(-.*)?|cn|sg))?$/i.test(mac)) wanted = "zh-Hans";
    // macOS also reports Bokmål as `no`; Nynorsk (`nn`) has no file and stays English.
    if (wanted === "no") wanted = "nb";
  }
  return has(wanted) ? wanted : "en";
}

/** The last one asked for, so that a slow file does not land over a later choice. */
let asked = 0;

/**
 * Put a choice in force and say which language it came to. A file that did not load leaves
 * the language as it was, and the caller says so.
 */
export async function putInForce(choice: string): Promise<"en" | Tag> {
  const mine = ++asked;
  const tag = languageFor(choice);
  if (tag === spokenTag()) return tag;
  if (tag === "en") {
    speak(null);
  } else {
    const [{ LINES, READ }, { isSafety }] = await Promise.all([LANGUAGES[tag].load(), import("./languages/safety")]);
    if (mine !== asked) return languageFor(spokenTag());
    speak({ tag, lines: LINES, unread: (key) => isSafety(key) && !(key in READ) });
  }
  document.documentElement.lang = tag;
  return tag;
}

/**
 * The choice as this window last knew it. The settings are read from the host after the first
 * frame, and a window that drew English until then would change language in front of a person.
 */
const REMEMBERED = "tervin.language";

/** Before the first render: what was remembered. English costs a launch nothing but the look. */
export async function speakFirst(): Promise<void> {
  let choice = "system";
  try {
    choice = localStorage.getItem(REMEMBERED) ?? choice;
  } catch {
    // Without storage the launch follows the Mac until the settings are read.
  }
  // A file that does not load is an English window, and the settings' own read says so.
  const spokenLanguage = await putInForce(choice).catch(() => "en" as const);
  useWorkspace.setState({ spokenLanguage });
}

/**
 * From here on, follow the setting: this window's own control, another window's, and a saved
 * `settings.toml`. Every one of them puts a new appearance record in the store.
 */
export function followLanguage(): () => void {
  return useWorkspace.subscribe((now, before) => {
    if (now.appearance === before.appearance) return;
    const { language } = now.appearance;
    try {
      localStorage.setItem(REMEMBERED, language);
    } catch {
      // As above.
    }
    if (languageFor(language) === spokenTag()) return;
    void putInForce(language).then(
      (spokenLanguage) => useWorkspace.setState({ spokenLanguage }),
      (e: unknown) => now.pushNotice(t("settings.language.failed", { reason: String(e) })),
    );
  });
}

/** For what a render of `App` does not reach: a `memo`, and a `useMemo` that builds sentences. */
export const useSpokenTag = (): string => useWorkspace((s) => s.spokenLanguage);
