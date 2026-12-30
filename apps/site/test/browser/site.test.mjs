import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { serve } from "@rspress/core";
import { chromium } from "playwright-core";
import { showCaseLinks } from "../../content/cases.ts";
import {
  cliExample,
  helloCommand,
  homeCopy,
  skillCommand,
} from "../../content/home.ts";
import { diagrams } from "../../diagrams/generate.ts";
import config from "../../rspress.config.ts";

let preview;
let browser;

before(async () => {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
  });
  console.log(
    `Chromium ${browser.version()} · ${process.platform} ${process.arch} · Node ${process.version}`,
  );
  preview = await serve({
    config,
    configFilePath: fileURLToPath(
      new URL("../../rspress.config.ts", import.meta.url),
    ),
    host: "127.0.0.1",
    port: 4173,
  });
});

after(async () => {
  await browser?.close();
  await preview?.server.close();
});

async function newPage(t, options = {}) {
  const page = await browser.newPage({
    baseURL: `http://127.0.0.1:${preview.port}`,
    ...options,
  });
  page.setDefaultTimeout(5000);
  page.setDefaultNavigationTimeout(15_000);
  const diagnostics = process.env.INTLOOM_BROWSER_DIAGNOSTICS;
  const start = performance.now();
  const network = [];
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (msg) => {
    if (
      msg.type() === "error" ||
      msg.text().includes("hydrateRoot recoverable error")
    )
      errors.push(msg.text());
  });
  if (diagnostics) {
    await page.context().tracing.start({ screenshots: true, snapshots: true });
    page.on("response", (response) => {
      if (!response.ok() || response.url().includes("/static/search_index."))
        network.push([
          Math.round(performance.now() - start),
          new URL(response.url()).pathname,
          response.status(),
        ]);
    });
    page.on("requestfailed", (request) =>
      network.push([
        Math.round(performance.now() - start),
        new URL(request.url()).pathname,
        request.failure()?.errorText,
      ]),
    );
  }
  t.after(async () => {
    try {
      if (diagnostics && (!t.passed || errors.length)) {
        mkdirSync(diagnostics, { recursive: true });
        const dir = mkdtempSync(join(diagnostics, "page-"));
        const state = await page
          .evaluate(() => ({
            query: document.querySelector(".site-search input")?.value,
            busy: document
              .querySelector(".site-search [role=listbox]")
              ?.getAttribute("aria-busy"),
            status: document.querySelector(".site-search [role=status]")
              ?.textContent,
            results: Array.from(
              document.querySelectorAll(".site-search [role=option]"),
              (a) => a.getAttribute("href"),
            ),
            viewport: [innerWidth, innerHeight],
          }))
          .catch(() => null);
        writeFileSync(
          join(dir, "state.json"),
          JSON.stringify(
            {
              test: t.fullName,
              url: new URL(page.url()).pathname,
              browser: browser.version(),
              elapsedMs: Math.round(performance.now() - start),
              node: process.version,
              platform: process.platform,
              errors,
              network,
              state,
            },
            null,
            2,
          ),
        );
        const files = await Promise.allSettled([
          page.screenshot({ path: join(dir, "page.png"), timeout: 3000 }),
          page.context().tracing.stop({ path: join(dir, "trace.zip") }),
        ]);
        for (const file of files)
          if (file.status === "rejected")
            t.diagnostic(`Capture failed: ${file.reason}`);
      }
      assert.deepEqual(errors, [], page.url());
    } finally {
      await page.close();
    }
  });
  return { page, errors };
}

async function openSite(page, route) {
  await page.goto(route);
  // The shortcut appears when the header attaches its keyboard handlers.
  await page
    .locator(".rp-search-button__hotkey span:first-child:not(:empty)")
    .waitFor({ state: "attached" });
  await page.evaluate(() => document.fonts.ready);
}

async function visit(t, route, width = 1280, motion = "reduce") {
  const { page } = await newPage(t, {
    viewport: { width, height: 844 },
    hasTouch: width < 640,
    isMobile: width < 640,
    reducedMotion: motion === "clock" ? "no-preference" : motion,
  });
  if (motion === "clock") {
    await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
    await page.clock.pauseAt(new Date("2026-01-01T00:01:00Z"));
  }
  await openSite(page, route);
  return page;
}

test("empty search keeps Tab and Enter inside the dialog and restores focus", async (t) => {
  const page = await visit(t, "/");
  await page.keyboard.press("Control+k");
  const input = page.getByRole("combobox");
  await input.waitFor();
  for (const key of ["Tab", "Tab", "Enter", "Shift+Tab", "Tab"]) {
    await page.keyboard.press(key);
    assert.ok(await page.locator(".site-search :focus").count(), key);
  }
  await input.fill("zzzz-no-such-loom");
  await page.getByText("No results found").waitFor();
  await input.press("Enter");
  assert.equal(new URL(page.url()).hash, "");
  await input.press("Escape");
  await page.locator(".rp-search-button:focus").waitFor();
});

test("search switches the open FAQ and can reopen a previously closed answer", async (t) => {
  const page = await visit(t, "/zh/#faq-when", 390);
  await page.locator("#faq-when[open] p").first().waitFor();
  const answer = page.locator("#faq-skill");
  const open = page.locator("#faq details[open]");
  for (const method of ["Enter", "click"]) {
    await page.locator(".rp-search-button").click();
    const input = page.getByRole("combobox");
    await input.fill("Loom 与 Skill 有什么区别");
    const hit = page.locator('a[role=option][href="/zh/#faq-skill"]');
    await hit.waitFor();
    if (method === "Enter") await input.press("Enter");
    else await hit.click();
    await page.waitForURL("/zh/#faq-skill");
    await page.locator(".site-search").waitFor({ state: "hidden" });
    await answer.locator("p").first().waitFor();
    assert.equal(await open.count(), 1);
    const bounds = await answer.boundingBox();
    assert.ok(bounds.y >= 88 && bounds.y < 844);
    await answer.locator("summary").click();
    assert.equal(await open.count(), 0);
  }
});

