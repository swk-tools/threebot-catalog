import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  assertNoSecretsOrPii,
  assertSafeHttpsUrl,
  assertSafeSvgContent,
  buildCatalog,
  runBuild,
  validateConnector,
  validateTemplate,
} from "./build-index.mjs";

function makeHttpConnector(overrides = {}) {
  return {
    schemaVersion: "threebot-connector-v1",
    id: "acme",
    name: "Acme",
    description: "Connect to Acme workspaces and manage projects safely via MCP.",
    category: "Development",
    trustTier: "official-http-oauth",
    transport: "http",
    requiresReview: false,
    vendor: "Acme Corp",
    homepage: "https://acme.example.com",
    docsUrl: "https://docs.acme.example.com/mcp",
    tags: ["acme", "dev"],
    url: "https://mcp.acme.example.com/mcp",
    auth: { type: "oauth" },
    ...overrides,
  };
}

function makeTemplate(overrides = {}) {
  return {
    schemaVersion: "threebot-template-v2",
    id: "acme-helper",
    name: "Acme Helper",
    tagline: "Automates routine Acme project summaries and issue triage.",
    category: "Engineering",
    avatar: { kind: "object", preset: "shield", color: "blue" },
    instructions: {
      does: "Summarize open project issues and highlight blockers.",
      doesNot: "Never modify production configurations without approval.",
      style: "Concise bulleted updates.",
    },
    starterPrompts: [
      "Summarize open blockers in this sprint.",
      "Draft a weekly status update for engineering.",
      "Find stale issues older than 14 days.",
    ],
    recommendedConnectors: ["acme"],
    recommendedSkills: ["code-review"],
    author: { name: "Catalog Maintainer", handle: "@swk-tools", url: "https://github.com/swk-tools" },
    tags: ["engineering"],
    ...overrides,
  };
}

test("valid HTTP connector and template pass validation", () => {
  const connector = validateConnector(makeHttpConnector(), "acme.json", { verifyLocalIcon: false });
  assert.equal(connector.id, "acme");

  const template = validateTemplate(makeTemplate(), "acme-helper.json", new Set(["acme"]));
  assert.equal(template.id, "acme-helper");
});

