# Threebot Curated Catalog

Official curated registry of **MCP Connectors** and **Bot Templates (`threebot-template-v2`)** for [Threebot](https://github.com/swk-tools/threebot).

Threebot fetches the compiled index from:

```text
https://raw.githubusercontent.com/swk-tools/threebot-catalog/main/v1/index.json
```

Threebot also bundles an offline fallback snapshot so users can browse connectors and templates with zero network dependency.

## Repository Structure

```text
threebot-catalog/
├── connectors/                 # Individual curated MCP connector definitions (*.json)
├── templates/                  # Individual Bot templates (threebot-template-v2, *.json)
├── schemas/
│   ├── connector.schema.json   # JSON Schema for connectors/*.json
│   └── template.schema.json    # JSON Schema for templates/*.json
├── scripts/
│   ├── build-index.mjs         # Zero-dependency strict validator & deterministic index builder
│   └── build-index.test.mjs    # Node unit tests for schema, URL, secret/PII, and SVG validation
├── v1/
│   ├── icons/                  # Self-contained dark-mode-legible SVG brand logos (<id>.svg)
│   └── index.json              # Compiled deterministic catalog index consumed by Threebot
└── .github/
    ├── ISSUE_TEMPLATE/         # Structured submission forms for connectors & templates
    ├── PULL_REQUEST_TEMPLATE.md
    └── workflows/
        └── validate.yml        # CI validation, tests, and threebot.dev landing redeploy hook
```

## Connector Trust Tiers & Security Model

Every MCP connector declares an explicit `trustTier`:

1. **`official-http-oauth`** (`transport: "http"`, `requiresReview: false`)
   - First-party remote HTTPS MCP endpoints hosted by the vendor.
   - Strictly `https://` only — `http://`, `javascript:`, `file:`, credentials-in-URL, loopback, private IP ranges, and cloud metadata endpoints are rejected by both CI and Threebot's runtime validator.
   - Connects via vendor OAuth without executing local binaries.

2. **`community-stdio`** (`transport: "stdio"`, `requiresReview: true`)
   - Community or reference MCP servers that spawn a local process (`npx`, `uvx`, etc.).
   - Must declare explicit `command`, `args`, `env`, and `securityNotes`.
   - Shell metacharacters (`;`, `|`, `&`, `` ` ``, `$(`, redirection, newlines) and shell wrappers (`sh -c`, `bash -c`, `cmd /c`, `powershell -c`) are rejected.
   - Threebot **never** auto-runs a `community-stdio` connector — clicking one always opens an explicit Command / Args / Env Security Review Modal requiring user acknowledgment before saving.

## Bot Template Format (`threebot-template-v2`)

Templates live in `templates/<id>.json` and define reusable, portable Bots across 7 categories:

- `Engineering`
- `Ops`
- `Research`
- `Inbox/Comms`
- `Personal`
- `Finance`
- `Content`

Each template includes:

| Field | Description |
| --- | --- |
| `schemaVersion` | Must be `"threebot-template-v2"`. |
| `id` | Lowercase slug (`^[a-z][a-z0-9-]{1,62}$`) matching the filename `<id>.json`. |
| `name` | Display name of the Bot. |
| `tagline` | Crisp one-line summary shown on store cards and used as the Bot's role label. |
| `category` | One of the 7 supported template categories. |
| `avatar` | `{ kind: "object" \| "ball" \| "petdex", preset: string, color: string, material?: "flat" \| "fluffy" \| "glass" }`. |
| `instructions` | Structured `{ does, doesNot, style }` guidance (composed <= 12,000 chars). |
| `starterPrompts` | Exactly 3 crisp starter prompts to help users begin immediately. |
| `routines` | Optional routine blueprints with natural-language `schedule`, `prompt`, and optional zero-token preflight `gateScript` + `gateTimeoutSeconds`. |
| `recommendedConnectors` | Array of connector IDs present in `connectors/*.json`. |
| `recommendedSkills` | Array of skill slugs (`^[a-z0-9][a-z0-9-]{0,62}$`). |
| `author` | `{ name, handle?, url? }` (HTTPS URL only if provided). |

## Connector Icons (`v1/icons/<id>.svg`)

Curated connectors include a self-contained SVG logo at `v1/icons/<id>.svg` referenced via optional `icon` and `iconUrl` fields:

- Square `viewBox` (e.g. `0 0 24 24`) that stays legible on dark `#141418` cards (avoid uncontrasted `#000` dark-only strokes/fills).
- Strict SVG hygiene enforced by CI: `< 8 KB`, zero `<script>`, zero `on*` event attributes, zero `<foreignObject>`, zero `javascript:`/`data:` URIs, and zero external `http(s)://` references outside `xmlns="http://www.w3.org/2000/svg"`.
- If a connector sets `icon: "v1/icons/<id>.svg"` and omits `iconUrl`, `scripts/build-index.mjs` automatically derives `iconUrl` to `https://raw.githubusercontent.com/swk-tools/threebot-catalog/main/v1/icons/<id>.svg`.

## Contributing

You can submit a new MCP Connector (`threebot-connector-v1`) or Bot Template (`threebot-template-v2`) through any of these paths:

### Option 1: Interactive Submitter on `threebot.dev/catalog/`

Visit [threebot.dev/catalog/](https://threebot.dev/catalog/) to browse the catalog and use the interactive JSON builder and validator (which can open a pre-filled PR or GitHub Issue directly). You can also use Threebot's built-in **Share as Template** button.

### Option 2: GitHub Issue Forms (No Git Required)

Open a structured submission issue directly on GitHub:

- [Submit MCP Connector](https://github.com/swk-tools/threebot-catalog/issues/new?template=submit-connector.yml)
- [Submit Bot Template](https://github.com/swk-tools/threebot-catalog/issues/new?template=submit-template.yml)

### Option 3: Pull Request (Direct via Git)

1. Fork this repository and create a branch.
2. Add or edit a connector under `connectors/<id>.json` (with an optional brand SVG at `v1/icons/<id>.svg`) or a template under `templates/<id>.json`.
   - Never include API keys, OAuth secrets, bearer tokens, embedded URL credentials, internal hostnames, or personal email addresses/PII.
   - Ensure all URLs use public `https://` endpoints and every `recommendedConnectors` ID exists in `connectors/`.
3. Run the validator and rebuild `v1/index.json` (requires Node.js >= 22):

   ```bash
   node scripts/build-index.mjs
   ```

4. Verify deterministic output and run the validation test suite:

   ```bash
   node scripts/build-index.mjs --check
   node --test scripts/build-index.test.mjs
   ```

5. Open a Pull Request. CI automatically validates schemas, URLs, secret/PII rules, SVG safety, and `v1/index.json` freshness. Merging to `main` triggers an automatic `threebot.dev/catalog/` redeploy (with a daily cron fallback).

## License

MIT — see [LICENSE](./LICENSE).
