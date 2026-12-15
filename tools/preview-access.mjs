// Operator-only development preview. Never part of either website profile.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { SigningKey, TypedDataEncoder, computeAddress } from "ethers";
import { chromium } from "playwright-core";
import { APP_VERSION, MOOP_CONFIG } from "../js/config.js";
import { accessDomain, accessLifetime, accessTypes } from "../js/wallet.js";
import { productionHeaders, primary, releaseContents, releaseMediaType } from "./release.mjs";

const site = "https://preview.pinhive.invalid";
const root = fileURLToPath(new URL("../", import.meta.url));
const modes = ["guest", "insufficient", "verified"];
const unit = 10n ** 18n;
const word = n => "0x" + n.toString(16).padStart(64, "0");

export async function provideFixture(page, mode, origin = site) {
  assert.ok(origin === site || origin === "http://127.0.0.1:49770");
  const key = new SigningKey(randomBytes(32));
  const address = computeAddress(key.publicKey);
  const account = address.toLowerCase();
  const seen = new Set();
  await page.exposeBinding("previewRequest", ({ frame }, { method, params }) => {
    assert.equal(frame, page.mainFrame());
    assert.equal(new URL(frame.url()).origin, origin);
    if (method === "eth_accounts" || method === "eth_requestAccounts") return [address];
    if (method === "eth_chainId") return "0x1";
    if (method === "eth_call") {
      const { to, data } = params[0];
      if (to.toLowerCase() !== MOOP_CONFIG.tokenAddress) return "0x";
      if (data === "0x313ce567") return word(18n);
      if (data === "0x70a08231" + account.slice(2).padStart(64, "0")) return word(mode === "verified" ? unit : unit - 1n);
    }
    if (mode === "verified" && method === "eth_signTypedData_v4" && params[0] === address) {
      const payload = JSON.parse(params[1]);
      const message = payload.message;
      assert.deepEqual(payload, TypedDataEncoder.getPayload(accessDomain, accessTypes, message));
      assert.equal(message.account, account);
      assert.equal(message.token, MOOP_CONFIG.tokenAddress);
      assert.equal(message.origin, origin);
      assert.equal(message.purpose, "Verify wallet ownership for PinHive only. No transfer or device access.");
      assert.match(message.nonce, /^0x[0-9a-f]{64}$/);
      const remaining = Number(message.expiresAt) * 1000 - Date.now();
      assert.ok(remaining > 0 && remaining <= accessLifetime && !seen.has(message.nonce));
      seen.add(message.nonce);
      return key.sign(TypedDataEncoder.hash(accessDomain, accessTypes, message)).serialized;
    }
    throw Error("Only synthetic ownership verification is available.");
  });
  await page.addInitScript(() => {
    if (window !== window.top) return;
    Object.defineProperty(window, "ethereum", { value: Object.freeze({
      on() {}, request: args => window.previewRequest(args)
    }) });
  });
}

/* START: Offline opening contract. No navigation, shell, registration or IPC. */
// Model the original, unparsed activation string. A future native receiver
// must independently reject ambiguous input before normalizing any URI.
export function modelOpening(args, state) {
  if (!Array.isArray(args) || args.length !== 1 || args[0] !== "pinhive-connect:open" ||
      state?.trustedPackage !== true || state.handlerMatches !== true) return "manual";
  if (state.window === "closed") return "welcome";
  if (state.window === "open") return "reveal";
  if (state.window === "review" || state.window === "paired") return "unchanged";
  return "manual";
}

