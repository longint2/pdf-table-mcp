# pdf-table-mcp

[![CI](https://github.com/longint2/pdf-table-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/longint2/pdf-table-mcp/actions/workflows/ci.yml)
![Node](https://img.shields.io/badge/node-%3E%3D22.13-339933?logo=node.js&logoColor=white)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![MCP Compatible](https://img.shields.io/badge/MCP-Compatible-7c3aed)

**Zero-native-dependency MCP server for extracting structured tables from PDFs into Markdown, CSV, or JSON.**

Unlike plain PDF-to-text extractors that scramble table columns into unreadable lines, `pdf-table-mcp` uses `(x, y)` text coordinate clustering to reconstruct real rows and column anchors — even when cells are empty.

![pdf-table-mcp coordinate-clustered table alignment comparison](docs/preview.svg)

---

## Why `pdf-table-mcp`?

- **Pure JavaScript, Zero Native Builds**: Powered by `pdfjs-dist` — no Python, Poppler, Java, or Tabula required. Works out of the box on macOS, Linux, and Windows.
- **Coordinate-Based Column Alignment**: Clusters X-axis anchors per table block so empty cells stay in the right column instead of shifting left.
- **Token-Friendly Workflow**: Call `inspect_pdf_info` first to see which pages contain tables and their headers, then extract only the pages you need.
- **Multiple Formats**: Output clean Markdown tables for LLMs, structured JSON arrays for code, or batch-export `.csv` files straight to disk.

---

## Quick Start

Add to your **Claude Desktop**, **Cursor**, **Windsurf**, or **Antigravity** MCP config:

```json
{
  "mcpServers": {
    "pdf-table-mcp": {
      "command": "npx",
      "args": ["-y", "github:longint2/pdf-table-mcp"]
    }
  }
}
```

Or add directly in **Claude Code**:

```bash
claude mcp add pdf-table-mcp -- npx -y github:longint2/pdf-table-mcp
```

Or run locally from source:

```bash
git clone https://github.com/longint2/pdf-table-mcp.git
cd pdf-table-mcp
npm install
npm test
```

---

## Available Tools

| Tool | Description |
| :--- | :--- |
| `inspect_pdf_info` | Get page count, metadata, and per-page table counts, dimensions, and headers. |
| `extract_pdf_tables` | Extract tables from specified pages (`"all"`, `"1-3,5"`) as `markdown`, `csv`, or `json`. |
| `export_pdf_tables_to_csv` | Extract and save every detected table directly as `.csv` files in a target folder. |
| `extract_pdf_text` | Extract layout-preserved plain text from specified pages. |

---

## Typical Workflow

1. Ask your AI agent: *"Use `inspect_pdf_info` on `q4-report.pdf` to find which pages contain financial tables."*
2. Extract only the relevant pages with `extract_pdf_tables` (`format: "markdown"` or `"json"`) without wasting tokens on cover pages.
3. Need spreadsheets? Call `export_pdf_tables_to_csv` to batch-save aligned `.csv` files straight to disk.

---

## License

[MIT](LICENSE)
