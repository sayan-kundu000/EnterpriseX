# EnterpriseX Backup & Restore Verification Script (Windows PowerShell)
param(
  [string]$BackupDir = ".\backups"
)

New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null
$stamp = Get-Date -Format "yyyyMMdd_HHmmss"
$source = ".\.data\enterprisex-state.json"
$target = Join-Path $BackupDir "enterprisex_state_$stamp.json"

if (Test-Path $source) {
  Copy-Item $source $target -Force
  $parsed = Get-Content $target -Raw | ConvertFrom-Json
  Write-Host "[backup] Snapshot created and validated at $target (journals=$($parsed.journalEntries.Count), pos=$($parsed.purchaseOrders.Count))"
} else {
  Write-Host "[backup] No local .data/enterprisex-state.json yet; start the server or run tests first."
}
