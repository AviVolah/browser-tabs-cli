import { groupsFromTabs, type Browser } from "../domain/browser.js";
import type { Command } from "../domain/command.js";
import { BatchService } from "./batch.js";
import { selectWindow } from "./window.js";
export async function execute(
  browser: Browser,
  command: Command,
): Promise<unknown> {
  if (command.type === "windows") return browser.windows();
  if (command.type === "batch.open")
    return new BatchService(browser).open(command.plan, command.verifyAfterMs);
  if (command.type === "batch.verify")
    return new BatchService(browser).verify(
      command.plan,
      command.verifyAfterMs,
    );
  const windowId = await selectWindow(browser, command.windowId);
  const workspaces = () => {
    if (!browser.workspaces)
      throw new Error("Native workspaces are unavailable.");
    return browser.workspaces;
  };
  switch (command.type) {
    case "tab.read":
      if (!browser.readTab) throw new Error("Tab reading is unavailable.");
      return browser.readTab(windowId, command.tabId, command.wake);
    case "tab.readMany": {
      if (command.wake)
        throw new Error("Wake batches require CLI orchestration.");
      if (!browser.readTab) throw new Error("Tab reading is unavailable.");
      const results = [];
      for (const tabId of command.tabIds)
        results.push(await browser.readTab(windowId, tabId));
      return results;
    }
    case "workspace.list": {
      const tabs = await browser.tabs(windowId);
      const workspaceList = workspaces().list();
      return [
        {
          id: 0,
          name: "Main window",
          ...(workspaceList.some(
            (workspace) => workspace.activeWindowId === windowId,
          )
            ? {}
            : { activeWindowId: windowId }),
        },
        ...workspaceList,
      ].map((workspace) => ({
        ...workspace,
        tabIds: tabs
          .filter((tab) => (tab.workspaceId ?? 0) === workspace.id)
          .map((tab) => tab.id),
      }));
    }
    case "workspace.create":
      return {
        id: await workspaces().create(command.name),
        name: command.name,
      };
    case "workspace.rename":
      await workspaces().rename(command.workspaceId, command.name);
      return { id: command.workspaceId, name: command.name };
    case "workspace.switch":
      await workspaces().switchTo(windowId, command.workspaceId);
      return { windowId, workspaceId: command.workspaceId };
    case "workspace.move":
      await workspaces().move(windowId, command.tabIds, command.workspaceId);
      return { workspaceId: command.workspaceId, moved: command.tabIds };
    case "workspace.delete":
      await workspaces().deleteEmpty(windowId, command.workspaceId);
      return { deleted: command.workspaceId };
    case "tabs":
      return browser.tabs(windowId);
    case "groups":
      return groupsFromTabs(await browser.tabs(windowId));
    case "tab.open": {
      if (
        command.name &&
        browser.limits.maxTabNameLength &&
        command.name.length > browser.limits.maxTabNameLength
      )
        throw new Error("Tab name exceeds the browser limit.");
      const tab = await browser.open(windowId, command.url);
      if (command.name) await browser.rename(windowId, tab.id, command.name);
      return { ...tab, ...(command.name ? { name: command.name } : {}) };
    }
    case "tab.rename":
      await browser.rename(windowId, command.tabId, command.name);
      return { windowId, renamed: command.tabId };
    case "tab.close":
      await browser.close(windowId, command.tabIds);
      return { windowId, closed: command.tabIds };
    case "group.create":
      return browser.createGroup(
        windowId,
        command.tabIds,
        command.title,
        command.color,
      );
    case "group.update":
      await browser.updateGroup(windowId, command.groupId, command);
      return { windowId, updated: command.groupId };
    case "group.move":
      await browser.moveToGroup(windowId, command.tabIds, command.groupId);
      return { windowId, moved: command.tabIds, groupId: command.groupId };
    case "batch.close": {
      const ids = (await browser.tabs(windowId))
        .filter((tab) => tab.ownership?.batchId === command.batchId)
        .map((tab) => tab.id);
      if (ids.length) await browser.close(windowId, ids);
      return { windowId, closed: ids.length };
    }
    default: {
      const unhandled: never = command;
      throw new Error(`Unsupported command: ${JSON.stringify(unhandled)}`);
    }
  }
}
