/**
 * A verification recipe an agent prepared with Proofmesh, under the call that prepared it (#344).
 *
 * Nothing is asked until the person opens it. The binding drawn is read from the person's own
 * Proofmesh (`proofmesh_recipe`), never from what the agent said, and the press that approves and
 * runs it names the binding's hash, so the host refuses a recipe that is not the one on screen.
 */

import { useState } from "react";
import { Button } from "@/components/ui/button";
import * as api from "@/lib/api";
import { describeError } from "@/lib/store";
import { t } from "@/lib/strings";

export function VerificationRecipe({ id }: { id: string }) {
  const [recipe, setRecipe] = useState<api.ProofmeshRecipe | null>(null);
  const [ran, setRan] = useState<api.ProofmeshRecipeRan | null>(null);
  const [busy, setBusy] = useState<"reading" | "running" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  function act<T>(kind: "reading" | "running", work: Promise<T>, done: (value: T) => void) {
    setBusy(kind);
    setProblem(null);
    void work.then(done, (error: unknown) => setProblem(describeError(error))).finally(() => setBusy(null));
  }

  if (!recipe) {
    return (
      <div className="flex flex-col gap-1 text-xs">
        <div>
          <Button variant="outline" size="xs" disabled={busy !== null} onClick={() => act("reading", api.proofmeshRecipe(id), setRecipe)}>
            {busy === "reading" ? t("recipe.reading") : t("recipe.read")}
          </Button>
        </div>
        {problem && <p className="m-0 text-destructive" role="alert">{problem}</p>}
      </div>
    );
  }

  const open = recipe.state === "prepared" && !ran;
  return (
    <div data-testid="recipe" className="flex flex-col gap-1 text-xs">
      {recipe.state === "prepared" ? <p className="m-0">{t("recipe.lead")}</p> : <p className="m-0">{t("recipe.state", { state: recipe.state })}</p>}
      <pre data-testid="recipe-binding" className="m-0 max-h-64 overflow-auto rounded border p-2 font-mono whitespace-pre-wrap [overflow-wrap:anywhere] select-text">{recipe.binding}</pre>
      <p className="m-0 text-muted-foreground">{t("recipe.expires", { at: recipe.expires_at })}</p>
      {open && (
        <>
          <p className="m-0 text-muted-foreground">{t("recipe.asYou")}</p>
          <div>
            <Button variant="outline" size="xs" disabled={busy !== null} onClick={() => act("running", api.proofmeshRecipeRun(recipe.id, recipe.binding_hash), setRan)}>
              {busy === "running" ? t("recipe.running") : t("recipe.run")}
            </Button>
          </div>
        </>
      )}
      {ran && (
        <div data-testid="recipe-ran" role="status" className="flex flex-col gap-0.5 font-mono [overflow-wrap:anywhere] select-text">
          {[...ran.approved, ...ran.ran].map((line, i) => <span key={i}>{line}</span>)}
          <span className="font-sans">{ran.exit_code === null ? t("recipe.noExit") : t("recipe.exit", { code: ran.exit_code })}</span>
          {ran.unrecorded && <span className="font-sans text-destructive">{ran.unrecorded}</span>}
        </div>
      )}
      {problem && <p className="m-0 text-destructive" role="alert">{problem}</p>}
    </div>
  );
}
