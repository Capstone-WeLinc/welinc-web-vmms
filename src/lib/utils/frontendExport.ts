import { showUiNotice } from './uiNotice';
import { standaloneColorTokenStyles, standaloneTypographyStyles } from './standaloneTypography';

export type ExportCellValue = string | number | boolean | null | undefined;

function escapeHtml(value: ExportCellValue): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function spreadsheetText(value: ExportCellValue): string {
  const text = String(value ?? "");
  return typeof value === "string" && /^[\t\r\n ]*[=+\-@]/.test(text)
    ? `'${text}`
    : text;
}

export function exportRowsToCsv(
  filename: string,
  headers: string[],
  rows: ExportCellValue[][],
): void {
  if (!rows || rows.length === 0) {
    showUiNotice('warning', 'There are no records to export.');
    return;
  }

  const escapeCsvValue = (val: ExportCellValue): string => {
    if (val === null || val === undefined) return '""';
    const str = spreadsheetText(val);
    if (str.includes(",") || str.includes('"') || str.includes("\n")) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const csvLines = [
    headers.map(escapeCsvValue).join(","),
    ...rows.map((row) => row.map(escapeCsvValue).join(",")),
  ];

  const csvContent = csvLines.join("\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.setAttribute("href", url);
  link.setAttribute("download", filename.endsWith(".csv") ? filename : `${filename}.csv`);
  link.style.visibility = "hidden";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportRowsToExcel(
  filename: string,
  headers: string[],
  rows: ExportCellValue[][],
): void {
  if (!rows || rows.length === 0) {
    showUiNotice('warning', 'There are no records to export.');
    return;
  }

  let html = `<table border="1"><thead><tr>`;
  headers.forEach((header) => {
    html += `<th>${escapeHtml(spreadsheetText(header))}</th>`;
  });
  html += `</tr></thead><tbody>`;

  rows.forEach((row) => {
    html += `<tr>`;
    row.forEach((val) => {
      html += `<td>${escapeHtml(spreadsheetText(val))}</td>`;
    });
    html += `</tr>`;
  });
  html += `</tbody></table>`;

  const blob = new Blob([html], { type: "application/vnd.ms-excel;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.setAttribute("href", url);
  link.setAttribute("download", filename.endsWith(".xls") ? filename : `${filename}.xls`);
  link.style.visibility = "hidden";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function printRowsAsPdf(
  title: string,
  headers: string[],
  rows: ExportCellValue[][],
  onAfterPrint?: () => void,
  beforePrint?: () => Promise<boolean>,
): boolean {
  const printWindow = window.open("", "_blank");
  if (!printWindow) {
    showUiNotice('error', 'The browser blocked the print window. Allow pop-ups for this site, then try again.');
    return false;
  }

  const tableHeadersHtml = headers.map((h) => `<th>${escapeHtml(h)}</th>`).join("");
  const tableRowsHtml = rows
    .map(
      (row) =>
        `<tr>${row.map((val) => `<td>${escapeHtml(val)}</td>`).join("")}</tr>`,
    )
    .join("");

  const html = `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(title)}</title>
    <style>
      ${standaloneTypographyStyles}
      ${standaloneColorTokenStyles()}
      body { color: var(--color-text-primary); margin: 24px; }
      h1 { margin-bottom: 16px; font-size: 24px; line-height: 1.2; font-weight: 600; color: var(--color-brand-primary); }
      table { border-collapse: collapse; width: 100%; margin-top: 12px; }
      th { background-color: var(--color-brand-primary); color: var(--color-card-bg); padding: 10px; text-align: left; font-size: 13px; font-weight: 500; }
      td { border-bottom: 1px solid var(--color-divider); padding: 10px; font-size: 13px; }
      tr:nth-child(even) { background-color: var(--color-page-bg); }
      @media print { body { margin: 0; } }
    </style>
  </head>
  <body>
    <h1>${escapeHtml(title)}</h1>
    <table>
      <thead>
        <tr>${tableHeadersHtml}</tr>
      </thead>
      <tbody>
        ${tableRowsHtml}
      </tbody>
    </table>
  </body>
</html>`;

  let printStarted = false;
  const runPrint = () => {
    if (printStarted) return;
    printStarted = true;
    printWindow.focus();
    printWindow.print();
  };
  const printWhenFontsReady = () => {
    void printWindow.document.fonts.ready.then(runPrint);
  };
  const renderDocument = () => {
    if (onAfterPrint) {
      printWindow.addEventListener("afterprint", onAfterPrint, { once: true });
    }
    printWindow.addEventListener("load", printWhenFontsReady, { once: true });
    printWindow.document.open();
    printWindow.document.write(html);
    printWindow.document.close();
    if (printWindow.document.readyState === "complete") {
      window.setTimeout(printWhenFontsReady, 0);
    }
  };
  if (beforePrint) {
    void beforePrint().then((allowed) => {
      if (allowed) renderDocument();
      else printWindow.close();
    });
  } else {
    renderDocument();
  }
  return true;
}
