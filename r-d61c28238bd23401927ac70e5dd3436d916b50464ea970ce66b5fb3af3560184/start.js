if (self !== top) {
  document.documentElement.replaceChildren();
} else if (isSecureContext && window.origin === "https://pinhive.xyz" &&
    location.origin === window.origin && ["/", "/index.html"].includes(location.pathname) &&
    document.querySelector("template#pinhive-shell")?.dataset.revision === "r-d61c28238bd23401927ac70e5dd3436d916b50464ea970ce66b5fb3af3560184" &&
    import.meta.url === "https://pinhive.xyz/r-d61c28238bd23401927ac70e5dd3436d916b50464ea970ce66b5fb3af3560184/start.js" &&
    "inert" in HTMLElement.prototype && "integrity" in Request.prototype && !navigator.serviceWorker?.controller &&
    "integrity" in HTMLScriptElement.prototype && "integrity" in HTMLLinkElement.prototype) {
  const app = document.createElement("script");
  app.type = "module";
  app.src = "/r-d61c28238bd23401927ac70e5dd3436d916b50464ea970ce66b5fb3af3560184/app.js";
  app.integrity = "sha256-q8R05WjYOF+409j6GHCqMvFcBZP0TsTkBIVTCYiNoSc=";
  app.crossOrigin = "anonymous";
  document.head.append(app);
}
