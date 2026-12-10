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
│   └── build-index.mjs         # Zero-dependency strict validator & deterministic index builder
├── v1/
│   └── index.json              # Compiled deterministic catalog index consumed by Threebot
└── .github/workflows/
    └── validate.yml            # CI validation & index freshness check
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

## Contributing

You can contribute directly from Threebot's **Share as Template** button (which opens a pre-filled PR form here), or manually via git:

1. Fork this repository and create a branch.
2. Add or edit a connector under `connectors/<id>.json` or a template under `templates/<id>.json`.
   - Never include API keys, OAuth secrets, internal hostnames, or personal data.
   - Ensure every `recommendedConnectors` ID exists in `connectors/`.
3. Run the validator and rebuild `v1/index.json` (requires Node.js >= 22):

   ```bash
   node scripts/build-index.mjs
   ```

4. Verify deterministic output passes CI check:

   ```bash
   node scripts/build-index.mjs --check
   ```

5. Open a Pull Request. CI automatically validates every file against `schemas/` and security rules.

## License

MIT — see [LICENSE](./LICENSE).
