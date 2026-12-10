#!/usr/bin/env node
// Validates every connectors/*.json and templates/*.json file against strict security & schema rules,
// and generates deterministic v1/index.json. Pass --check in CI to fail if v1/index.json is stale.
import { readFileSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const REPO_RAW_BASE = "https://raw.githubusercontent.com/swk-tools/threebot-catalog/main/";
const REPO_ICON_PATH_RE = /^v1\/icons\/([a-z][a-z0-9_-]{0,47})\.svg$/;
const MAX_SVG_BYTES = 8 * 1024;

export const CONNECTOR_CATEGORIES = [
  "Development",
  "Knowledge",
  "Finance",
  "Design",
  "Infrastructure",
  "Data",
  "Local & Files",
  "Browser & Automation",
  "Communication",
];

export const TEMPLATE_CATEGORIES = [
  "Engineering",
  "Ops",
  "Research",
  "Inbox/Comms",
  "Personal",
  "Finance",
  "Content",
];

const OBJECT_PRESETS = new Set([
  "barbell", "book", "brain", "bull", "bunny", "camera", "cat", "chat", "cloud",
  "controller", "ghost", "lightbulb", "magnifier", "mug", "paint-brush", "palette",
  "rocket", "shield", "sprout", "star", "watering-can", "witch-hat",
]);

const BALL_SHAPES = new Set([
  "ball", "blob", "pebble", "squircle", "tablet", "capsule", "hex", "gem",
  "wedge", "drop", "cloud", "flower", "clover", "star", "spark", "heart", "dome", "t3",
]);

const NAMED_COLORS = new Set([
  "black", "white", "brown", "red", "orange", "amber", "yellow", "green",
  "teal", "cyan", "blue", "purple", "violet", "pink", "magenta", "gray",
]);

const MATERIALS = new Set(["flat", "fluffy", "glass"]);
const RESERVED_SERVER_NAMES = new Set(["t3-code", "t3-code-direct"]);
const CONNECTOR_ID_RE = /^[a-z][a-z0-9_-]{0,47}$/;
const TEMPLATE_ID_RE = /^[a-z][a-z0-9-]{1,62}$/;
const SKILL_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,62}$/;
const TAG_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;
const VAR_NAME_RE = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/;
const SAFE_COMMAND_RE = /^[A-Za-z0-9._-]+$/;
const SHELL_META_RE = /[;&|`$<>\\\r\n\0]/;
const SHELL_INTERPRETERS = new Set(["sh", "bash", "zsh", "dash", "ksh", "fish", "cmd", "cmd.exe", "powershell", "powershell.exe", "pwsh", "pwsh.exe"]);
const ALLOWED_STDIO_COMMANDS = new Set(["npx", "uvx", "node", "python", "python3", "deno", "bunx", "docker"]);
const COMPOSED_INSTRUCTIONS_MAX = 12_000;

const PLACEHOLDER_EMAIL_DOMAINS = new Set([
  "example.com",
  "example.org",
  "example.net",
]);

const SECRET_PATTERNS = [
  {
    label: "API key (sk-...)",
    re: /(?<![A-Za-z0-9_-])sk-(?:proj-|ant-[a-z0-9]+-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}(?![A-Za-z0-9_-])/,
  },
  {
    label: "Stripe live key",
    re: /(?<![A-Za-z0-9_])(?:sk|rk)_live_[A-Za-z0-9]{16,}(?![A-Za-z0-9])/,
  },
  {
    label: "GitHub token",
    re: /(?<![A-Za-z0-9_])(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})(?![A-Za-z0-9_])/,
  },
  {
    label: "Slack token",
    re: /(?<![A-Za-z0-9_-])xox[baprs]-(?:\d{6,}-[A-Za-z0-9-]{6,}|[A-Za-z0-9-]{24,})(?![A-Za-z0-9_-])/,
  },
  {
    label: "AWS access key ID",
    re: /(?<![A-Za-z0-9])AKIA[0-9A-Z]{16}(?![A-Za-z0-9])/,
  },
  {
    label: "Google API key",
    re: /(?<![A-Za-z0-9_-])AIza[0-9A-Za-z_-]{20,}(?![A-Za-z0-9_-])/,
  },
  {
    label: "Bearer token",
    re: /\bBearer\s+[A-Za-z0-9._-]{20,}(?![A-Za-z0-9._-])/,
  },
  {
    label: "PEM private key",
    re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/,
  },
  {
    label: "embedded URL credentials",
    re: /\b[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:[^/\s@]+@[^\s/]+/i,
  },
];

const EMAIL_RE = /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})(?![A-Za-z0-9-]|\.[A-Za-z0-9-])/g;

const ALLOWED_SVG_ELEMENTS = new Set([
  "svg",
  "title",
  "desc",
  "g",
  "path",
  "circle",
  "ellipse",
  "rect",
  "line",
  "polyline",
  "polygon",
  "defs",
  "lineargradient",
  "radialgradient",
  "stop",
  "clippath",
  "mask",
  "use",
]);

const LOCAL_FRAGMENT_RE = /^#[A-Za-z_][A-Za-z0-9_.-]*$/;

function isAllowedPlaceholderEmailDomain(domain) {
  const lower = domain.toLowerCase();
  if (PLACEHOLDER_EMAIL_DOMAINS.has(lower)) return true;
  for (const allowed of PLACEHOLDER_EMAIL_DOMAINS) {
    if (lower.endsWith(`.${allowed}`)) return true;
  }
  return false;
}

export function assertNoSecretsOrPii(value, context) {
  if (typeof value === "string") {
    for (const { label, re } of SECRET_PATTERNS) {
      if (re.test(value)) {
        throw new Error(`${context}: potential secret detected (${label})`);
      }
    }
    for (const match of value.matchAll(EMAIL_RE)) {
      const domain = match[1];
      if (!isAllowedPlaceholderEmailDomain(domain)) {
        throw new Error(`${context}: personal email address is forbidden (use placeholder domains like example.com if needed)`);
      }
    }
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      assertNoSecretsOrPii(value[i], `${context}[${i}]`);
    }
    return;
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      assertNoSecretsOrPii(v, `${context}.${k}`);
    }
  }
}

export function assertSafeSvgContent(svgContent, context) {
  if (typeof svgContent !== "string" || svgContent.trim().length === 0) {
    throw new Error(`${context}: SVG must be a non-empty string`);
  }
  const byteLength = Buffer.byteLength(svgContent, "utf8");
  if (byteLength > MAX_SVG_BYTES) {
    throw new Error(`${context}: SVG exceeds ${MAX_SVG_BYTES} byte limit (${byteLength} bytes)`);
  }
  if (svgContent.includes("\0")) {
    throw new Error(`${context}: SVG must not contain null bytes`);
  }
  const trimmed = svgContent.trim();
  if (!/^<svg\b/i.test(trimmed) || !/<\/svg>$/i.test(trimmed)) {
    throw new Error(`${context}: SVG must start with <svg> and end with </svg>`);
  }
  if (!/\bviewBox\s*=\s*["'][^"']+["']/i.test(trimmed)) {
    throw new Error(`${context}: SVG must declare a viewBox attribute`);
  }
  if (/<!(?:DOCTYPE|ENTITY)\b|<!\[CDATA\[|<\?/i.test(trimmed)) {
    throw new Error(`${context}: processing instructions, CDATA, DOCTYPE, and ENTITY declarations are forbidden in SVG`);
  }
  if (/&#(?:x[0-9a-f]+|\d+);/i.test(trimmed)) {
    throw new Error(`${context}: numeric XML character references are forbidden in SVG`);
  }
  // Strip XML comments before inspecting tags/attributes.
  const withoutComments = trimmed.replace(/<!--[\s\S]*?-->/g, "");
  for (const match of withoutComments.matchAll(/<\s*\/?\s*([A-Za-z][A-Za-z0-9:_-]*)\b/g)) {
    const tag = match[1].toLowerCase();
    if (!ALLOWED_SVG_ELEMENTS.has(tag)) {
      throw new Error(`${context}: unsupported or unsafe SVG element <${match[1]}> is forbidden`);
    }
  }
  if (/(?:^|[\s<])on[a-z]+\s*=/i.test(withoutComments)) {
    throw new Error(`${context}: inline on* event handler attributes are forbidden in SVG`);
  }
  if (/(?:^|[\s<])style\s*=/i.test(withoutComments)) {
    throw new Error(`${context}: inline style attributes are forbidden in SVG (use presentation attributes)`);
  }
  if (withoutComments.includes("\\") || withoutComments.includes("/*")) {
    throw new Error(`${context}: CSS escapes and CSS comments are forbidden in SVG`);
  }
  if (/\b(?:javascript|vbscript|data)\s*:/i.test(withoutComments)) {
    throw new Error(`${context}: javascript:, vbscript:, and data: URIs are forbidden in SVG`);
  }
  // Allow href / xlink:href only for local fragment IDs (#id).
  for (const match of withoutComments.matchAll(/\b(?:xlink:)?href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
    const target = (match[1] ?? match[2] ?? match[3] ?? "").trim();
    if (!LOCAL_FRAGMENT_RE.test(target)) {
      throw new Error(`${context}: external or non-fragment href "${target}" is forbidden in SVG`);
    }
  }
  // Allow CSS/SVG url(...) only for local fragment IDs (url(#id)).
  for (const match of withoutComments.matchAll(/\burl\s*\(\s*(?:["'])?([^"')]+?)(?:["'])?\s*\)/gi)) {
    const target = match[1].trim();
    if (!LOCAL_FRAGMENT_RE.test(target)) {
      throw new Error(`${context}: external or non-fragment url(${target}) is forbidden in SVG`);
    }
  }
  // Allow only the standard W3C SVG namespace declaration; reject any other http(s):// reference.
  const withoutStdXmlns = withoutComments.replace(/\bxmlns\s*=\s*(["'])http:\/\/www\.w3\.org\/2000\/svg\1/gi, "");
  if (/https?:\/\//i.test(withoutStdXmlns)) {
    throw new Error(`${context}: external http(s):// references are forbidden inside SVG`);
  }
}

