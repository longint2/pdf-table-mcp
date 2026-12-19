---
name: pdf-table-mcp
description: Use the pdf-table-mcp server to inspect PDFs for tables, extract aligned tables into Markdown/JSON/CSV, or batch-export PDF financial reports, invoices, and statements into CSV files.
---

# Extracting Structured PDF Tables with `pdf-table-mcp`

When the user asks to analyze data inside a PDF (financial statements, invoices, pricing sheets, research tables, bank statements):

1. **Inspect first (saves tokens)**: Call `inspect_pdf_info` to see total pages, which pages have tables, and each table's headers.
2. **Extract only relevant pages**: Call `extract_pdf_tables` with `pages` set (e.g. `"2-4"`) and `format: "markdown"` (for reasoning) or `"json"` (for calculations).
3. **Export to spreadsheet**: If the user wants Excel/CSV output, call `export_pdf_tables_to_csv` to write `.csv` files directly to disk.
