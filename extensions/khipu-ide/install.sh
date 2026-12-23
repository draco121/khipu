#!/usr/bin/env sh
set -eu

EXT_SRC="$(cd "$(dirname "$0")" && pwd)"
EXT_NAME="khipu.khipu-ide-0.1.0"
INSTALLED=0

for dir in \
  "$HOME/.vscode/extensions" \
  "$HOME/.cursor/extensions" \
  "$HOME/.windsurf/extensions" \
  "$HOME/.antigravity/extensions"
do
  parent="$(dirname "$dir")"
  if [ -d "$parent" ]; then
    mkdir -p "$dir"
    ln -sfn "$EXT_SRC" "$dir/$EXT_NAME"
    echo "Linked $EXT_NAME into $dir/$EXT_NAME"
    INSTALLED=$((INSTALLED + 1))
  fi
done

if [ "$INSTALLED" -eq 0 ]; then
  echo "No supported editor directories found (~/.vscode, ~/.cursor, ~/.windsurf, ~/.antigravity)."
  echo "Manually symlink $EXT_SRC into your editor's extensions directory."
else
  echo "Reload your editor window to activate Khipu."
fi
