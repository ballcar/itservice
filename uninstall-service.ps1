# ============================================================
#  ถอน SysCheck ออกจาก Windows Service
#  วิธีใช้: คลิกขวาที่ไฟล์นี้ -> Run with PowerShell
# ============================================================

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
    Write-Host "ต้องใช้สิทธิ์ผู้ดูแลระบบ - กำลังขอสิทธิ์..." -ForegroundColor Yellow
    Start-Process powershell -Verb RunAs -ArgumentList "-NoExit","-ExecutionPolicy","Bypass","-File","`"$PSCommandPath`""
    exit
}

$env:Path = [System.Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [System.Environment]::GetEnvironmentVariable('Path','User')

Write-Host "กำลังถอน Service..." -ForegroundColor White
Push-Location "$root\server"
node service\uninstall-service.cjs
Pop-Location

Start-Sleep -Seconds 5

$rule = Get-NetFirewallRule -DisplayName 'SysCheck Server (4100)' -ErrorAction SilentlyContinue
if ($rule) {
    $ans = Read-Host "ต้องการลบกฎ Firewall พอร์ต 4100 ด้วยไหม? (y/n)"
    if ($ans -eq 'y') {
        Remove-NetFirewallRule -DisplayName 'SysCheck Server (4100)'
        Write-Host "ลบกฎ Firewall แล้ว" -ForegroundColor Green
    }
}

Write-Host ""
Write-Host "เสร็จเรียบร้อย - ข้อมูลในฐานข้อมูลยังอยู่ครบ ไม่ได้ถูกลบ" -ForegroundColor Green
Read-Host "กด Enter เพื่อปิด"
