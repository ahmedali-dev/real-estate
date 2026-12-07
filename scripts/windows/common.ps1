# Shared by the Windows Server setup and launcher. PowerShell 5.1 or newer.
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Assert-WindowsRuntime {
    if ($env:OS -ne 'Windows_NT') { throw 'Run this script in PowerShell on Windows Server.' }
    if (-not (Get-Command node.exe -ErrorAction SilentlyContinue)) { throw 'Install Node.js LTS from https://nodejs.org/ and reopen PowerShell.' }
    $versionOutput = @(& node.exe --version)
    if ($LASTEXITCODE -ne 0) { throw 'Node.js did not start successfully. Check node.exe --version inside this repository.' }
    $versionText = ($versionOutput -join [Environment]::NewLine)
    if ($versionText -notmatch '(?m)^\s*v?(\d+\.\d+\.\d+)\s*$') { throw 'Could not read the Node.js version. Run node.exe --version and verify that it prints a version such as v22.22.2.' }
    $version = [version]$Matches[1]
    if ($version -lt [version]'22.0.0' -or ($version.Major % 2) -ne 0) { throw 'Use a supported Node.js LTS version (22 or newer).' }
}

function Read-PrivateValue {
    param([string]$Prompt)
    $secure = Read-Host $Prompt -AsSecureString
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
}

function Resolve-ProjectNpm {
    # Version managers may provide npm.exe; the official installer usually provides npm.cmd.
    # Resolve only native applications, avoiding npm.ps1 execution-policy differences.
    foreach ($candidate in @('npm.exe', 'npm.cmd')) {
        $application = Get-Command -Name $candidate -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($null -ne $application) { return $application.Path }
    }
    throw 'npm was not found (checked npm.exe and npm.cmd). Install/select Node.js with npm included, then reopen PowerShell.'
}

function Invoke-ProjectNpm {
    param([string]$Directory, [string[]]$NpmArguments)
    Push-Location -LiteralPath $Directory
    try {
        $npmExecutable = Resolve-ProjectNpm
        & $npmExecutable @NpmArguments
        if ($LASTEXITCODE -ne 0) { throw ('npm failed in ' + $Directory + '. Resolve the error above and rerun setup.') }
    }
    finally { Pop-Location }
}
