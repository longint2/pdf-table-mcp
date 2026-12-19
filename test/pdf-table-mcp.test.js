import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { parsePageRange } from "../src/extractor.js";

async function createSamplePdf(filePath) {
  const doc = await PDFDocument.create();
  doc.setTitle("Q4 Financial Summary");
  const font = await doc.embedFont(StandardFonts.Helvetica);

  // Page 1: Title + 4-column table (including a blank cell to test alignment)
  const p1 = doc.addPage([600, 800]);
  p1.drawText("Q4 Financial Report", { x: 50, y: 740, size: 16, font });

  const colX = [50, 180, 320, 460];
  const rows1 = [
    ["Region", "Revenue", "Growth", "Status"],
    ["North America", "$1,200,000", "+18%", "On Track"],
    ["Europe", "$840,000", "", "Review"],
    ["APAC", "$960,000", "+25%", "Exceeded"],
  ];

  rows1.forEach((row, rIdx) => {
    const y = 690 - rIdx * 24;
    row.forEach((cell, cIdx) => {
      if (cell) {
        p1.drawText(cell, { x: colX[cIdx], y, size: 11, font });
      }
    });
  });

  // Page 2: 3-column pricing table
  const p2 = doc.addPage([600, 800]);
  p2.drawText("Subscription Plans", { x: 50, y: 740, size: 16, font });

  const colX2 = [50, 220, 380];
  const rows2 = [
    ["Plan", "Price", "Quota"],
    ["Starter", "$0/mo", "50 calls"],
    ["Pro", "$19/mo", "10,000 calls"],
  ];

  rows2.forEach((row, rIdx) => {
    const y = 690 - rIdx * 24;
    row.forEach((cell, cIdx) => {
      p2.drawText(cell, { x: colX2[cIdx], y, size: 11, font });
    });
  });

  const bytes = await doc.save();
  await fs.writeFile(filePath, bytes);
}

test("parsePageRange handles ranges, lists, and all", () => {
  assert.deepEqual(parsePageRange("all", 3), [1, 2, 3]);
  assert.deepEqual(parsePageRange("1-2,4", 5), [1, 2, 4]);
  assert.deepEqual(parsePageRange("2-10", 3), [2, 3]);
});

test("pdf-table-mcp E2E over stdio extracts aligned tables, JSON, and CSV files", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "pdf-table-mcp-test-"));
  const pdfPath = path.join(tmpDir, "report.pdf");
  const csvOutDir = path.join(tmpDir, "csv_out");
  await createSamplePdf(pdfPath);

  const transport = new StdioClientTransport({
    command: "node",
    args: [path.resolve("src/index.js")],
  });
  const client = new Client({ name: "pdf-test-client", version: "1.0.0" });

  try {
    await client.connect(transport);

    const { tools } = await client.listTools();
    assert.deepEqual(
      tools.map((t) => t.name).sort(),
      [
        "export_pdf_tables_to_csv",
        "extract_pdf_tables",
        "extract_pdf_text",
        "inspect_pdf_info",
      ]
    );

    // 1. Inspect PDF info
    const infoRes = await client.callTool({
      name: "inspect_pdf_info",
      arguments: { file_path: pdfPath },
    });
    const info = JSON.parse(infoRes.content[0].text);
    assert.equal(info.numPages, 2);
    assert.equal(info.totalTables, 2);
    assert.equal(info.title, "Q4 Financial Summary");
    assert.deepEqual(info.pages[0].tables[0].headers, [
      "Region",
      "Revenue",
      "Growth",
      "Status",
    ]);

    // 2. Extract page 1 as JSON (verify blank cell alignment in Europe row!)
    const jsonRes = await client.callTool({
      name: "extract_pdf_tables",
      arguments: { file_path: pdfPath, pages: "1", format: "json" },
    });
    const jsonPayload = JSON.parse(jsonRes.content[0].text);
    assert.equal(jsonPayload.totalTables, 1);
    const data = jsonPayload.tables[0].data;
    assert.equal(data.length, 3);
    assert.deepEqual(data[1], {
      Region: "Europe",
      Revenue: "$840,000",
      Growth: "",
      Status: "Review",
    });

    // 3. Extract all pages as Markdown
    const mdRes = await client.callTool({
      name: "extract_pdf_tables",
      arguments: { file_path: pdfPath, pages: "all", format: "markdown" },
    });
    const mdPayload = JSON.parse(mdRes.content[0].text);
    assert.equal(mdPayload.totalTables, 2);
    assert.ok(mdPayload.tables[0].markdown.includes("| North America | $1,200,000 | +18% | On Track |"));
    assert.ok(mdPayload.tables[1].markdown.includes("| Pro | $19/mo | 10,000 calls |"));

    // 4. Export to CSV files on disk
    const csvRes = await client.callTool({
      name: "export_pdf_tables_to_csv",
      arguments: { file_path: pdfPath, output_dir: csvOutDir, pages: "all" },
    });
    const csvPayload = JSON.parse(csvRes.content[0].text);
    assert.equal(csvPayload.exportedCount, 2);
    const csv1 = await fs.readFile(csvPayload.files[0].path, "utf8");
    assert.ok(csv1.includes('North America,"$1,200,000",+18%,On Track'));
  } finally {
    await client.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
