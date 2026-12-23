# Vigill Unified IDE Extension (`vigill-ide`)

One zero-dependency extension for **VS Code, Cursor, Antigravity, and Windsurf**.

## Features
- **Status Bar Instrument Pill:** Shows live active memories, green AST count, or drift warnings at a glance.
- **Inline AST CodeLens:** Displays `◈ Vigill: N mem · AST green` (or `AST drifted`) directly above anchored symbols in Rust, TypeScript/JS, Python, Go, Java, C, C++, and Ruby.
- **Machined Panel Inspector Webview:** View verbatim memory bodies, code anchors, and click **Pin to T0** or **Archive** right inside your editor.
- **Activity Bar Sidebar:** Active Workstream progress, memories anchored to the open file, and Dead Ends guarded.

## Install

```sh
chmod +x extensions/vigill-ide/install.sh
./extensions/vigill-ide/install.sh
```

Reload your editor window. Start `vigill watch` (or `vigill ui`) so the loopback bridge at `127.0.0.1:7420` is live.
