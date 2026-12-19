#!/usr/bin/env node

import fs from "node:fs/promises";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  inspectPdf,
  extractPdfTables,
  extractPdfText,
  gridToCsv,
} from "./extractor.js";

const server = new McpServer({
  name: "pdf-table-mcp",
  version: "0.1.0",
});

server.tool(
  "inspect_pdf_info",
  "Inspect a local PDF file to get page count, metadata, and a summary of detected tables (rows, columns, headers) per page before extracting.",
  {
    file_path: z.string().describe("Absolute or relative path to the local PDF file."),
  },
  async ({ file_path }) => {
    const info = await inspectPdf(file_path);
    return {
      content: [{ type: "text", text: JSON.stringify(info, null, 2) }],
    };
  }
);

server.tool(
  "extract_pdf_tables",
  "Extract structured tables from a local PDF with coordinate-based column alignment into Markdown, CSV, or JSON.",
  {
    file_path: z.string().describe("Absolute or relative path to the local PDF file."),
    pages: z
      .string()
      .default("all")
      .describe('Page range to scan, e.g. "all", "1", "1-3,5".'),
    format: z
      .enum(["markdown", "csv", "json"])
      .default("markdown")
      .describe("Output format for extracted tables."),
    min_cols: z
      .number()
      .int()
      .min(2)
      .default(2)
      .describe("Minimum number of columns to treat a block as a table."),
    min_rows: z
      .number()
      .int()
      .min(2)
      .default(2)
      .describe("Minimum number of rows to treat a block as a table."),
  },
  async ({ file_path, pages, format, min_cols, min_rows }) => {
    const res = await extractPdfTables(file_path, {
      pages,
      format,
      minCols: min_cols,
      minRows: min_rows,
    });
    const publicTables = res.tables.map(({ _grid, ...rest }) => rest);
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify({ ...res, tables: publicTables }, null, 2),
        },
      ],
    };
  }
);

server.tool(
  "export_pdf_tables_to_csv",
  "Extract all detected tables from a PDF and save each table directly as a .csv file in the target output directory.",
  {
    file_path: z.string().describe("Absolute or relative path to the local PDF file."),
    output_dir: z
      .string()
      .describe("Directory path where extracted CSV files will be written."),
    pages: z
      .string()
      .default("all")
      .describe('Page range to scan, e.g. "all", "1-3".'),
  },
  async ({ file_path, output_dir, pages }) => {
    const res = await extractPdfTables(file_path, { pages, format: "csv" });
    const resolvedOut = path.resolve(output_dir);
    await fs.mkdir(resolvedOut, { recursive: true });

    const baseName = path.basename(res.filePath, path.extname(res.filePath));
    const files = [];

    for (const tbl of res.tables) {
      const fileName = `${baseName}_p${tbl.page}_t${tbl.tableIndex}.csv`;
      const outPath = path.join(resolvedOut, fileName);
      await fs.writeFile(outPath, gridToCsv(tbl._grid), "utf8");
      files.push({
        page: tbl.page,
        tableIndex: tbl.tableIndex,
        rows: tbl.rows,
        columns: tbl.columns,
        path: outPath,
      });
    }

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              source: res.filePath,
              outputDir: resolvedOut,
              exportedCount: files.length,
              files,
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

server.tool(
  "extract_pdf_text",
  "Extract layout-preserved plain text from a local PDF for specified pages.",
  {
    file_path: z.string().describe("Absolute or relative path to the local PDF file."),
    pages: z.string().default("all").describe('Page range, e.g. "all", "1-2".'),
  },
  async ({ file_path, pages }) => {
    const res = await extractPdfText(file_path, pages);
    return {
      content: [{ type: "text", text: JSON.stringify(res, null, 2) }],
    };
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("pdf-table-mcp fatal error:", err);
  process.exit(1);
});
