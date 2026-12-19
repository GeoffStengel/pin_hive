function fail() {
  document.documentElement.dataset.releaseBlocked = "true";
}
if (self === top && isSecureContext && window.origin === "https://pinhive.xyz" &&
    location.origin === window.origin && ["/", "/index.html"].includes(location.pathname) &&
    document.querySelector("template#pinhive-shell")?.dataset.revision === "r-61948921dd3f7480133df8ec87c57d5f9d08b46f5ef96f59cf09382af7f55cb8" &&
    import.meta.url === "https://pinhive.xyz/r-61948921dd3f7480133df8ec87c57d5f9d08b46f5ef96f59cf09382af7f55cb8/start.js" &&
    "inert" in HTMLElement.prototype && "integrity" in Request.prototype && !navigator.serviceWorker?.controller &&
    "integrity" in HTMLScriptElement.prototype && "integrity" in HTMLLinkElement.prototype) {
  const app = document.createElement("script");
  app.type = "module";
  app.src = "/r-61948921dd3f7480133df8ec87c57d5f9d08b46f5ef96f59cf09382af7f55cb8/app.js";
  app.integrity = "sha256-Vebayh29jSdSiFk4su5lj/cHum27yAhUjYlzuHWHVHo=";
  app.crossOrigin = "anonymous";
  app.onerror = fail;
  document.head.append(app);
} else fail();
