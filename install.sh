#!/usr/bin/env sh
# Vigill one-line cross-platform installer
# Supports:
#   - macOS (Apple Silicon & Intel, including Rosetta 2 detection)
#   - Linux (glibc, musl / Alpine / Void / older glibc < 2.35, WSL1/WSL2)
#   - Windows shells (Git Bash / MINGW, MSYS2, Cygwin)
#   - BSDs & other architectures (automatic Cargo source build fallback)
#
# Usage:
#   curl -fsSL https://vigill.dev/install.sh | sh
#   wget -qO- https://vigill.dev/install.sh | sh
#
# Flags:
#   --dry-run   Print detected platform, candidate targets, and install path without installing
#   -h, --help  Show help message
#
# Environment overrides:
#   VIGILL_DOWNLOAD_URL  Release download base URL (default: https://vigill.dev/releases)
#   VIGILL_REPO          GitHub owner/repo (default: draco121/khipu; used for cargo fallback or custom GitHub mirror)
#   VIGILL_VERSION       Release tag or "latest" (default: latest)
#   VIGILL_INSTALL_DIR   Destination directory (default: $HOME/.local/bin)
#   VIGILL_OS            Override OS detection (linux|darwin|windows|freebsd|...)
#   VIGILL_ARCH          Override architecture detection (x86_64|aarch64|...)
#   VIGILL_LIBC          Override Linux libc detection (gnu|musl)
#   VIGILL_GLIBC_VERSION Override detected glibc version (e.g. 2.31)
#   VIGILL_FORCE_SOURCE  Set to 1 to skip prebuilt archives and build via cargo
#   VIGILL_DRY_RUN       Set to 1 for dry-run mode
set -eu

REPO="${VIGILL_REPO:-${KHIPU_REPO:-draco121/khipu}}"
INSTALL_DIR="${VIGILL_INSTALL_DIR:-${KHIPU_INSTALL_DIR:-$HOME/.local/bin}}"
VERSION="${VIGILL_VERSION:-${KHIPU_VERSION:-latest}}"
if [ -n "${VIGILL_DOWNLOAD_URL:-}" ]; then
  DOWNLOAD_BASE="$(printf '%s' "$VIGILL_DOWNLOAD_URL" | sed 's:/*$::')"
elif [ -n "${VIGILL_REPO:-${KHIPU_REPO:-}}" ] && [ "$REPO" != "draco121/khipu" ]; then
  DOWNLOAD_BASE="https://github.com/${REPO}/releases"
else
  DOWNLOAD_BASE="https://vigill.dev/releases"
fi
DRY_RUN="${VIGILL_DRY_RUN:-0}"
FORCE_SOURCE="${VIGILL_FORCE_SOURCE:-0}"
MIN_GLIBC_MAJOR=2
MIN_GLIBC_MINOR=35

print_help() {
  cat <<EOF
Vigill installer (macOS, Linux, WSL, Git Bash/MSYS2/Cygwin)

Usage:
  curl -fsSL https://vigill.dev/install.sh | sh
  sh install.sh [--dry-run] [--help]

Environment variables:
  VIGILL_DOWNLOAD_URL  Release download base URL (default: https://vigill.dev/releases)
  VIGILL_REPO          GitHub repo (default: draco121/khipu)
  VIGILL_VERSION       Release tag or 'latest' (default: latest)
  VIGILL_INSTALL_DIR   Install path (default: \$HOME/.local/bin)
  VIGILL_OS            Override detected OS
  VIGILL_ARCH          Override detected architecture
  VIGILL_LIBC          Override Linux libc (gnu|musl)
  VIGILL_GLIBC_VERSION Override detected glibc version
  VIGILL_FORCE_SOURCE  Set to 1 to build from source with cargo
  VIGILL_DRY_RUN       Set to 1 to print detected targets without installing
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run)
      DRY_RUN=1
      ;;
    -h|--help)
      print_help
      exit 0
      ;;
    *)
      echo "Unknown option: $1 (try --help)" >&2
      exit 1
      ;;
  esac
  shift
done

to_lower() {
  printf '%s' "$1" | tr 'A-Z' 'a-z'
}

has_cmd() {
  command -v "$1" >/dev/null 2>&1
}

