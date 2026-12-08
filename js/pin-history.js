import { action, element, formatRequestDate, setRequestMetadata, showMessage } from "./ui.js";
import { cardIconButton, contentActions, contentCid, createContentCard } from "./content-cards.js";
import { notify } from "./notifications.js";
import { formatStorageSize } from "./storage-size.js";

/* START: Pin-specific evidence and browser-local name editing */
export function createPinCard(cid, inspectHealth, saveName) {
  const card = createContentCard({ key: cid, cid, title: "Unnamed content", detailsLabel: "Pin details" });
  card.header.dataset.contentCid = cid;
  const observation = element("p", null, "record-note pin-record-observation");
  const metadata = element("dl", null, "content-card-metadata");
  const health = action("Check CID health", () => inspectHealth(cid));
  const edit = saveName ? action("Edit name", openEditor) : null;
  card.panel.append(observation, contentCid(cid), metadata, ...contentActions(card.panel, cid, edit ? [health, edit] : [health]));
  let localName = "";
  let draft;
  let editor;
  let field;
  let removal;
  let pencil;
  let editorTrigger;

  function openEditor(event) {
    editorTrigger = event.currentTarget;
    card.open();
    editor.hidden = false;
    for (const button of [pencil, edit]) button.setAttribute("aria-expanded", "true");
    field.value = draft ?? localName;
    field.focus();
  }

  function closeEditor() {
    if (!editor) return;
    editor.hidden = true;
    for (const button of [pencil, edit]) button.setAttribute("aria-expanded", "false");
  }

  if (saveName) {
    pencil = cardIconButton("edit", "Edit content name", openEditor);
    card.titleLine.append(pencil);
    editor = element("form", null, "pin-name-form");
    editor.id = card.panel.id + "-editor";
    editor.hidden = true;
    for (const button of [pencil, edit]) {
      button.setAttribute("aria-controls", editor.id);
      button.setAttribute("aria-expanded", "false");
    }
    const label = element("label", "Content name", "form-field");
    field = element("input");
    field.maxLength = 80;
    label.append(field);
    const explanation = element("p", "The name is saved in this browser. IPFS content and its CID stay the same.", "record-note muted-note");
    const actions = element("div", null, "request-actions");
    const message = element("p", null, "form-message");
    message.setAttribute("role", "status");
    field.addEventListener("input", () => {
      draft = field.value;
      showMessage(message, "");
    });
    const save = element("button", "Save name", "button button-primary button-small");
    save.type = "submit";
    function finishEditing() {
      draft = undefined;
      showMessage(message, "");
      closeEditor();
      if (!card.panel.hidden) editorTrigger?.focus();
    }
    const cancel = action("Cancel", finishEditing);
    removal = action("Remove custom name", () => void saveValue(""));
    removal.hidden = true;
    async function saveValue(value) {
      if (save.disabled) return;
      save.disabled = cancel.disabled = removal.disabled = field.disabled = true;
      try {
        if (!await saveName(cid, value)) {
          showMessage(message, "Use up to 80 characters without control characters.", true);
          return;
        }
        finishEditing();
        notify(value.trim() ? "Name saved." : "Custom name removed.", { type: "success", duration: 1300, overlay: true });
      } catch (error) {
        showMessage(message, error.message, true);
      } finally {
        save.disabled = cancel.disabled = removal.disabled = field.disabled = false;
      }
    }
    editor.addEventListener("submit", (event) => {
      event.preventDefault();
      void saveValue(field.value);
    });
    actions.append(save, cancel, removal);
    editor.append(label, explanation, actions, message);
    card.panel.append(editor);
  }

  return Object.assign(card, {
    closeEditor,
    update(data) {
      localName = data.localName || "";
      card.setTitle(data.displayName || "Unnamed content");
      if (removal) removal.hidden = !localName;
      card.summary.textContent = [data.bytes == null ? null : formatStorageSize(data.bytes), data.classification].filter(Boolean).join(" · ");
      observation.textContent = data.status;
      observation.dataset.verified = String(Boolean(data.verified));
      const fields = [];
      if (data.checkedAt) fields.push([data.checkedLabel, formatRequestDate(Math.floor(data.checkedAt / 1000))]);
      if (data.confirmedAt) fields.push(["Recorded", formatRequestDate(Math.floor(data.confirmedAt / 1000))]);
      fields.push(["Exact content size", data.bytes == null ? "Unknown" : formatStorageSize(data.bytes, { exact: true })]);
      setRequestMetadata(metadata, fields);
    }
  });
}
/* END: Pin-specific evidence and browser-local name editing */
