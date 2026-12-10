import type { ProtocolSeen } from "./api";
import { t } from "./strings";

/**
 * The sentence a Thread draws about its protocol, or null when there is nothing observed
 * to say. Only a version the agent answered is ever printed: a record with no
 * `negotiated` is drawn as nothing rather than as the version Tervin asked for.
 */
export function protocolLine(protocol: ProtocolSeen | null | undefined): string | null {
  if (protocol?.family !== "acp" || !protocol.negotiated) return null;
  return t("thread.protocol.acp", { version: protocol.negotiated });
}
