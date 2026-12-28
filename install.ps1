# Install the Windows x64 binary for the current user.
param([string]$Tag = 'latest')
& {
    $ErrorActionPreference = 'Stop'
    if ($env:PROCESSOR_ARCHITECTURE -ne 'AMD64' -and $env:PROCESSOR_ARCHITEW6432 -ne 'AMD64') {
        throw 'This installer requires x64 Windows.'
    }
    $base = 'https://github.com/JohannesBertens/jreb-md-browser/releases'
    if ($Tag -eq 'latest') { $base += '/latest/download' }
    elseif ($Tag -match '^v\d+\.\d+\.\d+$') { $base += "/download/$Tag" }
    else { throw 'Expected a release tag such as v0.7.0' }

    $bin = $env:MD_EXPLORER_INSTALL_DIR
    if (!$bin) { $bin = Join-Path $env:LOCALAPPDATA 'Programs\md-explorer' }
    $work = New-Item -ItemType Directory -Path (Join-Path $env:TEMP ([guid]::NewGuid().ToString()))
    try {
        $sums = Join-Path $work.FullName 'SHA256SUMS'
        Invoke-WebRequest -UseBasicParsing "$base/SHA256SUMS" -OutFile $sums
        $entry = Select-String -Path $sums -Pattern '^([a-f0-9]{64})  (md-explorer-v[0-9.]+-win32-x64\.zip)$'
        if (!$entry) { throw 'Release has no Windows x64 archive.' }
        $file = $entry.Matches[0].Groups[2].Value
        $zip = Join-Path $work.FullName $file
        Invoke-WebRequest -UseBasicParsing "$base/$file" -OutFile $zip
        if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $entry.Matches[0].Groups[1].Value) {
            throw 'Checksum mismatch.'
        }
        Expand-Archive -LiteralPath $zip -DestinationPath $work.FullName
        New-Item -ItemType Directory -Force -Path $bin | Out-Null
        $exe = Join-Path $bin 'md-explorer.exe'
        Copy-Item (Join-Path $work.FullName 'md-explorer.exe') $exe -Force
        & $exe --version
        if ($LASTEXITCODE) { throw 'Version check failed.' }
        Write-Output "Installed in $bin. Add this directory to your user Path."
    } finally {
        Remove-Item -LiteralPath $work.FullName -Recurse -Force
    }
}
