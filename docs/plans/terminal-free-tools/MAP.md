# Map: terminal-free tools

Checked against source commit `7f19846cbabc41aacb24b3c46ed25fe347688715`. The three area maps cover the current launch paths:

- [Tool preparation and native providers](../../maps/terminal-free-tool-preparation.md): terminals prepare project, folder, shared and Linux private servers before provider launch; native launches bypass that preparation. Native provider configuration, key paths, approvals, lifetimes and the native shell's missing shared copy are traced there.
- [Windows native launch](../../maps/windows-native-launch.md): Windows and WSL launch and tool setup.
- [Native start failures](../../maps/native-start-failures.md): native start failures and their presentation.

```text
start -> native selection -> native runner
                    -> terminal preparation -> provider
```

Native selection precedes terminal preparation (`machine/service.js:2741-2756`).
