#!/usr/bin/env sh
# Vigill one-line installer (macOS & Linux)
# Usage: curl -fsSL https://vigill.dev/install.sh | sh
set -eu

REPO="${VIGILL_REPO:-${KHIPU_REPO:-draco121/khipu}}"
INSTALL_DIR="${VIGILL_INSTALL_DIR:-${KHIPU_INSTALL_DIR:-$HOME/.local/bin}}"
VERSION="${VIGILL_VERSION:-${KHIPU_VERSION:-latest}}"

detect_target() {
  os="$(uname -s)"
  arch="$(uname -m)"
  case "$os" in
    Linux)  os_part="unknown-linux-gnu" ;;
    Darwin) os_part="apple-darwin" ;;
    *)
      echo "Unsupported OS: $os (build from source with: cargo install --path .)" >&2
      exit 1
      ;;
  esac
  case "$arch" in
    x86_64|amd64)   arch_part="x86_64" ;;
    arm64|aarch64)  arch_part="aarch64" ;;
    *)
      echo "Unsupported architecture: $arch" >&2
      exit 1
      ;;
  esac
  echo "${arch_part}-${os_part}"
}

verify_sha256() {
  file="$1"
  expected="$2"
  if command -v sha256sum >/dev/null 2>&1; then
    actual="$(sha256sum "$file" | awk '{print $1}')"
  elif command -v shasum >/dev/null 2>&1; then
    actual="$(shasum -a 256 "$file" | awk '{print $1}')"
  else
    echo "Warning: neither sha256sum nor shasum found; skipping checksum verification." >&2
    return 0
  fi
  if [ "$actual" != "$expected" ]; then
    echo "Checksum mismatch for $file (expected $expected, got $actual)" >&2
    exit 1
  fi
}

mkdir -p "$INSTALL_DIR"

# If executed inside a local Vigill git checkout with Cargo available, build & install directly.
if [ -f "./Cargo.toml" ] && grep -qE 'name = "(vigill|khipu)"' ./Cargo.toml 2>/dev/null && command -v cargo >/dev/null 2>&1; then
  echo "Building vigill release binary from local source..."
  cargo build --release --locked --bin vigill
  install -m 0755 ./target/release/vigill "$INSTALL_DIR/vigill"
  ln -sf "$INSTALL_DIR/vigill" "$INSTALL_DIR/khipu"
  echo "Installed vigill to $INSTALL_DIR/vigill (with legacy khipu symlink)"
else
  target="$(detect_target)"
  archive="vigill-${target}.tar.gz"
  if [ "$VERSION" = "latest" ]; then
    base_url="https://github.com/${REPO}/releases/latest/download"
  else
    base_url="https://github.com/${REPO}/releases/download/${VERSION}"
  fi

  tmpdir="$(mktemp -d)"
  trap 'rm -rf "$tmpdir"' EXIT

  echo "Downloading ${archive} from ${base_url}..."
  if ! curl -fsSL "${base_url}/${archive}" -o "${tmpdir}/${archive}" 2>/dev/null; then
    archive="khipu-${target}.tar.gz"
    echo "Falling back to legacy archive ${archive}..."
    curl -fsSL "${base_url}/${archive}" -o "${tmpdir}/${archive}"
  fi

  if curl -fsSL "${base_url}/SHA256SUMS" -o "${tmpdir}/SHA256SUMS" 2>/dev/null; then
    expected="$(grep " ${archive}\$" "${tmpdir}/SHA256SUMS" | awk '{print $1}' | head -n 1 || true)"
    if [ -n "$expected" ]; then
      verify_sha256 "${tmpdir}/${archive}" "$expected"
      echo "SHA-256 checksum verified."
    fi
  fi

  tar -xzf "${tmpdir}/${archive}" -C "$tmpdir"
  bin_path="$(find "$tmpdir" -type f \( -name vigill -o -name khipu \) | head -n 1)"
  if [ -z "$bin_path" ]; then
    echo "Could not locate vigill binary inside ${archive}" >&2
    exit 1
  fi
  install -m 0755 "$bin_path" "${INSTALL_DIR}/vigill"
  ln -sf "${INSTALL_DIR}/vigill" "${INSTALL_DIR}/khipu"
  echo "Installed vigill to ${INSTALL_DIR}/vigill (with legacy khipu symlink)"
fi

case ":${PATH}:" in
  *":${INSTALL_DIR}:"*) ;;
  *)
    echo ""
    echo "Add ${INSTALL_DIR} to your PATH:"
    echo "  export PATH=\"${INSTALL_DIR}:\$PATH\""
    ;;
esac

echo ""
echo "Next steps:"
echo "  vigill setup && vigill daemon install"
echo "  vigill login --server https://vigill.dev"
