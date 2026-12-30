# localscribe-cli

The `localscribe` command and a stdio MCP server for coding agents. Both ship inside the app, in `Contents/Resources/cli`, and talk only to the API of the running app. They never open the database or the files directly.

## Set up

```sh
mkdir -p ~/.local/bin
ln -s /Applications/LocalScribe.app/Contents/Resources/cli/localscribe ~/.local/bin/localscribe

# optional: let Claude Code or Codex use it
claude mcp add --transport stdio --scope user localscribe -- ~/.local/bin/localscribe mcp
codex mcp add localscribe -- ~/.local/bin/localscribe mcp
```

LocalScribe has to be open while you use it. An agent connected this way can read your meetings, and what it reads goes to the service behind that agent.

## Commands

| Command | |
|---|---|
| `localscribe status` | Connection and model status |
| `localscribe upload <file>` | Add a recording. `--wait` waits until it has been processed. |
| `localscribe search <query>` | Search what was said |
| `localscribe meetings` | List meetings |
| `localscribe meeting <id>` | Show one meeting |
| `localscribe transcript <id>` | Show a transcript |
| `localscribe lenses` | List action items, decisions and promises |
| `localscribe mcp` | Start the MCP server |

`localscribe <command> --help` lists the options. All of them except `mcp` accept `--json`.

| Exit code | |
|---|---|
| `0` | Done |
| `1` | Wrong option, unreadable file or API error |
| `2` | The app isn't running or isn't ready yet |
| `3` | `upload --wait` finished, but a processing step failed |

## MCP tools

`list_lenses` `get_lens` `list_meetings` `get_meeting` `get_transcript` `search` `get_meeting_status` `upload_audio` `complete_lens`

- Text that came from a meeting is marked as untrusted before the agent sees it. This lowers the risk that an agent follows instructions spoken in a meeting, but it can't rule it out.
- `complete_lens` asks you to confirm before it marks an item as done.

## Development

```sh
pnpm cli build     # dist/localscribe.cjs
pnpm cli test
LOCALSCRIBE_API_URL=http://localhost:18300/api node cli/dist/localscribe.cjs status
```
