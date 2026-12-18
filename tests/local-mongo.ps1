# Run from PowerShell 7 with an approved local mongod binary and the sibling Client built.
param([Parameter(Mandatory)][string]$MongoD)
$ErrorActionPreference = 'Stop'
$previous = $env:TEST_MONGODB_URI
$dir = New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ("caresync-"+[guid]::NewGuid()))
$log = Join-Path $dir.FullName 'mongo.log'
$probe = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,0)
$probe.Start()
$port = $probe.LocalEndpoint.Port
$probe.Stop()
Push-Location "$PSScriptRoot/.."
try {
    $arguments = "--bind_ip 127.0.0.1 --port $port --dbpath `"$($dir.FullName)`" --logpath `"$log`" --setParameter ttlMonitorSleepSecs=2"
    $server = Start-Process -FilePath $MongoD -WindowStyle Hidden -ArgumentList $arguments -PassThru
    $deadline = [DateTime]::UtcNow.AddSeconds(30)
    do {
        if ($server.HasExited -or [DateTime]::UtcNow -gt $deadline) { throw 'Temporary MongoDB startup failed' }
        Start-Sleep -Milliseconds 250
    } until ((Test-Path $log) -and (Select-String -Path $log -Pattern 'Waiting for connections' -Quiet))
    $env:TEST_MONGODB_URI = "mongodb://127.0.0.1:$port/caresync_test"
    npm.cmd run test:mongo
    if ($LASTEXITCODE) { throw 'Server live suite failed' }
    Set-Location ../CareSync-Client
    npm.cmd run test:identity:mongo
    if ($LASTEXITCODE) { throw 'Browser live suite failed' }
} finally {
    if ($server -and !$server.HasExited) { Stop-Process -InputObject $server }
    $env:TEST_MONGODB_URI = $previous
    Pop-Location
}
