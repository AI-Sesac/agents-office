param(
    [Parameter(Mandatory)][string]$Exe,
    [Parameter(Mandatory)][string]$RunDir,
    [int]$Port = 19226
)

$ErrorActionPreference = 'Stop'
$Exe = (Get-Item -LiteralPath $Exe).FullName
$RunDir = [IO.Path]::GetFullPath($RunDir)
if (Test-Path -LiteralPath $RunDir) { throw "RunDir must be new: $RunDir" }
if (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) {
    throw "Port in use: $Port"
}
New-Item -ItemType Directory -Path $RunDir | Out-Null
$env:OFFICE_DATA_DIR = Join-Path $RunDir 'data'
$env:WEBVIEW2_USER_DATA_FOLDER = Join-Path $RunDir 'profile'
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-port=$Port"

$app = Start-Process -FilePath $Exe -PassThru -RedirectStandardOutput (Join-Path $RunDir 'app.log') -RedirectStandardError (Join-Path $RunDir 'app.err')
Set-Content -LiteralPath (Join-Path $RunDir 'app.pid') -Value $app.Id
$app.WaitForExit()
exit $app.ExitCode
