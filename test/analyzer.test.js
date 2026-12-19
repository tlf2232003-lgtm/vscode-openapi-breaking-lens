"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { isOpenApiText, parseSpec, analyzeSpec, diffSpecs, formatDiffReport } = require("../analyzer");

const SAMPLE_YAML_V1 = [
  "openapi: 3.0.3",
  "info:",
  "  title: Catalog API",
  '  version: "1.0.0"',
  "paths:",
  "  /products:",
  "    get:",
  "      operationId: listProducts",
  "      parameters:",
  "        - name: category",
  "          in: query",
  "          required: false",
  "          schema:",
  "            type: string",
  "            enum: [books, music]",
  "      responses:",
  '        "200":',
  "          description: OK",
  "          content:",
  "            application/json:",
  "              schema:",
  "                type: object",
  "                properties:",
  "                  id:",
  "                    type: string",
  "                  price:",
  "                    type: number",
  "    post:",
  "      responses:",
  '        "201":',
  "          description: Created",
].join("\n");

const SAMPLE_YAML_V2 = [
  "openapi: 3.0.3",
  "info:",
  "  title: Catalog API",
  '  version: "2.0.0"',
  "paths:",
  "  /products:",
  "    get:",
  "      operationId: listProducts",
  "      deprecated: true",
  "      parameters:",
  "        - name: category",
  "          in: query",
  "          required: true",
  "          schema:",
  "            type: string",
  "            enum: [books]",
  "      responses:",
  '        "200":',
  "          description: OK",
  "          content:",
  "            application/json:",
  "              schema:",
  "                type: object",
  "                properties:",
  "                  id:",
  "                    type: string",
  "                  sku:",
  "                    type: string",
  "  /health:",
  "    get:",
  "      operationId: getHealth",
  "      responses:",
  '        "200":',
  "          description: Healthy",
].join("\n");

test("detects OpenAPI 3.x and Swagger 2.0 headers", () => {
  assert.equal(isOpenApiText(SAMPLE_YAML_V1), true);
  assert.equal(isOpenApiText('{"swagger": "2.0", "paths": {}}'), true);
  assert.equal(isOpenApiText('{"name": "plain-json"}'), false);
});

test("analyzes endpoint counts, method breakdown, and lint diagnostics", () => {
  const res = analyzeSpec(SAMPLE_YAML_V1);
  assert.equal(res.version, "OAS 3.0.3");
  assert.equal(res.endpointCount, 2);
  assert.deepEqual(res.methodCounts, { GET: 1, POST: 1 });
  const rules = new Set(res.diagnostics.map((d) => d.rule));
  assert.ok(rules.has("MISSING_OPERATION_ID"));
  assert.ok(rules.has("MISSING_RESPONSE_SCHEMA"));
});

test("diffs v1 and v2 specs accurately", () => {
  const v1 = parseSpec(SAMPLE_YAML_V1);
  const v2 = parseSpec(SAMPLE_YAML_V2);
  const findings = diffSpecs(v1, v2);
  const rules = new Set(findings.map((f) => f.severity + ":" + f.rule));
  assert.ok(rules.has("BREAKING:METHOD_REMOVED"));
  assert.ok(rules.has("BREAKING:PARAM_BECAME_REQUIRED"));
  assert.ok(rules.has("BREAKING:PARAM_ENUM_REMOVED"));
  assert.ok(rules.has("BREAKING:RESPONSE_PROP_REMOVED"));
  assert.ok(rules.has("WARNING:ENDPOINT_DEPRECATED"));
  assert.ok(rules.has("SAFE:ENDPOINT_ADDED"));
  assert.ok(rules.has("SAFE:RESPONSE_PROP_ADDED"));
});

test("formats markdown diff report", () => {
  const v1 = parseSpec(SAMPLE_YAML_V1);
  const v2 = parseSpec(SAMPLE_YAML_V2);
  const md = formatDiffReport(diffSpecs(v1, v2), "v1.yaml", "v2.yaml");
  assert.match(md, /OpenAPI Breaking-Change Diff Report/);
  assert.match(md, /METHOD_REMOVED/);
  assert.match(md, /v1\.yaml/);
});

test("supports Swagger 2.0 JSON diffing", () => {
  const s1 = {
    swagger: "2.0",
    info: { title: "Legacy", version: "1.0" },
    paths: {
      "/v1/users": {
        get: {
          operationId: "listUsers",
          parameters: [{ name: "role", in: "query", type: "string", required: false }],
          responses: { "200": { description: "OK", schema: { type: "object", properties: { id: { type: "string" } } } } },
        },
      },
    },
  };
  const s2 = JSON.parse(JSON.stringify(s1));
  delete s2.paths["/v1/users"];
  const findings = diffSpecs(s1, s2);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].rule, "PATH_REMOVED");
});
