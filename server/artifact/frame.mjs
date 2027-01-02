// Artifact rendering frame, served at /artifact-frame.
//
// The app embeds it as <iframe src="/artifact-frame" sandbox="allow-scripts">
// (no allow-same-origin → opaque origin: no cookies, no storage, no access to
// the parent or the preload). The artifact code arrives by postMessage and is
// written into this document, which keeps this response's CSP:
//   - scripts only from /vendor (+ inline/eval, needed by Babel and Tailwind),
//   - connect-src 'none': no fetch/XHR/WebSocket at all (API, Internet),
//   - no forms, no plugins, no nested frames.
// Libraries are the pinned, hash-checked files of vendor.lock.json.

import { tr } from '../i18n.mjs';

/** CSP for the frame. `origin` is this server's origin as seen by the client. */
export function artifactFrameCsp(origin) {
  const vendor = `${origin}/vendor/`;
  return [
    "default-src 'none'",
    `script-src ${vendor} 'unsafe-inline' 'unsafe-eval'`,
    `style-src ${vendor} 'unsafe-inline'`,
    `img-src ${vendor} data: blob:`,
    'font-src data:',
    'media-src data: blob:',
    "connect-src 'none'",
    "frame-src 'none'",
    "worker-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
    "frame-ancestors 'self'",
    // Sandboxed even when opened as its own window (opaque origin, scripts only).
    'sandbox allow-scripts',
  ].join('; ');
}