async function openingPreview(page) {
  await page.exposeBinding("previewOpening", ({ frame }, value) => {
    if (frame !== page.mainFrame() || frame.url() !== site + "/#storage/personal") return;
    // Nothing about the receiver's state goes back to the caller.
    assert.equal(modelOpening([value], { trustedPackage: true, handlerMatches: true, window: "closed" }), "welcome");
  });
  await page.addInitScript(origin => {
    if (window !== window.top || location.origin !== origin) return;
    addEventListener("DOMContentLoaded", () => {
      const guide = document.querySelector("#node-walkthrough");
      const panel = document.createElement("section");
      panel.className = "setup-card";
      panel.setAttribute("aria-labelledby", "opening-heading");
      const heading = document.createElement("h2");
      heading.id = "opening-heading";
      heading.textContent = "Open PinHive Connect";
      const copy = document.createElement("p");
      copy.textContent = "Offline preview · No app will start. In Windows, cancel if the app or publisher is unfamiliar.";
      const button = document.createElement("button");
      button.type = "button";
      button.className = "button button-primary";
      button.textContent = "Connect";
      const status = document.createElement("p");
      status.id = "opening-status";
      status.setAttribute("role", "status");
      status.textContent = "Start IPFS Desktop first. Opening Connect grants no access.";
      let last = -Infinity;
      button.addEventListener("click", event => {
        if (!event.isTrusted || window !== window.top || document.hidden ||
            location.href !== "https://preview.pinhive.invalid/#storage/personal" ||
            performance.now() - last < 1500) return;
        last = performance.now();
        status.textContent = "In Connect, choose Connect to PinHive. Compare the address and code in the new tab before approving. Already connected? Keep using your approved tab.";
        void window.previewOpening("pinhive-connect:open").catch(() => {
          status.textContent = "Opening unavailable. Open the trusted app from Start. This tab has no node access.";
        });
      });
      const help = document.createElement("p");
      help.className = "muted-note";
      help.textContent = "Nothing opened? Use Windows Start to open your verified app. No installer is available here.";
      const actions = document.createElement("div");
      actions.className = "setup-actions";
      actions.append(button);
      panel.append(heading, copy, actions, status, help);
      guide.before(panel);
    }, { once: true });
  }, site);
}
/* END: Offline opening contract */

/* START: Theme comparison for intercepted preview responses only */
// Keep the only persisted value to a closed list of palette names. The site
// and signed fixture both use disposable profiles, with separate origins.
export async function installThemePreview(page, origin) {
  assert.ok(origin === site || origin === "http://127.0.0.1:49770");
  await page.addInitScript(expected => {
    if (top !== window || location.origin !== expected) return;
    const palettes = ["Quantum Hive", "Cyber Forest", "Digital Network"];
    const key = "pinhive.preview.palette";
    let choice = 0;
    try { choice = Math.max(0, palettes.indexOf(localStorage.getItem(key))); } catch { /* Private browsing. */ }
    addEventListener("DOMContentLoaded", () => {
      const header = document.querySelector(".app-header");
      if (!header) return;
      const bar = document.createElement("div");
      bar.className = "preview-palettes";
      bar.setAttribute("role", "radiogroup");
      bar.setAttribute("aria-label", "Preview theme");
      const apply = (index, save = true) => {
        document.documentElement.dataset.palette = String(index);
        for (const [i, button] of Array.from(bar.children).entries()) {
          button.setAttribute("aria-checked", String(i === index));
          button.tabIndex = i === index ? 0 : -1;
        }
        if (save) {
          try { localStorage.setItem(key, palettes[index]); } catch { /* The current view still works. */ }
        }
      };
      for (const [i, name] of palettes.entries()) {
        const button = document.createElement("button");
        button.type = "button";
        button.setAttribute("role", "radio");
        const label = document.createElement("span");
        label.textContent = name;
        button.append(label);
        button.addEventListener("click", () => apply(i));
        button.addEventListener("keydown", event => {
          const index = { ArrowRight: i + 1, ArrowLeft: i - 1, ArrowDown: i + 1, ArrowUp: i - 1,
            Home: 0, End: palettes.length - 1 }[event.key];
          if (!Number.isInteger(index)) return;
          event.preventDefault();
          const next = (index + palettes.length) % palettes.length;
          apply(next);
          bar.children[next].focus({ preventScroll: true });
        });
        bar.append(button);
      }
      header.querySelector(".app-header-actions").before(bar);
      apply(choice, false);

      const intro = document.getElementById("pin-entry-intro");
      const explore = intro.querySelector("a");
      explore.textContent = "Browse requests without a wallet";
      intro.replaceChildren("Keep files available by pinning a copy. Start with an IPFS address.", explore);
      const guestLink = document.querySelector("#my-pins-guest a");
      if (guestLink?.nextSibling?.textContent.trim() === "without a wallet.") {
        guestLink.textContent = "Browse public requests without a wallet";
        guestLink.nextSibling.remove();
      }
      // Decorative geometry lives outside the viewer and cannot intercept input.
      const lattice = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      lattice.setAttribute("viewBox", "0 0 198 96");
      lattice.setAttribute("aria-hidden", "true");
      lattice.classList.add("preview-lattice");
      for (let col = 0; col < 6; col++) {
        for (let row = 0; row < 3; row++) {
          const hex = document.createElementNS(lattice.namespaceURI, "path");
          hex.setAttribute("d", "M" + (19 + col * 31) + " " + (row * 36 + (col % 2 ? 0 : 18)) +
            "m-18 0 9-16h18l9 16-9 16h-18Z");
          lattice.append(hex);
        }
      }
      intro.append(lattice);

      // Consistent line icons without external resources or new action handlers.
      const icons = [
        "M8 3h8l-1 7 3 3v2H6v-2l3-3zM12 15v6",
        "M20.5 10.5a9 9 0 1 1-9-8 9 9 0 0 1 9 8ZM16 7l-3 6-6 3 3-6z",
        "M12 2l9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10",
        "M3 6Q3 3 12 3t9 3v12q0 3-9 3t-9-3zM3 6q0 3 9 3t9-3M3 12q0 3 9 3t9-3"
      ];
      document.querySelectorAll(".app-tabs .tab-icon").forEach((slot, index) => {
        if (!icons[index]) return;
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        const path = document.createElementNS(svg.namespaceURI, "path");
        path.setAttribute("d", icons[index]);
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.append(path);
        slot.replaceChildren(svg);
      });
      const viewport = document.querySelector('meta[name="viewport"]');
      if (viewport) viewport.content += ", viewport-fit=cover, interactive-widget=resizes-content";
      const footer = document.querySelector(".app-footer");
      const main = document.querySelector("#main-content");
      const small = matchMedia("(max-width: 759px), (max-height: 540px)");
      function positionFooter() {
        if (small.matches) main.append(footer);
        else main.after(footer);
      }
      small.addEventListener("change", positionFooter);
      positionFooter();
    }, { once: true });
  }, origin);
}