test("Chinese search opens translated documents with keyboard navigation", async (t) => {
  const page = await visit(t, "/zh/");
  await page.locator(".rp-search-button").click();
  const input = page.getByRole("combobox");
  await input.fill("runId");
  assert.equal(await input.inputValue(), "runId");
  const options = page.getByRole("option");
  await options.nth(1).waitFor();
  const selected = page.getByRole("option", { selected: true });
  const first = await selected.getAttribute("id");
  await input.press("ArrowDown");
  assert.notEqual(await selected.getAttribute("id"), first);
  assert.equal(
    await input.getAttribute("aria-activedescendant"),
    await selected.getAttribute("id"),
  );
  const href = await selected.getAttribute("href");
  assert.match(href, /^\/zh\/(docs|packages|apps|examples)\//);
  await input.press("Enter");
  await page.waitForURL(href);
  await page.locator("html[lang=zh] .rp-doc-layout__doc").waitFor();
  assert.equal(await page.locator("dialog[open]").count(), 0);
});

test("search opens the matching guide section and language changes keep its anchor", async (t) => {
  const page = await visit(t, "/zh/docs/", 390);
  await page.locator(".rp-search-button").click();
  await page.getByRole("combobox").fill("输入昵称，启动任务");
  const path = "/docs/guide/quick-start#start";
  await page.locator(`[role=option][href="/zh${path}"]`).waitFor();
  assert.equal(
    await page
      .locator('[role=option][href="/zh/docs/guide/quick-start#install"]')
      .count(),
    0,
  );
  await page.locator(`[role=option][href="/zh${path}"]`).click();
  await page.waitForURL(`/zh${path}`);
  await page.locator(".rspress-doc h2#start").waitFor();
  await page.locator(".language-switch").click();
  await page.waitForURL(path);
  await page.locator("html[lang=en] .rspress-doc h2#start").waitFor();
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
});

test("the first query survives a delayed index and only the latest text is used", async (t) => {
  const page = await visit(t, "/docs/");
  const release = Promise.withResolvers();
  t.after(() => release.resolve());
  const requested = page.waitForRequest("**/static/search_index.en.*.json");
  await page.route("**/static/search_index.en.*.json", async (request) => {
    await release.promise;
    await request.continue();
  });
  await page.locator(".rp-search-button").click();
  await requested;
  const input = page.getByRole("combobox");
  await input.fill("runId");
  await input.fill("Enter a Nickname and Start a Run");
  await page.getByText("Searching…", { exact: true }).waitFor();
  release.resolve();
  await page
    .locator('[role=option][href="/docs/guide/quick-start#start"]')
    .waitFor();
  assert.deepEqual(
    await page
      .getByRole("option")
      .evaluateAll((links) => links.map((link) => link.getAttribute("href"))),
    ["/docs/guide/quick-start#start"],
  );
});

test("an unavailable index offers a retry without losing the query", async (t) => {
  const { page, errors } = await newPage(t);
  await page.route(
    "**/static/search_index.zh.*.json",
    (route) => route.fulfill({ status: 404 }),
    { times: 1 },
  );
  await openSite(page, "/zh/docs/");
  await page.locator(".rp-search-button").click();
  await page.getByRole("combobox").fill("输入昵称，启动任务");
  await page.getByText("无法加载搜索索引").waitFor();
  assert.ok(
    errors.some((text) => text.startsWith("Failed to fetch search index")),
  );
  for (const message of errors.splice(0)) {
    assert.match(
      message,
      /^(Failed to fetch search index|Failed to load resource: .*404|Response)/,
    );
  }
  await page.getByRole("button", { name: "重试" }).click();
  await page
    .locator('[role=option][href="/zh/docs/guide/quick-start#start"]')
    .waitFor();
});

test("documentation diagrams follow language and available reading width", async (t) => {
  const page = await visit(t, "/zh/docs/internals/architecture", 390);
  const image = page.locator(".docs-diagram img");
  for (const [width, layout] of [
    [320, "-compact"],
    [768, ""],
    [820, "-compact"],
    [1280, ""],
  ]) {
    await page.setViewportSize({ width, height: 844 });
    const file = `/zh/docs/diagrams/internals-architecture${layout}.svg`;
    await page.waitForFunction((file) => {
      const img = document.querySelector(".docs-diagram img");
      return img?.complete && img.naturalWidth && img.currentSrc.endsWith(file);
    }, file);
    assert.ok(
      await image.evaluate((img) => {
        const bounds = img.closest("figure").getBoundingClientRect();
        const box = img.getBoundingClientRect();
        return (
          box.left >= bounds.left &&
          box.right <= bounds.right &&
          Math.abs(
            box.height - (box.width * img.naturalHeight) / img.naturalWidth,
          ) < 1
        );
      }),
      `${width}px`,
    );
  }
  await page.locator(".language-switch").click();
  await page.locator("html[lang=en] .docs-diagram img").waitFor();
  await image.evaluate((img) => img.decode());
  assert.equal(
    await image.evaluate((img) => new URL(img.currentSrc).pathname),
    "/docs/diagrams/internals-architecture.svg",
  );
});

test("SVG labels fit their canvases and nodes in both languages", async (t) => {
  const { page } = await newPage(t);
  for (const { lang, files } of diagrams()) {
    for (const { filename } of files) {
      const path = `${lang === "zh" ? "/zh" : ""}/docs/diagrams/${filename}`;
      await page.goto(`http://127.0.0.1:${preview.port}${path}`);
      const overflow = await page.evaluate(() => {
        const svg = document.documentElement;
        const canvas = svg.viewBox.baseVal;
        const outside = [];
        for (const label of svg.querySelectorAll("text")) {
          const box = label.getBBox();
          const bounds =
            label.closest(".node")?.querySelector("rect").getBBox() ?? canvas;
          if (
            box.x < bounds.x ||
            box.y < bounds.y ||
            box.x + box.width > bounds.x + bounds.width ||
            box.y + box.height > bounds.y + bounds.height
          )
            outside.push(label.textContent);
        }
        return outside;
      });
      assert.deepEqual(overflow, [], path);
    }
  }
});

test("local and global search agree on nickname, and detail excludes search", async (t) => {
  const page = await visit(t, "/zh/looms", 390);
  const first = page.locator("#hello-loom .record");
  const number = await first.locator(".record-number").boundingBox();
  const name = await first.locator("strong").boundingBox();
  assert.ok(number && number.x > (await first.boundingBox()).x);
  assert.ok(number.x + number.width < name.x);
  const local = page.getByRole("searchbox");
  await local.fill("昵称");
  await page.locator("#hello-loom:only-child").waitFor();
  assert.equal(new URL(page.url()).searchParams.get("q"), "昵称");
  await page.keyboard.press("Meta+k");
  await page.getByRole("combobox").fill("昵称");
  await page.locator('[role=option][href="/zh/looms#hello-loom"]').click();
  await page.locator(".dossier[open]").waitFor();
  assert.equal(await page.locator("#loom-title").textContent(), "Hello Loom");
  await page.keyboard.press("Control+k");
  assert.equal(await page.locator("dialog[open]").count(), 1);
  await page.keyboard.press("Escape");
  await page.locator("#catalog-search:focus").waitFor();
  await page.waitForURL("/zh/looms");
});

test("the catalog shows package names, component icons and model requirements", async (t) => {
  const page = await visit(t, "/zh/looms", 855);
  assert.equal(await page.locator("fieldset, .motion-toggle").count(), 0);
  const meeting = page.locator("#meeting-notes");
  assert.deepEqual(
    await meeting
      .getByRole("img")
      .evaluateAll((icons) =>
        icons.map((icon) => icon.getAttribute("aria-label")),
      ),
    ["Workflow", "Agent", "Code", "Skill"],
  );
  const search = page.getByRole("searchbox");
  await search.fill("@intloom/hello-loom");
  await page.locator("#hello-loom:only-child").waitFor();
  const row = page.locator("#hello-loom .record");
  assert.match(await row.innerText(), /无需模型/);
  await row.click();
  await page.getByRole("button", { name: "开始使用", exact: true }).click();
  await page.getByRole("dialog").getByText("无需模型").waitFor();
  await page.keyboard.press("Escape");
  await search.fill("@intloom/meeting-notes");
  await page.locator("#meeting-notes:only-child").waitFor();
  await page.locator("#meeting-notes .record").click();
  await page.getByRole("button", { name: "开始使用", exact: true }).click();
  await page.locator(".dossier summary").click();
  await page.getByRole("dialog").getByText("包名").waitFor();
});

test("catalog highlighting follows the hovered or keyboard-focused row", async (t) => {
  const page = await visit(t, "/looms");
  const rows = page.locator(".record");
  const highlighted = () =>
    rows.evaluateAll((buttons) =>
      buttons
        .filter((button) => getComputedStyle(button).boxShadow !== "none")
        .map((button) => button.closest("li").id),
    );
  assert.deepEqual(await highlighted(), []);
  await rows.first().hover();
  assert.deepEqual(await highlighted(), ["hello-loom"]);
  await rows.last().hover();
  assert.deepEqual(await highlighted(), ["trip-guide"]);
  const search = page.getByRole("searchbox");
  await search.hover();
  await search.press("Tab");
  assert.deepEqual(await highlighted(), ["hello-loom"]);
  await page.keyboard.press("ArrowDown");
  assert.deepEqual(await highlighted(), ["meeting-notes"]);
  await page.keyboard.press("Enter");
  await page.locator(".dossier[open]").waitFor();
  assert.equal(
    await page.locator("#loom-title").textContent(),
    "Meeting Notes",
  );
});

test("both homepages keep the closing title distinct and bracket links unlined", async (t) => {
  for (const [path, width, sameRow] of [
    ["/", 977, true],
    ["/zh/", 520, true],
    ["/", 520, false],
    ["/zh/", 390, false],
  ]) {
    const page = await visit(t, path, width);
    const title = page.locator(".closing h2");
    assert.equal(await title.innerText(), "STAY IN THE LOOM");
    const closing = await title.boundingBox();
    const actions = await page.locator(".closing .textlinks").boundingBox();
    if (sameRow) {
      assert.ok(closing.x + closing.width < actions.x);
      assert.ok(
        Math.abs(closing.y + closing.height - actions.y - actions.height) < 1,
      );
    } else {
      assert.ok(closing.y + closing.height < actions.y);
    }
    const sizes = await page
      .locator("#features h2, #cli h2, #client h2, #loom-develop h2, #faq h2")
      .evaluateAll((headings) =>
        headings.map((el) => getComputedStyle(el).fontSize),
      );
    assert.equal(new Set(sizes).size, 1);
    const links = await page
      .locator("main .terminal-link")
      .evaluateAll((anchors) =>
        anchors.map((anchor) => {
          const style = getComputedStyle(anchor);
          return {
            color: style.color,
            font: style.font,
            line: style.textDecorationLine,
            border: style.borderBottomWidth,
          };
        }),
      );
    assert.equal(links.length, 5);
    for (const link of links)
      assert.deepEqual(link, { ...links[0], line: "none", border: "0px" });
  }
});

test("both FAQs allow only one open answer with pointer and keyboard controls", async (t) => {
  for (const [lang, path, width] of [
    ["en", "/", 914],
    ["zh", "/zh/", 390],
  ]) {
    const page = await visit(t, path, width);
    const faq = page.locator("#faq details");
    const open = page.locator("#faq details[open]");
    assert.equal(await faq.count(), 6);
    for (const [i, { id, answer }] of homeCopy[lang].faq.entries()) {
      const summary = faq.nth(i).locator("summary");
      assert.ok((await summary.innerText()).startsWith(`0${i + 1}.`), id);
      await summary.click();
      assert.equal(await open.getAttribute("id"), id);
      assert.deepEqual(
        await open.locator("p:visible").allTextContents(),
        answer,
      );
    }
    await faq.last().locator("summary").click();
    assert.equal(await open.count(), 0);
    await faq.first().locator("summary").press("Enter");
    assert.equal(await open.getAttribute("id"), "faq-output");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Space");
    assert.equal(await open.getAttribute("id"), "faq-assistant");
    await page.keyboard.press("Space");
    assert.equal(await open.count(), 0);
    assert.ok(await page.locator("#faq-assistant summary:focus").count());
  }
});

test("catalog search, detail language and current record survive reload and history navigation", async (t) => {
  const page = await visit(t, "/looms");
  await page.getByRole("searchbox").fill("@intloom");
  await page.locator(".site-header .language-switch").click();
  const filtered = "/zh/looms?q=%40intloom";
  await page.waitForURL(filtered);
  await page.locator("html[lang=zh] .record").first().click();
  await page.locator(".dossier[open]").waitFor();
  await page.keyboard.press("ArrowRight");
  await page.waitForURL(`${filtered}#meeting-notes`);
  await page.goBack();
  await page.locator("#hello-loom button:focus").waitFor();
  await page.goForward();
  await page.locator(".dossier .language-switch").click();
  await page.waitForURL("/looms?q=%40intloom#meeting-notes");
  await page.reload();
  await page.locator("html[lang=en] .dossier[open]").waitFor();
  assert.equal(
    await page.locator("#loom-title").textContent(),
    "Meeting Notes",
  );
  assert.equal(
    await page.getByRole("searchbox", { includeHidden: true }).inputValue(),
    "@intloom",
  );
  assert.equal(await page.locator(".record").count(), 2);
  await page.keyboard.press("Escape");
  await page.waitForURL("/looms?q=%40intloom");
});

test("the shared site frame stays centered and caps its width on ultrawide screens", async (t) => {
  for (const [path, frameEdges] of [
    [
      "/zh/",
      {
        ".home.frame": 0,
        ".site-footer": 0,
        ".hero canvas": 1,
        ".home-lead > :last-child": 1,
      },
    ],
    ["/looms", { ".catalog.frame": 0, ".site-footer": 0 }],
    ["/docs/guide/quick-start", {}],
  ]) {
    const page = await visit(t, path, 3440);
    for (const [width, height, frameWidth] of [
      [3440, 1440, 1600],
      [1440, 900, 1392],
    ]) {
      await page.setViewportSize({ width, height });
      const label = `${path} at ${width}px`;
      for (const [selector, inset] of Object.entries({
        ".site-header": 0,
        ...frameEdges,
      })) {
        const bounds = await page.locator(selector).boundingBox();
        assert.deepEqual(
          [Math.round(bounds.x), Math.round(bounds.width)],
          [(width - frameWidth) / 2 + inset, frameWidth - 2 * inset],
          `${label}: ${selector}`,
        );
      }
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth),
        width,
        label,
      );
    }
  }
});

