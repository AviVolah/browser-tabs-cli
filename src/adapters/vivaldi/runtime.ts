import { execute } from "../../application/execute.js";
import type { Command } from "../../domain/command.js";
import { VivaldiBrowser } from "./browser.js";
import type { NativeApi } from "./native-api.js";
import { createWorkspaces } from "./workspaces.js";
declare const chrome: {
  windows: NativeApi["windows"];
  tabs: NativeApi["tabs"];
  scripting?: {
    executeScript(options: {
      target: { tabId: number };
      injectImmediately: true;
      func: typeof visibleText;
      args: [string];
    }): Promise<{ result?: ReturnType<typeof visibleText> }[]>;
  };
};
declare const vivaldi: { tabsPrivate: NativeApi["stacks"] };

function visibleText(url: string) {
  if (location.href !== url || document.readyState !== "complete") return null;
  const limit = 12_000;
  const text = document.body?.innerText ?? "";
  return { text: text.slice(0, limit), truncated: text.length > limit };
}

async function readPage(tabId: number, url: string) {
  const scripting = chrome.scripting;
  if (!scripting) throw new Error("Page reading is unavailable.");
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const results = await Promise.race([
      scripting.executeScript({
        target: { tabId },
        injectImmediately: true,
        func: visibleText,
        args: [url],
      }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new DOMException("Page text read timed out.", "TimeoutError"),
            ),
          5000,
        );
      }),
    ]);
    const page = results[0]?.result;
    if (!page) throw new Error("Page changed or its text is unavailable.");
    return page;
  } finally {
    clearTimeout(timer);
  }
}

export function run(command: Command) {
  const api: NativeApi = {
    windows: chrome.windows,
    tabs: chrome.tabs,
    stacks: vivaldi.tabsPrivate,
    readPage,
  };
  return execute(
    new VivaldiBrowser(
      api,
      command.type.startsWith("workspace.") ? createWorkspaces(api) : undefined,
    ),
    command,
  );
}
