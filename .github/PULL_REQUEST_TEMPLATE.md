## Summary

<!-- Briefly describe the new or updated MCP Connector / Bot Template. -->

## Entry Type

- [ ] MCP Connector (`connectors/<id>.json`, `threebot-connector-v1`)
- [ ] Bot Template (`templates/<id>.json`, `threebot-template-v2`)
- [ ] Catalog tooling / docs / CI

## Checklist

- [ ] Entry conforms to `schemas/connector.schema.json` (`threebot-connector-v1`) or `schemas/template.schema.json` (`threebot-template-v2`).
- [ ] Slug (`id`) is unique across the catalog and matches the filename `<id>.json`.
- [ ] All URLs (`url`, `homepage`, `docsUrl`, `iconUrl`, `author.url`, icon/avatar URLs) use `https://` and public, non-private, non-metadata hosts (no `http://`, `javascript:`, or embedded credentials).
- [ ] If adding a connector brand logo (`v1/icons/<id>.svg`), the SVG has a square `viewBox`, is legible on dark `#141418` cards, is under 8 KB, and contains zero `<script>`, `on*` event handlers, `<foreignObject>`, or external `http(s)://` references.
- [ ] Zero API keys, OAuth secrets, bearer tokens, private keys, or personal email addresses/PII are included.
- [ ] Ran `node scripts/build-index.mjs` and `node scripts/build-index.mjs --check` so `v1/index.json` is up-to-date.
- [ ] Ran `node --test scripts/build-index.test.mjs` and all tests pass.
