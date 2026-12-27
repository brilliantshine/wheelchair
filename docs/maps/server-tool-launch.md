# Map: folder tool launch

> Terminal-free launch, tools and access paths were rechecked at worktree `67e9d155ef18c1473734953baa72fa16e867e0b7`; see [terminal-free-gaps MAP](../plans/terminal-free-gaps/MAP.md). This is a focused recheck, not a refresh of the other historical claims below.

> Relevant connector flows were rechecked for Godot planning at worktree `958d31ec6309ec2d028a2c04c9126e3e79434cd6`; see [Godot connector map](../plans/godot-connector/MAP.md). Other claims retain their original checked commit.


Checked against: `9517d3bc06afb8ca3f94c22ee760e8bf5ec48faf` (origin/main). Files covered: `machine/lib/folder-tools.js`, `machine/lib/tool-launch.js`, `machine/lib/server-relay.js`, `machine/lib/server-lines.js`, `machine/lib/tool-bridge.js`, `machine/lib/tool-run.js`, `machine/lib/mcp-stdio.js`, `machine/service.js`, `viewer/app/tool-cli.js`, `machine/templates/tools/server/`, `protocol/tools.md`, `machine/test/folder-tools-run.test.js`, `machine/test/folder-tools-launch.test.js`, `viewer/test/wc-tool.test.js`.

```text
project and shared folders -> validate and resolve program -> session MCP entries
                                                    -> script bridge -> script
                                                    -> server launcher -> server
```

Discovery reads immediate `.wheelchair/tools` directories, validates `tool.json` (32 KiB limit), gives project names precedence over shared names, and checks executables; malformed and missing programs become problem rows (`machine/lib/folder-tools.js:8`, `machine/lib/folder-tools.js:41`, `machine/lib/folder-tools.js:62`). Scripts declare typed inputs, `run`, and a 1–240 second timeout; servers require `start` argv, not a URL; both can declare key names (`machine/lib/folder-tools.js:15`). The service groups scripts into the `wheelchair-tools` bridge and constructs one launcher entry per server, subject to conflicts and connector policy (`machine/service.js:1002`, `machine/service.js:1035`; `machine/lib/folder-tools.js:77`). Scripts inherit the launch environment with the session token removed and project directory set (`machine/lib/tool-run.js:7`); bridge and launcher load declared keys from project or shared stores (`machine/lib/tool-bridge.js:8`; `machine/lib/tool-launch.js:28`).

The keyless launcher pipes stdin and stdout, inherits stderr, and waits for child `close` before exiting with its status (signal becomes 1); stdin end kills the detached process group and exits, as do termination signals, with a five-second SIGKILL reaper (`machine/lib/tool-launch.js:39`). `launcher drains output and propagates child exit` is now at `machine/test/folder-tools-run.test.js:46`, not line 26: it verifies one million stdout bytes and exit 7; a separate test simulates output arriving after `exit` and before `close` (`machine/test/folder-tools-run.test.js:69`). It does not test stderr draining or a descendant holding the server's stdout open. Keyed launch instead pipes both streams through the line-checking and redacting relay, respects backpressure and pending writes, and uses child `exit` plus stream ends, with a two-second post-exit limit and a 60-second hard limit after stdin closes (`machine/lib/server-relay.js:6`, `machine/lib/server-relay.js:21`, `machine/lib/server-relay.js:81`, `machine/lib/server-relay.js:104`).

`wc.js tool new` copies the selected template with name replacement and copies the stdio helper into server folders; the only server starter is Node's echo server (`viewer/app/tool-cli.js:56`; `machine/templates/tools/server/tool.json:1`; `machine/templates/tools/server/server.js:1`). `check` performs a time-limited MCP handshake without declared keys; `run` is scripts only and may use the machine route for keyed runs (`viewer/app/tool-cli.js:104`, `viewer/app/tool-cli.js:137`). The CLI test creates both starters and checks the echo server (`viewer/test/wc-tool.test.js:21`). The guide is `protocol/tools.md`.

Not checked: third-party MCP implementations, live process behavior on Windows, and exhaustive redaction edge cases.