/** Bootstrap page: waits for the parent's code, then renders it. */
export function artifactFrameHtml(origin) {
  const v = (f) => `${origin}/vendor/${f}`;
  // The runtime below is serialized into the page; keep it self-contained.
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Artifact</title></head>
<body><script>
(function () {
  var MSG = ${JSON.stringify({ error: tr('Erreur', 'Error'), noExport: tr('Aucun composant exporté (export default) trouvé.', 'No exported component (export default) found.') })};
  var V = ${JSON.stringify({
    react: v('react.production.min.js'),
    reactDom: v('react-dom.production.min.js'),
    babel: v('babel.min.js'),
    tailwind: v('tailwindcss-browser.js'),
    lucide: v('lucide.min.js'),
    mermaid: v('mermaid.min.js'),
  })};
  function report(type, payload) {
    try { parent.postMessage(Object.assign({ source: 'openlab-artifact', type: type }, payload || {}), '*'); } catch (e) {}
  }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  var errorHook = '<script>window.addEventListener("error",function(e){parent.postMessage({source:"openlab-artifact",type:"error",message:String(e.message||e.error||' + JSON.stringify(MSG.error) + '),line:e.lineno||0},"*")});' +
    'window.addEventListener("unhandledrejection",function(e){parent.postMessage({source:"openlab-artifact",type:"error",message:String(e.reason&&e.reason.message||e.reason)},"*")});' +
    // Content height, so the app can size inline previews without an inner scrollbar.
    'window.addEventListener("load",function(){var last=0;function s(){var b=document.body;var h=Math.ceil(Math.max(b?b.scrollHeight:0,b?b.getBoundingClientRect().height:0));if(Math.abs(h-last)>2){last=h;parent.postMessage({source:"openlab-artifact",type:"size",height:h},"*")}}s();if(document.body)new ResizeObserver(s).observe(document.body);setTimeout(s,500);setTimeout(s,1500)});<\\/script>';
  // Design comments: the app asks which element is at (x, y); answers with a short description only.
  var pickHook = '<script>window.addEventListener("message",function(e){if(e.source!==parent)return;var d=e.data||{};if(d.type!=="openlab:pick")return;var el=document.elementFromPoint(Number(d.x)||0,Number(d.y)||0);var desc="";if(el){desc=el.tagName.toLowerCase();if(el.id)desc+="#"+el.id;var c=(typeof el.className==="string"?el.className:"").trim().split(/\\\\s+/).filter(Boolean).slice(0,3);if(c.length)desc+="."+c.join(".");var t=(el.innerText||el.textContent||"").trim().replace(/\\\\s+/g," ").slice(0,80);if(t)desc+=" « "+t+" »"}parent.postMessage({source:"openlab-artifact",type:"picked",id:d.id,element:desc},"*")});<\\/script>';
  var base = '<style>html,body{margin:0;min-height:100%;background:#fff;color:#111;font-family:system-ui,sans-serif}</style>';
  // Posted once the content is actually on screen (React root filled, Mermaid SVG drawn…).
  function renderedProbe(kind, check) {
    return '<script>window.addEventListener("load",function(){var n=0;' +
      // Is there anything to look at? A word, a picture, or a coloured shape: a white page is said to be empty.
      'function seen(){var b=document.body;if(!b)return false;if((b.innerText||"").trim())return true;var a=b.querySelectorAll("*");for(var i=0;i<a.length&&i<400;i++){var e=a[i],r=e.getBoundingClientRect();if(r.width<2||r.height<2)continue;if(/^(svg|img|canvas|video|input|button|select|textarea|iframe)$/i.test(e.tagName))return true;var c=getComputedStyle(e);if(c.backgroundImage!=="none"||!/^(rgba\\(0, 0, 0, 0\\)|transparent|rgb\\(255, 255, 255\\))$/.test(c.backgroundColor))return true}return false}' +
      '(function t(){var ok=' + check + ';if(ok||n++>40){parent.postMessage({source:"openlab-artifact",type:"rendered",kind:"' + kind + '",ok:!!ok,seen:seen()},"*")}else setTimeout(t,100)})()});<\\/script>';
  }

  // lucide-react compatible components built from the vanilla Lucide icon data.
  var lucideShim = '<script>(function(){var R=window.React,L=window.lucide||{},I=L.icons||{};var M={};' +
    'function mk(name,node){var C=function(p){p=p||{};var size=p.size||24;var a={xmlns:"http://www.w3.org/2000/svg",width:size,height:size,viewBox:"0 0 24 24",fill:"none",stroke:p.color||"currentColor",strokeWidth:p.strokeWidth||2,strokeLinecap:"round",strokeLinejoin:"round",className:p.className,style:p.style,onClick:p.onClick};' +
    'return R.createElement.apply(null,["svg",a].concat((node||[]).map(function(c,i){var at=Object.assign({key:i},c[1]);return R.createElement(c[0],at)})))};C.displayName=name;return C}' +
    'Object.keys(I).forEach(function(k){M[k]=mk(k,I[k]);M[k+"Icon"]=M[k]});window.LucideReact=new Proxy(M,{get:function(t,k){return t[k]||mk(String(k),[])}})})();<\\/script>';

  function scriptTag(src) { return '<script src="' + src + '"><\\/script>'; }

  function build(kind, code) {
    if (kind === 'svg') return '<!DOCTYPE html><html><head><meta charset="utf-8">' + base + errorHook + renderedProbe('svg', '!!document.querySelector("svg")') + '</head><body style="display:flex;align-items:center;justify-content:center;min-height:100vh">' + code + '</body></html>';
    if (kind === 'mermaid') {
      return '<!DOCTYPE html><html><head><meta charset="utf-8">' + base + errorHook + renderedProbe('mermaid', '!!document.querySelector(".mermaid svg")') + scriptTag(V.mermaid) + '</head><body style="padding:16px"><pre class="mermaid">' + esc(code) +
        '</pre><style>.mermaid svg{width:100%!important;max-width:100%!important;height:auto}</style><script>mermaid.initialize({startOnLoad:false,securityLevel:"strict",flowchart:{useMaxWidth:true}});' +
        // Layout needs a laid-out frame: wait for a real width and the fonts, and retry a failed layout (a hidden or
        // 0-px frame makes Mermaid measure nothing: "Could not find a suitable point..."); only the last error is reported.
        '(function(){var el=document.querySelector(".mermaid"),src=el.textContent,tries=0,waits=0;' +
        'function fail(e){parent.postMessage({source:"openlab-artifact",type:"error",message:String(e&&e.message||e)},"*")}' +
        'function go(){if(window.innerWidth<2&&waits++<100)return setTimeout(go,100);tries++;' +
        'mermaid.render("openlab-mmd-"+tries,src).then(function(r){el.innerHTML=r.svg}).catch(function(e){if(tries<3)setTimeout(go,300*tries);else fail(e)})}' +
        '(document.fonts&&document.fonts.ready?document.fonts.ready:Promise.resolve()).then(go,go)})();<\\/script></body></html>';
    }
    if (kind === 'react') {
      var cleaned = String(code)
        .replace(/^\\s*import\\s+[^;]*?from\\s+['"]lucide-react['"];?/gm, function (m) {
          var names = (m.match(/\\{([^}]*)\\}/) || [, ''])[1];
          return names ? 'const {' + names.replace(/\\bas\\b/g, ':') + '} = window.LucideReact;' : '';
        })
        .replace(/^\\s*import\\s+.*?from\\s+['"][^'"]+['"];?\\s*$/gm, '')
        .replace(/^\\s*import\\s+['"][^'"]+['"];?\\s*$/gm, '')
        .replace(/export\\s+default\\s+function\\s+([A-Za-z0-9_]+)/, 'function $1')
        .replace(/export\\s+default\\s+/g, 'const __DefaultExport__ = ')
        .replace(/^export\\s+/gm, '');
      var nameMatch = String(code).match(/export\\s+default\\s+function\\s+([A-Za-z0-9_]+)/);
      var target = nameMatch ? nameMatch[1] : '(typeof __DefaultExport__ !== "undefined" ? __DefaultExport__ : (typeof App !== "undefined" ? App : null))';
      var full = 'const { useState, useEffect, useMemo, useRef, useCallback, useReducer, useContext, createContext, Fragment } = React;\\n' +
        cleaned +
        '\\nconst __Target = ' + target + ';\\nif (!__Target) throw new Error(' + JSON.stringify(MSG.noExport) + ');\\n' +
        'ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(__Target));';
      // Source travels as JSON (never parsed as HTML), compiled explicitly with Babel.
      return '<!DOCTYPE html><html><head><meta charset="utf-8">' + base + errorHook + renderedProbe('react', 'document.getElementById("root").children.length>0') +
        scriptTag(V.react) + scriptTag(V.reactDom) + scriptTag(V.lucide) + lucideShim + scriptTag(V.tailwind) + scriptTag(V.babel) +
        '</head><body><div id="root"></div>' +
        '<script type="application/json" id="ol-src">' + JSON.stringify(full).replace(/</g, '\\\\u003c') + '<\\/script>' +
        '<script>try{var s=JSON.parse(document.getElementById("ol-src").textContent);' +
        'var out=Babel.transform(s,{filename:"artifact.tsx",presets:[["typescript",{isTSX:true,allExtensions:true}],"react"]}).code;(0,eval)(out);}' +
        'catch(e){parent.postMessage({source:"openlab-artifact",type:"error",message:String(e&&e.message||e)},"*")}<\\/script>' +
        '</body></html>';
    }
    // html
    var doc = String(code);
    if (/<html[\\s>]/i.test(doc)) {
      return doc.replace(/<head([^>]*)>/i, '<head$1>' + errorHook + renderedProbe('html', 'true') + scriptTag(V.tailwind));
    }
    return '<!DOCTYPE html><html><head><meta charset="utf-8">' + base + errorHook + renderedProbe('html', 'true') + scriptTag(V.tailwind) + '</head><body>' + doc + '</body></html>';
  }

  var rendered = false;
  window.addEventListener('message', function (e) {
    if (e.source !== parent || rendered) return;
    var d = e.data || {};
    if (d.type !== 'openlab:render' || typeof d.code !== 'string') return;
    rendered = true;
    var html = build(d.kind, d.code);
    html = /<\\/head>/i.test(html) ? html.replace(/<\\/head>/i, pickHook + '</head>') : pickHook + html;
    // Inline previews and thumbnails: no inner scrollbar, height follows the content.
    if (d.bare) {
      var bare = '<style>html,body{overflow:hidden!important;min-height:0!important}</style>';
      html = /<\\/head>/i.test(html) ? html.replace(/<\\/head>/i, bare + '</head>') : bare + html;
    }
    document.open();
    document.write(html);
    document.close();
  });
  report('ready');
})();
</script></body></html>`;
}
