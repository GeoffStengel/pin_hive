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
    document.querySelector("template#pinhive-shell")?.dataset.revision === "r-0474e1ab51393c6bf97f1f757cc26147dc28180c61cc6f2a47858d5b424f31b8" &&
    import.meta.url === "https://pinhive.xyz/r-0474e1ab51393c6bf97f1f757cc26147dc28180c61cc6f2a47858d5b424f31b8/start.js" &&
    "inert" in HTMLElement.prototype && "integrity" in Request.prototype && !navigator.serviceWorker?.controller &&
    "integrity" in HTMLScriptElement.prototype && "integrity" in HTMLLinkElement.prototype) {
  const app = document.createElement("script");
  app.type = "module";
  app.src = "/r-0474e1ab51393c6bf97f1f757cc26147dc28180c61cc6f2a47858d5b424f31b8/app.js";
  app.integrity = "sha256-AY04bTyR7r8P1bQ5O3UNYwsOyJk4GT1znpqw9I98oDE=";
  app.crossOrigin = "anonymous";
  app.onerror = fail;
  document.head.append(app);
} else fail();
