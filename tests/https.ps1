# Create an ephemeral localhost certificate without changing the machine trust store.
$ErrorActionPreference = 'Stop'
$rsa = [System.Security.Cryptography.RSA]::Create(2048)
try {
    $request = [System.Security.Cryptography.X509Certificates.CertificateRequest]::new(
        'CN=localhost', $rsa, [System.Security.Cryptography.HashAlgorithmName]::SHA256,
        [System.Security.Cryptography.RSASignaturePadding]::Pkcs1)
    $names = [System.Security.Cryptography.X509Certificates.SubjectAlternativeNameBuilder]::new()
    $names.AddIpAddress([System.Net.IPAddress]::Loopback)
    $request.CertificateExtensions.Add($names.Build())
    $now = [DateTimeOffset]::UtcNow
    $cert = $request.CreateSelfSigned($now.AddMinutes(-1), $now.AddMinutes(10))
    try {
        @{key=$rsa.ExportPkcs8PrivateKeyPem();cert=$cert.ExportCertificatePem()} |
            ConvertTo-Json -Compress | node "$PSScriptRoot/https.mjs"
        if ($LASTEXITCODE -ne 0) { throw 'HTTPS verification failed' }
    } finally { $cert.Dispose() }
} finally { $rsa.Dispose() }