# Portable temporary directory + cleanup trap
tmpdir=""
cleanup() {
  if [ -n "$tmpdir" ] && [ -d "$tmpdir" ]; then
    rm -rf "$tmpdir"
  fi
}

make_tmpdir() {
  if tmpdir="$(mktemp -d 2>/dev/null)"; then
    :
  elif tmpdir="$(mktemp -d -t vigill 2>/dev/null)"; then
    :
  else
    tmpdir="/tmp/vigill-install.$$"
    mkdir -p "$tmpdir"
  fi
  trap cleanup EXIT INT TERM
}

detect_os() {
  if [ -n "${VIGILL_OS:-}" ]; then
    to_lower "$VIGILL_OS"
    return 0
  fi

  raw_os="$(uname -s 2>/dev/null || printf 'unknown')"
  case "$raw_os" in
    Linux*)
      printf 'linux'
      ;;
    Darwin*)
      printf 'darwin'
      ;;
    MINGW*|MSYS*|CYGWIN*|Windows_NT*)
      printf 'windows'
      ;;
    FreeBSD*)
      printf 'freebsd'
      ;;
    OpenBSD*)
      printf 'openbsd'
      ;;
    NetBSD*)
      printf 'netbsd'
      ;;
    DragonFly*)
      printf 'dragonfly'
      ;;
    SunOS*)
      printf 'solaris'
      ;;
    *)
      if [ "${OS:-}" = "Windows_NT" ]; then
        printf 'windows'
      else
        to_lower "$raw_os"
      fi
      ;;
  esac
}

detect_arch() {
  os_val="$1"

  if [ -n "${VIGILL_ARCH:-}" ]; then
    raw_arch="$VIGILL_ARCH"
  elif [ "$os_val" = "windows" ]; then
    # Prefer native host env vars on Windows so 32-bit/x64 shells on ARM64 detect arm64.
    if [ -n "${PROCESSOR_ARCHITEW6432:-}" ]; then
      raw_arch="$PROCESSOR_ARCHITEW6432"
    elif [ -n "${PROCESSOR_ARCHITECTURE:-}" ]; then
      raw_arch="$PROCESSOR_ARCHITECTURE"
    else
      raw_arch="$(uname -m 2>/dev/null || printf 'unknown')"
    fi
  else
    raw_arch="$(uname -m 2>/dev/null || printf 'unknown')"
  fi

  raw_arch_lower="$(to_lower "$raw_arch")"

  case "$raw_arch_lower" in
    x86_64|amd64|x64)
      arch_norm="x86_64"
      ;;
    arm64|aarch64|armv8l|armv8b|aarch64_be)
      arch_norm="aarch64"
      ;;
    i386|i486|i586|i686|x86)
      arch_norm="i686"
      ;;
    armv7l|armv7|armhf)
      arch_norm="armv7l"
      ;;
    armv6l|armv6)
      arch_norm="armv6l"
      ;;
    *)
      arch_norm="$raw_arch_lower"
      ;;
  esac

  # Apple Silicon running under Rosetta 2 reports x86_64 from uname -m.
  if [ "$os_val" = "darwin" ] && [ "$arch_norm" = "x86_64" ] && has_cmd sysctl; then
    translated="$(sysctl -n sysctl.proc_translated 2>/dev/null || printf '0')"
    if [ "$translated" = "1" ]; then
      arch_norm="aarch64"
    fi
  fi

  # Guard against 32-bit Linux userland running on a 64-bit ARM kernel (e.g. older Raspberry Pi OS).
  if [ "$os_val" = "linux" ] && [ "$arch_norm" = "aarch64" ] && has_cmd getconf; then
    long_bit="$(getconf LONG_BIT 2>/dev/null || printf '')"
    if [ "$long_bit" = "32" ]; then
      arch_norm="armv7l"
    fi
  fi

  printf '%s' "$arch_norm"
}

has_musl_loader() {
  for loader in /lib/ld-musl-*.so* /usr/lib/ld-musl-*.so*; do
    if [ -e "$loader" ]; then
      return 0
    fi
  done
  return 1
}