export function isPrivateOrMetadataHost(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  if (!host) return true;
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "home.arpa" ||
    host.endsWith(".home.arpa") ||
    host === "metadata" ||
    host === "metadata.google.internal"
  ) {
    return true;
  }

  // IPv4 literal check (WHATWG URL normalizes decimal/hex/octal IPv4 to dotted quad)
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4Match) {
    const octets = ipv4Match.slice(1).map((n) => Number(n));
    if (octets.some((n) => n < 0 || n > 255)) return true;
    const [a, b] = octets;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata (169.254.169.254)
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
    if (a >= 224) return true; // multicast / reserved
    return false;
  }

  // IPv6 literal check
  if (host.includes(":")) {
    const normalized = host.toLowerCase();
    if (normalized === "::" || normalized === "::1") return true;
    if (normalized.startsWith("::ffff:")) {
      const mapped = normalized.slice(7);
      if (isPrivateOrMetadataHost(mapped)) return true;
      // Hex form like ::ffff:7f00:1 or ::ffff:a9fe:a9fe
      const hexPair = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(mapped);
      if (hexPair) {
        const hi = Number.parseInt(hexPair[1], 16);
        const lo = Number.parseInt(hexPair[2], 16);
        const dotted = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        if (isPrivateOrMetadataHost(dotted)) return true;
      }
    }
    if (/^(?:fc|fd|fe[89ab])[0-9a-f]{0,2}:/i.test(normalized)) return true;
    if (/^(?:64:ff9b:|100::)/i.test(normalized)) return true;
    return false;
  }

  // Must contain a dot for a public FQDN
  if (!host.includes(".")) return true;
  return false;
}