test("both heroes show the full copy and keep the command on one line", async (t) => {
  const lines = (el) => {
    const lineHeight = parseFloat(getComputedStyle(el).lineHeight);
    return Math.round(el.getBoundingClientRect().height / lineHeight);
  };
  for (const [lang, path] of [
    ["en", "/"],
    ["zh", "/zh/"],
  ]) {
    const page = await visit(t, path);
    const copy = homeCopy[lang];
    const lead = page.locator(".home-lead");
    for (const text of [copy.heroHint, ...copy.ticker])
      await lead.getByText(text, { exact: true }).first().waitFor();
    const command = lead.getByText(helloCommand, { exact: true });
    const hint = lead.getByText(copy.heroHint, { exact: true });
    const signature = lead.locator(".hero-signature");
    const sectionLabels = page.locator(".chapter > div:first-child > span");
    assert.equal(
      (await signature.innerText()).replace(/\s+/g, " "),
      copy.signature.join(" "),
    );
    for (const width of [1280, 390, 360, 320]) {
      await page.setViewportSize({ width, height: 844 });
      const label = `${lang} at ${width}px`;
      assert.equal(await hint.evaluate(lines), 1, label);
      assert.equal(await command.evaluate(lines), 1, label);
      assert.ok(
        await command.evaluate(
          (el) => parseFloat(getComputedStyle(el).fontSize) >= 12,
        ),
        `${label}: command stays at least 12px`,
      );
      assert.ok(
        await command.evaluate((el) => el.scrollWidth <= el.clientWidth),
        label,
      );
      const count = await signature.evaluate(lines);
      assert.ok(count === 2 || count === 3, `${label}: ${count} lines`);
      assert.ok(
        await sectionLabels.evaluateAll((parts) =>
          parts.every(
            (el) =>
              el.clientHeight <=
              Math.ceil(parseFloat(getComputedStyle(el).lineHeight)),
          ),
        ),
        `${label}: section labels fit on one line`,
      );
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth),
        width,
        label,
      );
    }
  }
});

test("hero squares assemble and release immediately under reduced motion", async (t) => {
  const page = await visit(t, "/", 1440);
  const canvas = page.locator(".hero canvas");
  const coverage = () =>
    canvas.evaluate((el) => {
      const { width, height } = el;
      const { data } = el.getContext("2d").getImageData(0, 0, width, height);
      let painted = 0;
      for (let i = 3; i < data.length; i += 4) {
        if (data[i]) painted++;
      }
      return painted / (width * height);
    });
  let idle;
  await t.waitFor(async () => {
    idle = await coverage();
    assert.ok(idle > 0.1 && idle < 0.13, `Idle canvas coverage: ${idle}`);
  });
  await page.locator(".hero").hover();
  await t.waitFor(async () => assert.ok((await coverage()) > idle * 2));
  await page.locator(".site-brand").hover();
  await t.waitFor(async () => {
    const released = await coverage();
    assert.ok(
      Math.abs(released - idle) < 0.001,
      `Released canvas coverage: ${released}; idle canvas coverage: ${idle}`,
    );
  });
});

