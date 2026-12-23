# Writes the manifests that the winget community repository asks for, for a version that is already
# published, and validates them. Sending them is a pull request to microsoft/winget-pkgs.
#   .\packaging\winget.ps1 -Version 0.9.0
param([Parameter(Mandatory)] [string] $Version, [string] $Out = "target\winget")
$ErrorActionPreference = "Stop"

$id = "wolkowyski.wattscope"
$repo = "https://github.com/wolkowyski/wattscope"
$release = gh release view "v$Version" --repo wolkowyski/wattscope --json assets,publishedAt | ConvertFrom-Json
$asset = $release.assets | Where-Object name -eq "wattscope.exe"
if (-not $asset.digest) { throw "The release v$Version has no wattscope.exe with its hash" }

$folder = Join-Path $Out "manifests\w\wolkowyski\wattscope\$Version"
New-Item -ItemType Directory -Force $folder | Out-Null
function Write-Manifest($name, $kind, $body) {
    $schema = "# yaml-language-server: `$schema=https://aka.ms/winget-manifest.$kind.1.28.0.schema.json"
    $text = "$schema`n`nPackageIdentifier: $id`nPackageVersion: $Version`n$($body.Trim())`nManifestType: $kind`nManifestVersion: 1.28.0`n"
    [IO.File]::WriteAllText((Join-Path (Resolve-Path $folder) $name), $text.Replace("`r`n", "`n"))
}

Write-Manifest "$id.yaml" "version" "DefaultLocale: es-AR"
Write-Manifest "$id.installer.yaml" "installer" @"
MinimumOSVersion: 10.0.22000.0
InstallerType: portable
Commands:
- wattscope
ReleaseDate: $(([datetime] $release.publishedAt).ToString("yyyy-MM-dd"))
Installers:
- Architecture: x64
  InstallerUrl: $repo/releases/download/v$Version/wattscope.exe
  InstallerSha256: $($asset.digest.Replace("sha256:", "").ToUpper())
"@
$common = @"
Publisher: wolkowyski
PublisherUrl: https://github.com/wolkowyski
PublisherSupportUrl: $repo/issues
PackageName: wattscope
PackageUrl: $repo
License: MIT
LicenseUrl: $repo/blob/main/LICENSE
ReleaseNotesUrl: $repo/releases/tag/v$Version
Tags:
- energy
- hardware-monitor
- hwinfo
- power-consumption
- watts
"@
Write-Manifest "$id.locale.es-AR.yaml" "defaultLocale" @"
PackageLocale: es-AR
ShortDescription: Cuánta electricidad usa tu PC ahora mismo, parte por parte, cuánta lleva y cuánto cuesta.
Moniker: wattscope
$common
"@
Write-Manifest "$id.locale.en-US.yaml" "locale" @"
PackageLocale: en-US
ShortDescription: How much electricity your PC uses right now, part by part, how much it has used and what it costs.
$common
"@
winget validate --manifest $folder
if ($LASTEXITCODE) { throw "The manifests are not valid" }
Write-Host "Ready in $folder"
