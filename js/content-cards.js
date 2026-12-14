import { action, contentPreviewButton, contentViewLink, copyText, element, resetContentPreview } from "./ui.js";

// Original PinHive line drawings, MIT. See docs/PUBLIC_WEBSITE_CANDIDATE.md.
const iconPaths = {
  content: "M6 2.5H13L18.5 8V21.5H6Z M13 2.5V8H18.5 M9 12H15 M9 16H13",
  request: "M7 3.5H14L19 8.5V20.5H5V3.5H7 M14 4V9H18 M8.5 12H15.5 M8.5 15.5H15.5",
  edit: "M4 20L5.2 14.9L16.8 3.3L20.7 7.2L9.1 18.8Z M14.6 5.5L18.5 9.4 M5.2 14.9L9.1 18.8",
  copy: "M9 8.5H20V21H9Z M5.5 15.5H4V3H15V5",
  preview: "M2 12Q12 -1 22 12Q12 25 2 12Z M15.2 12A3.2 3.2 0 1 0 8.8 12A3.2 3.2 0 1 0 15.2 12Z",
  view: "M10.5 5H4V20H19V13.5 M11 13L20 4 M13.5 4H20V10.5",
  pin: "M11 4.5L19.5 13 M12.6 6.1L8.4 10.3L4.8 10.6L13.4 19.2L13.7 15.6L17.9 11.4 M9.1 14.9L3 21",
  health: "M2.5 12H7L10 4.5L14 19.5L17 12H21.5",
  add: "M5.5 3H13.5L18.5 8V21H5.5Z M13.5 3V8H18.5 M9 14H15 M12 11V17",
  share: "M12 15.5V2.75 M7.5 7.25L12 2.75L16.5 7.25 M4 12.5V20.5H20V12.5",
  hide: "M5.5 15L12 8.5L18.5 15",
  chevron: "M5.5 9L12 15.5L18.5 9",
  refresh: "M4 11A8 8 0 0 1 19.5 9 M20 4.5V9.5H15 M20 13A8 8 0 0 1 4.5 15 M4 19.5V14.5H9"
};
const galleries = new WeakMap();
let nextId = 0;

/* START: Shared card anatomy and content actions */
export function cardIcon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const path = document.createElementNS(svg.namespaceURI, "path");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  path.setAttribute("d", iconPaths[name]);
  svg.append(path);
  return svg;
}

export function cardIconButton(name, label, handler) {
  const button = action("", handler);
  button.className = "content-card-icon-button";
  button.setAttribute("aria-label", label);
  button.title = label;
  button.append(cardIcon(name));
  return button;
}

export function compactAction(control, icon, label = control.textContent) {
  const name = control.getAttribute("aria-label") ?? control.textContent;
  control.classList.add("compact-action");
  if (label !== name) control.setAttribute("aria-label", name);
  control.title = name;
  const text = element("span", label);
  text.dataset.actionLabel = "";
  control.replaceChildren(cardIcon(icon), text);
  return control;
}

export function contentCid(cid) {
  const field = element("div", null, "content-card-full-cid");
  field.append(element("span", "Content CID", "record-note muted-note"), element("code", cid || "CID unavailable", "cid-value"));
  return field;
}

export function contentActions(panel, cid, controls, { compact = false } = {}) {
  const actions = element("div", null, "request-actions content-card-actions");
  if (!cid) {
    actions.append(...controls);
    return [actions];
  }
  const link = contentViewLink(cid);
  const preview = contentPreviewButton(cid);
  if (compact) {
    actions.classList.add("compact-toolbar");
    actions.setAttribute("role", "group");
    actions.setAttribute("aria-label", "Content actions");
    compactAction(preview, "preview", "Preview");
    compactAction(link, "view", "View");
  }
  const caution = element("p", "View Content opens an external IPFS gateway in a new tab. Unknown content may be unsafe.",
    "record-note muted-note content-card-caution");
  caution.id = panel.id + "-gateway";
  link.setAttribute("aria-describedby", caution.id);
  const [first, ...rest] = controls;
  if (first) actions.append(first);
  actions.append(preview, link, ...rest);
  return [actions, caution];
}

