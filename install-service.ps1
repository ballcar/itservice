# ============================================================
#  ติดตั้ง SysCheck เป็น Windows Service (รันเองตอนเปิดเครื่อง)
#  วิธีใช้: คลิกขวาที่ไฟล์นี้ -> Run with PowerShell
#          (หรือเปิด PowerShell แบบ Run as Administrator แล้วรัน .\install-service.ps1)
# ============================================================

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot

# ---------- ขอสิทธิ์ผู้ดูแลอัตโนมัติ ----------
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
    Write-Host "ต้องใช้สิทธิ์ผู้ดูแลระบบ - กำลังขอสิทธิ์ (จะมีหน้าต่าง UAC เด้งขึ้นมา ให้กด Yes)..." -ForegroundColor Yellow
    Start-Process powershell -Verb RunAs -ArgumentList "-NoExit","-ExecutionPolicy","Bypass","-File","`"$PSCommandPath`""
    exit
}

Write-Host ""
Write-Host "=====================================================" -ForegroundColor Cyan
Write-Host "  ติดตั้ง SysCheck เป็น Windows Service" -ForegroundColor Cyan
Write-Host "=====================================================" -ForegroundColor Cyan
Write-Host ""

# ---------- ให้แน่ใจว่ามี node/npm ใน PATH ----------
$env:Path = [System.Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [System.Environment]::GetEnvironmentVariable('Path','User')

$port = 4100

# ---------- 1) build หน้าเว็บ ----------
Write-Host "[1/5] กำลัง build หน้าเว็บ..." -ForegroundColor White
$distReady = Test-Path (Join-Path $root 'web\dist\index.html')
Push-Location $root
npm run build:web
$buildFailed = ($LASTEXITCODE -ne 0)
Pop-Location
if ($buildFailed) {
    if ($distReady) {
        # build พลาดแต่มีของเดิมอยู่แล้ว -> ใช้ของเดิมต่อได้ ไม่ต้องล้มทั้งกระบวนการ
        Write-Host "      ⚠ build ไม่สำเร็จ แต่มีหน้าเว็บเดิมอยู่แล้ว - ใช้ของเดิมไปก่อน" -ForegroundColor Yellow
        Write-Host "        (แก้ปัญหา build แล้วค่อยรัน npm run build:web ทีหลังได้)" -ForegroundColor Yellow
    } else {
        Write-Host "build ไม่สำเร็จ และยังไม่เคยมีหน้าเว็บมาก่อน - ติดตั้งต่อไม่ได้" -ForegroundColor Red
        Read-Host "กด Enter เพื่อปิด"
        exit 1
    }
} else {
    Write-Host "      เสร็จ" -ForegroundColor Green
}

# ---------- 2) ปิดตัวที่รันค้างอยู่บนพอร์ตนี้ ----------
Write-Host "[2/5] ตรวจสอบพอร์ต $port..." -ForegroundColor White
$conns = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
if ($conns) {
    foreach ($procId in ($conns.OwningProcess | Select-Object -Unique)) {
        $p = Get-Process -Id $procId -ErrorAction SilentlyContinue
        if ($p) {
            Write-Host "      ปิดโปรแกรมที่ใช้พอร์ตอยู่: $($p.ProcessName) (PID $procId)" -ForegroundColor Yellow
            Stop-Process -Id $procId -Force
        }
    }
    Start-Sleep -Seconds 2
} else {
    Write-Host "      พอร์ตว่าง" -ForegroundColor Green
}

# ---------- 3) ถอน service เดิม (ถ้ามี) ----------
Write-Host "[3/5] ตรวจสอบ service เดิม..." -ForegroundColor White
$existing = Get-Service -Name 'SysCheckServer' -ErrorAction SilentlyContinue
if ($existing) {
    Write-Host "      พบของเดิม - กำลังถอนออกก่อน" -ForegroundColor Yellow
    Push-Location "$root\server"
    node service\uninstall-service.cjs
    Pop-Location
    Start-Sleep -Seconds 6
} else {
    Write-Host "      ยังไม่มี ติดตั้งใหม่ได้เลย" -ForegroundColor Green
}

# ---------- 4) เปิด Windows Firewall ----------
Write-Host "[4/5] เปิด Windows Firewall พอร์ต $port (เฉพาะเครือข่ายส่วนตัว/ที่ทำงาน)..." -ForegroundColor White
$ruleName = 'SysCheck Server (4100)'
if (Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue) {
    Write-Host "      มีกฎอยู่แล้ว" -ForegroundColor Green
} else {
    New-NetFirewallRule -DisplayName $ruleName -Direction Inbound -Action Allow `
        -Protocol TCP -LocalPort $port -Profile Private,Domain | Out-Null
    Write-Host "      เพิ่มกฎเรียบร้อย" -ForegroundColor Green
}

# ---------- 5) ติดตั้ง service ----------
Write-Host "[5/5] ติดตั้ง Windows Service..." -ForegroundColor White
Push-Location "$root\server"
node service\install-service.cjs
Pop-Location

Write-Host ""
Write-Host "กำลังรอให้ service เริ่มทำงาน..." -ForegroundColor White
$ok = $false
foreach ($i in 1..20) {
    Start-Sleep -Seconds 2
    try {
        $r = Invoke-WebRequest -Uri "http://localhost:$port/api/health" -UseBasicParsing -TimeoutSec 3
        if ($r.StatusCode -eq 200) { $ok = $true; break }
    } catch { }
}

Write-Host ""
if ($ok) {
    $ip = (Get-NetIPAddress -AddressFamily IPv4 |
        Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } |
        Select-Object -First 1).IPAddress
    Write-Host "=====================================================" -ForegroundColor Green
    Write-Host "  ติดตั้งสำเร็จ!" -ForegroundColor Green
    Write-Host "=====================================================" -ForegroundColor Green
    Write-Host ""
    Write-Host "  เครื่องนี้เปิดที่ :  http://localhost:$port"
    Write-Host "  เครื่องอื่นเปิดที่:  http://${ip}:$port"
    Write-Host ""
    Write-Host "  ผู้ใช้เริ่มต้น  :  admin / 1234"
    Write-Host "  (กรุณาเปลี่ยนรหัสผ่านหลังเข้าใช้งานครั้งแรก)" -ForegroundColor Yellow
    Write-Host ""
    Write-Host "  ต่อจากนี้ระบบจะเปิดเองทุกครั้งที่เปิดเครื่อง"
    Write-Host "  ไม่ต้องเปิดหน้าต่าง PowerShell ค้างไว้แล้ว"
    Write-Host ""
    Start-Process "http://localhost:$port"
} else {
    Write-Host "service ติดตั้งแล้ว แต่ยังไม่ตอบสนองภายใน 40 วินาที" -ForegroundColor Yellow
    Write-Host "ลองดู log ที่: $root\server\daemon\syscheckserver.err.log"
    Write-Host "หรือเช็คสถานะด้วย: Get-Service SysCheckServer"
}

Write-Host ""
Read-Host "กด Enter เพื่อปิดหน้าต่างนี้"
