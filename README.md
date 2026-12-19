# OpenAPI Breaking-Change Lens

**100% offline OpenAPI 3.x & Swagger 2.0 inspector, linter, and breaking-change diff tool for VS Code and Cursor.**

Zero external dependencies. Zero telemetry. Everything runs locally in your editor.

## Features

- **Automatic Detection:** Activates on `.json`, `.yaml`, and `.yml` files containing an `openapi:` (3.x) or `swagger:` (2.0) header.
- **Live Status Bar Summary:** Shows OpenAPI version, total endpoint count, HTTP method breakdown (tooltip), and hygiene lint count.
- **Inline Diagnostics:** Highlights missing `operationId`, missing response descriptions, missing 2xx response schemas, and deprecated operations directly in the editor.
- **One-Click Breaking-Change Diff:** Run **OpenAPI Lens: Diff Current Spec Against File...** to compare your active spec against any baseline file and open a Markdown Breaking / Warning / Safe report.

## Commands

- `OpenAPI Lens: Diff Current Spec Against File...`
- `OpenAPI Lens: Open Free Browser Diff Tool`

## Companion Tools

- **Free Browser Diff Tool:** [OpenAPI Breaking-Change Diff](https://tlf2232003-lgtm.github.io/dev-finance-tools/openapi-breaking-diff.html)
- **Free Python CLI (MIT):** [openapi-breaking-guard on PyPI](https://pypi.org/project/openapi-breaking-guard/)
- **Enterprise CI Gate Pro Toolkit ($24):** [OpenAPI Breaking-Change & CI Gate Pro v1.0](https://soldevtools.sell.app/product/openapi-breaking-ci-pro-v10)

## License

MIT