export function createContentCard({ key, title, cid, copyable = Boolean(cid), icon = "content", detailsLabel, referenceActions }) {
  const id = "content-card-" + ++nextId;
  const header = element("article", null, "content-card");
  const body = element("div", null, "content-card-body");
  const titleLine = element("div", null, "content-card-title-line");
  const heading = element("h3", null, "content-card-title");
  heading.id = id + "-title";
  heading.dir = "auto";
  titleLine.append(heading);
  const summary = element("p", null, "record-note muted-note content-card-summary");
  body.append(titleLine);
  const controls = referenceActions ? [...referenceActions] : [];
  if (!referenceActions) {
    const picture = element("span", null, "content-card-type-icon");
    picture.append(cardIcon(icon));
    header.append(picture);
    const shortCid = element("code", cid ? (cid.length > 19 ? cid.slice(0, 12) + "…" + cid.slice(-6) : cid) : "CID unavailable",
      "content-card-short-cid");
    shortCid.title = cid;
    body.append(shortCid);
    const copy = cardIconButton("copy", "Copy Content CID", () => void copyText(cid, "CID", copy));
    copy.disabled = !copyable;
    controls.push(copy);
  }
  body.append(summary);
  const toggle = cardIconButton("chevron", detailsLabel, () => galleries.get(header.parentElement)?.toggle(card));
  toggle.classList.add("content-card-toggle");
  controls.push(toggle);
  for (const button of controls) button.setAttribute("aria-describedby", heading.id);
  const panel = element("section", null, "content-card-details");
  const panelHeading = element("h3", null, "content-card-details-title");
  panelHeading.dir = "auto";
  panelHeading.id = id + "-heading";
  panel.id = id;
  panel.hidden = true;
  panel.setAttribute("aria-labelledby", panelHeading.id);
  toggle.setAttribute("aria-controls", panel.id);
  toggle.setAttribute("aria-expanded", "false");
  header.append(body, ...controls);
  panel.append(panelHeading);
  function setTitle(value) {
    heading.textContent = panelHeading.textContent = value;
    heading.title = value;
  }
  setTitle(title);

  const card = { key, header, panel, toggle, titleLine, summary, setTitle, open() {
    galleries.get(header.parentElement)?.expand(card);
  } };
  return card;
}
/* END: Shared card anatomy and content actions */

/* START: Responsive single-panel card grids */
export function createContentCardGrid(container, fallback) {
  let cards = [];
  let selected;

  function updatePanel(card, expanded) {
    card.header.classList.toggle("content-card-selected", expanded);
    card.toggle.setAttribute("aria-expanded", String(expanded));
    card.panel.hidden = !expanded;
    if (expanded) card.onExpand?.();
    else {
      resetContentPreview(card.panel);
      for (const details of card.panel.querySelectorAll("details[open]")) details.open = false;
      card.closeEditor?.();
    }
  }

  function select(card) {
    if (card === selected) return;
    if (selected) updatePanel(selected, false);
    selected = card;
    if (selected) updatePanel(selected, true);
  }

  function close() { select(undefined); }

  function expand(card) {
    if (cards.includes(card)) select(card);
  }

  galleries.set(container, { close, expand, toggle(card) {
    if (card === selected) close();
    else expand(card);
  } });

  container.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !selected || !selected.panel.contains(event.target)) return;
    event.preventDefault();
    const trigger = selected.toggle;
    close();
    trigger.focus();
  });

  return {
    render(nextCards) {
      const active = document.activeElement;
      const focused = cards.find(({ header, panel }) => header.contains(active) || panel.contains(active));
      const focusedPanel = focused?.panel.contains(active);
      const label = focused ? active.getAttribute("aria-label") ?? active.textContent : null;
      const nextSelection = selected && nextCards.find(({ key }) => key === selected.key);
      if (nextSelection !== selected) select(nextSelection);
      cards = nextCards;
      const nodes = cards.flatMap(({ header, panel }, index) => {
        // The sibling panel stays next in focus order while CSS places it after the visual row.
        panel.style.setProperty("--detail-row", String(index + 2));
        panel.style.setProperty("--detail-row-wide", String(Math.floor(index / 2) + 2));
        return [header, panel];
      });
      if (nodes.length === container.children.length && nodes.every((node, index) => container.children[index] === node)) return;
      container.replaceChildren(...nodes);
      if (focused) {
        const replacement = cards.find(({ key }) => key === focused.key);
        const region = replacement && (focusedPanel ? replacement.panel : replacement.header);
        const control = [...(region?.querySelectorAll("button, a[href], summary") ?? [])]
          .find((item) => !item.disabled && item.getClientRects().length &&
            (item.getAttribute("aria-label") ?? item.textContent) === label);
        (active.isConnected && !active.disabled && active.getClientRects().length ? active : control ?? replacement?.toggle ?? fallback)
          ?.focus({ preventScroll: true });
      }
    }
  };
}

export function closeContentCardGrids(view) {
  for (const grid of view.querySelectorAll(".content-card-grid")) galleries.get(grid)?.close();
}
/* END: Responsive single-panel card grids */
