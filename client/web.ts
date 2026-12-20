import type { PluginClientContext } from "@getpaseo/plugin/client";
import { Platform } from "react-native";
import type { Annotation } from "../shared/annotations";
import { startNewChat, type SendBehavior } from "./actions";
import type { AgentDirectory } from "./agents";
import { SHORTCUT_COMBOS, type ShortcutActionId } from "./shortcuts-config";
import type { AnnotationStore } from "./store";
import {
  COMPOSER,
  agentIdAround,
  composerAround,
  currentServerId,
  isVisible,
  isWebDom,
  openAgentTab,
  readSendBehavior,
  readShortcutLabel,
  web,
  type DomElement,
} from "./web/dom";
import { installMarkers, type Markers } from "./web/markers";
import { installPopover, type Passage, type Popover } from "./web/popover";
import { installSendHook } from "./web/send-hook";
import { installPageStyle } from "./web/theme";

/** How long a newly opened chat may take to show its composer. */
const COMPOSER_WAIT_MS = 4000;

/** The installed chat markers, for the composer pill's "show in chat". */
let installedMarkers: Markers | null = null;
/** The installed popover and store, for keyboard shortcut actions. */
let installedPopover: Popover | null = null;
let installedStore: AnnotationStore | null = null;
let webShortcutsEnabled = false;
let selectedAgentId: string | null = null;
const selectionListeners = new Set<() => void>();
let openAnnotation: { agentId: string; id: string } | null = null;
const openAnnotationListeners = new Set<() => void>();

function setSelectedAgentId(agentId: string | null): void {
  if (selectedAgentId === agentId) return;
  selectedAgentId = agentId;
  for (const listener of selectionListeners) listener();
}

function setOpenAnnotation(next: { agentId: string; id: string } | null): void {
  if (openAnnotation?.agentId === next?.agentId && openAnnotation?.id === next?.id) return;
  openAnnotation = next;
  for (const listener of openAnnotationListeners) listener();
}

/**
 * The chat-side features: the selection toolbar, comment cards, chat markers,
 * and annotations joining sent messages. Web and desktop only; elsewhere the
 * composer pill is the whole plugin. Returns cleanup.
 */
export function installWebAnnotations(
  client: PluginClientContext,
  store: AnnotationStore,
  agents: AgentDirectory,
  shortcutsEnabled = false,
): () => void {
  if (Platform.OS !== "web" || !isWebDom()) return () => {};

  const toAnnotation = (passage: Passage, agentId: string, comment: string) => ({
    agentId,
    quote: passage.quote,
    code: passage.code,
    anchorText: passage.anchorText,
    anchor: agentId === passage.agentId ? passage.anchor : null,
    comment,
  });

  const removePageStyle = installPageStyle();
  installedStore = store;
  webShortcutsEnabled = shortcutsEnabled;
  let markers: Markers | null = null;
  const popover = installPopover({
    owns: (agentId) => agents.has(agentId),
    selectionChanged: setSelectedAgentId,
    openAnnotationChanged: setOpenAnnotation,
    shortcutLabel,
    async add(passage, comment) {
      await store.add(toAnnotation(passage, passage.agentId, comment));
      // Back to the message box, unless a click outside the card put focus elsewhere.
      const active = web.document.activeElement;
      const fromCard =
        !active || active === web.document.body || active.getAttribute("data-paseo-annotations-field") !== null;
      if (fromCard) composerAround(passage.transcript)?.focus({ preventScroll: true });
    },
    async ask(passage, comment) {
      const serverId = currentServerId();
      if (!serverId) throw new Error("Could not tell which host this chat is on.");
      const chat = await startNewChat(client.paseo, {
        sourceAgentId: passage.agentId,
        anchorText: passage.anchorText,
        comment,
      });
      await store.add(toAnnotation(passage, chat.agentId, comment));
      openAgentTab({ serverId, workspaceId: chat.workspaceId, agentId: chat.agentId });
      focusComposerWhenShown(chat.agentId);
    },
    save: (annotation, comment) => store.setComment(annotation, comment),
    remove: (annotation) => store.remove(annotation.agentId, [annotation.id]),
    closed: (annotation) => markers?.release(annotation.id),
  });
  const installed = installMarkers(store, popover.showAnnotation);
  markers = installed;
  installedMarkers = installed;
  installedPopover = popover;
  const removeSendHook = installSendHook(store);

  return () => {
    if (installedMarkers === installed) installedMarkers = null;
    if (installedPopover === popover) installedPopover = null;
    if (installedStore === store) installedStore = null;
    webShortcutsEnabled = false;
    setSelectedAgentId(null);
    setOpenAnnotation(null);
    removeSendHook();
    installed.dispose();
    popover.dispose();
    removePageStyle();
  };
}