test("only the verb moves, while the command and shared ending stay in place", async (t) => {
  for (const [lang, path] of [
    ["en", "/"],
    ["zh", "/zh/"],
  ]) {
    const page = await visit(t, path, 1022, "clock");
    const { verbs, firstLineRest, secondLine } = homeCopy[lang].subtitle;
    assert.deepEqual(await page.locator(".phrase").allTextContents(), verbs);
    assert.equal(
      await page.locator(".phrase-common").textContent(),
      firstLineRest,
    );
    assert.equal(
      await page.locator(".phrase-ending").textContent(),
      secondLine.slice(0, -1),
    );
    const positions = () =>
      page
        .locator(".phrase-common, .phrase-ending, .hero-command")
        .evaluateAll((els) =>
          els.map((el) => {
            const { x, y, width, height } = el.getBoundingClientRect();
            return [x, y, width, height];
          }),
        );
    const before = await positions();
    const active = page.locator(".phrase.active");
    assert.equal(await active.textContent(), verbs[0]);
    await page.clock.runFor(3100);
    assert.equal(await active.textContent(), verbs[1]);
    assert.deepEqual(await positions(), before);
    assert.equal(await page.locator(".phrase-common").count(), 1);
    assert.doesNotMatch(await page.locator(".notice").innerText(), /\d+\.\d+/);
    assert.equal(
      await page.locator(".hero-actions, #example, .motion-controls").count(),
      0,
    );
    assert.equal(
      await page
        .locator(
          ".hero-subtitle .square-stop, #faq-title .square-stop, .closing .square-stop",
        )
        .count(),
      3,
    );
    await page.emulateMedia({ reducedMotion: "reduce" });
    const line = new Intl.ListFormat(lang).format(verbs);
    assert.equal(await page.locator(".static-phrase").textContent(), line);
    assert.ok(
      (await page.locator("#hero-heading").textContent()).endsWith(
        line + firstLineRest + secondLine,
      ),
    );
    assert.ok(await page.locator(".phrases").isHidden());
    assert.ok(await page.locator(".static-phrase").isVisible());
  }
});

function animatedPanels(page) {
  return page
    .locator("#features figure > svg")
    .evaluateAll((images) =>
      images
        .filter((image) =>
          image
            .getAnimations({ subtree: true })
            .some(
              (a) => a instanceof CSSAnimation && a.playState === "running",
            ),
        )
        .map((image) => image.closest("[role=tabpanel]").id),
    );
}

test("Loom diagrams stay in place and tabs survive language changes", async (t) => {
  for (const [lang, path, width] of [
    ["en", "/", 1100],
    ["zh", "/zh/", 390],
  ]) {
    const page = await visit(t, `${path}#feature-history`, width);
    const copy = homeCopy[lang];
    const heading = await page.locator("#principle h2").innerText();
    for (const line of copy.principleHeading)
      assert.ok(heading.includes(line), line);
    const items = page.locator("#principle .symbolbar > *");
    assert.deepEqual(
      await items.evaluateAll((elements) => elements.map((el) => el.id)),
      copy.principles.map((item) => item.id),
    );
    const history = await items.nth(2).boundingBox();
    assert.ok(history.y >= 0 && history.y < 844);

    const tabs = page.locator("#features [role=tab]");
    assert.equal(await tabs.count(), 6);
    const note = page.locator("#features + #relationship[role=note]");
    assert.equal(await note.textContent(), copy.relationship.join(" "));
    const features = await page.locator("#features").boundingBox();
    const strip = await note.boundingBox();
    const cli = await page.locator("#relationship + #cli").boundingBox();
    assert.equal(strip.y, features.y + features.height);
    assert.equal(strip.y + strip.height, cli.y);
    assert.equal(strip.width, features.width);
    let baseline;
    for (const [i, { id }] of copy.features.entries()) {
      await tabs.nth(i).click();
      await page.locator(`#${id}[aria-selected=true]`).waitFor();
      const image = page.locator(
        `#${id}-panel:not([inert]) figure > svg[viewBox="0 0 240 240"]`,
      );
      await image.filter({ has: page.locator("path") }).waitFor();
      const labels = await image.locator("text").allTextContents();
      if (id === "feature-expertise") {
        assert.deepEqual(
          labels,
          lang === "zh"
            ? ["LOOM", "知识", "方法", "规则", "验证"]
            : ["LOOM", "Knowledge", "Methods", "Rules", "Checks"],
        );
      }
      if (id === "feature-input") assert.deepEqual(labels, []);
      if (id === "feature-review") assert.ok(labels.includes("03 / 03"));
      if (id === "feature-reuse") {
        assert.deepEqual(labels, ["LOOM"]);
        const stamps = await image
          .locator('path[fill="var(--tint)"]')
          .evaluateAll((frames) =>
            frames.map((frame) => ({
              outline: frame.getAttribute("d"),
              input: frame.nextElementSibling.getAttribute("d"),
            })),
          );
        assert.equal(stamps.length, 3);
        assert.equal(new Set(stamps.map((stamp) => stamp.outline)).size, 1);
        assert.equal(new Set(stamps.map((stamp) => stamp.input)).size, 3);
      }
      assert.deepEqual(await animatedPanels(page), [], id);
      const layout = await image.evaluate((svg) => {
        const top = svg.closest("#features").getBoundingClientRect().top;
        const panel = svg.closest("[role=tabpanel]");
        const next = document.getElementById("relationship");
        return [
          svg.parentElement,
          svg,
          panel.firstElementChild,
          panel.lastElementChild,
          next,
        ].map((el) => {
          const { x, y, width, height } = el.getBoundingClientRect();
          return { x, y: y - top, width, height };
        });
      });
      for (const box of layout.slice(0, 2))
        assert.ok(Math.abs(box.width - box.height) < 1, id);
      baseline ??= layout;
      assert.deepEqual(layout, baseline, id);
    }
    const focused = page.locator("#features [aria-selected=true]:focus");
    await page.keyboard.press("Home");
    assert.equal(await focused.getAttribute("id"), "feature-expertise");
    await page.keyboard.press(width < 520 ? "ArrowRight" : "ArrowDown");
    assert.equal(await focused.getAttribute("id"), "feature-composition");
    await page.locator(".site-header .language-switch").click();
    const other = lang === "en" ? "zh" : "en";
    const target = other === "zh" ? "/zh/" : "/";
    await page.waitForURL(`${target}#feature-composition`);
    await page
      .locator("#feature-composition-panel:not([inert])")
      .getByText(homeCopy[other].features[1].title.join(""), { exact: true })
      .waitFor();
  }
});

test("switching languages keeps the reading position even after scrolling away from a selected feature", async (t) => {
  for (const width of [390, 1025]) {
    const page = await visit(t, "/zh/#feature-review", width);
    await page.locator("#feature-review[aria-selected=true]").waitFor();
    async function switchAt(page, selector, offset, target) {
      const anchor = page.locator(selector);
      await anchor.evaluate((el, top) => {
        window.scrollBy({
          top: el.getBoundingClientRect().top - top,
          behavior: "instant",
        });
      }, offset);
      const before = await anchor.boundingBox();
      assert.ok(
        Math.abs(before.y - offset) < 2,
        `${selector} cannot reach ${offset}: ${before.y}`,
      );
      // A locator click can scroll the sticky header's normal-flow box into view.
      const button = await page.locator(".language-switch").boundingBox();
      await page.mouse.click(
        button.x + button.width / 2,
        button.y + button.height / 2,
      );
      await page.waitForURL(target);
      const lang = target.startsWith("/zh/") ? "zh" : "en";
      await page.locator(`html[lang=${lang}] #top[lang=${lang}]`).waitFor();
      await stableScroll(page);
      const after = await anchor.boundingBox();
      assert.ok(
        Math.abs(before.y - after.y) < 2,
        `${width} ${selector} moved from ${before.y} to ${after.y}`,
      );
    }
    await switchAt(
      page,
      "#features [role=tablist]",
      width === 390 ? 110 : -24,
      "/#feature-review",
    );
    await switchAt(page, "#cli-demo", 115, "/zh/#feature-review");
    assert.equal(
      await page.locator("#feature-review").getAttribute("aria-selected"),
      "true",
    );
    const withoutHash = await visit(t, "/zh/", width);
    await switchAt(withoutHash, "#client", 120, "/");
    // Both translations need enough content below the FAQ to restore this offset.
    await withoutHash.setViewportSize({ width, height: 720 });
    const first = withoutHash.locator("#faq details").first();
    await first.locator("summary").click();
    await switchAt(withoutHash, "#faq details:first-child", 145, "/zh/");
    assert.ok(await first.evaluate((el) => el.open));
  }
});