export function assertSafeHttpsUrl(value, context) {
  if (typeof value !== "string" || value.length === 0 || value.length > 2048 || /[\s\x00-\x1f]/.test(value)) {
    throw new Error(`${context}: must be a clean HTTPS URL without whitespace or control characters`);
  }
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${context}: invalid URL "${value}"`);
  }
  if (parsed.protocol !== "https:") {
    throw new Error(`${context}: protocol "${parsed.protocol}" is forbidden (only https: allowed)`);
  }
  if (parsed.username || parsed.password) {
    throw new Error(`${context}: embedded credentials in URL are forbidden`);
  }
  if (isPrivateOrMetadataHost(parsed.hostname)) {
    throw new Error(`${context}: private, loopback, or metadata host "${parsed.hostname}" is forbidden`);
  }
}

function assertVariableList(list, context) {
  if (!Array.isArray(list)) throw new Error(`${context}: must be an array`);
  const seen = new Set();
  for (const item of list) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error(`${context}: entry must be an object`);
    }
    const keys = Object.keys(item);
    for (const k of keys) {
      if (!["name", "description", "required", "secret", "placeholder"].includes(k)) {
        throw new Error(`${context}: unexpected property "${k}"`);
      }
    }
    if (typeof item.name !== "string" || !VAR_NAME_RE.test(item.name)) {
      throw new Error(`${context}: invalid variable name "${item.name}"`);
    }
    if (seen.has(item.name)) throw new Error(`${context}: duplicate variable "${item.name}"`);
    seen.add(item.name);
    if (typeof item.description !== "string" || item.description.trim().length < 4 || item.description.length > 240) {
      throw new Error(`${context}.${item.name}: invalid description`);
    }
    if (typeof item.required !== "boolean" || typeof item.secret !== "boolean") {
      throw new Error(`${context}.${item.name}: required and secret must be booleans`);
    }
    if (item.placeholder !== undefined && (typeof item.placeholder !== "string" || item.placeholder.length > 160)) {
      throw new Error(`${context}.${item.name}: invalid placeholder`);
    }
  }
}

function attachDerivedIconUrl(data, derivedIconUrl) {
  const result = {};
  let inserted = false;
  for (const [k, v] of Object.entries(data)) {
    result[k] = v;
    if (k === "icon") {
      result.iconUrl = derivedIconUrl;
      inserted = true;
    }
  }
  if (!inserted) result.iconUrl = derivedIconUrl;
  return result;
}

export function validateConnector(data, filename, options = {}) {
  const { root = ROOT, verifyLocalIcon = true } = options;
  const ctx = `connectors/${filename}`;
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error(`${ctx}: must be a JSON object`);
  if (typeof filename !== "string" || !filename.endsWith(".json")) {
    throw new Error(`${ctx}: filename must end with ".json"`);
  }
  const expectedId = filename.slice(0, -".json".length);
  if (data.schemaVersion !== "threebot-connector-v1") throw new Error(`${ctx}: schemaVersion must be "threebot-connector-v1"`);
  if (typeof data.id !== "string" || !CONNECTOR_ID_RE.test(data.id) || RESERVED_SERVER_NAMES.has(data.id)) {
    throw new Error(`${ctx}: invalid connector id "${data.id}"`);
  }
  if (data.id !== expectedId) throw new Error(`${ctx}: id "${data.id}" must match filename "${expectedId}"`);
  if (typeof data.name !== "string" || data.name.trim().length < 1 || data.name.length > 80) throw new Error(`${ctx}: invalid name`);
  if (typeof data.description !== "string" || data.description.trim().length < 10 || data.description.length > 300) {
    throw new Error(`${ctx}: invalid description`);
  }
  if (!CONNECTOR_CATEGORIES.includes(data.category)) throw new Error(`${ctx}: invalid category "${data.category}"`);
  if (typeof data.vendor !== "string" || data.vendor.trim().length < 1 || data.vendor.length > 80) throw new Error(`${ctx}: invalid vendor`);
  assertSafeHttpsUrl(data.homepage, `${ctx}.homepage`);
  assertSafeHttpsUrl(data.docsUrl, `${ctx}.docsUrl`);

  let normalizedData = data;
  if (data.icon !== undefined) {
    if (typeof data.icon !== "string" || !REPO_ICON_PATH_RE.test(data.icon)) {
      throw new Error(`${ctx}.icon: must be a repo-local SVG path matching "v1/icons/<id>.svg"`);
    }
    if (verifyLocalIcon) {
      const iconsDir = path.resolve(root, "v1", "icons");
      const iconPath = path.resolve(root, data.icon);
      if (!iconPath.startsWith(`${iconsDir}${path.sep}`)) {
        throw new Error(`${ctx}.icon: path escapes v1/icons/`);
      }
      let svgContent;
      try {
        svgContent = readFileSync(iconPath, "utf8");
      } catch {
        throw new Error(`${ctx}.icon: referenced SVG file "${data.icon}" does not exist`);
      }
      assertSafeSvgContent(svgContent, `${ctx}.icon (${data.icon})`);
    }
    const derivedIconUrl = `${REPO_RAW_BASE}${data.icon}`;
    if (data.iconUrl !== undefined) {
      assertSafeHttpsUrl(data.iconUrl, `${ctx}.iconUrl`);
      if (data.iconUrl !== derivedIconUrl) {
        throw new Error(`${ctx}.iconUrl: must match derived repo URL "${derivedIconUrl}" when icon is "${data.icon}"`);
      }
    } else {
      normalizedData = attachDerivedIconUrl(data, derivedIconUrl);
    }
  } else if (data.iconUrl !== undefined) {
    assertSafeHttpsUrl(data.iconUrl, `${ctx}.iconUrl`);
  }

  if (data.avatarUrl !== undefined) assertSafeHttpsUrl(data.avatarUrl, `${ctx}.avatarUrl`);

  if (!Array.isArray(data.tags) || data.tags.length < 1 || data.tags.length > 10 || new Set(data.tags).size !== data.tags.length) {
    throw new Error(`${ctx}: tags must be 1..10 unique slugs`);
  }
  for (const tag of data.tags) {
    if (typeof tag !== "string" || !TAG_RE.test(tag)) throw new Error(`${ctx}: invalid tag "${tag}"`);
  }

  if (data.trustTier === "official-http-oauth") {
    if (data.transport !== "http") throw new Error(`${ctx}: official-http-oauth must use transport "http"`);
    if (data.requiresReview !== false) throw new Error(`${ctx}: official-http-oauth must set requiresReview: false`);
    if (data.command !== undefined || data.args !== undefined || data.env !== undefined) {
      throw new Error(`${ctx}: http connector must not declare command/args/env`);
    }
    assertSafeHttpsUrl(data.url, `${ctx}.url`);
    if (!data.auth || typeof data.auth !== "object" || !["oauth", "bearer", "none"].includes(data.auth.type)) {
      throw new Error(`${ctx}: invalid auth object`);
    }
    if (data.headers !== undefined) assertVariableList(data.headers, `${ctx}.headers`);
  } else if (data.trustTier === "community-stdio") {
    if (data.transport !== "stdio") throw new Error(`${ctx}: community-stdio must use transport "stdio"`);
    if (data.requiresReview !== true) throw new Error(`${ctx}: community-stdio must set requiresReview: true`);
    if (data.url !== undefined || data.headers !== undefined || data.auth !== undefined) {
      throw new Error(`${ctx}: stdio connector must not declare url/headers/auth`);
    }
    if (
      typeof data.command !== "string" ||
      !SAFE_COMMAND_RE.test(data.command) ||
      SHELL_INTERPRETERS.has(data.command.toLowerCase()) ||
      !ALLOWED_STDIO_COMMANDS.has(data.command)
    ) {
      throw new Error(`${ctx}: unsafe or disallowed stdio command "${data.command}"`);
    }
    if (!Array.isArray(data.args) || data.args.length > 32) throw new Error(`${ctx}: args must be an array of at most 32 strings`);
    for (const arg of data.args) {
      if (typeof arg !== "string" || arg.length === 0 || arg.length > 256 || SHELL_META_RE.test(arg)) {
        throw new Error(`${ctx}: unsafe stdio arg "${arg}"`);
      }
    }
    assertVariableList(data.env, `${ctx}.env`);
    if (typeof data.securityNotes !== "string" || data.securityNotes.trim().length < 10 || data.securityNotes.length > 500) {
      throw new Error(`${ctx}: community-stdio requires securityNotes (10..500 chars)`);
    }
  } else {
    throw new Error(`${ctx}: invalid trustTier "${data.trustTier}"`);
  }

  assertNoSecretsOrPii(normalizedData, ctx);
  return normalizedData;
}

export function validateTemplate(data, filename, connectorIds) {
  const ctx = `templates/${filename}`;
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error(`${ctx}: must be a JSON object`);
  if (typeof filename !== "string" || !filename.endsWith(".json")) {
    throw new Error(`${ctx}: filename must end with ".json"`);
  }
  const expectedId = filename.slice(0, -".json".length);
  if (data.schemaVersion !== "threebot-template-v2") throw new Error(`${ctx}: schemaVersion must be "threebot-template-v2"`);
  if (typeof data.id !== "string" || !TEMPLATE_ID_RE.test(data.id)) throw new Error(`${ctx}: invalid template id "${data.id}"`);
  if (data.id !== expectedId) throw new Error(`${ctx}: id "${data.id}" must match filename "${expectedId}"`);
  if (typeof data.name !== "string" || data.name.trim().length < 2 || data.name.length > 80) throw new Error(`${ctx}: invalid name`);
  if (typeof data.tagline !== "string" || data.tagline.trim().length < 6 || data.tagline.length > 140) throw new Error(`${ctx}: invalid tagline`);
  if (!TEMPLATE_CATEGORIES.includes(data.category)) throw new Error(`${ctx}: invalid category "${data.category}"`);

  // Avatar validation
  const av = data.avatar;
  if (!av || typeof av !== "object" || Array.isArray(av)) throw new Error(`${ctx}: missing avatar`);
  if (av.kind === "object") {
    if (typeof av.preset !== "string" || !OBJECT_PRESETS.has(av.preset)) throw new Error(`${ctx}: unknown object preset "${av.preset}"`);
  } else if (av.kind === "ball") {
    if (typeof av.preset !== "string" || !BALL_SHAPES.has(av.preset)) throw new Error(`${ctx}: unknown ball shape "${av.preset}"`);
  } else if (av.kind === "petdex") {
    if (typeof av.preset !== "string" || !/^[a-z0-9][a-z0-9-]{0,47}$/.test(av.preset)) throw new Error(`${ctx}: invalid petdex preset "${av.preset}"`);
  } else {
    throw new Error(`${ctx}: invalid avatar.kind "${av.kind}"`);
  }
  if (typeof av.color !== "string" || (!NAMED_COLORS.has(av.color) && !/^#[0-9a-f]{6}$/i.test(av.color))) {
    throw new Error(`${ctx}: invalid avatar.color "${av.color}"`);
  }
  if (av.material !== undefined && !MATERIALS.has(av.material)) {
    throw new Error(`${ctx}: invalid avatar.material "${av.material}"`);
  }
  if (av.url !== undefined) assertSafeHttpsUrl(av.url, `${ctx}.avatar.url`);
  if (av.iconUrl !== undefined) assertSafeHttpsUrl(av.iconUrl, `${ctx}.avatar.iconUrl`);
  if (data.avatarUrl !== undefined) assertSafeHttpsUrl(data.avatarUrl, `${ctx}.avatarUrl`);
  if (data.iconUrl !== undefined) assertSafeHttpsUrl(data.iconUrl, `${ctx}.iconUrl`);

  // Instructions
  const inst = data.instructions;
  if (!inst || typeof inst !== "object" || Array.isArray(inst)) throw new Error(`${ctx}: missing instructions`);
  for (const field of ["does", "doesNot", "style"]) {
    if (typeof inst[field] !== "string" || inst[field].trim().length < 4) {
      throw new Error(`${ctx}: instructions.${field} must be a non-empty string`);
    }
  }
  const composedLen = inst.does.length + inst.doesNot.length + inst.style.length + 120;
  if (composedLen > COMPOSED_INSTRUCTIONS_MAX) {
    throw new Error(`${ctx}: composed instructions exceed ${COMPOSED_INSTRUCTIONS_MAX} chars`);
  }

  // Starter prompts (exact 3)
  if (!Array.isArray(data.starterPrompts) || data.starterPrompts.length !== 3) {
    throw new Error(`${ctx}: starterPrompts must contain exactly 3 prompts`);
  }
  for (const prompt of data.starterPrompts) {
    if (typeof prompt !== "string" || prompt.trim().length < 8 || prompt.length > 280) {
      throw new Error(`${ctx}: invalid starterPrompt "${prompt}"`);
    }
  }

  // Optional routines
  if (data.routines !== undefined) {
    if (!Array.isArray(data.routines) || data.routines.length > 6) throw new Error(`${ctx}: routines must be an array of at most 6 blueprints`);
    for (const routine of data.routines) {
      if (!routine || typeof routine !== "object" || Array.isArray(routine)) throw new Error(`${ctx}: invalid routine blueprint`);
      if (typeof routine.title !== "string" || routine.title.trim().length < 3 || routine.title.length > 80) throw new Error(`${ctx}: invalid routine title`);
      if (typeof routine.schedule !== "string" || routine.schedule.trim().length < 3 || routine.schedule.length > 100) throw new Error(`${ctx}: invalid routine schedule`);
      if (typeof routine.prompt !== "string" || routine.prompt.trim().length < 10 || routine.prompt.length > 2000) throw new Error(`${ctx}: invalid routine prompt`);
      if (routine.gateScript !== undefined) {
        if (typeof routine.gateScript !== "string" || routine.gateScript.trim().length < 3 || routine.gateScript.length > 600 || routine.gateScript.includes("\0")) {
          throw new Error(`${ctx}: invalid routine gateScript`);
        }
      }
      if (routine.gateTimeoutSeconds !== undefined) {
        if (typeof routine.gateTimeoutSeconds !== "number" || !Number.isInteger(routine.gateTimeoutSeconds) || routine.gateTimeoutSeconds < 1 || routine.gateTimeoutSeconds > 60) {
          throw new Error(`${ctx}: invalid routine gateTimeoutSeconds`);
        }
      }
    }
  }

  // Recommended connectors & skills
  if (!Array.isArray(data.recommendedConnectors) || new Set(data.recommendedConnectors).size !== data.recommendedConnectors.length) {
    throw new Error(`${ctx}: recommendedConnectors must be an array of unique connector IDs`);
  }
  for (const cid of data.recommendedConnectors) {
    if (!connectorIds.has(cid)) throw new Error(`${ctx}: recommendedConnector "${cid}" does not exist in connectors/`);
  }

  if (!Array.isArray(data.recommendedSkills) || new Set(data.recommendedSkills).size !== data.recommendedSkills.length) {
    throw new Error(`${ctx}: recommendedSkills must be an array of unique skill slugs`);
  }
  for (const slug of data.recommendedSkills) {
    if (typeof slug !== "string" || !SKILL_SLUG_RE.test(slug)) throw new Error(`${ctx}: invalid recommendedSkill slug "${slug}"`);
  }

  // Author
  const author = data.author;
  if (!author || typeof author !== "object" || typeof author.name !== "string" || author.name.trim().length < 1 || author.name.length > 80) {
    throw new Error(`${ctx}: invalid author`);
  }
  if (author.handle !== undefined && (typeof author.handle !== "string" || !/^@?[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(author.handle))) {
    throw new Error(`${ctx}: invalid author.handle`);
  }
  if (author.url !== undefined) assertSafeHttpsUrl(author.url, `${ctx}.author.url`);

  if (data.tags !== undefined) {
    if (!Array.isArray(data.tags) || data.tags.length > 10 || new Set(data.tags).size !== data.tags.length) {
      throw new Error(`${ctx}: invalid tags`);
    }
    for (const tag of data.tags) {
      if (typeof tag !== "string" || !TAG_RE.test(tag)) throw new Error(`${ctx}: invalid tag "${tag}"`);
    }
  }

  assertNoSecretsOrPii(data, ctx);
  return data;
}

async function readJsonDir(dir) {
  const files = (await readdir(dir)).filter((f) => f.endsWith(".json")).sort((a, b) => a.localeCompare(b));
  const items = [];
  for (const file of files) {
    const raw = await readFile(path.join(dir, file), "utf8");
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      throw new Error(`Invalid JSON in ${path.basename(dir)}/${file}: ${err.message}`);
    }
    items.push({ file, data: parsed });
  }
  return items;
}

export function buildCatalog(connectorEntries, templateEntries, options = {}) {
  const seenConnectorIds = new Set();
  const connectors = connectorEntries.map(({ file, data }) => {
    const validated = validateConnector(data, file, options);
    if (seenConnectorIds.has(validated.id)) {
      throw new Error(`connectors/${file}: duplicate connector id "${validated.id}"`);
    }
    seenConnectorIds.add(validated.id);
    return validated;
  });
  connectors.sort((a, b) => {
    if (a.trustTier !== b.trustTier) return a.trustTier === "official-http-oauth" ? -1 : 1;
    return a.id.localeCompare(b.id);
  });

  const seenTemplateIds = new Set();
  const templates = templateEntries.map(({ file, data }) => {
    const validated = validateTemplate(data, file, seenConnectorIds);
    if (seenTemplateIds.has(validated.id)) {
      throw new Error(`templates/${file}: duplicate template id "${validated.id}"`);
    }
    if (seenConnectorIds.has(validated.id)) {
      throw new Error(`templates/${file}: template id "${validated.id}" collides with an existing connector id`);
    }
    seenTemplateIds.add(validated.id);
    return validated;
  });
  templates.sort((a, b) => {
    const catDiff = TEMPLATE_CATEGORIES.indexOf(a.category) - TEMPLATE_CATEGORIES.indexOf(b.category);
    return catDiff !== 0 ? catDiff : a.id.localeCompare(b.id);
  });

  const officialConnectors = connectors.filter((c) => c.trustTier === "official-http-oauth").length;
  const communityConnectors = connectors.filter((c) => c.trustTier === "community-stdio").length;

  return {
    schemaVersion: "threebot-catalog-v1",
    catalogRepo: "swk-tools/threebot-catalog",
    counts: {
      connectors: connectors.length,
      officialConnectors,
      communityConnectors,
      templates: templates.length,
    },
    categories: {
      connectors: CONNECTOR_CATEGORIES.filter((cat) => connectors.some((c) => c.category === cat)),
      templates: [...TEMPLATE_CATEGORIES],
    },
    connectors,
    templates,
  };
}

export async function runBuild({ root = ROOT, checkMode = false, silent = false } = {}) {
  const connectorsDir = path.join(root, "connectors");
  const templatesDir = path.join(root, "templates");
  const indexFile = path.join(root, "v1", "index.json");

  const connectorEntries = await readJsonDir(connectorsDir);
  const templateEntries = await readJsonDir(templatesDir);
  const index = buildCatalog(connectorEntries, templateEntries, { root });
  const { connectors, templates, counts } = index;
  const serialized = `${JSON.stringify(index, null, 2)}\n`;

  if (checkMode) {
    let existing = "";
    try {
      existing = await readFile(indexFile, "utf8");
    } catch {
      throw new Error("v1/index.json is missing. Run `node scripts/build-index.mjs` and commit the result.");
    }
    const norm = (s) => s.replace(/\r\n/g, "\n");
    if (norm(existing) !== norm(serialized)) {
      throw new Error("v1/index.json is out of date. Run `node scripts/build-index.mjs` and commit the updated file.");
    }
    if (!silent) {
      console.log(`OK: Validated ${connectors.length} connectors (${counts.officialConnectors} official, ${counts.communityConnectors} community) and ${templates.length} templates. v1/index.json is up-to-date.`);
    }
    return index;
  }

  await mkdir(path.dirname(indexFile), { recursive: true });
  await writeFile(indexFile, serialized, "utf8");
  if (!silent) {
    console.log(`Built v1/index.json: ${connectors.length} connectors (${counts.officialConnectors} official, ${counts.communityConnectors} community), ${templates.length} templates.`);
  }
  return index;
}

const isDirectRun =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  runBuild({ checkMode: process.argv.includes("--check") }).catch((err) => {
    console.error(`Catalog build failed: ${err.message}`);
    process.exit(1);
  });
}
