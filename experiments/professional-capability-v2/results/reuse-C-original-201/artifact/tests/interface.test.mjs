import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { serveAsset } from "../serve.mjs";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");

function control(source, testId) {
  const tags = source.match(new RegExp('<[^>]+data-testid="' + testId + '"[^>]*>', "g"));
  assert.equal(tags?.length, 1, "Expected one " + testId);
  return tags[0];
}

test("week actions and board filters have stable, labeled native controls", () => {
  assert.match(control(html, "duplicate-week"), /^<button\b.*aria-label="Duplicate week\b[^"]*selected week into the next week"/);
  for (const id of ["clear-filters", "export-csv"]) assert.match(control(html, id), /^<button\b/);
  for (const [id, kind] of [["view-week", "week"], ["search-input", "search"]]) {
    assert.match(control(html, id), new RegExp('^<input\\b.*type="' + kind + '"'));
  }
  for (const id of ["filter-assignee", "filter-status"]) assert.match(control(html, id), /^<select\b/);
  for (const id of ["view-week", "search-input", "filter-assignee", "filter-status"]) {
    assert.ok(html.includes('for="' + id + '"'));
  }
  assert.match(control(html, "team-capacity"), /^<div\b/);
});

test("the assignment editor exposes the labeled fields, save, cancel and validation feedback", () => {
  const form = html.match(/<form\b[^>]*>[\s\S]*?<\/form>/)[0];
  assert.match(control(form, "task-form"), /^<form\b/);
  for (const [id, tag] of [["title", "textarea"], ["assignee", "select"], ["status", "select"],
    ["week", "input"], ["estimate", "input"]]) {
    const field = control(form, id + "-input");
    assert.ok(field.startsWith("<" + tag + " "));
    assert.ok(field.includes('name="' + id + '"'));
    assert.ok(form.includes('for="' + id + '-input"'));
  }
  assert.match(control(form, "week-input"), /type="week"/);
  assert.match(control(form, "estimate-input"), /type="number"/);
  assert.match(control(form, "save-task"), /type="submit"/);
  assert.match(control(form, "cancel-edit"), /^<button\b/);
  assert.match(control(form, "validation-error"), /role="alert"/);
});

test("assignment rows include scoped contents and real edit and delete buttons", () => {
  const row = html.match(/<template id="task-template">([\s\S]*?)<\/template>/)[1];
  assert.match(control(row, "task-card"), /^<article\b/);
  for (const id of ["task-title", "task-estimate", "task-assignee", "task-status"]) control(row, id);
  for (const id of ["edit-task", "delete-task"]) assert.match(control(row, id), /^<button\b/);
});

test("Team capacity links directly to the focusable Weekly assignments heading", () => {
  const capacity = html.match(/<section\b[^>]*aria-labelledby="capacity-heading"[^>]*>([\s\S]*?)<\/section>/)[1];
  assert.match(capacity, /<a\b[^>]*href="#list-heading"[^>]*>View weekly assignments/);
  assert.match(html, /<h2\b[^>]*id="list-heading"[^>]*tabindex="-1"[^>]*>Weekly assignments<\/h2>/);
});

test("the local server returns the entry page and its assets with the correct MIME types", async () => {
  for (const [name, type] of [["index.html", "text/html"], ["styles.css", "text/css"],
    ["app.js", "text/javascript"], ["desk.js", "text/javascript"], ["form-validation.js", "text/javascript"]]) {
    const url = name === "index.html" ? "/" : "/" + name;
    const expected = await readFile(new URL("../" + name, import.meta.url));
    const result = {};
    await serveAsset({ method: "GET", url }, {
      writeHead(status, headers) { Object.assign(result, { status, headers }); },
      end(body) { result.body = body; }
    });
    assert.equal(result.status, 200);
    assert.equal(result.headers["Content-Type"], type + "; charset=utf-8");
    assert.deepEqual(result.body, expected);
  }
});
