/*
 * Pending annotations join the next message sent from the agent's composer.
 *
 * Paseo has no hook before a message is sent, so this listens in the capture
 * phase, ahead of the composer: on Enter, or a press of the send button, the
 * annotations are appended to the message box before the composer reads its
 * live text and sends it. One task later the outcome is visible: an emptied
 * composer means the message went out; text still in place means the key did
 * something else (a newline on a narrow layout, an autocomplete pick, a busy
 * composer) and the block is taken out.
 *
 * Paseo 0.23 replaced the textarea composer with a Tiptap prompt editor whose
 * text lives in editor state, not a DOM value. There the plugin writes through
 * the host's `composers()` API (`setPrompt`), which updates the editor
 * synchronously, so the composer's own Enter handler still sees the block.
 * Paseo 0.22 and earlier keep the DOM textarea path.
 */

import type { PluginClientContext } from "@getpaseo/plugin/client";
import type { Annotation } from "../../shared/annotations";
import { formatAnnotations, paragraphAfter } from "../format";
import { logError } from "../log";
import type { AnnotationStore } from "../store";
import {
  COMPOSER,
  COMPOSER_ROOT,
  agentIdAround,
  deleteFromComposer,
  elementOf,
  insertIntoComposer,
  readComposerSendShortcut,
  web,
  type DomButton,
  type DomElement,
  type DomKeyboardEvent,
  type DomListener,
  type DomTextArea,
} from "./dom";

/** The slice of the host client's composer API the send hook uses (Paseo 0.23+). */
interface HostComposer {
  readonly prompt: string;
  setPrompt(text: string): void;
}

interface ComposerCapableClient {
  composers?(selector: { agentId: string }): readonly HostComposer[];
}

function hostComposer(client: unknown, agentId: string): HostComposer | null {
  const composers = (client as ComposerCapableClient | null | undefined)?.composers;
  if (typeof composers !== "function") return null;
  try {
    const list = composers.call(client, { agentId });
    if (!Array.isArray(list) || list.length === 0) return null;
    const composer = list[0];
    if (
      !composer ||
      typeof composer.prompt !== "string" ||
      typeof composer.setPrompt !== "function"
    ) {
      return null;
    }
    return composer;
  } catch {
    return null;
  }
}

export function installSendHook(client: PluginClientContext, store: AnnotationStore): () => void {
  const markSent = (agentId: string, annotations: Annotation[]) => {
    const ids = annotations.map((annotation) => annotation.id);
    store.markSent(agentId, ids).catch((error: unknown) => logError("Could not mark annotations sent", error));
  };

  /** Paseo 0.23+: writes the block into the prompt editor through the host composer API. */
  const attachThroughHost = (
    host: HostComposer,
    agentId: string,
    annotations: Annotation[],
    formatted: string,
    requireText: boolean,
  ) => {
    const before = host.prompt;
    if (requireText && !before.trim()) return;
    // Slash commands run in the app and never reach the agent.
    if (before.trimStart().startsWith("/")) return;
    host.setPrompt(before + paragraphAfter(before, formatted));
    web.window.setTimeout(() => {
      const current = hostComposer(client, agentId)?.prompt ?? "";
      if (current.includes(formatted)) {
        // The composer did not send: take the block back out.
        hostComposer(client, agentId)?.setPrompt(before);
        return;
      }
      markSent(agentId, annotations);
    }, 0);
  };

  const attach = (input: DomElement, requireText: boolean) => {
    const agentId = agentIdAround(input);
    if (!agentId) return;
    const annotations = store.pending(agentId);
    if (annotations.length === 0) return;
    const formatted = formatAnnotations(annotations);

    // Paseo 0.23 prompt editors are contenteditable; DOM text edits do not
    // reach the editor state synchronously. Use the host's composer API.
    if (typeof (input as DomTextArea).value !== "string") {
      const host = hostComposer(client, agentId);
      if (host) attachThroughHost(host, agentId, annotations, formatted, requireText);
      return;
    }

    const textarea = input as DomTextArea;
    if (textarea.readOnly || textarea.disabled) return;
    if (requireText && !textarea.value.trim()) return;
    if (textarea.value.trimStart().startsWith("/")) return;
    const block = paragraphAfter(textarea.value, formatted);
    if (!insertIntoComposer(textarea, textarea.value.length, block)) return;
    web.window.setTimeout(() => settle(textarea, agentId, annotations, block), 0);
  };

  const settle = (input: DomTextArea, agentId: string, annotations: Annotation[], block: string) => {
    const at = input.value.lastIndexOf(block);
    if (at >= 0) {
      deleteFromComposer(input, at, at + block.length);
      return;
    }
    markSent(agentId, annotations);
  };

  const onKeyDown: DomListener = (raw) => {
    const event = raw as DomKeyboardEvent;
    if (event.key !== "Enter" || event.shiftKey || event.altKey || event.isComposing || event.repeat) return;
    const target = elementOf(event.target)?.closest(COMPOSER) ?? null;
    if (!target) return;

    // Paseo 0.22 and later let users choose Enter or Cmd/Ctrl+Enter. If Enter inserts
    // a newline, do not append the block and then have the composer reject it.
    const shortcut = readComposerSendShortcut();
    const modPressed = event.metaKey || event.ctrlKey;
    if (shortcut === "mod-enter" && !modPressed) return;

    attach(target, false);
  };

  /** The send button is the composer's last button, shown only while it holds text. */
  const onClick: DomListener = (event) => {
    const pressed = elementOf(event.target)?.closest("button") as DomButton | null;
    const root = pressed?.closest(COMPOSER_ROOT);
    if (!pressed || !root || pressed.disabled) return;
    const buttons = root.querySelectorAll("button");
    if (buttons[buttons.length - 1] !== pressed) return;
    const input = root.querySelector(COMPOSER);
    if (input) attach(input, true);
  };

  web.document.addEventListener("keydown", onKeyDown, true);
  web.document.addEventListener("click", onClick, true);
  return () => {
    web.document.removeEventListener("keydown", onKeyDown, true);
    web.document.removeEventListener("click", onClick, true);
  };
}