is_pure_musl() {
  if [ "${VIGILL_LIBC:-}" = "musl" ]; then
    return 0
  fi
  if [ "${VIGILL_LIBC:-}" = "gnu" ]; then
    return 1
  fi
  if [ -f /etc/alpine-release ]; then
    return 0
  fi
  if has_cmd ldd; then
    ldd_out="$(ldd --version 2>&1 || true)"
    case "$(to_lower "$ldd_out")" in
      *musl*) return 0 ;;
    esac
  fi
  if has_musl_loader; then
    # Only treat as pure musl when no glibc version is reported
    if ! has_cmd getconf || ! getconf GNU_LIBC_VERSION >/dev/null 2>&1; then
      return 0
    fi
  fi
  return 1
}

detect_glibc_version() {
  if [ -n "${VIGILL_GLIBC_VERSION:-}" ]; then
    printf '%s' "$VIGILL_GLIBC_VERSION"
    return 0
  fi

  if has_cmd getconf; then
    gv="$(getconf GNU_LIBC_VERSION 2>/dev/null | awk '{print $2}' || true)"
    if [ -n "$gv" ]; then
      printf '%s' "$gv"
      return 0
    fi
  fi

  if has_cmd ldd; then
    ldd_out="$(ldd --version 2>&1 | head -n 1 || true)"
    case "$(to_lower "$ldd_out")" in
      *glibc*|*"gnu libc"*|*"gnu c library"*)
        gv="$(printf '%s\n' "$ldd_out" | awk '{print $NF}' | tr -cd '0-9.')"
        if [ -n "$gv" ]; then
          printf '%s' "$gv"
          return 0
        fi
        ;;
    esac
  fi

  printf ''
}

glibc_is_older_than_min() {
  gv="$1"
  if [ -z "$gv" ]; then
    return 1
  fi
  major="$(printf '%s' "$gv" | awk -F. '{print $1}' | tr -cd '0-9')"
  minor="$(printf '%s' "$gv" | awk -F. '{print $2}' | tr -cd '0-9')"
  if [ -z "$major" ] || [ -z "$minor" ]; then
    return 1
  fi
  if [ "$major" -lt "$MIN_GLIBC_MAJOR" ]; then
    return 0
  fi
  if [ "$major" -eq "$MIN_GLIBC_MAJOR" ] && [ "$minor" -lt "$MIN_GLIBC_MINOR" ]; then
    return 0
  fi
  return 1
}

detect_linux_libc() {
  if [ -n "${VIGILL_LIBC:-}" ]; then
    to_lower "$VIGILL_LIBC"
    return 0
  fi

  if is_pure_musl; then
    printf 'musl'
    return 0
  fi

  gv="$(detect_glibc_version)"
  if [ -n "$gv" ] && glibc_is_older_than_min "$gv"; then
    printf 'musl'
    return 0
  fi

  printf 'gnu'
}

resolve_targets() {
  os_val="$1"
  arch_val="$2"
  libc_val="$3"

  case "$os_val" in
    darwin)
      case "$arch_val" in
        aarch64|x86_64) printf '%s-apple-darwin' "$arch_val" ;;
        *) printf '' ;;
      esac
      ;;
    linux)
      case "$arch_val" in
        aarch64|x86_64)
          if [ "$libc_val" = "musl" ]; then
            if is_pure_musl; then
              printf '%s-unknown-linux-musl' "$arch_val"
            else
              printf '%s-unknown-linux-musl %s-unknown-linux-gnu' "$arch_val" "$arch_val"
            fi
          else
            printf '%s-unknown-linux-gnu %s-unknown-linux-musl' "$arch_val" "$arch_val"
          fi
          ;;
        *) printf '' ;;
      esac
      ;;
    windows)
      case "$arch_val" in
        aarch64|x86_64) printf '%s-pc-windows-msvc' "$arch_val" ;;
        *) printf '' ;;
      esac
      ;;
    *)
      printf ''
      ;;
  esac
}

download_file() {
  url="$1"
  dest="$2"
  if has_cmd curl; then
    curl -fsSL "$url" -o "$dest"
  elif has_cmd wget; then
    wget -qO "$dest" "$url"
  else
    echo "Error: neither curl nor wget found. Please install one and retry." >&2
    return 1
  fi
}

