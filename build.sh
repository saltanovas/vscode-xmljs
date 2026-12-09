#!/usr/bin/env bash
#
# Builds dist/<name>-<version>.vsix without vsce: a VSIX is just a zip holding a manifest and the extension folder.
#
# Usage:
#   ./build.sh
#
# Parameters:
#   none. Name, version, publisher etc. are read from package.json.
#
# Requirements:
#   bash   macOS, Linux, or Windows through Git Bash / MSYS2 / Cygwin
#   node   reads package.json
#   zip    packs the .vsix. Without it, bsdtar is used: built into macOS and Windows 10+ (C:\Windows\System32\tar.exe).
#
# Output:
#   Progress goes to stderr; the path of the built .vsix to stdout, so callers can do: VSIX=$(./build.sh)

set -euo pipefail
cd "$(dirname "$0")"

# ── Helpers ──────────────────────────────────────────────────────────────────

die() { echo "error: $*" >&2; exit 1; }
log() { echo "$*" >&2; }

# Converts a Windows path (C:\Windows) to the form bash understands.
unix_path() {
    if command -v cygpath >/dev/null 2>&1; then cygpath -u "$1"; else echo "$1"; fi
}

# Prints a tar that can write zip files (bsdtar), or nothing.
find_bsdtar() {
    local tar candidates=(bsdtar tar)
    [ -n "${SYSTEMROOT:-}" ] && candidates+=("$(unix_path "$SYSTEMROOT")/System32/tar.exe")

    for tar in "${candidates[@]}"; do
        if command -v "$tar" >/dev/null 2>&1 && "$tar" --version 2>/dev/null | grep -q bsdtar; then
            echo "$tar"
            return
        fi
    done
}

# Zips the contents of a folder: make_zip <out.zip> <folder> <entries...>
make_zip() {
    local out=$1 dir=$2
    shift 2

    if command -v zip >/dev/null 2>&1; then
        (cd "$dir" && zip -qrX "$out" "$@")
    else
        "$(find_bsdtar)" --format=zip -cf "$out" -C "$dir" "$@"
    fi
}

# ── Dependencies ─────────────────────────────────────────────────────────────

command -v node >/dev/null 2>&1 || die "node is required: https://nodejs.org"
command -v zip >/dev/null 2>&1 || [ -n "$(find_bsdtar)" ] ||
    die "zip is required, e.g. 'apt install zip' or 'pacman -S zip' (MSYS2)."

# ── Read package.json ────────────────────────────────────────────────────────

# One value per line, XML-escaped, in the order read below.
{
    IFS= read -r NAME
    IFS= read -r VERSION
    IFS= read -r PUBLISHER
    IFS= read -r DISPLAY_NAME
    IFS= read -r DESCRIPTION
    IFS= read -r ENGINE
} < <(node -e '
    const pkg = require("./package.json");
    const xml = (s = "") => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
    [pkg.name, pkg.version, pkg.publisher, pkg.displayName, pkg.description, pkg.engines?.vscode]
        .forEach((value) => console.log(xml(value)));
')

[ -n "$NAME" ] && [ -n "$VERSION" ] && [ -n "$PUBLISHER" ] && [ -n "$ENGINE" ] ||
    die "package.json needs name, version, publisher and engines.vscode."

# ── Stage the package ────────────────────────────────────────────────────────

STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT

mkdir -p "$STAGE/extension" dist
cp package.json README.md "$STAGE/extension/"
cp -R src images syntaxes "$STAGE/extension/"

cat >"$STAGE/[Content_Types].xml" <<'XML'
<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension=".json" ContentType="application/json"/>
  <Default Extension=".js" ContentType="application/javascript"/>
  <Default Extension=".md" ContentType="text/markdown"/>
  <Default Extension=".png" ContentType="image/png"/>
  <Default Extension=".vsixmanifest" ContentType="text/xml"/>
</Types>
XML

cat >"$STAGE/extension.vsixmanifest" <<XML
<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Language="en-US" Id="${NAME}" Version="${VERSION}" Publisher="${PUBLISHER}" />
    <DisplayName>${DISPLAY_NAME}</DisplayName>
    <Description xml:space="preserve">${DESCRIPTION}</Description>
    <Tags></Tags>
    <Categories>Programming Languages,Linters,Formatters</Categories>
    <GalleryFlags>Public</GalleryFlags>
    <Icon>extension/images/icon.png</Icon>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="${ENGINE}" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionDependencies" Value="" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionPack" Value="" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="workspace" />
      <Property Id="Microsoft.VisualStudio.Code.LocalizedLanguages" Value="" />
      <Property Id="Microsoft.VisualStudio.Services.GitHubFlavoredMarkdown" Value="true" />
    </Properties>
  </Metadata>
  <Installation>
    <InstallationTarget Id="Microsoft.VisualStudio.Code"/>
  </Installation>
  <Dependencies/>
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Icons.Default" Path="extension/images/icon.png" Addressable="true" />
  </Assets>
</PackageManifest>
XML

# ── Pack ─────────────────────────────────────────────────────────────────────

OUT="$PWD/dist/$NAME-$VERSION.vsix"
rm -f "$OUT"
make_zip "$OUT" "$STAGE" "[Content_Types].xml" extension.vsixmanifest extension

log "Built $OUT"
echo "$OUT"
