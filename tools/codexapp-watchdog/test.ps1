[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$toolRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$sourceRoot = Join-Path $toolRoot "src"
$outputRoot = Join-Path $toolRoot "artifacts"
$compilerCandidates = @(
    "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe",
    "$env:WINDIR\Microsoft.NET\Framework\v4.0.30319\csc.exe"
)
$compiler = $compilerCandidates |
    Where-Object { Test-Path -LiteralPath $_ } |
    Select-Object -First 1

if (-not $compiler) {
    throw "Windows .NET Framework C# compiler was not found."
}

New-Item -ItemType Directory -Force -Path $outputRoot | Out-Null
$testExecutable = Join-Path $outputRoot "CodexAppWatchdog.Tests.exe"
$sources = @(
    (Join-Path $sourceRoot "HealthProbe.cs"),
    (Join-Path $sourceRoot "Models.cs"),
    (Join-Path $sourceRoot "ProcessSupervisor.cs"),
    (Join-Path $sourceRoot "RecoveryPolicy.cs"),
    (Join-Path $toolRoot "tests\TestRunner.cs")
)

$arguments = @(
    "/nologo",
    "/target:exe",
    "/platform:anycpu",
    "/optimize+",
    "/out:$testExecutable",
    "/reference:System.dll",
    "/reference:System.Core.dll",
    "/reference:System.Net.Http.dll",
    "/reference:System.Runtime.Serialization.dll"
) + $sources

& $compiler $arguments
if ($LASTEXITCODE -ne 0) {
    throw "CodexAppWatchdog test build failed with exit code $LASTEXITCODE."
}

& $testExecutable
if ($LASTEXITCODE -ne 0) {
    throw "CodexAppWatchdog tests failed with exit code $LASTEXITCODE."
}