compute_sha256() {
  file="$1"
  if has_cmd sha256sum; then
    sha256sum "$file" | awk '{print $1}' | tr 'A-F' 'a-f'
  elif has_cmd shasum; then
    shasum -a 256 "$file" | awk '{print $1}' | tr 'A-F' 'a-f'
  elif has_cmd openssl; then
    openssl dgst -sha256 "$file" | awk '{print $NF}' | tr 'A-F' 'a-f'
  elif has_cmd cksum && cksum -a sha256 "$file" >/dev/null 2>&1; then
    cksum -a sha256 "$file" | awk '{print $1}' | tr 'A-F' 'a-f'
  elif has_cmd certutil; then
    certutil -hashfile "$file" SHA256 2>/dev/null | tr -d '\r' | awk '/^[0-9a-fA-F]{64}$/ {print tolower($1); exit}'
  else
    printf ''
  fi
}

verify_sha256() {
  file="$1"
  expected="$(to_lower "$2")"
  actual="$(compute_sha256 "$file")"
  if [ -z "$actual" ]; then
    echo "Warning: no SHA-256 tool found (sha256sum/shasum/openssl/certutil); skipping checksum verification." >&2
    return 0
  fi
  if [ "$actual" != "$expected" ]; then
    echo "Checksum mismatch for $file (expected $expected, got $actual)" >&2
    return 1
  fi
  return 0
}

extract_archive() {
  archive_path="$1"
  dest_dir="$2"
  case "$archive_path" in
    *.tar.gz|*.tgz)
      if tar -xzf "$archive_path" -C "$dest_dir" 2>/dev/null; then
        return 0
      elif has_cmd gzip; then
        gzip -dc "$archive_path" | tar -xf - -C "$dest_dir"
        return $?
      fi
      echo "Error: failed to extract ${archive_path}." >&2
      return 1
      ;;
    *.zip)
      if has_cmd unzip; then
        unzip -oq "$archive_path" -d "$dest_dir"
        return $?
      elif has_cmd tar && tar -xf "$archive_path" -C "$dest_dir" 2>/dev/null; then
        return 0
      elif has_cmd powershell.exe; then
        win_archive="$archive_path"
        win_dest="$dest_dir"
        if has_cmd cygpath; then
          win_archive="$(cygpath -w "$archive_path")"
          win_dest="$(cygpath -w "$dest_dir")"
        fi
        powershell.exe -NoProfile -NonInteractive -Command "Expand-Archive -LiteralPath '${win_archive}' -DestinationPath '${win_dest}' -Force"
        return $?
      fi
      echo "Error: no zip extractor found (install unzip or tar with zip support)." >&2
      return 1
      ;;
    *)
      echo "Error: unknown archive format: ${archive_path}" >&2
      return 1
      ;;
  esac
}

# Atomic install avoids ETXTBSY when replacing a running vigill daemon binary
# and does not require GNU coreutils `install`.
install_binary() {
  src="$1"
  dest="$2"
  tmp_dest="${dest}.tmp.$$"
  cp "$src" "$tmp_dest"
  chmod 0755 "$tmp_dest"
  mv -f "$tmp_dest" "$dest"
}

install_legacy_alias() {
  os_val="$1"
  bin_name="$2"
  legacy_name="$3"
  if [ "$os_val" = "windows" ]; then
    install_binary "${INSTALL_DIR}/${bin_name}" "${INSTALL_DIR}/${legacy_name}"
  else
    ln -sf "${INSTALL_DIR}/${bin_name}" "${INSTALL_DIR}/${legacy_name}"
  fi
}

print_path_hint() {
  os_val="$1"
  case ":${PATH}:" in
    *":${INSTALL_DIR}:"*) return 0 ;;
  esac

  echo ""
  echo "Add ${INSTALL_DIR} to your PATH:"
  if [ "$os_val" = "windows" ]; then
    echo "  export PATH=\"${INSTALL_DIR}:\$PATH\"   # in ~/.bashrc"
    echo "  Or on PowerShell, prefer the native installer: irm https://vigill.dev/install.ps1 | iex"
    return 0
  fi

  shell_name="$(basename "${SHELL:-sh}")"
  case "$shell_name" in
    zsh)
      echo "  echo 'export PATH=\"${INSTALL_DIR}:\$PATH\"' >> ~/.zshrc && source ~/.zshrc"
      ;;
    bash)
      echo "  echo 'export PATH=\"${INSTALL_DIR}:\$PATH\"' >> ~/.bashrc && source ~/.bashrc"
      ;;
    fish)
      echo "  fish_add_path \"${INSTALL_DIR}\""
      ;;
    *)
      echo "  export PATH=\"${INSTALL_DIR}:\$PATH\""
      ;;
  esac
}