test("auto-derives iconUrl from repo-local icon when iconUrl is omitted", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "threebot-catalog-icon-"));
  try {
    await mkdir(path.join(tmpDir, "v1", "icons"), { recursive: true });
    await writeFile(
      path.join(tmpDir, "v1", "icons", "acme.svg"),
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#3ECF8E"/></svg>\n',
      "utf8",
    );

    const validated = validateConnector(
      makeHttpConnector({ icon: "v1/icons/acme.svg" }),
      "acme.json",
      { root: tmpDir },
    );
    assert.equal(
      validated.iconUrl,
      "https://raw.githubusercontent.com/swk-tools/threebot-catalog/main/v1/icons/acme.svg",
    );
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test("rejects duplicate slugs and filename/id mismatches", () => {
  assert.throws(
    () => validateConnector(makeHttpConnector({ id: "other" }), "acme.json", { verifyLocalIcon: false }),
    /must match filename/,
  );

  assert.throws(
    () =>
      buildCatalog(
        [
          { file: "acme.json", data: makeHttpConnector() },
          { file: "acme.json", data: makeHttpConnector() },
        ],
        [],
        { verifyLocalIcon: false },
      ),
    /duplicate connector id/,
  );

  assert.throws(
    () =>
      buildCatalog(
        [{ file: "acme.json", data: makeHttpConnector() }],
        [
          { file: "acme-helper.json", data: makeTemplate() },
          { file: "acme-helper.json", data: makeTemplate() },
        ],
        { verifyLocalIcon: false },
      ),
    /duplicate template id/,
  );

  assert.throws(
    () =>
      buildCatalog(
        [{ file: "acme.json", data: makeHttpConnector() }],
        [{ file: "acme.json", data: makeTemplate({ id: "acme" }) }],
        { verifyLocalIcon: false },
      ),
    /collides with an existing connector id/,
  );
});

test("rejects non-HTTPS, javascript:, private/metadata IPs, and trailing-dot bypass URLs", () => {
  const badUrls = [
    "http://mcp.acme.example.com/mcp",
    "javascript:alert(1)",
    "https://localhost/mcp",
    "https://localhost./mcp",
    "https://127.0.0.1/mcp",
    "https://10.0.0.5/mcp",
    "https://169.254.169.254/latest/meta-data/",
    "https://metadata.google.internal./computeMetadata/v1/",
    "https://[::1]/mcp",
    "https://[::ffff:127.0.0.1]/mcp",
    "https://user:pass@mcp.acme.example.com/mcp",
  ];

  for (const bad of badUrls) {
    assert.throws(() => assertSafeHttpsUrl(bad, "test.url"), `Expected rejection for ${bad}`);
  }

  assert.throws(
    () => validateConnector(makeHttpConnector({ iconUrl: "http://cdn.acme.example.com/logo.svg" }), "acme.json", { verifyLocalIcon: false }),
    /protocol "http:" is forbidden/,
  );
  assert.throws(
    () =>
      validateTemplate(
        makeTemplate({ avatar: { kind: "object", preset: "shield", color: "blue", url: "javascript:alert(1)" } }),
        "acme-helper.json",
        new Set(["acme"]),
      ),
    /protocol "javascript:" is forbidden/,
  );
});

test("rejects API keys, tokens, private keys, URL credentials, and personal emails while allowing placeholders", () => {
  // Construct synthetic secret fixtures dynamically so source code never embeds literal token strings.
  const secretSamples = [
    ["sk", "proj", "1234567890abcdefghijklmnop"].join("-"),
    ["sk", "live", "51AbCdEfGhIjKlMnOpQrStUv"].join("_"),
    ["rk", "live", "51AbCdEfGhIjKlMnOpQrStUv"].join("_"),
    ["ghp", "1234567890abcdefghijklmnopqrstuv"].join("_"),
    ["gho", "1234567890abcdefghijklmnopqrstuv"].join("_"),
    ["github", "pat", "11AAAAAA0123456789", "abcdefghijklmnop"].join("_"),
    ["xoxb", "123456789012", "1234567890123", "AbCdEfGhIjKlMnOpQrStUvWx"].join("-"),
    `${"AKIA"}IOSFODNN7EXAMPLE`,
    `${"AIza"}SyD-1234567890abcdefGHIJKLMNO`,
    `Authorization: Bearer ${"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9"}`,
    `-----BEGIN ${"RSA PRIVATE KEY"}-----\nMIIE...`,
    `Connect via https://${"alice"}:${"hunter2"}@db.prod.company.io/mcp`,
    "Contact jane.doe@company.io for access",
    "Email reviewer@company.io.",
  ];

  for (const sample of secretSamples) {
    assert.throws(
      () => assertNoSecretsOrPii({ nested: { note: sample } }, "test"),
      `Expected secret/PII rejection for sample: ${sample.slice(0, 24)}`,
    );
  }

  // Allowed placeholders and non-secret strings
  assert.doesNotThrow(() =>
    assertNoSecretsOrPii(
      {
        placeholder: "xoxb-your-bot-token",
        db: "postgresql://readonly@localhost:5432/mydb",
        pkg: "@playwright/mcp@1.2.3",
        email: "demo@example.com",
        emailOrg: "ops@sub.example.org",
      },
      "safe",
    ),
  );
});

test("rejects unsafe SVGs (<script>, onload=, <foreignObject>, external/relative refs, entities, oversized) and missing icon files", async () => {
  assert.throws(
    () => assertSafeSvgContent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><script>alert(1)</script></svg>', "test.svg"),
    /unsupported or unsafe SVG element/,
  );
  assert.throws(
    () => assertSafeSvgContent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" onload="alert(1)"><circle cx="12" cy="12" r="10"/></svg>', "test.svg"),
    /inline on\* event handler/,
  );
  assert.throws(
    () => assertSafeSvgContent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><foreignObject width="24" height="24"><body/></foreignObject></svg>', "test.svg"),
    /unsupported or unsafe SVG element/,
  );
  assert.throws(
    () => assertSafeSvgContent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><image href="https://evil.example/track.png"/></svg>', "test.svg"),
    /unsupported or unsafe SVG element/,
  );
  assert.throws(
    () => assertSafeSvgContent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><use href="/other.svg#icon"/></svg>', "test.svg"),
    /external or non-fragment href/,
  );
  assert.throws(
    () => assertSafeSvgContent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="url(https://evil.example/a.svg#g)" d="M0 0"/></svg>', "test.svg"),
    /external or non-fragment url/,
  );
  assert.throws(
    () => assertSafeSvgContent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path style="fill:\\75rl(/evil.svg#g)" d="M0 0"/></svg>', "test.svg"),
    /inline style attributes are forbidden/,
  );
  assert.throws(
    () => assertSafeSvgContent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="\\75rl(/evil.svg#g)" d="M0 0"/></svg>', "test.svg"),
    /CSS escapes and CSS comments are forbidden/,
  );
  assert.throws(
    () => assertSafeSvgContent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="&#x4d;0 0"/></svg>', "test.svg"),
    /numeric XML character references/,
  );
  assert.throws(
    () => assertSafeSvgContent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><!-- ${"a".repeat(9000)} --></svg>`, "test.svg"),
    /exceeds 8192 byte limit/,
  );

  // Local fragment references in <use> and url(#id) are allowed
  assert.doesNotThrow(() =>
    assertSafeSvgContent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><defs><linearGradient id="g"><stop offset="0%" stop-color="#fff"/></linearGradient></defs><rect width="24" height="24" fill="url(#g)"/></svg>',
      "safe.svg",
    ),
  );

  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "threebot-catalog-missing-icon-"));
  try {
    assert.throws(
      () =>
        validateConnector(
          makeHttpConnector({ icon: "v1/icons/missing.svg" }),
          "acme.json",
          { root: tmpDir },
        ),
      /does not exist/,
    );
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test("real catalog passes --check cleanly and connector icons match derived raw URLs", async () => {
  const index = await runBuild({ checkMode: true, silent: true });
  assert.ok(index.counts.connectors > 0);
  assert.ok(index.counts.templates > 0);
  for (const connector of index.connectors) {
    if (connector.icon) {
      assert.equal(
        connector.iconUrl,
        `https://raw.githubusercontent.com/swk-tools/threebot-catalog/main/${connector.icon}`,
      );
    }
  }
});

test("--check fails when v1/index.json is stale", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "threebot-catalog-check-"));
  try {
    await mkdir(path.join(tmpDir, "connectors"), { recursive: true });
    await mkdir(path.join(tmpDir, "templates"), { recursive: true });
    await mkdir(path.join(tmpDir, "v1"), { recursive: true });
    await writeFile(path.join(tmpDir, "connectors", "acme.json"), JSON.stringify(makeHttpConnector(), null, 2), "utf8");
    await writeFile(path.join(tmpDir, "templates", "acme-helper.json"), JSON.stringify(makeTemplate(), null, 2), "utf8");
    await writeFile(path.join(tmpDir, "v1", "index.json"), '{"stale": true}\n', "utf8");

    await assert.rejects(() => runBuild({ root: tmpDir, checkMode: true, silent: true }), /out of date/);
    await runBuild({ root: tmpDir, checkMode: false, silent: true });
    await assert.doesNotReject(() => runBuild({ root: tmpDir, checkMode: true, silent: true }));
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});
