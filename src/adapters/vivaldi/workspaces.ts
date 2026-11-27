import type { Workspaces } from "../../domain/browser.js";
import { metadata, type NativeApi } from "./native-api.js";

interface WorkspaceStore {
  getWorkspaces(): { id: number; name: string }[];
  getActiveWorkspaces(): Map<number, number>;
  getActiveWorkspaceId(windowId: number): number | undefined;
  getDefaultIcon(): unknown;
}
interface WorkspaceActions {
  addWorkspace(
    name: string,
    icon: unknown,
    emoji: undefined,
    tabs: undefined,
    background: boolean,
  ): Promise<number>;
  setName(id: number, name: string): void;
  removeWorkspace(windowId: number, id: number): Promise<void>;
}
interface PageActions {
  setActiveWorkspace(windowId: number, id: number | undefined): Promise<void>;
}
interface ModuleLoader {
  (id: string): { Z?: unknown; ZP?: unknown };
  m: Record<string, () => unknown>;
}
type Chunk = [string[], Record<string, never>, (loader: ModuleLoader) => void];
declare const webpackChunkgapp_browser_react: Chunk[] | undefined;

function workspaceModules() {
  if (typeof webpackChunkgapp_browser_react === "undefined")
    throw new Error("This Vivaldi UI does not expose its Workspace modules.");
  const chunks = webpackChunkgapp_browser_react;
  let loader: ModuleLoader | undefined;
  // Capture the active UI's loader. Locate modules by behavior rather than build-specific numeric IDs.
  const chunk: Chunk = [
    [`browser-tabs-${crypto.randomUUID()}`],
    {},
    (value) => {
      loader = value;
    },
  ];
  chunks.push(chunk);
  if (chunks.at(-1) === chunk) chunks.pop();
  if (!loader) throw new Error("Vivaldi's Workspace UI is not ready.");
  const requireModule = loader;
  const find = (key: "Z" | "ZP", ...markers: string[]) => {
    const match = Object.entries(requireModule.m).find(([, factory]) => {
      const source = String(factory);
      return markers.every((marker) => source.includes(marker));
    });
    const value = match && requireModule(match[0])[key];
    if (!value)
      throw new Error(
        "This Vivaldi version has incompatible Workspace modules.",
      );
    return value;
  };
  return {
    store: find(
      "Z",
      "getInitialState(){return{workspaces:",
      "getDefaultIcon()",
    ) as WorkspaceStore,
    workspaces: find(
      "Z",
      "addWorkspaceWithId(",
      "async removeWorkspace(",
      "activateWorkspaceByIndex(",
    ) as WorkspaceActions,
    actions: find(
      "ZP",
      "PageActions.moveToWorkspace",
      "setActiveWorkspace:",
      "moveToWorkspace:",
    ) as PageActions,
  };
}

export function createWorkspaces(api: NativeApi): Workspaces {
  const { store, workspaces, actions } = workspaceModules();
  const named = (id: number) => {
    const workspace = store.getWorkspaces().find((item) => item.id === id);
    if (!workspace) throw new Error(`Workspace ${id} does not exist.`);
    return workspace;
  };
  return {
    list() {
      const active = store.getActiveWorkspaces();
      return store
        .getWorkspaces()
        .map(({ id, name }) => ({ id, name, activeWindowId: active.get(id) }));
    },
    async create(name) {
      const id = await workspaces.addWorkspace(
        name,
        store.getDefaultIcon(),
        undefined,
        undefined,
        true,
      );
      if (named(id).name !== name)
        throw new Error("Vivaldi did not create the Workspace.");
      return id;
    },
    async rename(id, name) {
      named(id);
      workspaces.setName(id, name);
      if (named(id).name !== name)
        throw new Error("Vivaldi did not rename the Workspace.");
    },
    async switchTo(windowId, id) {
      if (id) named(id);
      const currentWindow = store.getActiveWorkspaces().get(id);
      if (id && currentWindow !== undefined && currentWindow !== windowId)
        throw new Error(
          `Workspace ${id} is already active in window ${currentWindow}.`,
        );
      await actions.setActiveWorkspace(windowId, id || undefined);
      if ((store.getActiveWorkspaceId(windowId) ?? 0) !== id)
        throw new Error("Vivaldi did not switch to the requested Workspace.");
    },
    async move(windowId, tabIds, id) {
      if (id) named(id);
      const tabs = await Promise.all(
        tabIds.map((tabId) => api.tabs.get(tabId)),
      );
      if (tabs.some((tab) => tab.windowId !== windowId))
        throw new Error("A selected tab is not in the selected window.");
      const moving = tabs.filter(
        (tab) => (metadata(tab).workspaceId ?? 0) !== id,
      );
      if (!moving.length) return;
      const result = await api.stacks.move({
        windowId,
        tabIds: moving.map((tab) => tab.id),
        target: "last",
        tweaks: ["do-not-reparent"],
        workspaceId: id || "window",
        debug: "BrowserTabs.moveToWorkspace",
      });
      const moved = await Promise.all(
        tabIds.map((tabId) => api.tabs.get(tabId)),
      );
      if (
        result.success === false ||
        moved.some((tab) => (metadata(tab).workspaceId ?? 0) !== id)
      )
        throw new Error(
          `Vivaldi did not move every tab to the requested Workspace${result.message ? ": " + result.message : "."} List tabs before retrying.`,
        );
    },
    async deleteEmpty(windowId, id) {
      named(id);
      const windows = await api.windows.getAll();
      const tabs = (
        await Promise.all(
          windows.map((window) => api.tabs.query({ windowId: window.id })),
        )
      ).flat();
      if (
        tabs.some((tab) => metadata(tab).workspaceId === id) ||
        store.getActiveWorkspaces().has(id)
      )
        throw new Error(
          "Move all tabs out of the Workspace and switch away before deleting it.",
        );
      await workspaces.removeWorkspace(windowId, id);
      if (store.getWorkspaces().some((item) => item.id === id))
        throw new Error("Vivaldi did not delete the Workspace.");
    },
  };
}