install_from_local_source() {
  os_val="$1"
  bin_ext=""
  if [ "$os_val" = "windows" ]; then
    bin_ext=".exe"
  fi
  echo "Building vigill release binary from local source..."
  cargo build --release --locked --bin vigill
  mkdir -p "$INSTALL_DIR"
  install_binary "./target/release/vigill${bin_ext}" "${INSTALL_DIR}/vigill${bin_ext}"
  install_legacy_alias "$os_val" "vigill${bin_ext}" "khipu${bin_ext}"
  echo "Installed vigill to ${INSTALL_DIR}/vigill${bin_ext} (with legacy khipu${bin_ext} alias)"
}

install_from_git_cargo() {
  os_val="$1"
  bin_ext=""
  if [ "$os_val" = "windows" ]; then
    bin_ext=".exe"
  fi
  git_url="https://github.com/${REPO}.git"
  echo "Building and installing vigill from source (${git_url}) via cargo..."
  cargo_root="${tmpdir}/cargo-root"
  mkdir -p "$cargo_root" "$INSTALL_DIR"
  if [ "$VERSION" = "latest" ]; then
    cargo install --git "$git_url" --locked --bin vigill --root "$cargo_root" --force
  else
    cargo install --git "$git_url" --tag "$VERSION" --locked --bin vigill --root "$cargo_root" --force
  fi
  install_binary "${cargo_root}/bin/vigill${bin_ext}" "${INSTALL_DIR}/vigill${bin_ext}"
  install_legacy_alias "$os_val" "vigill${bin_ext}" "khipu${bin_ext}"
  echo "Installed vigill to ${INSTALL_DIR}/vigill${bin_ext} (with legacy khipu${bin_ext} alias)"
}

os_val="$(detect_os)"
arch_val="$(detect_arch "$os_val")"
libc_val=""
glibc_ver=""
if [ "$os_val" = "linux" ]; then
  glibc_ver="$(detect_glibc_version)"
  libc_val="$(detect_linux_libc)"
fi

if [ "$os_val" = "windows" ]; then
  archive_ext="zip"
  bin_ext=".exe"
else
  archive_ext="tar.gz"
  bin_ext=""
fi

if [ "$VERSION" = "latest" ]; then
  base_url="${DOWNLOAD_BASE}/latest/download"
else
  base_url="${DOWNLOAD_BASE}/download/${VERSION}"
fi

targets="$(resolve_targets "$os_val" "$arch_val" "$libc_val")"

if [ "$DRY_RUN" = "1" ]; then
  echo "Vigill installer dry run:"
  echo "  OS:          ${os_val}"
  echo "  Arch:        ${arch_val}"
  if [ "$os_val" = "linux" ]; then
    echo "  Libc:        ${libc_val}"
    if [ -n "$glibc_ver" ]; then
      echo "  glibc:       ${glibc_ver}"
    fi
  fi
  if [ -n "$targets" ]; then
    echo "  Targets:     ${targets}"
  else
    echo "  Targets:     (none - will fall back to cargo source build)"
  fi
  echo "  Archive ext: .${archive_ext}"
  echo "  Base URL:    ${base_url}"
  echo "  Install dir: ${INSTALL_DIR}"
  exit 0
fi

# Prefer local source build when executed inside a Vigill/Khipu git checkout with Cargo available.
if [ -f "./Cargo.toml" ] && grep -qE 'name = "(vigill|khipu)"' ./Cargo.toml 2>/dev/null && has_cmd cargo; then
  install_from_local_source "$os_val"
  print_path_hint "$os_val"
  echo ""
  echo "Next step (all-in-one wizard: AI tools, repo hooks, browser login, cloud sync & daemon):"
  echo "  vigill setup"
  echo "  (Or pass \`vigill setup --local-only\` for offline-only mode.)"
  exit 0
