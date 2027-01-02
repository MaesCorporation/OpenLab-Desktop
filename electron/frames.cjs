// What a frame inside the window may load. An artifact goes nowhere: an address would carry its content out (risk C5).
// The preview of Code is the exception: it loads its own server on this computer, whose address the engine gives.
const LOCAL = new Set(['127.0.0.1', 'localhost']);

function originOf(url) {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

function createFrameRules({ isAppUrl }) {
  const previews = new Set();
  return {
    /** The engine shows a folder at this address. Never one of the internet, never OpenLab itself. */
    addPreview(url) {
      if (URL.canParse(url) && new URL(url).protocol === 'http:' && LOCAL.has(new URL(url).hostname) && !isAppUrl(url)) previews.add(originOf(url));
    },
    isPreview: (url) => previews.has(originOf(url)),
    /** @param {string} from what the frame shows now: '' before its first page */
    mayLoad(url, from = '') {
      if (isAppUrl(url) || url === 'about:blank' || url === 'about:srcdoc') return true;
      return previews.has(originOf(url)) && !isAppUrl(from);
    },
  };
}

module.exports = { createFrameRules };
