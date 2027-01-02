// electron-builder configuration. Product identity comes from openlab.config.json.
// Code signing / notarization are wired in the distribution step through
// optional CI secrets; without them the build still succeeds, unsigned.
const APP = require('./openlab.config.json');

/** @type {import('electron-builder').Configuration} */
module.exports = {
  appId: APP.appId,
  productName: APP.name,
  copyright: `© ${new Date().getFullYear()} ${APP.name} contributors`,
  directories: { output: 'release', buildResources: 'build' },
  files: ['dist/**/*', 'electron/**/*', 'server/**/*', 'vendor/**/*', '!vendor/video/**', 'openlab.config.json', 'package.json', '!**/*.map', '!**/*.test.*'],
  asar: true,
  // Node and Python of their own for the closed boxes: the application never acts as one (fuses below).
  beforePack: async (context) => {
    await require('./scripts/node-runtime.cjs')(context);
    await require('./scripts/python-runtime.cjs')(context);
  },
  extraResources: [
    { from: 'runtime/${os}-${arch}', to: 'node' },
    { from: 'runtime-python/${os}-${arch}', to: 'python' },
    // The LGPL reader of old films, as separate files that can be replaced (scripts/video).
    { from: 'vendor/video', to: 'video' },
  ],
  // Auto-update source. Only the release workflow sets OPENLAB_PUBLISH=1: local and CI
  // test builds carry no app-update.yml, so their updater reports "unavailable".
  // Releases are created as drafts; electron-updater only sees them once published.
  publish: process.env.OPENLAB_PUBLISH === '1' ? [{ provider: 'github', owner: APP.repository.owner, repo: APP.repository.repo, releaseType: 'draft' }] : null,
  // Production dependencies (package.json "dependencies") are added automatically:
  // only what the backend needs at runtime. The UI is bundled by Vite.
  electronFuses: {
    // The backend runs in utilityProcess, so the binary never needs to act as plain Node.
    runAsNode: false,
    enableCookieEncryption: true,
    enableNodeOptionsEnvironmentVariable: false,
    enableNodeCliInspectArguments: false,
    enableEmbeddedAsarIntegrityValidation: true,
    onlyLoadAppFromAsar: true,
    grantFileProtocolExtraPrivileges: false,
  },
  win: {
    // The zip runs without being installed, its data beside it (electron/data-dir.cjs).
    target: [
      { target: 'nsis', arch: ['x64', 'arm64'] },
      { target: 'zip', arch: ['x64'] },
    ],
    icon: 'build/icon.png',
    artifactName: '${productName}-Portable-${version}-${arch}.${ext}',
  },
  nsis: {
    oneClick: false,
    perMachine: false,
    allowToChangeInstallationDirectory: true,
    // User data lives in %APPDATA%/OpenLab and is kept on uninstall.
    deleteAppDataOnUninstall: false,
    artifactName: '${productName}-Setup-${version}-${arch}.${ext}',
  },
  mac: {
    target: [
      { target: 'dmg', arch: ['arm64', 'x64'] },
      { target: 'zip', arch: ['arm64', 'x64'] },
    ],
    category: 'public.app-category.developer-tools',
    icon: 'build/icon.png',
    hardenedRuntime: true,
    entitlements: 'build/entitlements.mac.plist',
    entitlementsInherit: 'build/entitlements.mac.plist',
    extendInfo: { NSMicrophoneUsageDescription: 'Dictation: your voice is transcribed on this computer.' },
    // « Mac » in the name: its zip was taken for the one of Windows.
    artifactName: '${productName}-Mac-${version}-${arch}.${ext}',
  },
  linux: {
    target: [
      { target: 'AppImage', arch: ['x64'] },
      { target: 'deb', arch: ['x64'] },
    ],
    category: 'Development',
    icon: 'build/icon.png',
    maintainer: `${APP.name} contributors <noreply@users.noreply.github.com>`,
    artifactName: '${productName}-${version}-${arch}.${ext}',
  },
};
