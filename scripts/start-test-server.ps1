$process = Get-Process -Id 6632 -ErrorAction SilentlyContinue
if ($process) { $process | Stop-Process -Force }
Start-Sleep -Seconds 2
Set-Location F:\MyFinanceTool\dividend-dashboard
$env:PORT = "3001"
Start-Process -WindowStyle Hidden -FilePath "node" -ArgumentList "build\server.cjs"
Write-Output "Server starting on port 3001..."