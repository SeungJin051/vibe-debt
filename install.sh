#!/bin/sh
set -eu

REPO="SeungJin051/vibe-debt"
INSTALL_DIR="${VIBEDEBT_INSTALL_DIR:-$HOME/.local/bin}"

OS="$(uname -s)"
ARCH="$(uname -m)"

case "$OS" in
  Darwin)
    case "$ARCH" in
      arm64|aarch64) TARGET="aarch64-apple-darwin" ;;
      x86_64) TARGET="x86_64-apple-darwin" ;;
      *) echo "Unsupported macOS arch: $ARCH" >&2; exit 1 ;;
    esac
    ;;
  Linux)
    case "$ARCH" in
      x86_64|amd64) TARGET="x86_64-unknown-linux-gnu" ;;
      aarch64|arm64) TARGET="aarch64-unknown-linux-gnu" ;;
      *) echo "Unsupported Linux arch: $ARCH" >&2; exit 1 ;;
    esac
    ;;
  *)
    echo "Unsupported OS: $OS. Download Windows zip from https://github.com/$REPO/releases" >&2
    exit 1
    ;;
esac

ARCHIVE="vibe-debt-${TARGET}.tar.gz"
URL="https://github.com/${REPO}/releases/latest/download/${ARCHIVE}"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

echo "Downloading vibe-debt (${TARGET})..."
curl -fsSL "$URL" -o "${TMP_DIR}/${ARCHIVE}"
tar -xzf "${TMP_DIR}/${ARCHIVE}" -C "$TMP_DIR"

mkdir -p "$INSTALL_DIR"
mv "${TMP_DIR}/vibe-debt" "${INSTALL_DIR}/vibe-debt"
chmod +x "${INSTALL_DIR}/vibe-debt"
ln -sf "${INSTALL_DIR}/vibe-debt" "${INSTALL_DIR}/vibedebt"

echo "Installed vibe-debt -> ${INSTALL_DIR}/vibe-debt (alias: vibedebt)"
"${INSTALL_DIR}/vibe-debt" setup || true

case ":$PATH:" in
  *":$INSTALL_DIR:"*) ;;
  *) echo "Add to your shell profile: export PATH=\"$INSTALL_DIR:\$PATH\"" ;;
esac
