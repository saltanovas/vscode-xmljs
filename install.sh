#!/usr/bin/env bash
#
# Builds the extension (see build.sh) and installs it into every VS Code edition found on this machine: Stable and Insiders.
#
# Usage:
#   ./install.sh
#
# Parameters:
#   none
#
# Requirements:
#   bash      macOS, Linux, or Windows through Git Bash / MSYS2 / Cygwin
#   node      reads package.json (checked by build.sh)
#   zip       packs the .vsix, or bsdtar as fallback (checked by build.sh)
#   VS Code   Stable and/or Insiders. Its command line is looked up on the PATH first, then in the default install folders.

set -euo pipefail
cd "$(dirname "$0")"

# ── Helpers ──────────────────────────────────────────────────────────────────

die() { echo "error: $*" >&2; exit 1; }

# Converts a Windows path (C:\Users\...) to the form bash understands.
unix_path() {
    if command -v cygpath >/dev/null 2>&1; then cygpath -u "$1"; else echo "$1"; fi
}

# ── VS Code lookup ───────────────────────────────────────────────────────────

# Each edition: command | macOS app name | Windows install folder
EDITIONS=(
    "code|Visual Studio Code|Microsoft VS Code"
    "code-insiders|Visual Studio Code - Insiders|Microsoft VS Code Insiders"
)

# Prints the default places of one edition's command line, one per line.
default_locations() {
    local cmd=$1 mac_app=$2 win_dir=$3

    case "$(uname -s)" in
        Darwin)
            echo "/Applications/$mac_app.app/Contents/Resources/app/bin/code"
            echo "$HOME/Applications/$mac_app.app/Contents/Resources/app/bin/code"
            ;;
        Linux)
            echo "/usr/share/$cmd/bin/$cmd"
            echo "/snap/bin/$cmd"
            ;;
        MINGW* | MSYS* | CYGWIN*)
            [ -n "${LOCALAPPDATA:-}" ] && echo "$(unix_path "$LOCALAPPDATA")/Programs/$win_dir/bin/$cmd"
            [ -n "${PROGRAMFILES:-}" ] && echo "$(unix_path "$PROGRAMFILES")/$win_dir/bin/$cmd"
            ;;
    esac
}

# Prints the command line of one edition, or nothing when it isn't installed.
find_cli() {
    local cmd=$1 mac_app=$2 win_dir=$3 path

    if command -v "$cmd" >/dev/null 2>&1; then
        command -v "$cmd"
        return
    fi

    while IFS= read -r path; do
        if [ -x "$path" ]; then
            echo "$path"
            return
        fi
    done < <(default_locations "$cmd" "$mac_app" "$win_dir")
}

# ── Main ─────────────────────────────────────────────────────────────────────

CLIS=()
for edition in "${EDITIONS[@]}"; do
    IFS='|' read -r cmd mac_app win_dir <<<"$edition"
    cli=$(find_cli "$cmd" "$mac_app" "$win_dir")
    [ -n "$cli" ] && CLIS+=("$cli")
done

[ ${#CLIS[@]} -gt 0 ] || die "VS Code was not found. Install it, or in VS Code run" \
    "'Shell Command: Install 'code' command in PATH'."

VSIX=$(./build.sh)

for cli in "${CLIS[@]}"; do
    echo "Installing into $cli"
    "$cli" --install-extension "$VSIX" --force
done

echo "Done. Reload VS Code windows (Developer: Reload Window) to use it."
