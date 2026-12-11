#requires -Version 7.0
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$process = Get-CimInstance Win32_Process -Filter "name='LeagueClientUx.exe'" |
    Where-Object { $_.CommandLine -match '--remoting-auth-token=' } |
    Select-Object -First 1
if (-not $process) {
    throw 'Open League of Legends and sign in before running this check.'
}

$port = [regex]::Match($process.CommandLine, '--app-port=(\d{1,5})(?:"|\s|$)').Groups[1].Value
$token = [regex]::Match($process.CommandLine, '--remoting-auth-token=([\w-]+)(?:"|\s|$)').Groups[1].Value
if (-not $port -or [int]$port -gt 65535 -or -not $token) {
    throw 'Could not read the local League client connection.'
}

$credential = [pscredential]::new('riot', (ConvertTo-SecureString $token -AsPlainText -Force))
$origin = "https://127.0.0.1:$port"
$sections = [ordered]@{
    Summoner = '/lol-summoner/v1/current-summoner'
    Ranked = '/lol-ranked/v1/current-ranked-stats'
    Matches = '/lol-match-history/v1/products/lol/current-summoner/matches'
    Mastery = '/lol-champion-mastery/v1/local-player/champion-mastery'
    Challenges = '/lol-challenges/v1/challenges/local-player'
}

foreach ($section in $sections.GetEnumerator()) {
    try {
        $response = Invoke-WebRequest -Uri ($origin + $section.Value) -Authentication Basic -Credential $credential -SkipCertificateCheck -MaximumRedirection 0 -NoProxy -TimeoutSec 10 -SkipHttpErrorCheck
        [pscustomobject]@{ Section = $section.Key; Status = $response.StatusCode; Length = $response.RawContentLength }
    } catch {
        [pscustomobject]@{ Section = $section.Key; Status = 'Unavailable'; Length = $null }
    }
}
