import type { PluginClientContext } from "@getpaseo/plugin/client";
import { observeAgents } from "./client/agents";
import { createComposerPills } from "./client/pill";
import { registerShortcuts, supportsShortcuts } from "./client/shortcut";
import { AnnotationStore } from "./client/store";
import { installWebAnnotations } from "./client/web";

export default function contribute(client: PluginClientContext) {
  const store = new AnnotationStore(client.rpc.bind(client));
  void store.load();
  const shortcutsEnabled = supportsShortcuts(client);
  const pills = createComposerPills(client, store, shortcutsEnabled);
  const agents = observeAgents(client, pills);
  const removeShortcuts = registerShortcuts(client, store);
  const removeWeb = installWebAnnotations(client, store, agents, shortcutsEnabled);
  return () => {
    removeWeb();
    removeShortcuts();
    agents.dispose();
    pills.dispose();
  };
}
