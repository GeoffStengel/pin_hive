function fail() {
  const notice = document.createElement("p");
  notice.setAttribute("role", "alert");
  notice.textContent = "PinHive could not confirm this version. Close this tab and reopen pinhive.xyz. Do not sign anything here.";
  document.body.replaceChildren(notice);
}
if (self !== top) {
  document.documentElement.replaceChildren();
} else if (isSecureContext && window.origin === "https://pinhive.xyz" &&
    location.origin === window.origin && ["/", "/index.html"].includes(location.pathname) &&
    document.querySelector("template#pinhive-shell")?.dataset.revision === "r-4d1f3760bc024bb10e2c796cad8ddea2b2b2d44c5e98c95d02f9084ade3e5bd2" &&
    import.meta.url === "https://pinhive.xyz/r-4d1f3760bc024bb10e2c796cad8ddea2b2b2d44c5e98c95d02f9084ade3e5bd2/start.js" &&
    "inert" in HTMLElement.prototype && "integrity" in Request.prototype && !navigator.serviceWorker?.controller &&
    "integrity" in HTMLScriptElement.prototype && "integrity" in HTMLLinkElement.prototype) {
  const app = document.createElement("script");
  app.type = "module";
  app.src = "/r-4d1f3760bc024bb10e2c796cad8ddea2b2b2d44c5e98c95d02f9084ade3e5bd2/app.js";
  app.integrity = "sha256-FgvfgJ6ORMKb29bxTpwZr1gd9CoTUKsFHU9Xl6Mj7UI=";
  app.crossOrigin = "anonymous";
  app.onerror = fail;
  document.head.append(app);
} else fail();
