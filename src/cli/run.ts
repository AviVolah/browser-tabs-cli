import { selectWindow } from "../application/window.js";
import type { BrowserWindow, Tab, TabReadResult } from "../domain/browser.js";
import type { Command, Connection } from "../domain/command.js";
import { help } from "./help.js";
import { parse } from "./parse.js";
export function statusCode(data: unknown): number {
  if (data && typeof data === "object") {
    if ("verified" in data && data.verified === false) return 1;
    if ("ready" in data && data.ready === false) return 2;
  }
  return 0;
}
function message(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

async function wakeTabs(
  connection: Connection,
  command: Extract<Command, { type: "tab.readMany" }>,
) {
  const windowId = await selectWindow(
    {
      windows: async () =>
        (await connection.execute({ type: "windows" })) as BrowserWindow[],
    },
    command.windowId,
  );
  const tabs = (await connection.execute({ type: "tabs", windowId })) as Tab[];
  const available = new Set(tabs.map((tab) => tab.id));
  const invalid = command.tabIds.filter((id) => !available.has(id));
  if (invalid.length)
    throw new Error(`Tabs outside window ${windowId}: ${invalid.join(", ")}.`);

  const results: TabReadResult[] = [];
  let stopped: string | undefined;
  for (const tabId of command.tabIds) {
    if (stopped) {
      results.push({
        windowId,
        tabId,
        readable: false,
        status: "failure",
        reason: `Skipped: ${stopped}`,
      });
      continue;
    }
    try {
      const result = (await connection.execute({
        type: "tab.read",
        windowId,
        tabId,
        wake: true,
      })) as TabReadResult;
      const { stopBatch, ...read } = result;
      if (!result.readable && stopBatch) stopped = result.reason;
      results.push({
        ...read,
        status: result.status ?? (result.readable ? "success" : "failure"),
      });
    } catch (error) {
      stopped = message(error);
      results.push({
        windowId,
        tabId,
        readable: false,
        status:
          error instanceof DOMException && error.name === "TimeoutError"
            ? "timeout"
            : "failure",
        reason: stopped,
      });
    }
  }
  return {
    data: results,
    exitCode: results.every((result) => result.readable) ? 0 : 1,
  };
}

export async function run(
  argv: string[],
  connect: (
    browser: string,
    endpoint: string,
    workspaceUi?: boolean,
  ) => Promise<Connection>,
) {
  const input = parse(argv);
  if (input.kind === "help") return { text: help, exitCode: 0 };
  if (input.kind === "validate") return { data: { valid: true }, exitCode: 0 };
  const connection = await connect(
    input.browser,
    input.endpoint,
    input.command.type.startsWith("workspace."),
  );
  try {
    if (input.command.type === "tab.readMany" && input.command.wake)
      return await wakeTabs(connection, input.command);
    const result = await connection.execute(input.command);
    const data = input.doctor
      ? { connected: true, adapter: input.browser, windows: result }
      : result;
    return { data, exitCode: statusCode(data) };
  } finally {
    connection.close();
  }
}
