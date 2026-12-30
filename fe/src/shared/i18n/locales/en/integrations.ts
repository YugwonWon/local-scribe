import type { LocaleShape } from "../../locale-shape";
import type { integrations as ko } from "../ko/integrations";

export const integrations = {
  title: "CLI · MCP",
  description:
    "Use the localscribe command in your terminal and let Claude Code and Codex call LocalScribe as a tool.",
  cli: {
    title: "localscribe command",
    state: {
      absent: "Not installed · Installs to {{path}}",
      current: "Installed · {{path}}",
      other_localscribe: "Points to a different LocalScribe app · {{target}}",
      foreign: "Something else is using this path · {{target}}",
    },
    install: "Install command",
    replace: "Point to this app",
    remove: "Remove command",
    pathHint:
      "{{dir}} is not on your PATH. Add the line below to your shell profile to use it from any terminal.",
  },
  client: {
    notInstalled: "{{name}} is not installed on this Mac.",
    none: "Not connected",
    ours: "Connected",
    other: "A different localscribe is registered · {{command}}",
    error: "Could not check the status · {{message}}",
    connect: "Connect",
    replace: "Replace",
    disconnect: "Disconnect",
  },
  replaceDialog: {
    title: "Replace the localscribe registration in {{name}}?",
    description:
      "The registered command will be replaced by this app's MCP server. Current registration: {{command}}",
    cancel: "Cancel",
    confirm: "Replace",
  },
  manual: {
    summary: "Install manually",
    hint: "To run it yourself, copy a command below and paste it into your terminal.",
    link: "Install the localscribe command",
    claudeCode: "Claude Code command",
    codex: "Codex command",
    genericJson: "Other MCP clients (JSON)",
    copy: "Copy",
    copyLabel: "Copy {{label}}",
  },
  copyPath: "Copy PATH line",
  pathLine: "Line to add to PATH",
  toast: {
    copied: "Copied.",
    copyFailed: "Could not copy.",
    installed: "Command installed.",
    removed: "Command removed.",
    connected: "Connected.",
    disconnected: "Disconnected.",
    failed: "Could not finish the action.",
    conflict: "{{target}} is used by something else, so it was left untouched.",
    previous: "{{message}} Previous registration: {{previous}}",
  },
  retry: "Retry",
  loadFailed: "Could not load the integration status.",
} satisfies LocaleShape<typeof ko>;
