// IPC is accepted only from the main window's top frame, loaded from the app's
// own origin (risk E2). Kept free of Electron imports so it can be unit-tested.

function sameOrigin(rawUrl, origin) {
  try {
    return new URL(rawUrl).origin === new URL(origin).origin;
  } catch {
    return false;
  }
}

/**
 * @param {{ sender: unknown, senderFrame?: { url: string } | null }} event
 * @param {{ webContents: { mainFrame: unknown } } | null} mainWindow
 * @param {string} origin  e.g. http://127.0.0.1:3847
 */
function isTrustedSender(event, mainWindow, origin) {
  return Boolean(
    mainWindow &&
    event &&
    event.sender === mainWindow.webContents &&
    event.senderFrame &&
    event.senderFrame === mainWindow.webContents.mainFrame &&
    sameOrigin(event.senderFrame.url, origin)
  );
}

module.exports = { isTrustedSender, sameOrigin };
