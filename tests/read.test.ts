import assert from "node:assert/strict";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { run as runCli } from "../src/cli/run.js";
import { run as runVivaldi } from "../src/adapters/vivaldi/runtime.js";
import { FakeNative } from "./support/native.js";

test("tab read resolves a native tab and only inspects loaded pages in the selected window", async (t) => {
  const api = new FakeNative();
  api.openWindows.push({ id: 2, focused: false });
  const tabId = api.seed();
  const tab = api.row(tabId);
  tab.active = false;
  tab.title = "Background page";
  const reads: number[] = [];
  const globals = globalThis as unknown as Record<string, unknown>;
  globals.chrome = {
    windows: api.windows,
    tabs: api.tabs,
    scripting: {
      async executeScript({
        target,
        func,
        args,
      }: {
        target: { tabId: number };
        func: (url: string) => unknown;
        args: [string];
      }) {
        reads.push(target.tabId);
        return [
          {
            result: runInNewContext(`(${func.toString()})`, {
              location: { href: tab.url },
              document: {
                readyState: "complete",
                body: { innerText: "a".repeat(12_001) },
              },
            })(...args),
          },
        ];
      },
    },
  };
  globals.vivaldi = { tabsPrivate: api.stacks };
  t.after(() => {
    delete globals.chrome;
    delete globals.vivaldi;
  });
  const read = async (windowId: number) =>
    (
      await runCli(
        ["tab", "read", "--tab", String(tabId), "--window", String(windowId)],
        async () => ({
          execute: runVivaldi,
          close() {},
        }),
      )
    ).data;

  assert.deepEqual(await read(1), {
    tabId,
    windowId: 1,
    title: tab.title,
    url: tab.url,
    readable: true,
    text: "a".repeat(12_000),
    truncated: true,
  });
  tab.frozen = true;
  assert.deepEqual(await read(1), {
    tabId,
    windowId: 1,
    title: tab.title,
    url: tab.url,
    readable: false,
    reason: "Tab is frozen or sleeping.",
  });
  assert.deepEqual(await read(2), {
    tabId,
    windowId: 2,
    readable: false,
    reason: "Tab belongs to another window.",
  });
  assert.deepEqual(reads, [tabId]);
  assert.deepEqual(api.mutations, []);
  assert.equal(tab.active, false);

  const secondId = api.seed();
  let connections = 0;
  const batch = await runCli(
    ["tab", "read", "--tabs", `${tabId},${secondId}`, "--window", "1"],
    async () => {
      connections++;
      return { execute: runVivaldi, close() {} };
    },
  );
  assert.equal(connections, 1);
  assert.ok(Array.isArray(batch.data));
  assert.deepEqual(
    batch.data.map((result) => [result.tabId, result.readable]),
    [
      [tabId, false],
      [secondId, true],
    ],
  );
  assert.deepEqual(reads, [tabId, secondId]);
});

test("wake batch validates before loading and retains results after disconnect", async () => {
  const commands: string[] = [];
  let connections = 0;
  let closes = 0;
  const read = (ids: string) =>
    runCli(["tab", "read", "--tabs", ids, "--wake"], async () => {
      connections++;
      return {
        async execute(command) {
          commands.push(command.type);
          if (command.type === "windows") return [{ id: 1 }];
          if (command.type === "tabs") return [{ id: 1 }, { id: 2 }, { id: 3 }];
          assert.equal(command.type, "tab.read");
          assert.equal(command.wake, true);
          assert.equal(command.windowId, 1);
          if (command.tabId === 2) throw new Error("CDP disconnected.");
          assert.equal(command.tabId, 1);
          return { tabId: 1, windowId: 1, readable: true, text: "Page" };
        },
        close() {
          closes++;
        },
      };
    });

  await assert.rejects(read("1,4"), /Tabs outside window 1: 4/);
  assert.deepEqual(commands.splice(0), ["windows", "tabs"]);
  const result = await read("1,2,3");
  assert.equal(result.exitCode, 1);
  assert.deepEqual(commands, ["windows", "tabs", "tab.read", "tab.read"]);
  assert.equal(connections, 2);
  assert.equal(closes, 2);
  assert.deepEqual(result.data, [
    { tabId: 1, windowId: 1, readable: true, status: "success", text: "Page" },
    {
      tabId: 2,
      windowId: 1,
      readable: false,
      status: "failure",
      reason: "CDP disconnected.",
    },
    {
      tabId: 3,
      windowId: 1,
      readable: false,
      status: "failure",
      reason: "Skipped: CDP disconnected.",
    },
  ]);
});