fi

make_tmpdir
mkdir -p "$INSTALL_DIR"
installed=0

if [ "$FORCE_SOURCE" != "1" ] && [ -n "$targets" ]; then
  # Fetch checksum manifest once if available.
  checksums_file="${tmpdir}/SHA256SUMS"
  has_checksums=0
  if download_file "${base_url}/SHA256SUMS" "$checksums_file" 2>/dev/null; then
    has_checksums=1
  fi

  for target in $targets; do
    archive=""
    extract_dir="${tmpdir}/extract-${target}"
    mkdir -p "$extract_dir"

    for prefix in vigill khipu; do
      candidate="${prefix}-${target}.${archive_ext}"
      candidate_path="${tmpdir}/${candidate}"
      echo "Downloading ${candidate} from ${base_url}..."
      if download_file "${base_url}/${candidate}" "$candidate_path" 2>/dev/null; then
        archive="$candidate"
        break
      fi
    done

    if [ -z "$archive" ]; then
      echo "No prebuilt archive found for ${target}." >&2
      continue
    fi

    archive_path="${tmpdir}/${archive}"
    if [ "$has_checksums" = "1" ]; then
      expected="$(grep " ${archive}\$" "$checksums_file" | awk '{print $1}' | head -n 1 || true)"
      if [ -n "$expected" ]; then
        verify_sha256 "$archive_path" "$expected"
        echo "SHA-256 checksum verified."
      fi
    fi

    extract_archive "$archive_path" "$extract_dir"
    bin_path="$(find "$extract_dir" -type f -name "vigill${bin_ext}" | head -n 1 || true)"
    if [ -z "$bin_path" ]; then
      bin_path="$(find "$extract_dir" -type f -name "khipu${bin_ext}" | head -n 1 || true)"
    fi
    if [ -z "$bin_path" ]; then
      echo "Could not locate vigill${bin_ext} inside ${archive}" >&2
      continue
    fi

    install_binary "$bin_path" "${INSTALL_DIR}/vigill${bin_ext}"
    install_legacy_alias "$os_val" "vigill${bin_ext}" "khipu${bin_ext}"

    # Safety net: on Linux, if a gnu binary fails to run (e.g. older glibc), retry musl.
    if [ "$os_val" = "linux" ]; then
      case "$target" in
        *-gnu)
          if ! "${INSTALL_DIR}/vigill${bin_ext}" --version >/dev/null 2>&1; then
            echo "Warning: ${target} binary failed to run on this system (likely glibc mismatch); trying fallback target..." >&2
            rm -f "${INSTALL_DIR}/vigill${bin_ext}" "${INSTALL_DIR}/khipu${bin_ext}"
            continue
          fi
          ;;
      esac
    fi

    echo "Installed vigill (${target}) to ${INSTALL_DIR}/vigill${bin_ext} (with legacy khipu${bin_ext} alias)"
    installed=1
    break
  done
fi

if [ "$installed" != "1" ]; then
  if has_cmd cargo; then
    install_from_git_cargo "$os_val"
    installed=1
  else
    echo "" >&2
    echo "Could not install a prebuilt Vigill binary for ${os_val}/${arch_val}." >&2
    if [ -n "$targets" ]; then
      echo "Tried targets: ${targets}" >&2
    else
      echo "No prebuilt archive is published for this OS/architecture." >&2
    fi
    if [ "$os_val" = "windows" ]; then
      echo "Try the native Windows PowerShell installer:" >&2
      echo "  irm https://vigill.dev/install.ps1 | iex" >&2
    fi
    echo "Or install Rust (https://rustup.rs) and build from source:" >&2
    echo "  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh" >&2
    echo "  cargo install --git https://github.com/${REPO}.git --locked --bin vigill" >&2
    exit 1
  fi
fi

print_path_hint "$os_val"

echo ""
echo "Next step (all-in-one wizard: AI tools, repo hooks, browser login, cloud sync & daemon):"
echo "  vigill setup"
echo "  (Or pass \`vigill setup --local-only\` for offline-only mode.)"
