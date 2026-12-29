/**
 * The app around the terminal (#985): which editor a file opens in, which app a web address opens in
 * (#1003), starting at login, and the Dock icon, with the picture it has (#1020). Each row draws what
 * the host answered and never what was asked for: macOS can refuse the login item, and Tervin refuses
 * to hide the Dock icon while there is no other way back.
 */

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { OnOff, SettingsNote } from "../../design/tervin/Settings";
import * as api from "../../lib/api";
import { describeError } from "../../lib/store";
import { t } from "../../lib/strings";
import { SettingRow, SettingsButton } from "./controls";

/** Read again whenever the window is come back to, and replaced by the answer to each change. */
function useHostAnswer<T>(read: () => Promise<T>) {
  const [value, setValue] = useState<T | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // The last question asked, and the last one answered: a slower, earlier answer is dropped.
  const asked = useRef(0);
  const answered = useRef(0);
  const ask = (answer: Promise<T>) => {
    const mine = ++asked.current;
    const ifLast = <A,>(set: (got: A) => void) => (got: A) => {
      if (mine !== asked.current) return;
      answered.current = mine;
      set(got);
    };
    answer.then(ifLast(setValue), ifLast((e) => setProblem(describeError(e))));
  };
  const take = (answer: Promise<T>) => {
    setProblem(null);
    ask(answer);
  };
  useEffect(() => {
    take(read());
    // A login item is approved, and an editor installed, outside Tervin. Not while a change is
    // still out, whose answer this would drop, and what went wrong before stays on screen.
    const again = () => {
      if (answered.current === asked.current) ask(read());
    };
    window.addEventListener("focus", again);
    // A saved `settings.toml` moves these rows under this page.
    const heard = api.on("config://reloaded", again);
    return () => {
      window.removeEventListener("focus", again);
      void heard.then((stop) => stop(), () => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return { value, problem, take };
}

function Problem({ children }: { children: ReactNode }) {
  return <p role="alert" className="m-0 pb-3 text-xs text-destructive">{children}</p>;
}

/** `editor.rs`'s words for its two choices that are no known editor. */
const PANEL = "tervin";
const OWN = "own";

/** Read again after the change, so what is drawn is what is stored. */
const choose = (choice: string, command: string | null) =>
  api.editorChoose(choice, command).then(() => api.editorsList());

function EditorRows() {
  const { value, problem, take } = useHostAnswer(api.editorsList);
  // Null until the person asks for a command of their own, and then what they have typed.
  const [typed, setTyped] = useState<string | null>(null);
  const editors = value?.editors ?? [];
  const found = editors.filter((e) => e.path !== null);
  const chosen = editors.find((e) => e.id === value?.choice);
  const missing = editors.filter((e) => e.path === null && e.unproven === null);
  const unproven = editors.filter((e) => e.unproven !== null);
  const shown = typed !== null ? OWN : (value?.choice ?? PANEL);
  const options = [
    { id: PANEL, name: t("settings.app.editor.panel") },
    ...found,
    // Kept in the list, so that the box never names another editor than the one in force.
    ...(chosen && chosen.path === null ? [chosen] : []),
    { id: OWN, name: t("settings.app.editor.own") },
  ];
  const command = typed ?? value?.command ?? "";
  return (
    <>
      <SettingRow label={t("settings.app.editor")} why={t("settings.app.editor.line")} testId="settings-editor">
        {value && <Select
          items={options.map((o) => ({ value: o.id, label: o.name }))}
          value={shown}
          onValueChange={(next) => {
            if (next === OWN) return setTyped(value?.command ?? "");
            setTyped(null);
            take(choose(next as string, null));
          }}
        >
          <SelectTrigger size="sm" className="min-w-44" aria-label={t("settings.app.editor")} data-testid="settings-editor-choice">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {options.map((o) => (
              <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>}
      </SettingRow>
      {shown === OWN && (
        <SettingRow label={t("settings.app.editor.command")} why={t("settings.app.editor.command.line")}>
          <Input
            aria-label={t("settings.app.editor.command")}
            data-testid="settings-editor-command"
            spellCheck={false}
            className="w-64 font-mono"
            value={command}
            onChange={(event) => setTyped(event.target.value)}
          />
          <SettingsButton
            variant="ghost"
            size="inline"
            testId="settings-editor-save"
            onClick={() => take(choose(OWN, command).then((now) => (setTyped(null), now)))}
          >
            {t("settings.app.editor.save")}
          </SettingsButton>
        </SettingRow>
      )}
      {problem && <Problem>{problem}</Problem>}
      {chosen && chosen.path === null && !chosen.unproven && (
        <SettingsNote testId="settings-editor-gone">{t("settings.app.editor.gone", { name: chosen.name })}</SettingsNote>
      )}
      {missing.length > 0 && (
        <SettingsNote testId="settings-editor-missing">
          {t("settings.app.editor.missing", { names: missing.map((e) => e.name).join(", ") })}
        </SettingsNote>
      )}
      {unproven.length > 0 && (
        <SettingsNote testId="settings-editor-unproven">
          {t("settings.app.editor.unproven", {
            names: unproven.map((e) => e.name).join(", "),
            reason: unproven[0]!.unproven ?? "",
          })}
        </SettingsNote>
      )}
    </>
  );
}

function WebLinkRows() {
  const { value, problem, take } = useHostAnswer(api.webLinkRules);
  const [site, setSite] = useState("");
  // Null is a person who chose no app: what they typed stays, and so do the rules.
  const add = () =>
    take(api.webLinkRuleChoose(site).then((now) => (now ? (setSite(""), now) : api.webLinkRules())));
  return (
    <>
      <SettingRow label={t("settings.app.web")} why={t("settings.app.web.line")} testId="settings-web">
        <Input
          aria-label={t("settings.app.web.site")}
          data-testid="settings-web-site"
          spellCheck={false}
          placeholder="github.com"
          className="w-64 font-mono"
          value={site}
          onChange={(event) => setSite(event.target.value)}
        />
        <SettingsButton variant="ghost" size="inline" testId="settings-web-add" onClick={add}>
          {t("settings.app.web.add")}
        </SettingsButton>
      </SettingRow>
      {value?.map((rule) => (
        <SettingRow
          key={rule.site}
          label={rule.site}
          why={t(rule.found ? "settings.app.web.opens" : "settings.app.web.gone", { name: rule.name, app: rule.app })}
          testId="settings-web-rule"
        >
          <SettingsButton
            variant="ghost"
            size="inline"
            testId="settings-web-remove"
            label={t("settings.app.web.removeWhat", { site: rule.site })}
            onClick={() => take(api.webLinkRuleRemove(rule.site))}
          >
            {t("settings.app.web.remove")}
          </SettingsButton>
        </SettingRow>
      ))}
      {problem && <Problem>{problem}</Problem>}
    </>
  );
}

function LoginRow() {
  const { value, problem, take } = useHostAnswer(api.loginItem);
  return (
    <>
      <SettingRow label={t("settings.app.login")} why={t("settings.app.login.line")} testId="settings-login">
        {value?.available && (
          <OnOff
            label={t("settings.app.login")}
            testId="settings-login-switch"
            checked={value.on}
            onChange={(on) => take(api.loginItem(on))}
          />
        )}
      </SettingRow>
      {value?.said && <SettingsNote testId="settings-login-said">{value.said}</SettingsNote>}
      {problem && <Problem>{problem}</Problem>}
    </>
  );
}

function DockRow() {
  const { value, problem, take } = useHostAnswer(api.dockIcon);
  return (
    <>
      <SettingRow label={t("settings.app.dock")} why={t("settings.app.dock.line")} testId="settings-dock">
        {/* While it is refused only the way back is offered: showing the icon again. */}
        {value && (!value.refused || value.hidden) && (
          <OnOff
            label={t("settings.app.dock")}
            testId="settings-dock-switch"
            checked={value.hidden}
            onChange={(hidden) => take(api.dockIcon(hidden))}
          />
        )}
        {value?.wanted && !value.hidden && (
          <SettingsButton variant="ghost" size="inline" testId="settings-dock-keep" onClick={() => take(api.dockIcon(false))}>
            {t("settings.app.dock.keep")}
          </SettingsButton>
        )}
      </SettingRow>
      {value?.wanted && !value.hidden && (
        <SettingsNote testId="settings-dock-stored">{t("settings.app.dock.stored")}</SettingsNote>
      )}
      {value?.refused && <SettingsNote testId="settings-dock-refused">{value.refused}</SettingsNote>}
      {problem && <Problem>{problem}</Problem>}
    </>
  );
}

function IconRow() {
  const { value, problem, take } = useHostAnswer(api.appIcon);
  return (
    <>
      <SettingRow label={t("settings.app.icon")} why={t("settings.app.icon.line")} testId="settings-icon">
        {value && (
          <ToggleGroup
            aria-label={t("settings.app.icon")}
            value={[value.choice]}
            onValueChange={(next) => {
              // A press on the chosen one would empty the group; a choice of one stays chosen.
              const picked = next[0] as api.AppIconName | undefined;
              if (picked !== undefined && picked !== value.choice) take(api.appIcon(picked));
            }}
          >
            {value.pictures.map(([name, picture]) => (
              <ToggleGroupItem key={name} value={name} data-testid={`settings-icon-${name}`} className="h-auto flex-col gap-1 px-2 py-1.5 text-xs">
                <img src={picture} alt="" width={48} height={48} />
                {t(`settings.app.icon.${name}`)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        )}
      </SettingRow>
      {problem && <Problem>{problem}</Problem>}
    </>
  );
}

export function AppRows() {
  return (
    <>
      <EditorRows />
      <WebLinkRows />
      <LoginRow />
      <DockRow />
      <IconRow />
    </>
  );
}
