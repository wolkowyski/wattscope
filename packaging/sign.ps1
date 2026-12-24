# Signs the version that GitHub built and publishes it. wattscope only updates itself to what has this signature.
# The key never leaves this PC: Windows keeps it, so nobody else can sign, not even somebody who gets into the
# GitHub account.
#
#   .\packaging\sign.ps1 -Version 1.0.0   signs the draft of that version, uploads the signature and publishes it
#   .\packaging\sign.ps1 -NewKey          makes the key, once, and prints the public one for src/desktop/github.rs
#   .\packaging\sign.ps1 -PublicKey       prints it again
#
# If the key is lost, make another one, change the public one and publish: whoever has an older version has to
# download that one by hand, once.
param([string]$Version, [switch]$NewKey, [switch]$PublicKey)
$ErrorActionPreference = 'Stop'
$name = 'wattscope-release'

if ($NewKey) {
  if ([System.Security.Cryptography.CngKey]::Exists($name)) { throw "There is a key already. Use -PublicKey to see it." }
  $null = [System.Security.Cryptography.CngKey]::Create([System.Security.Cryptography.CngAlgorithm]::ECDsaP256, $name)
}
if (-not [System.Security.Cryptography.CngKey]::Exists($name)) { throw "This PC does not have the key of wattscope." }
$key = [System.Security.Cryptography.CngKey]::Open($name)
if ($NewKey -or $PublicKey) {
  # The two coordinates of the point, after the eight bytes that say what it is.
  $blob = $key.Export([System.Security.Cryptography.CngKeyBlobFormat]::EccPublicBlob)
  return (($blob[8..71] | ForEach-Object { $_.ToString('x2') }) -join '')
}
if ($Version -notmatch '^\d+\.\d+\.\d+$') { throw "Say which version, like -Version 1.0.0" }

$folder = Join-Path ([System.IO.Path]::GetTempPath()) "wattscope-sign-$Version"
New-Item -ItemType Directory -Force $folder | Out-Null
gh release download "v$Version" --repo wolkowyski/wattscope --pattern 'wattscope.exe*' --dir $folder --clobber
if ($LASTEXITCODE) { throw "The release could not be downloaded." }
$hash = (Get-FileHash (Join-Path $folder 'wattscope.exe') -Algorithm SHA256).Hash.ToLower()
$published = ((Get-Content (Join-Path $folder 'wattscope.exe.sha256') -Raw) -split '\s')[0]
if ($hash -ne $published) { throw "What was downloaded is not what was published." }

# The version goes in what is signed: an old one cannot be passed off as a new one.
$bytes = [System.Text.Encoding]::ASCII.GetBytes("wattscope $Version $hash")
$signer = New-Object System.Security.Cryptography.ECDsaCng $key
$signer.HashAlgorithm = [System.Security.Cryptography.CngAlgorithm]::Sha256
$signature = ($signer.SignData($bytes) | ForEach-Object { $_.ToString('x2') }) -join ''
$file = Join-Path $folder 'wattscope.exe.sig'
[System.IO.File]::WriteAllText($file, "$signature`n")
gh release upload "v$Version" $file --repo wolkowyski/wattscope --clobber
if ($LASTEXITCODE) { throw "The signature could not be uploaded." }
gh release edit "v$Version" --repo wolkowyski/wattscope --draft=false
if ($LASTEXITCODE) { throw "The signature is there, but the release could not be published." }
"wattscope $Version is signed and published: $hash"
