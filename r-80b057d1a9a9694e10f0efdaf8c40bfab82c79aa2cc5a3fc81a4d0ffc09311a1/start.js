if (self !== top) {
  document.documentElement.replaceChildren();
} else if (isSecureContext && window.origin === "https://pinhive.xyz" &&
    location.origin === window.origin && ["/", "/index.html"].includes(location.pathname) &&
    document.querySelector("template#pinhive-shell")?.dataset.revision === "r-80b057d1a9a9694e10f0efdaf8c40bfab82c79aa2cc5a3fc81a4d0ffc09311a1" &&
    import.meta.url === "https://pinhive.xyz/r-80b057d1a9a9694e10f0efdaf8c40bfab82c79aa2cc5a3fc81a4d0ffc09311a1/start.js" &&
    "inert" in HTMLElement.prototype && "integrity" in Request.prototype && !navigator.serviceWorker?.controller &&
    "integrity" in HTMLScriptElement.prototype && "integrity" in HTMLLinkElement.prototype) {
  const app = document.createElement("script");
  app.type = "module";
  app.src = "/r-80b057d1a9a9694e10f0efdaf8c40bfab82c79aa2cc5a3fc81a4d0ffc09311a1/app.js";
  app.integrity = "sha256-SwilsJxwU80k3IwcLzU/DMrLk7sGcLiikT1Tpz0WEGA=";
  app.crossOrigin = "anonymous";
  document.head.append(app);
}
