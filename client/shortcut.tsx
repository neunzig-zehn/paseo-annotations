import {
  useActionHandler,
  useActionScope,
  usePaseo,
  type PluginClientContext,
  type PluginComposerPillItemProps,
} from "@getpaseo/plugin/client";
import { useToast, type ToastApi } from "@getpaseo/plugin/client/react-native";
import { useSyncExternalStore } from "react";
import { sendPendingAnnotations } from "./actions";
import { annotationLabel } from "./format";
import { logError } from "./log";
import { SHORTCUT_COMBOS } from "./shortcuts-config";
import type { AnnotationStore } from "./store";
import {
  addSelectedToChat,
  askSelectedInNewChat,
  copySelectedAsMarkdown,
  defaultSendBehavior,
  deleteOpenAnnotation,
  getOpenAnnotation,
  getSelectedAgentId,
  stepPendingAnnotation,
  subscribeOpenAnnotation,
  subscribeSelection,
} from "./web";

type PaseoApi = PluginClientContext["paseo"];

/** True on Paseo apps (>0.19.2) that support plugin actions and scoped keybindings. */
export function supportsShortcuts(client: PluginClientContext): boolean {
  return (
    typeof client.addAction === "function" &&
    typeof client.addKeybinding === "function" &&
    typeof client.addComposerPillItem === "function" &&
    typeof useActionScope === "function" &&
    typeof useActionHandler === "function"
  );
}

/**
 * Registers Paseo actions, scoped keybindings, and Command Center entries for
 * every annotation action. Older apps without the shortcut API skip registration.
 */
