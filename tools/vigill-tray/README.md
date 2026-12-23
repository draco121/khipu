# Vigill Machine-Side Presence Integrations

Lightweight status bars, prompts, and menu bar widgets powered by `vigill statusline`.

## 1. Claude Code Status Line (`~/.claude/settings.json`)
```json
{
  "statusLine": {
    "type": "command",
    "command": "vigill statusline --format ansi"
  }
}
```

## 2. Starship Prompt (`~/.config/starship.toml`)
```toml
[custom.vigill]
command = "vigill statusline --format plain"
when = "command -v vigill >/dev/null 2>&1"
format = "[$output]($style) "
style = "dimmed white"
```

## 3. tmux (`~/.tmux.conf`)
```tmux
set -g status-right "#(vigill statusline --format plain) | %H:%M"
```

## 4. macOS Menu Bar (SwiftBar / xbar)
Copy or symlink `vigill.10s.sh` into your SwiftBar/xbar plugins directory:
```sh
chmod +x tools/vigill-tray/vigill.10s.sh
ln -sf "$(pwd)/tools/vigill-tray/vigill.10s.sh" ~/Library/Application\ Support/SwiftBar/Plugins/vigill.10s.sh
```

## 5. Linux Top Bar (Waybar)
```jsonc
"custom/vigill": {
  "exec": "/path/to/vigill/tools/vigill-tray/waybar-vigill.sh",
  "return-type": "json",
  "interval": 10,
  "on-click": "vigill ui"
}
```
