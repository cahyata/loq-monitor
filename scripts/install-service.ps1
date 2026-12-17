#Requires -RunAsAdministrator
# LOQ Monitor | Install the SensorService scheduled task
# Author: cahyata
# Copyright (c) 2026 cahyata
<#
.SYNOPSIS
  Registers SensorService as a scheduled task that starts at logon with the highest run level.

.DESCRIPTION
  The task runs under the user who owns the interactive session, so the service starts without a
  UAC prompt even when the installer was elevated with another administrator's credentials. It
  replaces any running copy of the service and starts the task immediately.

.PARAMETER Exe
  Path to SensorService.exe. Defaults to SensorService\out\SensorService.exe in this repository.

.PARAMETER TaskName
  Name of the scheduled task.

.PARAMETER User
  User (DOMAIN\Name) the task runs as. When omitted, the owner of explorer.exe in the current
  session is used, falling back to the identity this script runs under.

.PARAMETER Update
  Keeps the logon choice of the task that is already registered: with a logon trigger it stays
  automatic, without one it stays manual. A first install with this switch starts at logon.

.PARAMETER NoAutoStart
  Registers the task without the logon trigger. The service still starts now, and later from the
  app (START SERVICE button) or with: schtasks /run /tn "LOQ Monitor Service".
#>
param(
    [string]$Exe = (Join-Path $PSScriptRoot '..\SensorService\out\SensorService.exe'),
    [string]$TaskName = 'LOQ Monitor Service',
    [string]$User,
    [switch]$NoAutoStart,
    [switch]$Update
)

$ErrorActionPreference = 'Stop'

function Get-InteractiveUser {
    $sessionId = (Get-Process -Id $PID).SessionId
    $explorer = Get-CimInstance -ClassName Win32_Process -Filter "Name = 'explorer.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.SessionId -eq $sessionId } |
        Select-Object -First 1
    if ($explorer) {
        try {
            $owner = Invoke-CimMethod -InputObject $explorer -MethodName GetOwner -ErrorAction Stop
            if ($owner.User -and $owner.Domain) { return "$($owner.Domain)\$($owner.User)" }
        } catch {
            # Fall through to the identity this process runs under.
        }
    }
    return "$env:USERDOMAIN\$env:USERNAME"
}

if ($Update) {
    $existing = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    if ($existing -and -not $existing.Triggers) { $NoAutoStart = $true }
}
$Exe = (Resolve-Path $Exe).Path
$runAs = if ($User) { $User } else { Get-InteractiveUser }

$action    = New-ScheduledTaskAction -Execute $Exe -WorkingDirectory (Split-Path $Exe)
$principal = New-ScheduledTaskPrincipal -UserId $runAs -LogonType Interactive -RunLevel Highest
$settings  = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -StartWhenAvailable

Get-Process SensorService -ErrorAction SilentlyContinue | Stop-Process -Force
$register = @{ TaskName = $TaskName; Action = $action; Principal = $principal; Settings = $settings; Force = $true }
if (-not $NoAutoStart) { $register.Trigger = New-ScheduledTaskTrigger -AtLogOn -User $runAs }
Register-ScheduledTask @register | Out-Null
Start-ScheduledTask -TaskName $TaskName

$when = if ($NoAutoStart) { 'without a logon trigger' } else { 'to start at logon' }
Write-Host "Task '$TaskName' registered $when and started."
Write-Host "Executable: $Exe"
