// "Is it you?", asked by the system itself: Windows Hello (face, fingerprint, PIN) or Touch ID.
// OpenLab only learns yes or no. Nothing of the user goes through here.
const { execFile } = require('node:child_process');
const path = require('node:path');

const HELLO = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Security.Credentials.UI.UserConsentVerifier, Windows.Security.Credentials.UI, ContentType = WindowsRuntime]
$task = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
function Wait-Answer($op, $type) { $t = $task.MakeGenericMethod($type).Invoke($null, @($op)); $t.Wait(); $t.Result }
if ($env:OPENLAB_CHECK -eq 'ask') {
  Wait-Answer ([Windows.Security.Credentials.UI.UserConsentVerifier]::RequestVerificationAsync($env:OPENLAB_MESSAGE)) ([Windows.Security.Credentials.UI.UserConsentVerificationResult])
} else {
  Wait-Answer ([Windows.Security.Credentials.UI.UserConsentVerifier]::CheckAvailabilityAsync()) ([Windows.Security.Credentials.UI.UserConsentVerifierAvailability])
}`;

function windowsHello(op, message) {
  const shell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return new Promise((resolve) => {
    execFile(
      shell,
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(HELLO, 'utf16le').toString('base64')],
      { windowsHide: true, timeout: op === 'ask' ? 110_000 : 15_000, env: { SystemRoot: process.env.SystemRoot, OPENLAB_CHECK: op, OPENLAB_MESSAGE: message } },
      (err, out) => resolve(!err && String(out).trim() === (op === 'ask' ? 'Verified' : 'Available'))
    );
  });
}

/** @param {'check'|'ask'} op  @returns {Promise<boolean>} false when the system has no such check, or when it says no */
async function systemCheck(op, message, { platform = process.platform, headless = false, systemPreferences } = {}) {
  if (headless) return false;
  const text = String(message || 'OpenLab').slice(0, 200);
  try {
    if (platform === 'win32') return await windowsHello(op === 'ask' ? 'ask' : 'check', text);
    if (platform === 'darwin') {
      if (!systemPreferences.canPromptTouchID()) return false;
      if (op === 'ask') await systemPreferences.promptTouchID(text);
      return true;
    }
  } catch {
    // refused, cancelled, or no such device
  }
  return false; // Linux has no common way to ask: the password stays
}

module.exports = { systemCheck };
