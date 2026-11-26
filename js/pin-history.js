import { action, appendContentView, copyText, element, formatRequestDate, showMessage } from "./dashboard.js";
import { formatStorageSize } from "./storage-size.js";

const recordDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

export function setPinRecordStatus(row, status, note = "", verified = false) {
  const badge = row.querySelector(".pin-record-observation");
  badge.textContent = status;
  badge.dataset.verified = String(verified);
  const detail = row.querySelector(".pin-record-status-detail");
  detail.textContent = note;
  detail.hidden = !note;
}

/* START: Compact pin records */
export function pinRecord({ cid, title, bytes, confirmedAt, status, statusNote, verified, label, saveLabel }, inspectHealth) {
  const row = element("li", null, "pin-record");
  const tools = element("div", null, "pin-record-tools request-actions");
  const message = element("p", null, "form-message");
  message.setAttribute("role", "status");
  tools.append(action("Check CID health", () => inspectHealth(cid)), action("Copy CID", () => void copyText(cid, "CID", message)));
  const heading = element("h3", label || title || "Untitled content", "pin-record-title");
  const meta = element("p", null, "record-note muted-note pin-record-meta");
  meta.append(element("span", bytes == null ? "Size unknown" : formatStorageSize(bytes), "pin-record-size"));
  if (confirmedAt) meta.append(element("span", `Recorded ${recordDate.format(confirmedAt)}`));
  row.append(heading, meta, element("p", null, "record-note muted-note pin-record-observation"), tools);

  const details = element("details", null, "pin-record-details");
  details.append(element("summary", "Pin details"), element("code", cid, "cid-value"),
    element("p", null, "record-note muted-note pin-record-status-detail"));
  if (confirmedAt) {
    details.append(element("p", `Recorded ${formatRequestDate(Math.floor(confirmedAt / 1000))}`, "record-note muted-note"));
  }
  if (bytes != null) {
    details.append(element("p", `Exact content size · ${formatStorageSize(bytes, { exact: true })}`, "record-note muted-note"));
  }
  appendContentView(details, cid);
  if (saveLabel) {
    const form = element("form", null, "pin-label-form");
    const field = element("label", "Local label", "form-field");
    const input = element("input");
    input.maxLength = 80;
    input.value = label ?? "";
    field.append(input);
    const submit = element("button", "Save label", "button button-outline button-small");
    submit.type = "submit";
    form.append(field, submit);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (submit.disabled) return;
      submit.disabled = true;
      try {
        const value = await saveLabel(input.value);
        heading.textContent = value || title || "Untitled content";
        input.value = value;
        showMessage(message, value ? "Local label saved." : "Local label cleared.");
      } catch (error) {
        showMessage(message, error.message, true);
      } finally {
        submit.disabled = false;
      }
    });
    details.append(form);
  }
  row.append(details, message);
  setPinRecordStatus(row, status ?? "Current pin status unchecked.", statusNote, verified);
  return row;
}
/* END: Compact pin records */
