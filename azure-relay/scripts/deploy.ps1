param(
    [Parameter(Mandatory=$true)][ValidatePattern('^[a-fA-F0-9-]{36}$')][string]$SubscriptionId,
    [ValidateSet('southeastasia','eastasia','australiaeast','centralindia','eastus')][string]$Location = 'southeastasia',
    [switch]$PreflightOnly
)
$ErrorActionPreference = 'Stop'
$relayRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$privateRoot = Join-Path $relayRoot '.private'
$azureCli = Get-Command az -ErrorAction SilentlyContinue
if (-not $azureCli) { throw 'Azure CLI is not installed. Install it only from Microsoft, then sign in with az login. No resources created.' }
New-Item -ItemType Directory -Path $privateRoot -Force | Out-Null
function Invoke-AzureJson([string[]]$Arguments) {
    try { $result = @(& $azureCli.Source @Arguments --only-show-errors --output json 2>&1) }
    catch { throw 'Azure operation failed; private output suppressed. No paid-plan fallback is allowed.' }
    if ($LASTEXITCODE -ne 0) { throw 'Azure operation failed; private output suppressed. No paid-plan fallback is allowed.' }
    return ($result -join [Environment]::NewLine)
}
function Write-PrivateJson([string]$FilePath, [string]$Content) {
    [IO.File]::WriteAllText($FilePath, $Content, (New-Object Text.UTF8Encoding($false)))
}
$subscriptionUrl = 'https://management.azure.com/subscriptions/' + $SubscriptionId + '?api-version=2022-12-01'
$subscriptionJson = Invoke-AzureJson -Arguments @('rest','--method','get','--url',$subscriptionUrl)
$subscriptionFile = Join-Path $privateRoot 'subscription.json'
Write-PrivateJson $subscriptionFile $subscriptionJson
$preparedJson = & node (Join-Path $PSScriptRoot 'prepare-deployment.mjs') $subscriptionFile $SubscriptionId $Location
if ($LASTEXITCODE -ne 0) { throw 'Student subscription / spending-limit guard refused deployment. No resources created.' }
$prepared = $preparedJson | ConvertFrom-Json
if ($PreflightOnly) { $preparedJson; return }
$groupName = $prepared.resourceGroup
$existing = (Invoke-AzureJson -Arguments @('group','exists','--name',$groupName,'--subscription',$SubscriptionId)) | ConvertFrom-Json
if ($existing) {
    $existingGroup = (Invoke-AzureJson -Arguments @('group','show','--name',$groupName,'--subscription',$SubscriptionId)) | ConvertFrom-Json
    if ($existingGroup.tags.purpose -ne 'iuh-relay' -or $existingGroup.tags.managedBy -ne 'tool-drl') { throw 'Existing resource group is not owned by this relay; refuse to change it.' }
} else {
    Invoke-AzureJson -Arguments @('group','create','--name',$groupName,'--location',$Location,'--subscription',$SubscriptionId,'--tags','purpose=iuh-relay','managedBy=tool-drl') | Out-Null
}
$templateFile = Join-Path $privateRoot 'azure-template.json'
$parameterFile = '@' + (Join-Path $privateRoot 'azure-parameters.json')
$deploymentArgs = @('--resource-group',$groupName,'--subscription',$SubscriptionId,'--template-file',$templateFile,'--parameters',$parameterFile,'--mode','Incremental')
Invoke-AzureJson -Arguments (@('deployment','group','validate') + $deploymentArgs) | Out-Null
# A second fresh read prevents switching to an unbounded offer between checks.
Write-PrivateJson $subscriptionFile (Invoke-AzureJson -Arguments @('rest','--method','get','--url',$subscriptionUrl))
& node (Join-Path $PSScriptRoot 'prepare-deployment.mjs') $subscriptionFile $SubscriptionId $Location | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Subscription guard failed before provisioning.' }
Invoke-AzureJson -Arguments (@('deployment','group','create','--name','iuh-relay-safe') + $deploymentArgs) | Out-Null
$packageJson = & (Join-Path $PSScriptRoot 'package.ps1')
$package = $packageJson | ConvertFrom-Json
Invoke-AzureJson -Arguments @('webapp','deploy','--resource-group',$groupName,'--subscription',$SubscriptionId,'--name',$prepared.appName,'--src-path',$package.package,'--type','zip','--timeout','180000') | Out-Null
$keys = (Invoke-AzureJson -Arguments @('functionapp','keys','list','--resource-group',$groupName,'--subscription',$SubscriptionId,'--name',$prepared.appName)) | ConvertFrom-Json
if (-not $keys.functionKeys.default) { throw 'Function key was not returned; the Worker has not been changed.' }
$relaySecretsPath = Join-Path $privateRoot 'relay-secrets.json'
$relaySettings = Get-Content -LiteralPath $relaySecretsPath -Raw | ConvertFrom-Json
$relaySettings | Add-Member -NotePropertyName IUH_RELAY_FUNCTION_KEY -NotePropertyValue $keys.functionKeys.default -Force
Write-PrivateJson $relaySecretsPath ($relaySettings | ConvertTo-Json -Compress)
& node (Join-Path $PSScriptRoot 'check-remote.mjs')
if ($LASTEXITCODE -ne 0) { throw 'Relay deployed but the live check failed. The Worker has not been changed; investigate without upgrading plans.' }
Write-Output 'Azure relay is ready. No automatic Worker change, Telegram send, or IUH password submission was performed.'
