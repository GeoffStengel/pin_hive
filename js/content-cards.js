import { action, contentPreviewButton, contentViewLink, copyText, element, resetContentPreview } from "./ui.js";

const iconPaths = {
  content: "M5 3h9l5 5v13H5z M14 3v6h5",
  request: "M6 3h9l3 3v15H6z M9 10h6m-6 4h6m-6 3h4",
  edit: "m4 16 11-11 4 4L8 20H4z M13 7l4 4",
  copy: "M8 8h12v12H8z M16 8V4H4v12h4",
  preview: "M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6z M15 12a3 3 0 1 1-6 0a3 3 0 0 1 6 0",
  view: "M13 4h7v7m0-7-9 9 M9 5H4v15h15v-5",
  pin: "m16 3 5 5-4 1-2 5v3l-4-4-6 6 6-6-4-4h3l5-2z",
  health: "M3 12h5l3-7 3 14 2-7h5",
  add: "M6 3h9l3 3v15H6z M12 9v6m-3-3h6",
  share: "M12 15V3m-4 4 4-4 4 4 M5 12v8h14v-8",
  hide: "m6 15 6-6 6 6",
  chevron: "m6 9 6 6 6-6",
  refresh: "M4 11a8 8 0 0 1 14-5l2 3m0-5v5h-5M20 13a8 8 0 0 1-14 5l-2-3m0 5v-5h5"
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
