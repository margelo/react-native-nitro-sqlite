$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes

$condition = [System.Windows.Automation.PropertyCondition]::new(
    [System.Windows.Automation.AutomationElement]::AutomationIdProperty,
    'nitro-sqlite-smoke-status'
)
$startedAt = if ($env:SMOKE_STARTED_AT) {
    [DateTimeOffset]::Parse($env:SMOKE_STARTED_AT).LocalDateTime
} else { Get-Date }
$timeout = (Get-Date).AddMinutes(2)
$lastObservation = ''
$status = 'The app window did not expose a smoke test result.'
do {
    $processes = @(Get-Process -Name NitroSQLiteWindowsSmoke -ErrorAction SilentlyContinue)
    $observation = ($processes | ForEach-Object { "pid=$($_.Id), window=$($_.MainWindowHandle), title=$($_.MainWindowTitle)" }) -join '; '
    if (!$observation) { $observation = 'No NitroSQLiteWindowsSmoke process is running.' }
    if ($observation -ne $lastObservation) {
        Write-Output $observation
        $lastObservation = $observation
    }
    foreach ($process in $processes) {
        $processCondition = [System.Windows.Automation.PropertyCondition]::new(
            [System.Windows.Automation.AutomationElement]::ProcessIdProperty,
            [int]$process.Id
        )
        $windows = [System.Windows.Automation.AutomationElement]::RootElement.FindAll(
            [System.Windows.Automation.TreeScope]::Children, $processCondition
        )
        foreach ($window in $windows) {
            $result = $window.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $condition)
            if (!$result) { continue }
            $nextStatus = $result.Current.Name
            if ($nextStatus -ne $status) { Write-Output "Smoke status: $nextStatus" }
            $status = $nextStatus
            if ($status -eq 'PASS') {
                Write-Output 'Nitro SQLite Windows smoke test passed.'
                exit 0
            }
            if ($status -like 'FAIL:*') { throw $status }
        }
    }
    Start-Sleep -Seconds 1
} while ((Get-Date) -lt $timeout)

Write-Output 'Accessibility diagnostics for the smoke process:'
foreach ($process in @(Get-Process -Name NitroSQLiteWindowsSmoke -ErrorAction SilentlyContinue)) {
    $processCondition = [System.Windows.Automation.PropertyCondition]::new(
        [System.Windows.Automation.AutomationElement]::ProcessIdProperty, [int]$process.Id
    )
    $windows = [System.Windows.Automation.AutomationElement]::RootElement.FindAll(
        [System.Windows.Automation.TreeScope]::Children, $processCondition
    )
    foreach ($window in $windows) {
        $elements = $window.FindAll(
            [System.Windows.Automation.TreeScope]::Subtree,
            [System.Windows.Automation.Condition]::TrueCondition
        )
        $elements | ForEach-Object {
            Write-Output "id=$($_.Current.AutomationId), name=$($_.Current.Name), control=$($_.Current.ControlType.ProgrammaticName)"
        }
    }
}
Get-WinEvent -FilterHashtable @{ LogName = 'Application'; StartTime = $startedAt } -ErrorAction SilentlyContinue |
    Where-Object { $_.ProviderName -in @('Application Error', 'Windows Error Reporting') -or $_.Message -match 'NitroSQLiteWindowsSmoke' } |
    Select-Object -First 20 TimeCreated, ProviderName, Message | Format-List | Out-String | Write-Output
Get-WinEvent -FilterHashtable @{ LogName = 'Microsoft-Windows-AppModel-Runtime/Admin'; StartTime = $startedAt } -ErrorAction SilentlyContinue |
    Select-Object -First 20 TimeCreated, ProviderName, Message | Format-List | Out-String | Write-Output
throw "Nitro SQLite Windows smoke test timed out. Last status: $status"