test("motion controls and keyboard tabs work on a small screen", async (t) => {
  const page = await visit(t, "/zh/", 390, "no-preference");
  assert.equal(await page.locator(".motion-toggle").count(), 1);
  const motion = page.locator(".hero .motion-toggle");
  await page
    .locator(".hero")
    .getByRole("button", { name: "暂停动效" })
    .waitFor();
  assert.equal(await motion.textContent(), "[暂停]");
  await page.locator("#feature-expertise").click();
  for (const [i, { id }] of homeCopy.zh.features.entries()) {
    if (i) await page.keyboard.press("ArrowRight");
    await page.locator(`#${id}[aria-selected=true]:focus`).waitFor();
    assert.deepEqual(await animatedPanels(page), [`${id}-panel`]);
  }
  await motion.click();
  await page.locator('[data-paused="true"]').waitFor();
  assert.equal(await motion.textContent(), "[继续]");
  assert.equal(await motion.getAttribute("aria-label"), "继续动效");
  assert.deepEqual(await animatedPanels(page), []);
  await page.locator("#feature-input").click();
  await page.keyboard.press("ArrowRight");
  await page.locator("#feature-rules[aria-selected=true]:focus").waitFor();
  assert.deepEqual(await animatedPanels(page), []);
  await page.reload();
  await page.locator("#feature-rules[aria-selected=true]").waitFor();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await motion.waitFor({ state: "hidden" });
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
});

test("Studio presents an in-development splash without simulated app controls", async (t) => {
  for (const [lang, path, width] of [
    ["en", "/", 320],
    ["zh", "/zh/", 390],
    ["en", "/", 801],
    ["zh", "/zh/", 1025],
    ["en", "/", 1440],
  ]) {
    const page = await visit(t, `${path}#client`, width);
    const panel = page.locator("#client");
    const scene = panel.locator("#studio-scene");
    await panel
      .getByText(homeCopy[lang].studio.status, { exact: true })
      .waitFor();
    assert.equal(await panel.locator("button, a, dialog").count(), 0);
    assert.equal(await scene.getAttribute("aria-hidden"), "true");
    await scene.locator("img").evaluate((img) => img.decode());
    assert.ok(
      await scene.locator("img").evaluate((img) => img.naturalWidth > 0),
    );
    assert.equal(
      await scene.evaluate((el) => el.getAnimations({ subtree: true }).length),
      0,
    );
    const box = await scene.boundingBox();
    const title = await panel.locator("h2").boundingBox();
    if (width > 800) {
      assert.ok((await panel.boundingBox()).height > 380);
      assert.ok(box.x >= title.x + title.width);
    } else {
      assert.ok(box.y > title.y + title.height);
    }
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      width,
    );
  }
});

test("the hero motion control pauses and resumes the Studio loading animation", async (t) => {
  const page = await visit(t, "/", 1006, "no-preference");
  const button = page.locator(".hero .motion-toggle");
  const states = () =>
    page
      .locator("#studio-scene")
      .evaluate((scene) =>
        scene
          .getAnimations({ subtree: true })
          .map((animation) => animation.playState),
      );
  assert.equal(await button.textContent(), "[Pause]");
  await button.click();
  await page.locator('[data-paused="true"]').waitFor();
  assert.deepEqual(await states(), ["paused"]);
  assert.equal(await button.textContent(), "[Resume]");
  await button.click();
  await page.locator('[data-paused="false"]').waitFor();
  assert.deepEqual(await states(), ["running"]);
});

test("supplement groups remember manual choices and support keyboard toggling", async (t) => {
  const page = await visit(t, "/examples/meeting-notes/README", 1440);
  const nav = page.locator(".rp-doc-layout__sidebar");
  const group = (name) => nav.getByRole("button", { name, exact: true });
  const examples = group("Examples");
  assert.equal(await nav.locator("button[aria-expanded=true]").count(), 1);
  assert.equal(await examples.getAttribute("aria-expanded"), "true");
  await group("Maintenance").click();
  await group("Maintenance").click();
  await group("loom-develop").click();
  await nav.getByRole("link", { name: "Trip Planner", exact: true }).click();
  await page.waitForURL("/examples/trip-planner/README");
  assert.equal(
    await group("loom-develop").getAttribute("aria-expanded"),
    "true",
  );
  assert.equal(
    await group("Maintenance").getAttribute("aria-expanded"),
    "false",
  );
  await nav
    .locator('a[href="/skills/loom-develop/references/workflow"]')
    .click();
  await page.waitForURL("/skills/loom-develop/references/workflow");
  await nav
    .locator(
      'a[aria-current=page][href="/skills/loom-develop/references/workflow"]',
    )
    .waitFor();
  assert.equal(await examples.getAttribute("aria-expanded"), "false");
  await page.goBack();
  const current = nav.locator(
    'a[aria-current=page][href="/examples/trip-planner/README"]',
  );
  await current.waitFor();
  await examples.press("Enter");
  assert.equal(await examples.getAttribute("aria-expanded"), "false");
  assert.ok(await current.isHidden());
  await page.keyboard.press("Space");
  await current.waitFor();
  assert.equal(await examples.getAttribute("aria-expanded"), "true");
  assert.equal(
    await group("loom-develop").getAttribute("aria-expanded"),
    "true",
  );
});

for (const width of [390, 1440]) {
  test(`chapters open directly to articles and collapse on the current page at ${width}px`, async (t) => {
    const page = await visit(t, "/zh/docs/reference/files", width);
    const nav = page.locator(".rp-doc-layout__sidebar");
    const group = (name) => nav.getByRole("button", { name, exact: true });
    const toggle = (target) => (width === 390 ? target.tap() : target.click());
    if (width === 390) {
      assert.ok(await nav.isHidden());
      await page.locator(".rp-sidebar-menu__left").click();
    }
    const active = nav.locator("[aria-current=page]");
    await active.waitFor();
    assert.equal(await nav.locator("button").count(), 8);
    assert.equal(await nav.getByRole("link").count(), 30);
    assert.equal(await active.getAttribute("href"), "/zh/docs/reference/files");
    const reference = group("Loom 技术参考");
    assert.equal(await reference.getAttribute("aria-expanded"), "true");
    const title = await reference.boundingBox();
    const bounds = await active.boundingBox();
    assert.equal(title.y, (await nav.boundingBox()).y);
    assert.ok(
      bounds.y >= title.y + title.height && bounds.y + bounds.height < 844,
    );
    await toggle(reference);
    assert.equal(await reference.getAttribute("aria-expanded"), "false");
    assert.ok(await active.isHidden());
    const manual = group("Intloom CLI 使用手册");
    await toggle(manual);
    assert.equal(await nav.getByRole("link").count(), 31);
    assert.ok(
      await nav.locator('a[href="/zh/docs/cli/dev/inspect"]').isVisible(),
    );
    await toggle(nav.locator('a[href="/zh/docs/cli/commands/run"]'));
    await page.waitForURL("/zh/docs/cli/commands/run");
    await page.locator(".rspress-doc h1#run").waitFor();
    if (width === 390) {
      await nav.waitFor({ state: "hidden" });
      await page.locator(".rp-sidebar-menu__left").click();
    }
    await nav
      .locator('[aria-current=page][href="/zh/docs/cli/commands/run"]')
      .waitFor();
    assert.equal(await reference.getAttribute("aria-expanded"), "false");
    await toggle(manual.locator("svg"));
    assert.equal(await manual.getAttribute("aria-expanded"), "false");
    assert.ok(await active.isHidden());
    await toggle(manual);
    assert.equal(await manual.getAttribute("aria-expanded"), "true");
    await active.waitFor();
    assert.equal(new URL(page.url()).pathname, "/zh/docs/cli/commands/run");
  });
}

async function stableScroll(page) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(async () => {
    const y = scrollY;
    await new Promise(requestAnimationFrame);
    return y === scrollY;
  });
}

test("collapsing a long chapter keeps its title in view and the article in place", async (t) => {
  const page = await visit(t, "/docs/cli/dev/run#environment", 1440);
  const nav = page.locator(".rp-doc-layout__sidebar");
  const manual = nav.getByRole("button", { name: "Intloom CLI Manual" });
  const reference = nav.getByRole("button", {
    name: "Loom Technical Reference",
  });
  await page.waitForFunction(() => scrollY > 0);
  await stableScroll(page);
  const position = await page.evaluate(() => scrollY);
  await reference.click();
  await manual.click();
  assert.equal(await manual.getAttribute("aria-expanded"), "false");
  assert.equal(await reference.getAttribute("aria-expanded"), "true");
  const pane = await nav.boundingBox();
  const title = await manual.boundingBox();
  assert.ok(
    title.y >= pane.y && title.y + title.height <= pane.y + pane.height,
  );
  await manual.click();
  const article = await nav.locator("[aria-current=page]").boundingBox();
  assert.ok(article.y + article.height <= pane.y + pane.height);
  await stableScroll(page);
  assert.equal(await page.evaluate(() => scrollY), position);
});