/** Subscribes to changes in which agent owns the active chat selection. */
export function subscribeSelection(listener: () => void): () => void {
  selectionListeners.add(listener);
  return () => {
    selectionListeners.delete(listener);
  };
}

/** The agent owning the active chat selection on web, or null. */
export function getSelectedAgentId(): string | null {
  return selectedAgentId;
}

/** Subscribes to changes in which annotation card is currently open. */
export function subscribeOpenAnnotation(listener: () => void): () => void {
  openAnnotationListeners.add(listener);
  return () => {
    openAnnotationListeners.delete(listener);
  };
}

/** The currently open annotation card on web, or null. */
export function getOpenAnnotation(): { agentId: string; id: string } | null {
  return openAnnotation;
}

/** Display label for a shortcut action on web, or null when unsupported or unassigned. */
export function shortcutLabel(actionId: ShortcutActionId): string | null {
  return Platform.OS === "web" && isWebDom() && webShortcutsEnabled
    ? readShortcutLabel(actionId, SHORTCUT_COMBOS[actionId])
    : null;
}

/** Opens the "Add to chat" card for the active chat selection on web; false if none. */
export function addSelectedToChat(): boolean {
  return installedPopover?.addSelection() ?? false;
}

/** Opens the "Ask in new chat" card for the active chat selection on web; false if none. */
export function askSelectedInNewChat(): boolean {
  return installedPopover?.askSelection() ?? false;
}

/** Copies the active chat selection as Markdown on web; false if none. */
export function copySelectedAsMarkdown(): boolean {
  return installedPopover?.copySelection() ?? false;
}

/** Deletes the currently open annotation card on web; false if none is open. */
export function deleteOpenAnnotation(): boolean {
  return installedPopover?.deleteOpenAnnotation() ?? false;
}

/**
 * Reveals and opens the next (`1`) or previous (`-1`) visible pending
 * annotation for `agentId`. Saves unsaved edits in an open card first.
 */
export function stepPendingAnnotation(agentId: string, direction: 1 | -1): boolean {
  if (!installedStore || !installedMarkers) return false;
  const pending = installedStore.pending(agentId);
  if (pending.length === 0) return false;
  installedPopover?.savePendingEdit();
  const currentIndex =
    openAnnotation?.agentId === agentId
      ? pending.findIndex((annotation) => annotation.id === openAnnotation!.id)
      : -1;
  const startIndex =
    currentIndex >= 0
      ? (currentIndex + direction + pending.length) % pending.length
      : direction === 1
        ? 0
        : pending.length - 1;
  for (let offset = 0; offset < pending.length; offset += 1) {
    const index = (startIndex + offset * direction + pending.length) % pending.length;
    const candidate = pending[index]!;
    if (installedMarkers.reveal(candidate, { edit: true })) return true;
  }
  return false;
}

/**
 * Shows an annotated passage in the chat and opens its card there; false when
 * the passage is not on screen or this client has no chat DOM.
 */
export function editAnnotationInChat(annotation: Annotation): boolean {
  return installedMarkers?.reveal(annotation, { edit: true }) ?? false;
}

/**
 * Hides the element that contains `node`. The composer pill reserves an icon
 * slot; Tasks and Subagents have none, so on the web the slot is removed.
 */
export function collapseParent(node: unknown): void {
  if (Platform.OS !== "web" || !isWebDom()) return;
  if (!node || typeof node !== "object" || !("parentElement" in node)) return;
  // On React Native Web a view's ref is its DOM element.
  const element = node as DomElement;
  element.parentElement?.style.setProperty("display", "none");
}

/** Settings → Sending → Default send where the app stores it; its default elsewhere. */
export function defaultSendBehavior(): SendBehavior {
  return Platform.OS === "web" && isWebDom() ? readSendBehavior() : "steer";
}

/** Focuses the agent's composer once its tab is showing, or gives up quietly. */
function focusComposerWhenShown(agentId: string): void {
  const deadline = Date.now() + COMPOSER_WAIT_MS;
  const attempt = () => {
    const input = Array.from(web.document.querySelectorAll(COMPOSER)).find(
      (element) => isVisible(element) && agentIdAround(element) === agentId,
    );
    if (input) input.focus({ preventScroll: true });
    else if (Date.now() < deadline) web.window.requestAnimationFrame(attempt);
  };
  web.window.requestAnimationFrame(attempt);
}
