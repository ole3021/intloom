import test from "node:test";
import assert from "node:assert/strict";
import { FieldError, validateAssignment } from "../desk.js";
import { bindFieldError } from "../form-validation.js";

// Exercise the form's real listeners with Node events and DOM-style attributes.
class TestField extends EventTarget {
  constructor(name, value) {
    super();
    this.name = name;
    this.value = value;
    this.attributes = new Map();
    this.focusCount = 0;
  }

  getAttribute(name) { return this.attributes.get(name) ?? null; }
  setAttribute(name, value) { this.attributes.set(name, value); }
  removeAttribute(name) { this.attributes.delete(name); }
  focus() { this.focusCount++; }
  input(value) {
    this.value = value;
    this.dispatchEvent(new Event("input"));
  }
}

function editor() {
  const form = new EventTarget();
  const title = new TestField("title", "");
  const estimate = new TestField("estimate", "");
  estimate.setAttribute("aria-describedby", "hours-unit");
  const fields = { title, estimate };
  form.elements = { namedItem: name => fields[name] };
  const alert = { id: "validation-error", textContent: "", hidden: true };
  const validation = bindFieldError(form, alert);

  function submitInvalidDraft() {
    assert.throws(() => validateAssignment({
      title: title.value, estimate: estimate.value, assignee: "Alex", week: "2026-W50", status: "planned"
    }), error => {
      assert.ok(error instanceof FieldError);
      validation.show(error);
      return true;
    });
  }
  return { form, title, estimate, alert, submitInvalidDraft };
}

test("a title error stays associated through unrelated input and clears once the title is valid", () => {
  const { title, estimate, alert, submitInvalidDraft } = editor();
  submitInvalidDraft();
  assert.equal(title.focusCount, 1);
  estimate.input("4");
  assert.equal(alert.hidden, false);
  assert.match(alert.textContent, /give this assignment a title/i);
  assert.equal(title.getAttribute("aria-invalid"), "true");
  assert.equal(title.getAttribute("aria-describedby"), alert.id);

  title.input("   ");
  assert.equal(alert.hidden, false);
  title.input("a".repeat(121));
  assert.match(alert.textContent, /120 characters/);
  assert.equal(alert.hidden, false);
  title.input("Verify archive citations");
  assert.equal(alert.hidden, true);
  assert.equal(title.getAttribute("aria-invalid"), null);
  assert.equal(title.getAttribute("aria-describedby"), null);
  assert.equal(title.focusCount, 1);
});

test("correcting an estimate or resetting the form restores the hours description", () => {
  const { form, title, estimate, alert, submitInvalidDraft } = editor();
  title.input("Commission interview");
  submitInvalidDraft();
  title.input("Commission follow-up interview");
  estimate.input("0");
  assert.equal(estimate.getAttribute("aria-invalid"), "true");
  assert.equal(estimate.getAttribute("aria-describedby"), "hours-unit validation-error");
  assert.equal(alert.hidden, false);
  estimate.input("0.25");
  assert.equal(estimate.getAttribute("aria-describedby"), "hours-unit");
  assert.equal(estimate.getAttribute("aria-invalid"), null);
  assert.equal(alert.hidden, true);

  estimate.input("81");
  submitInvalidDraft();
  assert.equal(alert.hidden, false);
  form.dispatchEvent(new Event("reset"));
  assert.equal(estimate.getAttribute("aria-describedby"), "hours-unit");
  assert.equal(estimate.getAttribute("aria-invalid"), null);
  assert.equal(alert.hidden, true);
  estimate.input("0");
  assert.equal(alert.hidden, true);
});
