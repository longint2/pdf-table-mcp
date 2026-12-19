import fs from "node:fs/promises";
import path from "node:path";
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";

/**
 * Parse page range strings like "1-3,5" or "all" into sorted 1-based page numbers.
 */
export function parsePageRange(pagesSpec, totalPages) {
  if (!pagesSpec || pagesSpec.trim().toLowerCase() === "all") {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const set = new Set();
  for (const part of pagesSpec.split(",")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    if (trimmed.includes("-")) {
      const [startStr, endStr] = trimmed.split("-");
      const start = Math.max(1, parseInt(startStr, 10));
      const end = Math.min(totalPages, parseInt(endStr, 10));
      if (!Number.isNaN(start) && !Number.isNaN(end) && start <= end) {
        for (let p = start; p <= end; p++) set.add(p);
      }
    } else {
      const p = parseInt(trimmed, 10);
      if (!Number.isNaN(p) && p >= 1 && p <= totalPages) set.add(p);
    }
  }
  return Array.from(set).sort((a, b) => a - b);
}

/**
 * Group raw PDF text items into visual rows and cells using (x, y) coordinates.
 */
function buildRowsFromItems(items, { yTolerance = 3.5, cellGapThreshold = 14 } = {}) {
  const cleanItems = items
    .filter((it) => typeof it.str === "string" && it.str.trim().length > 0)
    .map((it) => {
      const x = it.transform[4];
      const y = it.transform[5];
      const width = it.width || it.str.length * 5;
      const height = Math.abs(it.transform[3]) || it.height || 10;
      return { str: it.str.trim(), x, y, width, height };
    });

  if (cleanItems.length === 0) return [];

  // Sort top-to-bottom (higher Y first in PDF coordinates), then left-to-right
  cleanItems.sort((a, b) => {
    if (Math.abs(b.y - a.y) > yTolerance) return b.y - a.y;
    return a.x - b.x;
  });

  const rows = [];
  for (const item of cleanItems) {
    let row = rows.find((r) => Math.abs(r.y - item.y) <= yTolerance);
    if (!row) {
      row = { y: item.y, items: [] };
      rows.push(row);
    }
    row.items.push(item);
  }

  // Sort items left-to-right inside each row and merge adjacent tokens into cells
  return rows.map((row) => {
    row.items.sort((a, b) => a.x - b.x);
    const cells = [];
    for (const it of row.items) {
      const prev = cells[cells.length - 1];
      if (prev && it.x - (prev.x + prev.width) < cellGapThreshold) {
        prev.text = `${prev.text} ${it.str}`.trim();
        prev.width = Math.max(prev.width, it.x + it.width - prev.x);
      } else {
        cells.push({ x: it.x, width: it.width, text: it.str });
      }
    }
    return { y: row.y, cells };
  });
}

/**
 * Cluster X positions of cells across a block of rows to infer column anchors.
 */
function alignTableBlock(blockRows, xTolerance = 18) {
  const allXs = blockRows.flatMap((r) => r.cells.map((c) => c.x)).sort((a, b) => a - b);
  const anchors = [];
  for (const x of allXs) {
    const existing = anchors.find((a) => Math.abs(a.mean - x) <= xTolerance);
    if (existing) {
      existing.values.push(x);
      existing.mean = existing.values.reduce((s, v) => s + v, 0) / existing.values.length;
    } else {
      anchors.push({ mean: x, values: [x] });
    }
  }
  anchors.sort((a, b) => a.mean - b.mean);

  const grid = blockRows.map((row) => {
    const out = new Array(anchors.length).fill("");
    for (const cell of row.cells) {
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < anchors.length; i++) {
        const d = Math.abs(anchors[i].mean - cell.x);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      out[bestIdx] = out[bestIdx] ? `${out[bestIdx]} ${cell.text}` : cell.text;
    }
    return out;
  });

  // Drop columns that are completely empty
  const nonEmptyCols = [];
  for (let c = 0; c < anchors.length; c++) {
    if (grid.some((r) => r[c].trim() !== "")) nonEmptyCols.push(c);
  }
  return grid.map((r) => nonEmptyCols.map((c) => r[c]));
}

/**
 * Detect table blocks (consecutive multi-column rows) on a single page.
 */
function detectTablesOnPage(rows, { minCols = 2, minRows = 2, maxRowGap = 45 } = {}) {
  const tables = [];
  let current = [];

  const flush = () => {
    if (current.length >= minRows) {
      const grid = alignTableBlock(current);
      if (grid.length >= minRows && grid[0].length >= minCols) {
        tables.push(grid);
      }
    }
    current = [];
  };

  for (const row of rows) {
    const isMultiCol = row.cells.length >= minCols;
    if (!isMultiCol) {
      flush();
      continue;
    }
    if (current.length > 0) {
      const prevY = current[current.length - 1].y;
      if (Math.abs(prevY - row.y) > maxRowGap) {
        flush();
      }
    }
    current.push(row);
  }
  flush();

  return tables;
}

export function gridToMarkdown(grid) {
  if (!grid || grid.length === 0) return "";
  const escape = (s) => String(s ?? "").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
  const header = `| ${grid[0].map(escape).join(" | ")} |`;
  const sep = `| ${grid[0].map(() => "---").join(" | ")} |`;
  const body = grid.slice(1).map((row) => `| ${row.map(escape).join(" | ")} |`);
  return [header, sep, ...body].join("\n");
}

export function gridToCsv(grid) {
  const escape = (val) => {
    const str = String(val ?? "");
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  return grid.map((row) => row.map(escape).join(",")).join("\n");
}

export function gridToJson(grid) {
  if (!grid || grid.length === 0) return [];
  if (grid.length === 1) return [grid[0]];
  const headers = grid[0].map((h, i) => (h.trim() ? h.trim() : `col_${i + 1}`));
  return grid.slice(1).map((row) => {
    const obj = {};
    headers.forEach((h, i) => {
      obj[h] = row[i] ?? "";
    });
    return obj;
  });
}

async function loadPdf(filePath) {
  const resolved = path.resolve(filePath);
  const buffer = await fs.readFile(resolved);
  const data = new Uint8Array(buffer);
  const loadingTask = pdfjsLib.getDocument({
    data,
    useSystemFonts: true,
    verbosity: 0,
  });
  const doc = await loadingTask.promise;
  return { doc, resolved };
}

export async function inspectPdf(filePath) {
  const { doc, resolved } = await loadPdf(filePath);
  try {
    const metadata = await doc.getMetadata().catch(() => ({ info: {} }));
    const pagesSummary = [];
    let totalTables = 0;

    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const textContent = await page.getTextContent();
      const rows = buildRowsFromItems(textContent.items);
      const tables = detectTablesOnPage(rows);
      totalTables += tables.length;
      pagesSummary.push({
        page: p,
        tableCount: tables.length,
        tables: tables.map((g, idx) => ({
          tableIndex: idx + 1,
          rows: g.length,
          columns: g[0]?.length || 0,
          headers: g[0] || [],
        })),
      });
    }

    return {
      filePath: resolved,
      numPages: doc.numPages,
      totalTables,
      title: metadata?.info?.Title || null,
      author: metadata?.info?.Author || null,
      pages: pagesSummary,
    };
  } finally {
    if (typeof doc.destroy === "function") {
      await doc.destroy();
    } else if (typeof doc.cleanup === "function") {
      await doc.cleanup();
    }
  }
}

export async function extractPdfTables(filePath, options = {}) {
  const { pages = "all", format = "markdown", minCols = 2, minRows = 2 } = options;
  const { doc, resolved } = await loadPdf(filePath);
  try {
    const pageNums = parsePageRange(pages, doc.numPages);
    const extracted = [];

    for (const p of pageNums) {
      const page = await doc.getPage(p);
      const textContent = await page.getTextContent();
      const rows = buildRowsFromItems(textContent.items);
      const tables = detectTablesOnPage(rows, { minCols, minRows });

      tables.forEach((grid, idx) => {
        const entry = {
          page: p,
          tableIndex: idx + 1,
          rows: grid.length,
          columns: grid[0]?.length || 0,
        };
        if (format === "csv") {
          entry.csv = gridToCsv(grid);
        } else if (format === "json") {
          entry.data = gridToJson(grid);
        } else {
          entry.markdown = gridToMarkdown(grid);
        }
        entry._grid = grid;
        extracted.push(entry);
      });
    }

    return {
      filePath: resolved,
      numPages: doc.numPages,
      scannedPages: pageNums,
      totalTables: extracted.length,
      tables: extracted,
    };
  } finally {
    if (typeof doc.destroy === "function") {
      await doc.destroy();
    } else if (typeof doc.cleanup === "function") {
      await doc.cleanup();
    }
  }
}

export async function extractPdfText(filePath, pages = "all") {
  const { doc, resolved } = await loadPdf(filePath);
  try {
    const pageNums = parsePageRange(pages, doc.numPages);
    const resultPages = [];
    for (const p of pageNums) {
      const page = await doc.getPage(p);
      const textContent = await page.getTextContent();
      const rows = buildRowsFromItems(textContent.items);
      const text = rows.map((r) => r.cells.map((c) => c.text).join("  ")).join("\n");
      resultPages.push({ page: p, text });
    }
    return {
      filePath: resolved,
      numPages: doc.numPages,
      pages: resultPages,
    };
  } finally {
    if (typeof doc.destroy === "function") {
      await doc.destroy();
    } else if (typeof doc.cleanup === "function") {
      await doc.cleanup();
    }
  }
}