test("a collapsed chapter reopens when a body link leads to another article", async (t) => {
  const page = await visit(t, "/zh/docs/cli/workspace/setup", 1440);
  const nav = page.locator(".rp-doc-layout__sidebar");
  const manual = nav.getByRole("button", { name: "Intloom CLI 使用手册" });
  await manual.click();
  assert.equal(await manual.getAttribute("aria-expanded"), "false");
  await page
    .locator('.rspress-doc a[href="/zh/docs/cli/workspace/models"]')
    .click();
  await nav
    .locator('a[aria-current=page][href="/zh/docs/cli/workspace/models"]')
    .waitFor();
  assert.equal(await manual.getAttribute("aria-expanded"), "true");
});

test("the developer guide and reference link to the online Skill and download its archive", async (t) => {
  for (const prefix of ["", "/zh"]) {
    for (const article of ["develop/with-ai", "reference/overview"]) {
      const path = `${prefix}/docs/${article}`;
      const page = await visit(t, path, prefix ? 390 : 1440);
      await page
        .locator('.rspress-doc a[href="https://intloom.ai/SKILL.md"]')
        .first()
        .waitFor();
      const name = "loom-develop.tar.gz";
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.locator(`a[download="${name}"]`).click(),
      ]);
      assert.equal(download.suggestedFilename(), name);
      const data = readFileSync(await download.path());
      assert.ok(
        data.equals(
          readFileSync(new URL(`../../dist/skills/${name}`, import.meta.url)),
        ),
      );
      assert.equal(new URL(page.url()).pathname, path);
    }
  }
});

test("Chinese guide links and language switches keep the same section", async (t) => {
  const page = await visit(t, "/zh/looms#hello-loom", 1440);
  await page.getByRole("button", { name: "开始使用", exact: true }).click();
  await page
    .locator('.dossier a[href="/zh/examples/hello-loom/README"]')
    .click();
  await page.locator("html[lang=zh] #what-you-provide").waitFor();
  await page.goto("/zh/apps/cli/README#run-a-loom");
  await page.locator(".language-switch").click();
  await page.waitForURL("/apps/cli/README#run-a-loom");
  await page.locator("html[lang=en] #run-a-loom").waitFor();
  await page.locator(".language-switch").click();
  await page.waitForURL("/zh/apps/cli/README#run-a-loom");
  await page.locator("html[lang=zh] #run-a-loom").waitFor();
  assert.match(await page.locator("#run-a-loom").innerText(), /运行 Loom/);
});

test("both terminal modes show the same delivery without resizing or running animations under reduced motion", async (t) => {
  for (const [path, width, lang] of [
    ["/", 320, "en"],
    ["/zh/", 390, "zh"],
    ["/", 1024, "en"],
    ["/zh/", 1440, "zh"],
  ]) {
    const page = await visit(t, `${path}#cli`, width);
    const cli = page.locator("#cli");
    const preview = homeCopy[lang].cliPreview;
    const modes = cli.locator('figure [aria-controls="cli-demo"]');
    const descriptions = cli.locator('ol [aria-controls="cli-demo"]');
    const screen = cli.locator("#cli-demo");
    const visible = screen.locator("> div:not([inert])");
    const dimensions = () =>
      cli.evaluate((el) =>
        [el, el.querySelector("figure"), el.querySelector("#cli-demo")].map(
          (node) => [node.offsetWidth, node.offsetHeight],
        ),
      );
    assert.equal(await cli.locator("ol > li").count(), 3);
    const guide = cli.locator("a.terminal-link");
    assert.deepEqual(await guide.locator("span").allTextContents(), ["[", "]"]);
    assert.equal(
      await cli
        .locator("h3")
        .first()
        .evaluate((el) => getComputedStyle(el, "::before").content),
      "none",
    );
    assert.equal(await modes.first().getAttribute("aria-pressed"), "true");
    assert.equal(
      await cli.getByRole("button", { name: preview.pause }).count(),
      0,
    );
    assert.match(await visible.innerText(), /Meeting Notes/);
    assert.ok((await visible.innerText()).includes(preview.completed));
    const before = await dimensions();
    for (const index of [1, 0]) {
      if (!index) await modes.first().click();
      else if (width < 640) await descriptions.last().tap();
      else await descriptions.last().hover();
      assert.equal(
        await descriptions.nth(index).getAttribute("aria-pressed"),
        "true",
      );
      assert.equal(await modes.nth(index).getAttribute("aria-pressed"), "true");
      assert.equal(
        await cli.locator("figcaption small:not([inert])").innerText(),
        index ? preview.shellNote : preview.note,
      );
      const text = await visible.innerText();
      for (const item of [cliExample.input, preview.output, cliExample.name])
        assert.ok(text.includes(item), item);
      if (index) {
        assert.deepEqual(await visible.locator("code").allTextContents(), [
          "$ intloom run @intloom/meeting-notes --file meeting.txt",
        ]);
        assert.doesNotMatch(text, /intloom result/);
        for (const line of [preview.completed, ...preview.highlights])
          assert.ok(text.includes(line), line);
      }
      assert.deepEqual(await dimensions(), before);
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth),
        width,
      );
    }
  }
});

test("the whole CLI description switches modes by hover, click or keyboard", async (t) => {
  const page = await visit(t, "/zh/#cli", 1025);
  const cli = page.locator("#cli");
  const choices = cli.locator('ol [aria-controls="cli-demo"]');
  const selected = cli.locator('figure [aria-pressed="true"]');
  const { interactive, command } = homeCopy.zh.cliPreview;
  assert.equal(await selected.innerText(), interactive);
  await cli.locator("#cli-command-note").hover();
  assert.equal(await selected.innerText(), command);
  await choices.first().press("Enter");
  assert.equal(await selected.innerText(), interactive);
  await choices.last().press("Space");
  assert.equal(await selected.innerText(), command);
  await choices.first().click();
  assert.equal(await selected.innerText(), interactive);
  await cli.locator("figure").hover();
  assert.equal(await choices.first().getAttribute("aria-pressed"), "true");
});

test("the terminal can pause, continue and replay a meeting", async (t) => {
  const page = await visit(t, "/zh/#cli", 1025, "clock");
  const preview = homeCopy.zh.cliPreview;
  const cli = page.locator("#cli");
  const button = (name) =>
    cli.locator("figure").getByRole("button", { name, exact: true });
  const active = cli.locator("#cli-demo > div:not([inert])");
  const marker = active.locator('[data-current="true"] > [aria-hidden]');
  await cli.locator("figure").scrollIntoViewIfNeeded();
  await page.clock.fastForward(900);
  await active.locator('[data-current="true"]').waitFor();
  await page.clock.fastForward(900);
  await marker.waitFor();
  await button(preview.pause).click();
  assert.equal(await marker.textContent(), "▱");
  const motion = await marker.evaluate((mark) => {
    const [pulse] = mark.getAnimations();
    return {
      paused: pulse.playState === "paused",
      fades: pulse.effect
        .getKeyframes()
        .some((frame) => Number(frame.opacity) < 1),
      transform: getComputedStyle(mark).transform,
    };
  });
  assert.deepEqual(motion, { paused: true, fades: true, transform: "none" });
  const before = await active.innerText();
  await page.clock.fastForward(1100);
  assert.equal(await active.innerText(), before);
  await button(preview.play).click();
  for (let i = 0; i < preview.tasks.length; i++) {
    await page.clock.fastForward(900);
    await active.locator('[data-current][data-done="true"]').nth(i).waitFor();
  }
  await active.getByText(preview.completed, { exact: true }).waitFor();
  assert.deepEqual(
    await active
      .locator('[data-current][data-done="true"] > [aria-hidden]')
      .allTextContents(),
    preview.tasks.map(() => "▰"),
  );
  await button(preview.replay).click();
  await active
    .getByText(preview.completed, { exact: true })
    .waitFor({ state: "hidden" });
  await button(preview.command).click();
  await button(preview.pause).click();
  await button(preview.play).waitFor();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await button(preview.play).waitFor({ state: "hidden" });
  assert.ok((await active.innerText()).includes(preview.output));
});

