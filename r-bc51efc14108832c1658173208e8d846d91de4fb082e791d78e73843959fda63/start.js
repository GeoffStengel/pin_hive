if (self !== top) {
  document.documentElement.replaceChildren();
} else if (isSecureContext && window.origin === "https://pinhive.xyz" &&
    location.origin === window.origin && ["/", "/index.html"].includes(location.pathname) &&
    document.querySelector("template#pinhive-shell")?.dataset.revision === "r-bc51efc14108832c1658173208e8d846d91de4fb082e791d78e73843959fda63" &&
    import.meta.url === "https://pinhive.xyz/r-bc51efc14108832c1658173208e8d846d91de4fb082e791d78e73843959fda63/start.js" &&
    "inert" in HTMLElement.prototype && "integrity" in Request.prototype && !navigator.serviceWorker?.controller &&
    "integrity" in HTMLScriptElement.prototype && "integrity" in HTMLLinkElement.prototype) {
  const app = document.createElement("script");
  app.type = "module";
  app.src = "/r-bc51efc14108832c1658173208e8d846d91de4fb082e791d78e73843959fda63/app.js";
  app.integrity = "sha256-7u2zxrR+mi3E2DbqLgcFs+DCGXDaWGuWjb29A+r2N2M=";
  app.crossOrigin = "anonymous";
  document.head.append(app);
}
