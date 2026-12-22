#!/usr/bin/env sh
# Khipu one-line installer (macOS & Linux)
# Usage: curl -fsSL https://raw.githubusercontent.com/<owner>/khipu/main/install.sh | sh
set -eu

REPO="${KHIPU_REPO:-khipu-dev/khipu}"
INSTALL_DIR="${KHIPU_INSTALL_DIR:-$HOME/.local/bin}"
VERSION="${KHIPU_VERSION:-latest}"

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

# If executed inside a local Khipu git checkout with Cargo available, build & install directly.
if [ -f "./Cargo.toml" ] && grep -q 'name = "khipu"' ./Cargo.toml 2>/dev/null && command -v cargo >/dev/null 2>&1; then
  echo "Building khipu release binary from local source..."
  cargo build --release --locked
  install -m 0755 ./target/release/khipu "$INSTALL_DIR/khipu"
  echo "Installed khipu to $INSTALL_DIR/khipu"
else
  target="$(detect_target)"
  archive="khipu-${target}.tar.gz"
  if [ "$VERSION" = "latest" ]; then
    base_url="https://github.com/${REPO}/releases/latest/download"
  else
    base_url="https://github.com/${REPO}/releases/download/${VERSION}"
  fi

  tmpdir="$(mktemp -d)"
  trap 'rm -rf "$tmpdir"' EXIT

  echo "Downloading ${archive} from ${base_url}..."
  curl -fsSL "${base_url}/${archive}" -o "${tmpdir}/${archive}"

  if curl -fsSL "${base_url}/SHA256SUMS" -o "${tmpdir}/SHA256SUMS" 2>/dev/null; then
    expected="$(grep " ${archive}\$" "${tmpdir}/SHA256SUMS" | awk '{print $1}' | head -n 1 || true)"
    if [ -n "$expected" ]; then
      verify_sha256 "${tmpdir}/${archive}" "$expected"
      echo "SHA-256 checksum verified."
    fi
  fi

  tar -xzf "${tmpdir}/${archive}" -C "$tmpdir"
  bin_path="$(find "$tmpdir" -type f -name khipu | head -n 1)"
  if [ -z "$bin_path" ]; then
    echo "Could not locate khipu binary inside ${archive}" >&2
    exit 1
  fi
  install -m 0755 "$bin_path" "${INSTALL_DIR}/khipu"
  echo "Installed khipu to ${INSTALL_DIR}/khipu"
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
echo "  khipu setup && khipu daemon install"
echo "  khipu login --server https://khipu-cloud-291427235160.asia-east1.run.app"
