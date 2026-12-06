#!/usr/bin/env bash

# Builds the .vsix and installs it into VS Code.
# Set CODE_CLI to use another editor's command line, e.g. CODE_CLI=code-insiders.

cd "$(dirname "$0")"

find_code_cli() {
    if [ -n "${CODE_CLI:-}" ]; then
        echo "$CODE_CLI"
        return
    fi

    if command -v code >/dev/null 2>&1; then
        echo code
        return
    fi

    local mac="/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code"
    if [ -x "$mac" ]; then
        echo "$mac"
        return
    fi

    echo "VS Code's 'code' command was not found. In VS Code, run 'Shell Command: Install 'code' command in PATH', or set CODE_CLI." >&2
    exit 1
}

./build.sh
VSIX="dist/$(node -p "require('./package.json').name")-$(node -p "require('./package.json').version").vsix"
"$(find_code_cli)" --install-extension "$VSIX" --force
echo "Installed $VSIX. Reload VS Code windows (Developer: Reload Window) to use it."
