$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes

$condition = [System.Windows.Automation.PropertyCondition]::new(
    [System.Windows.Automation.AutomationElement]::AutomationIdProperty,
    'nitro-sqlite-smoke-status'
)
$timeout = (Get-Date).AddMinutes(2)
$status = 'The app window did not expose a smoke test result.'
do {
    $process = Get-Process -Name NitroSQLiteWindowsSmoke -ErrorAction SilentlyContinue
    if ($process -and $process.MainWindowHandle -ne 0) {
        $window = [System.Windows.Automation.AutomationElement]::FromHandle($process.MainWindowHandle)
        $result = $window.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $condition)
        if ($result) {
            $status = $result.Current.Name
            if ($status -eq 'PASS') {
                Write-Output 'Nitro SQLite Windows smoke test passed.'
                exit 0
            }
            if ($status -like 'FAIL:*') { throw $status }
        }
    }
    Start-Sleep -Seconds 1
} while ((Get-Date) -lt $timeout)

throw "Nitro SQLite Windows smoke test timed out. Last status: $status"
