"use strict";

const fs = require("fs");
const path = require("path");
const vscode = require("vscode");
const { isOpenApiText, parseSpec, analyzeSpec, diffSpecs, formatDiffReport } = require("./analyzer");

const SUPPORTED_EXTS = new Set([".json", ".yaml", ".yml"]);
const BROWSER_TOOL_URL = "https://tlf2232003-lgtm.github.io/dev-finance-tools/openapi-breaking-diff.html";

function isCandidateDoc(doc) {
  if (!doc) return false;
  const ext = path.extname(doc.fileName || "").toLowerCase();
  if (SUPPORTED_EXTS.has(ext) || ["json", "yaml"].includes(doc.languageId)) {
    return isOpenApiText(doc.getText());
  }
  return false;
}

function activate(context) {
  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  statusBar.command = "openapiBreakingLens.diffAgainstFile";
  const diagCollection = vscode.languages.createDiagnosticCollection("openapi-breaking-lens");

  function refresh(doc) {
    if (!doc || !isCandidateDoc(doc)) {
      if (vscode.window.activeTextEditor && vscode.window.activeTextEditor.document === doc) {
        statusBar.hide();
      }
      if (doc) diagCollection.delete(doc.uri);
      return;
    }

    try {
      const result = analyzeSpec(doc.getText());
      const breakdown = Object.entries(result.methodCounts)
        .map(([m, c]) => m + ":" + c)
        .join(" ");
      statusBar.text = "$(shield) " + result.version + " | " + result.endpointCount + " ops | " + result.diagnostics.length + " lint";
      statusBar.tooltip = result.title + "\nMethods: " + (breakdown || "none") + "\nClick to diff against a baseline spec.";
      statusBar.show();

      const diags = result.diagnostics.map((d) => {
        const lineNum = Math.min(Math.max(0, d.line || 0), Math.max(0, doc.lineCount - 1));
        const range = doc.lineAt(lineNum).range;
        const sev =
          d.severity === "BREAKING"
            ? vscode.DiagnosticSeverity.Error
            : d.severity === "WARNING"
            ? vscode.DiagnosticSeverity.Warning
            : vscode.DiagnosticSeverity.Information;
        const diag = new vscode.Diagnostic(range, "[" + d.rule + "] " + d.message, sev);
        diag.source = "OpenAPI Breaking-Change Lens";
        return diag;
      });
      diagCollection.set(doc.uri, diags);
    } catch (_err) {
      statusBar.hide();
    }
  }

  const diffCmd = vscode.commands.registerCommand("openapiBreakingLens.diffAgainstFile", async () => {
    const editor = vscode.window.activeTextEditor;
    if (!editor || !isCandidateDoc(editor.document)) {
      vscode.window.showWarningMessage("Open an OpenAPI 3.x or Swagger 2.0 JSON/YAML file first.");
      return;
    }
    const picked = await vscode.window.showOpenDialog({
      canSelectMany: false,
      openLabel: "Select Baseline OpenAPI Spec",
      filters: { "OpenAPI Specs": ["json", "yaml", "yml"] },
    });
    if (!picked || !picked.length) return;

    try {
      const baselinePath = picked[0].fsPath;
      const baselineText = fs.readFileSync(baselinePath, "utf8");
      const oldSpec = parseSpec(baselineText);
      const newSpec = parseSpec(editor.document.getText());
      const findings = diffSpecs(oldSpec, newSpec);
      const report = formatDiffReport(findings, path.basename(baselinePath), path.basename(editor.document.fileName));
      const reportDoc = await vscode.workspace.openTextDocument({ content: report, language: "markdown" });
      await vscode.window.showTextDocument(reportDoc, { preview: false });
    } catch (err) {
      vscode.window.showErrorMessage("Failed to diff OpenAPI specs: " + err.message);
    }
  });

  const browserCmd = vscode.commands.registerCommand("openapiBreakingLens.openBrowserTool", async () => {
    await vscode.env.openExternal(vscode.Uri.parse(BROWSER_TOOL_URL));
  });

  context.subscriptions.push(
    statusBar,
    diagCollection,
    diffCmd,
    browserCmd,
    vscode.window.onDidChangeActiveTextEditor((ed) => refresh(ed && ed.document)),
    vscode.workspace.onDidChangeTextDocument((ev) => {
      if (vscode.window.activeTextEditor && ev.document === vscode.window.activeTextEditor.document) {
        refresh(ev.document);
      }
    }),
    vscode.workspace.onDidOpenTextDocument((doc) => refresh(doc))
  );

  if (vscode.window.activeTextEditor) {
    refresh(vscode.window.activeTextEditor.document);
  }
}

function deactivate() {}

module.exports = { activate, deactivate };
