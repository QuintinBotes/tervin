/**
 * A picture on its way to an agent (#979): what a paste or a drop holds, and whether the runtime
 * the prompt goes to takes one. The person's paste or drop is what stages it, and it is drawn
 * beside the prompt before that goes.
 */

import * as api from "./api";
import { describeError, useWorkspace } from "./store";
import { t } from "./strings";

/**
 * The most one attached picture holds. Anthropic's API takes 5 MB of base64 for one image, which
 * is this many bytes, and a picture over it would be refused after it had left.
 */
const MAX_ATTACHED_IMAGE = 3_750_000;

/** The host's own bound on a picture for a pane (`terminal_image::MAX_BYTES`), asked before it is sent there. */
export const MAX_PANE_IMAGE = 20 * 1024 * 1024;

export interface AttachedImage extends Record<string, unknown> {
  kind: "image";
  media_type: string;
  /** Base64. */
  data: string;
}

const say = (text: string) => useWorkspace.getState().pushNotice(text);

/** How many bytes base64 text stands for. */
export const imageBytes = (data: string): number => Math.floor((data.replace(/=+$/, "").length * 3) / 4);

/**
 * The picture a paste holds, or null where the paste is text: what a spreadsheet or Finder copies
 * is both, and the text is what a paste into a text box has always meant.
 */
export function clipboardImage(data: DataTransfer | null): File | null {
  if (!data || data.getData("text/plain") !== "") return null;
  const files = Array.from(data.files ?? []).filter((file) => file.type.startsWith("image/"));
  return files.find((file) => file.type === "image/png" || file.type === "image/jpeg") ?? files[0] ?? null;
}

/** A picture's bytes in base64. Throws the sentence to say where it is not a PNG or JPEG, or is too large. */
export async function readImage(file: Blob, most: number): Promise<AttachedImage> {
  if (file.size > most) throw new Error(tooLarge(most));
  const bytes = new Uint8Array(await file.arrayBuffer());
  // By the bytes and not the name they came under, which is what a provider reads too.
  const starts = (magic: number[]) => magic.every((byte, i) => bytes[i] === byte);
  const media_type = starts([0x89, 0x50, 0x4e, 0x47]) ? "image/png" : starts([0xff, 0xd8, 0xff]) ? "image/jpeg" : null;
  if (media_type === null) throw new Error(t("picture.kind"));
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^[^,]*,/, ""));
    reader.onerror = () => reject(reader.error ?? new Error(t("picture.kind")));
    reader.readAsDataURL(file);
  });
  return drawn({ kind: "image", media_type, data });
}

/** The picture, once this window has decoded all of it: what is sent is what the person could look at. */
async function drawn(picture: AttachedImage): Promise<AttachedImage> {
  const image = new Image();
  image.src = `data:${picture.media_type};base64,${picture.data}`;
  await image.decode().catch(() => {
    throw new Error(t("picture.damaged"));
  });
  return picture;
}

/** Stage a picture that took a moment to read, if the prompt it was meant for is still the one on screen. */
function stage(picture: AttachedImage, meantFor: string | null, paneThread?: string): void {
  const s = useWorkspace.getState();
  if (paneThread !== undefined) s.stageAttachment(picture, paneThread);
  else if (s.activeThreadId === meantFor) s.stageAttachment(picture);
  else say(t("picture.moved"));
}

const tooLarge = (most: number) => t("picture.large", { most: (most / 1_000_000).toFixed(2).replace(/\.?0+$/, "") });

/** What the runtime a prompt goes to says of images: its Thread's own answer, or its adapter's before one starts. */
export function imageLevel(
  to: { runtimeId: string; capabilities: api.Capabilities | null } | null,
  runtimeId: string | undefined,
): api.CapabilityLevel | undefined {
  const runtime = to?.runtimeId ?? runtimeId;
  return (
    to?.capabilities?.image_input ??
    (runtime === undefined ? undefined : useWorkspace.getState().agents?.image_input?.[runtime])
  );
}

/** Why a picture cannot go with this prompt, or null where it can. Not knowing is a reason. */
export function imageRefusal(level: api.CapabilityLevel | undefined): string | null {
  if (level?.level === "supported" || level?.level === "partial") return null;
  return level?.level === "unsupported" ? t("picture.refused", { reason: level.reason }) : t("picture.unknown");
}

/**
 * Take a paste into a composer that holds a picture. False leaves the paste to the text box.
 * `paneThread` is the Thread of a box in a conversation pane, which is its own whatever is selected.
 */
export function pasteImage(data: DataTransfer | null, refusal: string | null, paneThread?: string): boolean {
  const file = clipboardImage(data);
  if (!file) return false;
  if (refusal !== null) say(refusal);
  else {
    const meantFor = useWorkspace.getState().activeThreadId;
    readImage(file, MAX_ATTACHED_IMAGE).then(
      (picture) => stage(picture, meantFor, paneThread),
      (e: unknown) => say(describeError(e)),
    );
  }
  return true;
}

/**
 * Stage the pictures among some dropped files, and hand the rest to `insert`, which writes their
 * paths. A picture that cannot be attached is a path as well, and why is said.
 */
export async function dropImages(
  paths: string[],
  refusal: string | null,
  insert: (paths: string[]) => void,
  paneThread?: string,
): Promise<void> {
  const meantFor = useWorkspace.getState().activeThreadId;
  const isPicture = (path: string) => /\.(png|jpe?g)$/i.test(path);
  const pictures = refusal === null ? paths.filter(isPicture) : [];
  if (refusal !== null && paths.some(isPicture)) say(`${refusal} ${t("picture.pathInstead")}`);
  const others = paths.filter((path) => !pictures.includes(path));
  if (others.length > 0) insert(others);
  for (const path of pictures) {
    try {
      const picture = await api.droppedImage(path);
      if (imageBytes(picture.data) > MAX_ATTACHED_IMAGE) throw new Error(tooLarge(MAX_ATTACHED_IMAGE));
      stage(await drawn({ kind: "image", ...picture }), meantFor, paneThread);
    } catch (e) {
      // Not into another Thread's draft.
      const here = paneThread !== undefined || useWorkspace.getState().activeThreadId === meantFor;
      say(here ? `${describeError(e)} ${t("picture.pathInstead")}` : describeError(e));
      if (here) insert([path]);
    }
  }
}