async function mockClipboard(page, mode = "write") {
  await page.evaluate((mode) => {
    window.copyMode = mode;
    Object.defineProperty(navigator, "clipboard", {
      value: {
        async writeText(text) {
          if (window.copyMode !== "write") throw new Error("denied");
          window.copied = text;
        },
      },
    });
    document.execCommand = (command) => {
      if (command !== "copy" || window.copyMode !== "selection") return false;
      const clipboardData = new DataTransfer();
      const event = new ClipboardEvent("copy", {
        cancelable: true,
        clipboardData,
      });
      document.dispatchEvent(event);
      window.copied = clipboardData.getData("text/plain");
      return event.defaultPrevented;
    };
  }, mode);
}

async function assertCopyIcon(button, icon, { text = "", width = 44 } = {}) {
  await button.locator(`svg.tabler-icon-${icon}[aria-hidden=true]`).waitFor();
  assert.equal(await button.innerText(), text);
  assert.ok(await button.getAttribute("aria-label"));
  assert.deepEqual(
    await button.evaluate((el) =>
      [el, el.querySelector("svg")].map((item) => {
        const { width, height } = item.getBoundingClientRect();
        return [width, height];
      }),
    ),
    [
      [width, 44],
      [17, 17],
    ],
  );
}

test("the coding agent prompt copies edits independently of the install command", async (t) => {
  for (const [lang, path, width] of [
    ["en", "/", 320],
    ["zh", "/zh/", 820],
  ]) {
    const page = await visit(t, `${path}#loom-develop`, width);
    const panel = page.locator("#loom-develop");
    const copy = homeCopy[lang].develop;
    const field = panel.getByRole("textbox", { name: copy.promptLabel });
    const button = panel.getByRole("button", { name: copy.copy, exact: true });
    const status = panel.locator("[role=textbox] + div [role=status]");
    const promptButton = {
      text: copy.copy,
      width: (await button.boundingBox()).width,
    };
    assert.ok(promptButton.width > 44);
    await assertCopyIcon(button, "copy", promptButton);
    const command = panel.locator(".command code");
    assert.ok(
      await command.evaluate(
        (el) =>
          el.clientHeight <=
          Math.ceil(parseFloat(getComputedStyle(el).lineHeight)),
      ),
    );
    assert.equal(
      await panel.getByRole("button", { name: copy.pause }).count(),
      0,
    );
    assert.equal(await field.innerText(), copy.prompt.join(" "));
    assert.equal(await field.locator("strong").innerText(), "loom-develop");
    assert.ok(
      await field.evaluate(
        (el) =>
          getComputedStyle(el.querySelector("strong")).color ===
          getComputedStyle(el).color,
      ),
    );
    await mockClipboard(page);
    if (width < 640) await button.tap();
    else await button.press("Enter");
    assert.equal(
      await page.evaluate(() => window.copied),
      copy.prompt.join(" "),
    );
    await assertCopyIcon(button, "check", promptButton);
    assert.equal(
      await status.textContent(),
      lang === "zh" ? "已复制" : "Copied",
    );
    await field.fill("");
    assert.ok(await button.isDisabled());
    await assertCopyIcon(button, "copy", promptButton);
    assert.equal(await status.textContent(), "");
    const edited = `${copy.prompt.join(" ").replace(/…+$/, "")}\n${"输入".repeat(35)}`;
    await field.fill(edited);
    await panel.locator(".command .copy").click();
    assert.equal(await page.evaluate(() => window.copied), skillCommand);
    await field.press("Tab");
    assert.ok(await button.evaluate((el) => el.matches(":focus-visible")));
    await page.keyboard.press("Enter");
    assert.equal(await page.evaluate(() => window.copied), edited);
    await page.evaluate(() => {
      window.copyMode = "selection";
    });
    await field.fill(copy.prompt.join(" "));
    await button.click();
    await assertCopyIcon(button, "check", promptButton);
    assert.equal(
      await page.evaluate(() => window.copied),
      copy.prompt.join(" "),
    );
    assert.ok(await page.evaluate(() => getSelection().isCollapsed));
    await page.evaluate(() => {
      window.copyMode = "blocked";
    });
    await field.fill(edited);
    await button.click();
    await assertCopyIcon(button, "x", promptButton);
    assert.equal(
      await status.textContent(),
      lang === "zh" ? "复制失败" : "Copy failed",
    );
    assert.equal(await page.evaluate(() => getSelection().toString()), edited);
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      width,
    );
  }
});

test("coding agent logos rotate in place and respect local and site motion controls", async (t) => {
  const page = await visit(t, "/zh/#loom-develop", 1024, "clock");
  const panel = page.locator("#loom-develop");
  const { pause, play } = homeCopy.zh.develop;
  const logos = panel.getByRole("list");
  const current = logos.locator("li:not([hidden])");
  const prompt = panel.getByRole("textbox");
  const tools = await logos.locator("li").allTextContents();
  assert.equal(tools.length, 6);
  await logos.scrollIntoViewIfNeeded();
  await panel.locator('ul[data-rotating="true"]').waitFor();
  const before = await prompt.boundingBox();
  await panel.getByRole("button", { name: pause }).click();
  await page.clock.fastForward(5000);
  assert.equal(await current.textContent(), tools[0]);
  await panel.getByRole("button", { name: play }).click();
  for (const name of [...tools.slice(1), tools[0]]) {
    await page.clock.fastForward(4000);
    await current.filter({ hasText: name }).waitFor({ timeout: 3000 });
    await current.locator("img").evaluate((img) => img.decode());
    assert.deepEqual(await prompt.boundingBox(), before);
  }
  await page.locator(".hero .motion-toggle").click();
  await panel.getByRole("button", { name: pause }).waitFor({ state: "hidden" });
  await logos.scrollIntoViewIfNeeded();
  await page.clock.fastForward(5000);
  assert.equal(await current.textContent(), tools[0]);
});

test("command copy shows only icons and selects just the command on failure", async (t) => {
  const page = await visit(t, "/", 320);
  await mockClipboard(page);
  const hero = page.getByRole("button", { name: `Copy: ${helloCommand}` });
  const skill = page.locator("#loom-develop .command .copy");
  await assertCopyIcon(hero, "copy");
  await hero.tap();
  await assertCopyIcon(hero, "check");
  assert.equal(await page.evaluate(() => window.copied), helloCommand);
  await skill.click();
  await assertCopyIcon(skill, "check");
  assert.equal(await page.evaluate(() => window.copied), skillCommand);
  const install = page.locator("#cli li:first-child");
  for (const [name, command] of [
    ["npm", "npm install -g intloom"],
    ["Bun", "bun add -g intloom"],
    ["pnpm", "pnpm add -g intloom"],
    ["Yarn Classic", "yarn global add intloom"],
  ]) {
    await install.getByRole("button", { name, exact: true }).click();
    assert.equal(await install.locator("code").innerText(), command);
    await assertCopyIcon(install.locator(".copy"), "copy");
    await install.locator(".copy").click();
    await assertCopyIcon(install.locator(".copy"), "check");
    assert.equal(await page.evaluate(() => window.copied), command);
  }
  await page.evaluate(() => {
    window.copyMode = "blocked";
  });
  await hero.click();
  await assertCopyIcon(hero, "x");
  assert.equal(
    await page.evaluate(() => getSelection().toString()),
    helloCommand,
  );
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    320,
  );
});

