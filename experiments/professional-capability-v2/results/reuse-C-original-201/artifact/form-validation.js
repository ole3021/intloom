import { fieldMessage } from "./desk.js";

export function bindFieldError(form, alert) {
  let field = null;
  let originalDescription = null;

  function clear() {
    if (!field) return;
    field.removeEventListener("input", recheck);
    field.removeAttribute("aria-invalid");
    if (originalDescription === null) field.removeAttribute("aria-describedby");
    else field.setAttribute("aria-describedby", originalDescription);
    alert.hidden = true;
    alert.textContent = "";
    field = null;
  }

  function recheck() {
    if (!field) return;
    const message = fieldMessage(field.name, field.value);
    if (!message) clear();
    else if (alert.textContent !== message) alert.textContent = message;
  }

  function show(error) {
    clear();
    field = form.elements.namedItem(error.field);
    originalDescription = field.getAttribute("aria-describedby");
    field.setAttribute("aria-invalid", "true");
    field.setAttribute("aria-describedby", [originalDescription, alert.id].filter(Boolean).join(" "));
    alert.textContent = error.message;
    alert.hidden = false;
    field.addEventListener("input", recheck);
    field.focus();
  }

  form.addEventListener("reset", clear);
  return { show, clear, recheck };
}