// Append once to the same-origin stylesheet in memory. No inline style,
// font, image request or policy change. These tokens never enter releaseContents.
export function themedStyles(original) {
  return Buffer.concat([original, Buffer.from(`
:root[data-palette="0"] {
  --background:#080f18; --surface:#0e1d29; --surface-raised:#162e37;
  --text:#edf9f5; --muted:#afc6cb; --accent:#b5fa73; --info:#64d9a6;
  --signal:#64d9a6; --shine:#82edba; --mesh:35deg;
}
:root[data-palette="1"] {
  --background:#090e0c; --surface:#102117; --surface-raised:#1c3623;
  --text:#ecf8e8; --muted:#b6ceb8; --accent:#a6ff46; --info:#9bdfa6;
  --signal:#387e49; --shine:#6be399; --mesh:60deg;
}
:root[data-palette="2"] {
  --background:#0d1020; --surface:#151e35; --surface-raised:#20334c;
  --text:#f0f4ff; --muted:#b8c8e6; --accent:#bcf77c; --info:#7edeea;
  --signal:#7866bd; --shine:#7edeea; --mesh:-32deg;
}
:root[data-palette] {
  --surface-hover:color-mix(in srgb,var(--signal) 18%,var(--surface-raised));
  --border:color-mix(in srgb,var(--info) 24%,var(--surface));
  --edge:color-mix(in srgb,var(--info) 58%,var(--surface));
  --accent-text:#10210f; --accent-hover:color-mix(in srgb,var(--accent) 78%,white);
  --section-expanded:color-mix(in srgb,var(--signal) 9%,var(--surface));
  --section-nested-expanded:var(--surface); --allocation-remaining:var(--edge);
  --inactive:var(--muted); --danger:#ff9898; --traffic-in:var(--info); --traffic-out:#d3baff;
  --wash:color-mix(in srgb,var(--signal) 12%,transparent);
  --glint:color-mix(in srgb,var(--signal) 24%,transparent);
  --gutter:clamp(12px,3vw,24px);
  --card:linear-gradient(135deg,var(--surface-raised),var(--surface) 98%);
  accent-color:var(--accent);
  scrollbar-color:var(--edge) var(--surface);
}
:root[data-palette] body {
  background:
    radial-gradient(ellipse at 18% 4%,var(--glint),transparent 49%),
    radial-gradient(ellipse at 90% 88%,var(--wash),transparent 45%),
    radial-gradient(circle,var(--glint) 1px,transparent 1.3px) 0 0 / 26px 26px,
    var(--background);
  overflow:auto;
}
:root[data-palette] .app-frame {
  background:var(--surface); border-color:var(--border);
  box-shadow:0 18px 72px #0006;
  /* Keep the workspace as the only scrolling region until short-screen mode. */
  grid-template-rows:auto auto minmax(0,1fr) auto;
}
@media (min-width:760px) and (min-height:541px) {
  :root[data-palette] .app-frame {
    width:min(calc(100% - 38px),900px); height:min(calc(100dvh - 40px),900px);
    border-radius:22px;
  }
}
:root[data-palette] .app-header {
  grid-template-columns:auto minmax(0,1fr) auto;
  padding:12px var(--gutter) 0;
  gap:10px;
  background:linear-gradient(var(--mesh),var(--wash),transparent 70%);
}
:root[data-palette] .app-header:has(.connect-icons) {grid-template-columns:auto auto minmax(0,1fr) auto}
:root[data-palette] .app-header-actions {justify-self:end}
:root[data-palette] .brand {min-height:44px; font-size:1.25rem; letter-spacing:-.045em}
:root[data-palette] .app-status {
  background:color-mix(in srgb,var(--background) 72%,var(--surface));
  padding-inline:10px; border-radius:12px; font-size:.78rem;
}
:root[data-palette] .connection-dot {box-shadow:0 0 0 4px var(--wash)}
:root[data-palette] .connection-indicator {gap:9px}
:root[data-palette] .connect-icon {width:44px}
.preview-palettes {
  display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); width:min(100%,463px);
  padding:3px; gap:2px; border:1px solid var(--border); border-radius:15px;
  background:var(--background); justify-self:center;
}
.preview-palettes button {
  display:flex; gap:6px; justify-content:center; align-items:center; min-width:0;
  background:none; border:1px solid transparent; border-radius:11px;
  color:var(--muted); line-height:1.18; font-size:.8rem; font-weight:600;
  padding:4px; text-wrap:balance;
}
.preview-palettes button::before {
  content:""; width:13px; height:15px; flex:none; background:linear-gradient(145deg,#64d9a6 48%,#b5fa73 49%);
  clip-path:polygon(50% 0,100% 25%,100% 75%,50% 100%,0 75%,0 25%);
}
.preview-palettes button:nth-child(2)::before {background:linear-gradient(145deg,#438e57 48%,#a6ff46 49%)}
.preview-palettes button:nth-child(3)::before {background:linear-gradient(145deg,#9983ed 48%,#7edeea 49%)}
.preview-palettes button[aria-checked=true] {
  color:var(--text); border-color:var(--info); background:linear-gradient(130deg,var(--glint),transparent),var(--surface-raised);
  box-shadow:0 1px 6px #0003; font-weight:750;
}
.preview-palettes button span {min-inline-size:0}
:root[data-palette] .app-tabs {gap:5px; padding:10px var(--gutter) 9px}
:root[data-palette] .app-tabs button {gap:8px; border-radius:11px; font-size:.9rem; border:1px solid transparent}
:root[data-palette] .app-tabs button[aria-selected=true] {
  background:linear-gradient(135deg,var(--glint),var(--wash)); border-color:var(--border); color:var(--accent);
}
:root[data-palette="2"] .app-tabs button[aria-selected=true] {color:var(--info)}
:root[data-palette] .tab-icon {display:flex}
.tab-icon svg {width:20px; height:20px; fill:none; stroke:currentColor; stroke-linecap:round; stroke-linejoin:round; stroke-width:1.8}
:root[data-palette] .workspace {padding:18px var(--gutter); line-height:1.5}
:root[data-palette] .workspace > h1 {font-size:clamp(1.38rem,3.2vw,1.8rem); letter-spacing:-.035em}
:root[data-palette] .workspace > .muted-note {font-size:.925rem; color:var(--muted)}
:root[data-palette] #pin-entry-intro {max-width:none;position:relative;margin-bottom:2px}
:root[data-palette] :is(#pin-entry-intro,#my-pins-guest) a {
  display:flex;align-items:center;gap:7px;width:fit-content;max-width:100%;min-height:44px;
  font-weight:650;color:var(--accent);text-decoration:none;
}
:root[data-palette] :is(#pin-entry-intro,#my-pins-guest) a::after {content:"→" / "";font-size:1.05rem}
:root[data-palette] #preview-source {
  color:var(--info);background:var(--wash);border-inline-start:3px solid var(--signal);
  font-size:.8rem;line-height:1.4;padding:7px 10px;border-radius:3px 9px 9px 3px;
}
.preview-lattice {
  display:none;position:absolute;right:0;top:-36px;width:190px;height:94px;
  pointer-events:none;fill:none;stroke:var(--signal);stroke-width:1.3;
  mask-image:linear-gradient(90deg,transparent,#0009);
}
.preview-lattice path:nth-child(5n) {fill:var(--wash)}
.preview-lattice path:nth-child(13) {fill:var(--glint);stroke:var(--accent)}
@media (min-width:760px) {
  .preview-lattice {display:block}
  :root[data-palette] #pin-entry-intro {padding-inline-end:196px}
}
:root[data-palette] .stat-tile-highlight {background:var(--surface-hover)}
:root[data-palette] .stat-tile-unknown {background:var(--surface-raised)}
:root[data-palette] #pin-preview-empty {margin-top:8px}
:root[data-palette] .site-scroll-area {scrollbar-gutter:stable both-edges; background:linear-gradient(var(--surface),transparent 10rem),color-mix(in srgb,var(--background) 42%,var(--surface))}
:root[data-palette] :is(.setup-card,.hive-overview,.content-card,.preview-empty,.community-storage-overview,.node-ratio,.moop-access) {
  background:var(--card); border-color:var(--border); border-radius:14px;
  box-shadow:inset 0 1px 0 #ffffff08,0 5px 14px #0001;
}
:root[data-palette] :is(.hive-art,.setup-card:first-child) {
  background:radial-gradient(ellipse at 98% 0,var(--glint),transparent 67%),var(--card);
}
:root[data-palette] :is(.setup-card,.setup-foot) {color:var(--text)}
:root[data-palette] .hive-art-outline {fill:var(--surface); stroke:var(--edge)}
:root[data-palette] .hive-art-shade {fill:var(--surface-raised); stroke:var(--info)}
:root[data-palette] .hive-art-mid {fill:var(--edge); stroke:var(--info)}
:root[data-palette] .hive-art-inset {stroke:var(--signal)}
:root[data-palette] .setup-progress span:not(.done,.current) {background:var(--border)}
:root[data-palette] :is(button,summary,select,input:not([type=checkbox],[type=radio]),.button,.guide-link) {
  min-block-size:44px; min-inline-size:44px; max-inline-size:100%; overflow-wrap:anywhere;
}
:root[data-palette] .app-header-actions .wallet-button {min-width:44px}
:root[data-palette] .skip-link:not(:focus-visible) {min-block-size:0;min-inline-size:0}
:root[data-palette] label:has(input:is([type=checkbox],[type=radio])) {min-height:44px;min-width:44px}
:root[data-palette] summary {align-content:center}
:root[data-palette] .button-outline {background-color:var(--surface-raised); border-color:var(--border)}
:root[data-palette] .button-primary:not([data-pin-feedback]) {
  color:var(--accent-text); background:linear-gradient(117deg,var(--accent) 14%,var(--shine)); border-color:transparent;
}
:root[data-palette] :is(input,select,textarea) {border-color:var(--edge); caret-color:var(--accent)}
:root[data-palette] input::placeholder {color:var(--muted)}
:root[data-palette] :is(input,select,textarea):focus {border-color:var(--accent)}
:root[data-palette] :focus-visible {outline:3px solid var(--info);outline-offset:2px}
:root[data-palette] :is(.preview-palettes button,.app-tabs button):focus-visible {outline-offset:-3px}
:root[data-palette] :is(pre,code,dd,.form-message,.record-note,.request-metadata,.static-viewer,.static-directory button) {overflow-wrap:anywhere; min-width:0}
:root[data-palette] pre {white-space:pre-wrap}
:root[data-palette] :is(dialog,#wallet-dropdown,.connect-status-panel) {
  border-color:var(--edge); color:var(--text); background:var(--surface);
  max-height:calc(100dvh - 24px - env(safe-area-inset-top) - env(safe-area-inset-bottom));
  overflow:auto; overscroll-behavior:contain;
}
:root[data-palette] #wallet-dropdown {max-height:calc(100dvh - var(--wallet-top,48px) - 12px - env(safe-area-inset-bottom))}
:root[data-palette] dialog::backdrop {background:rgb(3 9 14 / .76)}
@media (hover:hover) {
  :root[data-palette] :is(.button-outline,.preview-palettes button,.app-tabs button):hover {border-color:var(--info);color:var(--text)}
  :root[data-palette] .button-primary:enabled:hover {filter:brightness(1.06)}
}
@media (prefers-reduced-motion:no-preference) {
  :root[data-palette] :is(.button,.app-tabs button,.preview-palettes button) {transition:border-color .14s,box-shadow .14s}
}
@media (prefers-reduced-motion:reduce) {
  :root[data-palette] *, :root[data-palette] *::before, :root[data-palette] *::after {
    transition:none!important; animation:none!important; scroll-behavior:auto!important;
  }
}
@media (max-width:759px), (max-height:540px) {
  :root[data-palette] body {padding-inline:env(safe-area-inset-left) env(safe-area-inset-right);place-items:start center}
  :root[data-palette] .app-frame {
    width:min(100%,900px);height:100dvh;border:0;border-radius:0;
    grid-template-rows:auto minmax(0,1fr) auto;
  }
}
@media (max-width:759px) {
  :root[data-palette] .app-header,:root[data-palette] .app-header:has(.connect-icons) {
    grid-template-columns:minmax(0,1fr) auto auto;
    padding:max(6px,env(safe-area-inset-top)) var(--gutter) 0;gap:5px;
  }
  :root[data-palette] .app-header-actions {grid-column:3;grid-row:1}
  :root[data-palette] .connect-icons {grid-column:2;grid-row:1;padding:0}
  :root[data-palette] .preview-palettes {grid-column:1/-1;grid-row:2;width:min(100%,520px)}
  :root[data-palette] .app-header .wallet-button {width:auto;max-width:36vw}
  :root[data-palette] .app-header:has(.connect-icons) .wallet-button {width:44px}
  :root[data-palette] .app-header:has(.connect-icons) #wallet-button-label {position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
}
@media (max-width:759px), (max-height:540px) {
  :root[data-palette] .app-status {padding-inline:7px;font-size:.75rem}
  :root[data-palette] .site-scroll-area {grid-row:2;scrollbar-gutter:auto;min-width:0}
  :root[data-palette] #toast-stack {grid-row:2}
  :root[data-palette] .app-footer {padding-inline:var(--gutter);flex-wrap:wrap}
  :root[data-palette] .app-tabs {
    grid-row:3;background:var(--surface);border-top:1px solid var(--border);border-bottom:0;
    padding:5px 7px calc(5px + env(safe-area-inset-bottom));gap:3px;
  }
  :root[data-palette] .app-tabs button {flex-direction:column;gap:3px;font-size:.775rem;line-height:1.2;min-height:52px}
  :root[data-palette] .app-tabs .control-tip {display:none}
  :root[data-palette] .workspace {padding-block:13px}
  :root[data-palette] .workspace > h1 {text-wrap:balance}
  :root[data-palette] .app-header:not(:has(.connect-icons)) .app-status {grid-template-columns:minmax(0,.65fr) minmax(0,1fr)}
  :root[data-palette] .app-status .storage-indicator {font-size:.73rem}
  :root[data-palette] .static-directory {max-height:none;overflow:visible}
  :root[data-palette] :is(input,textarea,select) {font-size:max(1rem,16px)}
  :root[data-palette] .app-footer button {padding-inline:7px}
}
@media (max-width:429px) {
  .preview-palettes button {gap:4px;font-size:.76rem}
  .preview-palettes button span {max-inline-size:8ch}
  :root[data-palette] .app-header:has(.connect-icons) .brand span {display:none}
  :root[data-palette] .app-header:has(.connect-icons) .brand {width:44px;justify-content:center}
}
@media (max-height:540px) {
  :root[data-palette] .app-header {padding-top:max(5px,env(safe-area-inset-top));row-gap:4px}
  :root[data-palette] body,:root[data-palette] .app-frame {height:auto;min-height:100dvh}
  :root[data-palette] .app-frame {grid-template-rows:auto minmax(0,1fr) auto;overflow:visible}
  :root[data-palette] .site-scroll-area {overflow:visible}
  :root[data-palette] .app-tabs {position:sticky;bottom:0;z-index:4}
  :root[data-palette] .app-tabs button {flex-direction:row;min-height:44px;flex-wrap:wrap}
  :root[data-palette] .app-header .app-status {max-width:100%}
  :root[data-palette] {scroll-padding-block:10px 78px}
  :root[data-palette] :is(input,textarea,select) {scroll-margin-block:14px 80px}
}
@media (min-width:760px) and (max-width:960px) {
  :root[data-palette] .app-header:has(.connect-icons) .preview-palettes button::before {display:none}
  :root[data-palette] .app-header:has(.connect-icons) .wallet-button {width:96px}
}
`)]);
}
/* END: Theme comparison */