test("documentation uses the same copy icons and preserves code wrapping and exclusions", async (t) => {
  for (const [path, label, width] of [
    ["/docs/guide/quick-start", "Copy code", 1280],
    ["/zh/docs/guide/quick-start", "复制代码", 320],
  ]) {
    const page = await visit(t, path, width);
    await mockClipboard(page, width < 640 ? "selection" : "write");
    const block = page.locator(".rp-codeblock__content").nth(1);
    const button = block.getByRole("button", { name: label, exact: true });
    const code = block.locator("pre code");
    const expected = await code.textContent();
    assert.ok(expected.includes("\n"));
    await assertCopyIcon(button, "copy");
    await block.locator(".rp-code-wrap-button").click();
    assert.ok(
      await block.evaluate((el) =>
        el.classList.contains("rp-codeblock__content--wrap-code"),
      ),
    );
    await code.evaluate((el) => {
      el.insertAdjacentHTML(
        "afterbegin",
        '<span class="linenumber">1</span><span class="rp-copy-ignore">$ </span>',
      );
    });
    if (width < 640) await button.tap();
    else await button.press("Enter");
    await assertCopyIcon(button, "check");
    assert.equal(await page.evaluate(() => window.copied), expected);
    await page.evaluate(() => {
      window.copyMode = "blocked";
    });
    await button.click();
    await assertCopyIcon(button, "x");
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      width,
    );
  }
});

for (const width of [390, 1024, 1440]) {
  test(`CLI guide opens at the start and deep links clear the sticky navigation at ${width}px`, async (t) => {
    const page = await visit(t, "/zh/#cli", width);
    await page.getByRole("link", { name: homeCopy.zh.cliRunGuide }).click();
    await page.waitForURL("/zh/docs/cli/overview");
    await page.locator(".rspress-doc h1#cli").waitFor();
    assert.equal(await page.evaluate(() => scrollY), 0);
    await page.goto("/zh/apps/cli/README#run-a-loom");
    await page.waitForURL("/zh/apps/cli/README#run-a-loom");
    for (const action of ["link", "reload"]) {
      if (action === "reload") await page.reload();
      const menu = page.locator(".rp-doc-layout__menu");
      if (width < 1280)
        await menu.getByText("运行 Loom", { exact: true }).waitFor();
      await page.waitForFunction(() => {
        const bounds = document
          .getElementById("run-a-loom")
          ?.getBoundingClientRect();
        if (!bounds) return false;
        const bottom = Math.max(
          ...Array.from(
            document.querySelectorAll(".site-header, .rp-doc-layout__menu"),
            (el) => el.getBoundingClientRect().bottom,
          ),
        );
        return bounds.top >= bottom + 15 && bounds.bottom < innerHeight;
      });
    }
  });
}

const wikiPath = "/cases/wiki-saved-answers";

test("the catalog exposes related cases only when listed or opened by URL", async (t) => {
  const page = await visit(t, "/zh/looms", 390);
  await page.getByRole("searchbox").fill("更正");
  await page.locator("#llm-wiki:only-child .record").click();
  await page.locator(".dossier[open]").waitFor();
  const tab = page.locator('[data-tab="cases"]');
  if (showCaseLinks) {
    await tab.click();
  } else {
    assert.equal(await tab.count(), 0);
    await openSite(page, "/zh/looms?q=更正&tab=cases#llm-wiki");
  }
  const entry = page.locator(`.related-entry:has(a[href="/zh${wikiPath}"])`);
  await entry.waitFor();
  assert.equal(await tab.getAttribute("aria-pressed"), "true");
  assert.deepEqual(await entry.locator("dd").allTextContents(), ["1/3", "3/3"]);
  await entry.locator('a[href$="#b-update"]').click();
  const change = page.locator("#panel-b-update");
  await change.waitFor();
  assert.match(
    await change.locator(".case-change").innerText(),
    /95%[\s\S]*93\.91%/,
  );
  const sides = await change.locator(".case-sides p").allTextContents();
  assert.match(sides[0], /历史区/);
  assert.match(sides[1], /原问答改为 93\.91%/);
  await page.locator(".case-stepper a").first().click();
  await page.locator("#panel-b-history").waitFor();
  await page.locator(".case-stepper a").last().click();
  await page.locator(".site-header .language-switch").click();
  await page.waitForURL(`${wikiPath}#b-update`);
  await page.locator("html[lang=en] #panel-b-update").waitFor();
  await mockClipboard(page);
  await change.locator("button").click();
  assert.equal(await page.evaluate(() => window.copied), page.url());
  await page.goBack();
  await entry.waitFor();
  await page.keyboard.press("Escape");
  await page
    .locator(
      showCaseLinks ? "#llm-wiki .record:focus" : "#catalog-search:focus",
    )
    .waitFor();
  assert.equal(await page.getByRole("searchbox").inputValue(), "更正");
});

for (const [prefix, width] of [
  ["", 320],
  ["/zh", 1280],
]) {
  test(`case index, conditions, scenarios, results and usage work at ${width}px`, async (t) => {
    const page = await visit(t, `${prefix}/cases`, width);
    const indexEntry = page.locator("#wiki-saved-answers");
    await indexEntry.locator(".case-primary").click();
    await page.locator("#panel-b-build").waitFor();
    const conditions = page.locator("#method details");
    assert.equal(await conditions.count(), 1);
    assert.equal(await page.locator(".case-page details[open]").count(), 0);
    await conditions.locator("summary").press("Enter");
    await conditions.locator("li").first().waitFor();
    await conditions.locator("summary").press("Space");
    assert.equal(await conditions.getAttribute("open"), null);
    await page.locator(".case-highlight a").click();
    await page.locator("#panel-b-update").waitFor();
    assert.ok(
      await page
        .locator("#compare")
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    );
    for (const [id, steps] of [
      ["a", 4],
      ["c", 5],
    ]) {
      await page.locator(`.case-groups a[href$="#${id}"]`).click();
      await page.locator(`#panel-${id}-build`).waitFor();
      assert.equal(await page.locator(".case-steps a").count(), steps);
      await page.locator(`.case-steps a[href$="#${id}-update"]`).click();
      await page.locator(`#panel-${id}-update`).waitFor();
    }
    await page.locator('.case-contents a[href$="#findings"]').click();
    await page.reload();
    await page.locator("#panel-c-update").waitFor();
    assert.deepEqual(
      await page
        .locator('.case-results tr[data-featured="true"] td')
        .allTextContents(),
      await page.locator(".case-highlight dd").allTextContents(),
    );
    const conclusion = page.locator(".case-conclusion");
    const answer = await conclusion.locator("p").innerText();
    await conclusion.locator("button").first().click();
    await conclusion
      .locator('button[aria-pressed="true"]:first-child')
      .waitFor();
    assert.notEqual(await conclusion.locator("p").innerText(), answer);
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      width,
    );
    await page.locator(".case-return a").click();
    await page.waitForURL(`${prefix}/looms?tab=use#llm-wiki`);
    const guide = page.locator(".dossier[open] .loom-guide");
    assert.match(
      await guide.getAttribute("href"),
      /^https:\/\/github.com\/ole3021\/llm-wiki\/blob\/[a-f0-9]{40}\/README.md$/,
    );
    assert.equal(
      await page.locator('[data-tab="cases"]').count(),
      showCaseLinks ? 1 : 0,
    );
    await page.keyboard.press("Escape");
    await page.locator("#trip-guide .record").click();
    await page.locator(".loom-operations").waitFor();
    assert.equal(await page.locator(".loom-operations dd small").count(), 4);
    assert.equal(await page.locator('[data-tab="cases"]').count(), 0);
  });
}

test("case steps and conclusions support direct links regardless of site search visibility", async (t) => {
  const page = await visit(t, "/zh/cases", 375);
  async function openSection(query, id) {
    const href = `/zh${wikiPath}#${id}`;
    await page.locator(".rp-search-button").click();
    await page.getByRole("combobox").fill(query);
    if (showCaseLinks) {
      await page.locator(`[role=option][href="${href}"]`).click();
    } else {
      await page.getByText("没有匹配结果").waitFor();
      await page.keyboard.press("Escape");
      await openSite(page, href);
    }
  }
  await openSection("稽核更正", "c-update");
  await page.locator("#panel-c-update").waitFor();
  assert.match(await page.locator(".case-sides").innerText(), /94\.67%/);
  await openSection("新地点和余位", "criteria--a--0");
  await page
    .locator(".case-conclusion p")
    .filter({ hasText: "新地点和余位" })
    .waitFor();
  await page.locator(".site-header .language-switch").click();
  await page
    .locator("html[lang=en] .case-conclusion p")
    .filter({ hasText: "new location" })
    .waitFor();
});