export function registerShortcuts(client: PluginClientContext, store: AnnotationStore): () => void {
  if (!supportsShortcuts(client)) return () => {};

  const subscribeStore = (listener: () => void) => store.subscribe(listener);

  const report = (toast: ToastApi | undefined, fallback: string) => (error: unknown) => {
    const message = error instanceof Error ? error.message : fallback;
    if (toast) toast.error(message);
    else logError(fallback, error);
  };

  const sendFor = async (paseo: PaseoApi, agentId: string, toast?: ToastApi) => {
    try {
      const outcome = await sendPendingAnnotations(paseo, store, agentId, defaultSendBehavior());
      if (outcome === "queued") toast?.show("Queued, sends when the current turn ends");
    } catch (error) {
      report(toast, "Could not send the annotations")(error);
    }
  };

  const clearFor = async (agentId: string, toast?: ToastApi) => {
    const pending = store.pending(agentId);
    if (pending.length === 0) return;
    try {
      await store.remove(
        agentId,
        pending.map((annotation) => annotation.id),
      );
      toast?.show(`Cleared ${annotationLabel(pending.length)}`);
    } catch (error) {
      report(toast, "Could not clear the annotations")(error);
    }
  };

  const stepFor = (agentId: string, direction: 1 | -1, toast?: ToastApi): boolean => {
    const moved = stepPendingAnnotation(agentId, direction);
    if (!moved && store.pending(agentId).length > 0) {
      toast?.show("Scroll to the annotated message to edit it");
    }
    return moved;
  };

  function ShortcutHost({ agentId }: PluginComposerPillItemProps) {
    const paseo = usePaseo();
    const toast = useToast();
    const selectedAgentId = useSyncExternalStore(
      subscribeSelection,
      getSelectedAgentId,
      getSelectedAgentId,
    );
    const openAnnotation = useSyncExternalStore(
      subscribeOpenAnnotation,
      getOpenAnnotation,
      getOpenAnnotation,
    );
    const pendingCount = useSyncExternalStore(
      subscribeStore,
      () => store.pending(agentId).length,
      () => store.pending(agentId).length,
    );

    const hasSelection = selectedAgentId === agentId;
    const hasOpenAnnotation = openAnnotation?.agentId === agentId;
    const hasPending = pendingCount > 0;

    const selectionScope = useActionScope("selection", { active: hasSelection });
    const annotationScope = useActionScope("annotation", { active: hasOpenAnnotation });
    const pendingScope = useActionScope("pending", { active: hasPending });

    useActionHandler("add", () => (addSelectedToChat() ? undefined : { handled: false }), {
      scope: selectionScope,
      enabled: hasSelection,
    });
    useActionHandler("ask", () => (askSelectedInNewChat() ? undefined : { handled: false }), {
      scope: selectionScope,
      enabled: hasSelection,
    });
    useActionHandler("copy", () => (copySelectedAsMarkdown() ? undefined : { handled: false }), {
      scope: selectionScope,
      enabled: hasSelection,
    });
    useActionHandler("delete", () => (deleteOpenAnnotation() ? undefined : { handled: false }), {
      scope: annotationScope,
      enabled: hasOpenAnnotation,
    });
    useActionHandler("send", () => sendFor(paseo, agentId, toast), {
      scope: pendingScope,
      enabled: hasPending,
    });
    useActionHandler("clear", () => clearFor(agentId, toast), {
      scope: pendingScope,
      enabled: hasPending,
    });
    useActionHandler("next", () => (stepFor(agentId, 1, toast) ? undefined : { handled: false }), {
      scope: pendingScope,
      enabled: hasPending,
    });
    useActionHandler(
      "previous",
      () => (stepFor(agentId, -1, toast) ? undefined : { handled: false }),
      {
        scope: pendingScope,
        enabled: hasPending,
      },
    );

    return null;
  }

  const removeActions = [
    client.addAction({ id: "add", title: "Add selection to chat", context: "agent" }),
    client.addAction({ id: "ask", title: "Ask about selection in new chat", context: "agent" }),
    client.addAction({ id: "copy", title: "Copy selection as Markdown", context: "agent" }),
    client.addAction({ id: "delete", title: "Delete open annotation", context: "agent" }),
    client.addAction({
      id: "send",
      title: "Send pending annotations",
      icon: "Send",
      context: "agent",
      run: ({ agent, paseo }) => sendFor(paseo, agent.id),
    }),
    client.addAction({
      id: "clear",
      title: "Clear pending annotations",
      icon: "Trash2",
      context: "agent",
      run: ({ agent }) => clearFor(agent.id),
    }),
    client.addAction({
      id: "next",
      title: "Next pending annotation",
      icon: "ChevronDown",
      context: "agent",
      run: ({ agent }) => {
        stepFor(agent.id, 1);
      },
    }),
    client.addAction({
      id: "previous",
      title: "Previous pending annotation",
      icon: "ChevronUp",
      context: "agent",
      run: ({ agent }) => {
        stepFor(agent.id, -1);
      },
    }),
  ];

  const removeKeybindings = [
    client.addKeybinding({
      action: "add",
      combo: SHORTCUT_COMBOS.add,
      when: { scope: "selection" },
    }),
    client.addKeybinding({
      action: "ask",
      combo: SHORTCUT_COMBOS.ask,
      when: { scope: "selection" },
    }),
    client.addKeybinding({
      action: "copy",
      combo: SHORTCUT_COMBOS.copy,
      when: { scope: "selection" },
    }),
    client.addKeybinding({
      action: "delete",
      combo: SHORTCUT_COMBOS.delete,
      when: { scope: "annotation" },
    }),
    client.addKeybinding({
      action: "send",
      combo: SHORTCUT_COMBOS.send,
      when: { scope: "pending" },
    }),
    client.addKeybinding({
      action: "clear",
      combo: SHORTCUT_COMBOS.clear,
      when: { scope: "pending" },
    }),
    client.addKeybinding({
      action: "next",
      combo: SHORTCUT_COMBOS.next,
      when: { scope: "pending" },
    }),
    client.addKeybinding({
      action: "previous",
      combo: SHORTCUT_COMBOS.previous,
      when: { scope: "pending" },
    }),
  ];

  const removeCommands =
    typeof client.addCommandCenterItem === "function"
      ? [
          client.addCommandCenterItem({
            id: "send-annotations",
            action: "send",
            keywords: ["annotation", "annotations", "send", "review"],
          }),
          client.addCommandCenterItem({
            id: "clear-annotations",
            action: "clear",
            keywords: ["annotation", "annotations", "clear", "delete", "remove"],
          }),
          client.addCommandCenterItem({
            id: "next-annotation",
            action: "next",
            keywords: ["annotation", "annotations", "next", "jump"],
          }),
          client.addCommandCenterItem({
            id: "previous-annotation",
            action: "previous",
            keywords: ["annotation", "annotations", "previous", "prev", "jump"],
          }),
        ]
      : [];

  const removePillItem = client.addComposerPillItem({
    id: "shortcuts",
    title: "Annotation shortcuts",
    Component: ShortcutHost,
  });

  return () => {
    removePillItem();
    for (const remove of removeCommands) remove();
    for (const remove of removeKeybindings) remove();
    for (const remove of removeActions) remove();
  };
}
