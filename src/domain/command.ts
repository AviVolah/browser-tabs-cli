import type { Color } from "./browser.js";
import type { Plan } from "./plan.js";
type WindowTarget = { windowId?: number };
export type Command =
  | { type: "windows" }
  | ({ type: "workspace.list" } & WindowTarget)
  | ({ type: "workspace.create"; name: string } & WindowTarget)
  | ({
      type: "workspace.rename";
      workspaceId: number;
      name: string;
    } & WindowTarget)
  | ({
      type: "workspace.switch" | "workspace.delete";
      workspaceId: number;
    } & WindowTarget)
  | ({
      type: "workspace.move";
      workspaceId: number;
      tabIds: number[];
    } & WindowTarget)
  | ({ type: "tabs" | "groups" } & WindowTarget)
  | ({ type: "tab.read"; tabId: number; wake?: boolean } & WindowTarget)
  | ({ type: "tab.readMany"; tabIds: number[]; wake?: boolean } & WindowTarget)
  | ({ type: "tab.open"; url: string; name?: string } & WindowTarget)
  | ({ type: "tab.rename"; tabId: number; name: string } & WindowTarget)
  | ({ type: "tab.close"; tabIds: number[] } & WindowTarget)
  | ({
      type: "group.create";
      title: string;
      tabIds: number[];
      color?: Color;
    } & WindowTarget)
  | ({
      type: "group.update";
      groupId: string;
      title?: string;
      color?: Color;
    } & WindowTarget)
  | ({ type: "group.move"; groupId: string; tabIds: number[] } & WindowTarget)
  | { type: "batch.open"; plan: Plan; verifyAfterMs?: number }
  | { type: "batch.verify"; plan: Plan; verifyAfterMs?: number }
  | ({ type: "batch.close"; batchId: string } & WindowTarget);
export interface Connection {
  execute(command: Command): Promise<unknown>;
  close(): void;
}
