# Khipu Machine-Side Presence Integrations

Lightweight status bars, prompts, and menu bar widgets powered by `khipu statusline`.

## 1. Claude Code Status Line (`~/.claude/settings.json`)
```json
{
  "statusLine": {
    "type": "command",
    "command": "khipu statusline --format ansi"
  }
}
```

## 2. Starship Prompt (`~/.config/starship.toml`)
```toml
[custom.khipu]
command = "khipu statusline --format plain"
when = "command -v khipu >/dev/null 2>&1"
format = "[$output]($style) "
style = "dimmed white"
```

## 3. tmux (`~/.tmux.conf`)
```tmux
set -g status-right "#(khipu statusline --format plain) | %H:%M"
```

## 4. macOS Menu Bar (SwiftBar / xbar)
Copy or symlink `khipu.10s.sh` into your SwiftBar/xbar plugins directory:
```sh
chmod +x tools/khipu-tray/khipu.10s.sh
ln -sf "$(pwd)/tools/khipu-tray/khipu.10s.sh" ~/Library/Application\ Support/SwiftBar/Plugins/khipu.10s.sh
```

## 5. Linux Top Bar (Waybar)
```jsonc
"custom/khipu": {
  "exec": "/path/to/khipu/tools/khipu-tray/waybar-khipu.sh",
  "return-type": "json",
  "interval": 10,
  "on-click": "khipu ui"
}
```