function allowedExample(mode, example) {
  return example === undefined || (mode === "guest" && example === "opening") ||
    (mode === "verified" && ["viewer", "directory", "PinHive", "MOOP"].includes(example));
}

export async function openPreview(browser, mode, example, themes = false) {
  assert.ok(modes.includes(mode));
  assert.ok(allowedExample(mode, example));
  const files = await releaseContents(root, APP_VERSION, primary);
  assert.ok(files.get("js/wallet.js").includes("createWalletSession"));
  const context = await browser.newContext({ offline: true, serviceWorkers: "block", acceptDownloads: false });
  const page = await context.newPage();
  try {
    if (themes) {
      files.set("css/style.css", themedStyles(files.get("css/style.css")));
      await installThemePreview(page, site);
    }
    page.setDefaultTimeout(10000);
    const headers = { ...productionHeaders, "Content-Security-Policy":
      productionHeaders["Content-Security-Policy"].replace(/connect-src [^;]+/, "connect-src 'none'") };
    await context.route("**/*", route => {
      const request = route.request();
      const url = new URL(request.url());
      const file = url.pathname.slice(1) || "index.html";
      if (url.origin !== site || url.search || request.method() !== "GET" || !files.has(file) ||
          request.frame() !== page.mainFrame() || (request.isNavigationRequest() && file !== "index.html")) return route.abort();
      return route.fulfill({ headers, contentType: releaseMediaType(file), body: files.get(file) });
    });
    context.on("page", popup => void popup.close());
    await page.addInitScript(() => {
      if (window !== window.top) return;
      let text = "";
      Object.defineProperty(navigator, "clipboard", { value: {
        writeText: async value => { text = String(value); }, readText: async () => text
      } });
      const block = event => {
        const link = event.target.closest?.("a");
        if (link && (link.hasAttribute("download") || link.origin !== location.origin) ||
            event.target.closest?.('input[type="file"]')) event.preventDefault();
      };
      for (const event of ["click", "auxclick"]) addEventListener(event, block, true);
      addEventListener("drop", event => { event.preventDefault(); event.stopImmediatePropagation(); }, true);
      // Allow the browser's plain-text paste only in the editable CID field.
      // Never read the system clipboard or inject files through paste or drop.
      addEventListener("paste", event => {
        const field = event.target;
        const data = event.clipboardData;
        if (field !== document.getElementById("cid-input") || !(field instanceof HTMLInputElement) ||
            field.readOnly || field.disabled || !data || data.files.length || !data.types.includes("text/plain") ||
            data.getData("text/plain").length > field.maxLength - field.value.length + field.selectionEnd - field.selectionStart) {
          event.preventDefault();
        }
      }, true);
    });
    if (mode !== "guest") await provideFixture(page, mode);
    await page.addInitScript(({ mode, themes, origin }) => {
      if (window !== window.top || location.origin !== origin) return;
      addEventListener("DOMContentLoaded", () => {
        const notice = document.createElement("p");
        notice.id = "preview-source";
        notice.className = "muted-note";
        notice.setAttribute("role", "status");
        const field = document.getElementById("cid-input");
        field.closest("form").before(notice);
        const manual = () => {
          document.title = "PinHive offline preview · " + mode;
          notice.textContent = themes ? "Offline preview · Address checks only. No live retrieval or personal files." :
            "Offline preview · Type or paste a public CID or IPFS link. Only the address is checked. Live retrieval and personal file selection are disabled.";
        };
        const mount = document.getElementById("pin-preview-mount");
        new MutationObserver(() => {
          const viewer = mount.querySelector(".static-viewer");
          if (!viewer) return manual();
          const controls = viewer.querySelector(".viewer-import");
          if (!controls) return;
          controls.previousElementSibling.textContent =
            "This offline preview uses generated examples only. Personal file selection is disabled.";
          if (controls.contains(document.activeElement)) viewer.querySelector("button").focus();
          for (const field of controls.querySelectorAll("select, input")) field.disabled = true;
        }).observe(mount, { childList: true });
        field.addEventListener("input", manual);
        manual();
      }, { once: true });
    }, { mode, themes, origin: site });
    if (example === "opening") await openingPreview(page);
    await page.goto(site + "/#storage/personal");
    const badge = page.locator("#moop-status-badge");
    await page.locator("#connect-wallet-button").click();
    await badge.filter({ hasText: mode === "guest" ? "No wallet" :
      mode === "verified" ? "Verify ownership" : "Insufficient balance" }).waitFor();
    if (mode === "verified") {
      await page.locator("#verify-access").click();
      await badge.filter({ hasText: "MOOP Verified" }).waitFor();
    }
    await page.keyboard.press("Escape");
    await page.locator(mode === "verified" ? "#storage-dashboard" : "#personal-access").waitFor();
    if (example === "opening") {
      await page.getByRole("button", { name: "Connect", exact: true }).focus();
      return page;
    }
    if (example) {
      await page.locator("#pin-tab").click();
      if (example === "viewer") {
        await page.locator("#cid-input").focus();
        return page;
      }
      const { exampleSite } = await import("../tests/viewer-sites.mjs");
      const name = example === "directory" ? "PinHive" : example;
      const { root, car } = await exampleSite(name);
      await page.locator("#cid-input").fill(root.cid.toString());
      await page.locator("#inspect-offline-cid").click();
      await page.locator(".static-viewer input").setInputFiles({
        name: example + "-synthetic.car", mimeType: "application/octet-stream", buffer: car
      });
      const index = page.getByRole("button", { name: "Preview index.html" });
      await index.waitFor();
      await page.locator("#preview-source").evaluate((notice, name) => {
        const title = "Synthetic " + name + " example";
        document.title = "PinHive · " + title;
        document.querySelector(".static-viewer h3").textContent = title;
        notice.textContent = title + " · Generated offline. Replace the CID to leave this example. No live retrieval.";
      }, name);
      if (example === "directory") return page;
      await index.click();
      await page.locator(".static-viewer iframe").waitFor();
    }
    return page;
  } catch (error) {
    await context.close();
    throw error;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const themes = process.argv[2] === "--themes";
  const args = process.argv.slice(themes ? 3 : 2);
  const [mode, example] = args;
  if (![1, 2].includes(args.length) || !modes.includes(mode) || !allowedExample(mode, example))
    throw Error("Choose guest, guest opening, insufficient or verified with an optional viewer example.");
  const browser = await chromium.launch({ channel: "msedge", headless: false, chromiumSandbox: true, args: [
    "--disable-background-networking", "--disable-component-update", "--disable-sync",
    "--disable-extensions", "--host-resolver-rules=MAP * ~NOTFOUND"
  ] });
  try {
    const page = await openPreview(browser, mode, example, themes);
    console.log("Offline synthetic preview. Close the preview tab to finish.");
    if (!page.isClosed()) await page.waitForEvent("close", { timeout: 0 });
  } finally { await browser.close(); }
}
