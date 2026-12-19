"use strict";

const HTTP_METHODS = ["get", "put", "post", "delete", "options", "head", "patch", "trace"];

function isOpenApiText(text) {
  if (!text || typeof text !== "string") return false;
  const head = text.slice(0, 4000);
  return (
    /(^|\n|\{|,)\s*["']?openapi["']?\s*:\s*["']?3\./m.test(head) ||
    /(^|\n|\{|,)\s*["']?swagger["']?\s*:\s*["']?2\./m.test(head)
  );
}

function parseYamlScalar(raw) {
  const val = raw.trim();
  if (!val || val === "~" || val === "null" || val === "Null" || val === "NULL") return null;
  if (val === "true" || val === "True" || val === "TRUE") return true;
  if (val === "false" || val === "False" || val === "FALSE") return false;
  if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
    let inner = val.slice(1, -1);
    if (val.startsWith('"')) {
      inner = inner.replace(/\\"/g, '"').replace(/\\n/g, "\n").replace(/\\\\/g, "\\");
    }
    return inner;
  }
  if (val.startsWith("[") && val.endsWith("]")) {
    const inner = val.slice(1, -1).trim();
    if (!inner) return [];
    return splitFlow(inner).map(parseYamlScalar);
  }
  if (val.startsWith("{") && val.endsWith("}")) {
    const inner = val.slice(1, -1).trim();
    if (!inner) return {};
    const obj = {};
    for (const part of splitFlow(inner)) {
      const idx = part.indexOf(":");
      if (idx !== -1) {
        obj[String(parseYamlScalar(part.slice(0, idx)))] = parseYamlScalar(part.slice(idx + 1));
      }
    }
    return obj;
  }
  if (/^-?\d+$/.test(val)) return parseInt(val, 10);
  if (/^-?\d+\.\d+$/.test(val)) return parseFloat(val);
  return val;
}

function splitFlow(text) {
  const parts = [];
  let cur = "";
  let depth = 0;
  let quote = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      cur += ch;
      if (ch === quote && text[i - 1] !== "\\") quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
    } else if (ch === "[" || ch === "{") {
      depth++;
      cur += ch;
    } else if (ch === "]" || ch === "}") {
      depth--;
      cur += ch;
    } else if (ch === "," && depth === 0) {
      parts.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

function stripYamlComment(line) {
  let quote = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === quote && (i === 0 || line[i - 1] !== "\\")) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === "#" && (i === 0 || line[i - 1] === " " || line[i - 1] === "\t")) {
      return line.slice(0, i).trimEnd();
    }
  }
  return line.trimEnd();
}

function splitKeyVal(text) {
  let quote = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === quote && (i === 0 || text[i - 1] !== "\\")) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ":" && (i + 1 === text.length || text[i + 1] === " " || text[i + 1] === "\t")) {
      const k = String(parseYamlScalar(text.slice(0, i).trim()));
      const v = text.slice(i + 1).trim();
      return [k, v];
    }
  }
  return null;
}

function parseSimpleYaml(text) {
  const tokens = [];
  for (const raw of text.split(/\r?\n/)) {
    const cleaned = stripYamlComment(raw);
    const trimmed = cleaned.trim();
    if (!trimmed || trimmed === "---" || trimmed === "...") continue;
    const indent = cleaned.length - cleaned.trimStart().length;
    tokens.push([indent, cleaned.trimStart()]);
  }
  if (!tokens.length) return {};

  function parseBlock(idx, minIndent) {
    if (idx >= tokens.length) return [{}, idx];
    const [indent0, content0] = tokens[idx];
    if (content0.startsWith("- ") || content0 === "-") {
      const items = [];
      while (idx < tokens.length) {
        const [ind, cont] = tokens[idx];
        if (ind < indent0) break;
        if (ind > indent0 || !(cont.startsWith("- ") || cont === "-")) break;
        const rest = cont.startsWith("- ") ? cont.slice(2).trim() : "";
        if (!rest) {
          idx++;
          if (idx < tokens.length && tokens[idx][0] > ind) {
            const [val, nextIdx] = parseBlock(idx, tokens[idx][0]);
            items.push(val);
            idx = nextIdx;
          } else {
            items.push(null);
          }
        } else {
          const kv = splitKeyVal(rest);
          if (kv) {
            const [k, v] = kv;
            const itemObj = {};
            idx++;
            if (v) {
              itemObj[k] = parseYamlScalar(v);
            } else if (idx < tokens.length && tokens[idx][0] > ind + 2) {
              const [val, nextIdx] = parseBlock(idx, tokens[idx][0]);
              itemObj[k] = val;
              idx = nextIdx;
            } else {
              itemObj[k] = null;
            }
            if (idx < tokens.length && tokens[idx][0] >= ind + 2) {
              const subIndent = tokens[idx][0];
              while (idx < tokens.length && tokens[idx][0] === subIndent) {
                const sc = tokens[idx][1];
                if (sc.startsWith("- ") || sc === "-") break;
                const skv = splitKeyVal(sc);
                if (!skv) break;
                const [sk, sv] = skv;
                idx++;
                if (sv) {
                  itemObj[sk] = parseYamlScalar(sv);
                } else if (idx < tokens.length && tokens[idx][0] > subIndent) {
                  const [sval, nextIdx] = parseBlock(idx, tokens[idx][0]);
                  itemObj[sk] = sval;
                  idx = nextIdx;
                } else {
                  itemObj[sk] = null;
                }
              }
            }
            items.push(itemObj);
          } else {
            items.push(parseYamlScalar(rest));
            idx++;
          }
        }
      }
      return [items, idx];
    }

    const mapping = {};
    while (idx < tokens.length) {
      const [ind, cont] = tokens[idx];
      if (ind < minIndent || ind > indent0) break;
      const kv = splitKeyVal(cont);
      if (!kv) {
        idx++;
        continue;
      }
      const [k, v] = kv;
      idx++;
      if (v === "|" || v === ">" || v === "|-" || v === ">-") {
        const blockLines = [];
        while (idx < tokens.length && tokens[idx][0] > ind) {
          blockLines.push(tokens[idx][1]);
          idx++;
        }
        mapping[k] = blockLines.join("\n");
      } else if (v) {
        mapping[k] = parseYamlScalar(v);
      } else if (idx < tokens.length && tokens[idx][0] > ind) {
        const [val, nextIdx] = parseBlock(idx, tokens[idx][0]);
        mapping[k] = val;
        idx = nextIdx;
      } else if (
        idx < tokens.length &&
        tokens[idx][0] === ind &&
        (tokens[idx][1].startsWith("- ") || tokens[idx][1] === "-")
      ) {
        const [val, nextIdx] = parseBlock(idx, ind);
        mapping[k] = val;
        idx = nextIdx;
      } else {
        mapping[k] = {};
      }
    }
    return [mapping, idx];
  }

  return parseBlock(0, tokens[0][0])[0];
}

function parseSpec(text) {
  const trimmed = text.trimStart();
  const obj = trimmed.startsWith("{") ? JSON.parse(text) : parseSimpleYaml(text);
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
    throw new Error("OpenAPI/Swagger spec must be a JSON or YAML object.");
  }
  return obj;
}

function resolveRef(spec, obj, seen) {
  if (!obj || typeof obj !== "object" || typeof obj.$ref !== "string" || !obj.$ref.startsWith("#/")) {
    return obj;
  }
  const visited = new Set(seen || []);
  if (visited.has(obj.$ref)) return obj;
  visited.add(obj.$ref);
  let target = spec;
  for (const rawPart of obj.$ref.slice(2).split("/")) {
    const part = rawPart.replace(/~1/g, "/").replace(/~0/g, "~");
    if (target && typeof target === "object" && Object.prototype.hasOwnProperty.call(target, part)) {
      target = target[part];
    } else {
      return obj;
    }
  }
  if (target && typeof target === "object") {
    const resolved = Object.assign({}, resolveRef(spec, target, visited));
    for (const [k, v] of Object.entries(obj)) {
      if (k !== "$ref") resolved[k] = v;
    }
    return resolved;
  }
  return target;
}

function isSwagger2(spec) {
  return String(spec.swagger || "").startsWith("2.");
}

function findLineForToken(lines, token, startLine) {
  const from = Math.max(0, startLine || 0);
  for (let i = from; i < lines.length; i++) {
    if (lines[i].includes(token)) return i;
  }
  return from;
}

function analyzeSpec(text) {
  const spec = parseSpec(text);
  const lines = text.split(/\r?\n/);
  const version = spec.openapi ? "OAS " + String(spec.openapi) : spec.swagger ? "Swagger " + String(spec.swagger) : "Unknown";
  const methodCounts = {};
  let endpointCount = 0;
  const diagnostics = [];

  const paths = spec.paths && typeof spec.paths === "object" ? spec.paths : {};
  for (const pathKey of Object.keys(paths).sort()) {
    const item = resolveRef(spec, paths[pathKey]);
    if (!item || typeof item !== "object") continue;
    const pathLine = findLineForToken(lines, pathKey, 0);

    for (const m of HTTP_METHODS) {
      const op = item[m];
      if (!op || typeof op !== "object") continue;
      endpointCount++;
      const mUp = m.toUpperCase();
      methodCounts[mUp] = (methodCounts[mUp] || 0) + 1;
      const opLine = findLineForToken(lines, m + ":", pathLine) || findLineForToken(lines, '"' + m + '"', pathLine) || pathLine;

      if (!op.operationId) {
        diagnostics.push({
          severity: "WARNING",
          rule: "MISSING_OPERATION_ID",
          line: opLine,
          path: pathKey,
          method: mUp,
          message: "Operation " + mUp + " '" + pathKey + "' is missing 'operationId'.",
        });
      }

      if (op.deprecated) {
        diagnostics.push({
          severity: "INFO",
          rule: "DEPRECATED_OPERATION",
          line: opLine,
          path: pathKey,
          method: mUp,
          message: "Operation " + mUp + " '" + pathKey + "' is marked deprecated.",
        });
      }

      const resps = op.responses && typeof op.responses === "object" ? op.responses : {};
      for (const code of Object.keys(resps).sort()) {
        const resp = resolveRef(spec, resps[code]);
        if (!resp || typeof resp !== "object") continue;
        if (!resp.description) {
          diagnostics.push({
            severity: "WARNING",
            rule: "MISSING_RESPONSE_DESCRIPTION",
            line: opLine,
            path: pathKey,
            method: mUp,
            message: "Response " + code + " on " + mUp + " '" + pathKey + "' is missing 'description'.",
          });
        }
        if (String(code).startsWith("2") && String(code) !== "204") {
          let hasSchema = false;
          if (isSwagger2(spec)) {
            hasSchema = Boolean(resp.schema && typeof resp.schema === "object");
          } else if (resp.content && typeof resp.content === "object") {
            for (const media of Object.values(resp.content)) {
              if (media && typeof media === "object" && media.schema && typeof media.schema === "object") {
                hasSchema = true;
                break;
              }
            }
          }
          if (!hasSchema) {
            diagnostics.push({
              severity: "WARNING",
              rule: "MISSING_RESPONSE_SCHEMA",
              line: opLine,
              path: pathKey,
              method: mUp,
              message: "Success response " + code + " on " + mUp + " '" + pathKey + "' has no response schema.",
            });
          }
        }
      }
    }
  }

  return {
    version,
    title: (spec.info && spec.info.title) || "Untitled API",
    endpointCount,
    methodCounts,
    diagnostics,
  };
}

function collectParams(spec, pathItem, op) {
  const map = new Map();
  for (const list of [pathItem.parameters, op.parameters]) {
    if (!Array.isArray(list)) continue;
    for (const raw of list) {
      const p = resolveRef(spec, raw);
      if (!p || typeof p !== "object" || p.in === "body" || !p.name) continue;
      map.set((p.in || "") + ":" + p.name, p);
    }
  }
  return map;
}

function paramSchema(spec, p) {
  if (p.schema && typeof p.schema === "object") return resolveRef(spec, p.schema);
  return { type: p.type, format: p.format, enum: p.enum };
}

function flattenProps(spec, schema) {
  const sch = resolveRef(spec, schema);
  if (!sch || typeof sch !== "object") return { props: {}, required: new Set() };
  const props = {};
  const required = new Set();
  if (Array.isArray(sch.allOf)) {
    for (const sub of sch.allOf) {
      const f = flattenProps(spec, sub);
      Object.assign(props, f.props);
      for (const r of f.required) required.add(r);
    }
  }
  if (sch.properties && typeof sch.properties === "object") {
    for (const [k, v] of Object.entries(sch.properties)) {
      props[k] = resolveRef(spec, v) || {};
    }
  }
  if (Array.isArray(sch.required)) {
    for (const r of sch.required) required.add(String(r));
  }
  return { props, required };
}

function getRequestBody(spec, pathItem, op) {
  if (isSwagger2(spec)) {
    const consumes = Array.isArray(op.consumes) ? op.consumes : Array.isArray(spec.consumes) ? spec.consumes : ["application/json"];
    for (const list of [pathItem.parameters, op.parameters]) {
      if (!Array.isArray(list)) continue;
      for (const raw of list) {
        const p = resolveRef(spec, raw);
        if (p && p.in === "body") {
          const cts = {};
          for (const ct of consumes) cts[ct] = resolveRef(spec, p.schema || {});
          return { required: Boolean(p.required), content: cts };
        }
      }
    }
    return { required: false, content: {} };
  }
  if (!op.requestBody) return { required: false, content: {} };
  const rb = resolveRef(spec, op.requestBody);
  const cts = {};
  if (rb && rb.content && typeof rb.content === "object") {
    for (const [ct, media] of Object.entries(rb.content)) {
      cts[ct] = media && media.schema ? resolveRef(spec, media.schema) : {};
    }
  }
  return { required: Boolean(rb && rb.required), content: cts };
}

function getResponses(spec, op) {
  const out = {};
  const resps = op.responses && typeof op.responses === "object" ? op.responses : {};
  const produces = Array.isArray(op.produces) ? op.produces : Array.isArray(spec.produces) ? spec.produces : ["application/json"];
  for (const [code, raw] of Object.entries(resps)) {
    const resp = resolveRef(spec, raw);
    const cts = {};
    if (isSwagger2(spec)) {
      if (resp && resp.schema) {
        for (const ct of produces) cts[ct] = resolveRef(spec, resp.schema);
      }
    } else if (resp && resp.content && typeof resp.content === "object") {
      for (const [ct, media] of Object.entries(resp.content)) {
        cts[ct] = media && media.schema ? resolveRef(spec, media.schema) : {};
      }
    }
    out[String(code)] = cts;
  }
  return out;
}

function diffSpecs(oldSpec, newSpec) {
  const findings = [];
  const oldPaths = oldSpec.paths && typeof oldSpec.paths === "object" ? oldSpec.paths : {};
  const newPaths = newSpec.paths && typeof newSpec.paths === "object" ? newSpec.paths : {};

  for (const p of Object.keys(oldPaths).sort()) {
    if (!Object.prototype.hasOwnProperty.call(newPaths, p)) {
      findings.push({ severity: "BREAKING", rule: "PATH_REMOVED", path: p, method: "*", message: "Path '" + p + "' was removed." });
    }
  }
  for (const p of Object.keys(newPaths).sort()) {
    if (!Object.prototype.hasOwnProperty.call(oldPaths, p)) {
      findings.push({ severity: "SAFE", rule: "ENDPOINT_ADDED", path: p, method: "*", message: "New path '" + p + "' added." });
    }
  }

  for (const p of Object.keys(oldPaths).sort()) {
    if (!Object.prototype.hasOwnProperty.call(newPaths, p)) continue;
    const oldItem = resolveRef(oldSpec, oldPaths[p]) || {};
    const newItem = resolveRef(newSpec, newPaths[p]) || {};

    for (const m of HTTP_METHODS) {
      const oldOp = oldItem[m];
      const newOp = newItem[m];
      const mUp = m.toUpperCase();
      if (oldOp && !newOp) {
        findings.push({ severity: "BREAKING", rule: "METHOD_REMOVED", path: p, method: mUp, message: "HTTP method " + mUp + " removed from '" + p + "'." });
        continue;
      }
      if (!oldOp && newOp) {
        findings.push({ severity: "SAFE", rule: "METHOD_ADDED", path: p, method: mUp, message: "HTTP method " + mUp + " added to '" + p + "'." });
        continue;
      }
      if (!oldOp || !newOp) continue;

      if (!oldOp.deprecated && newOp.deprecated) {
        findings.push({ severity: "WARNING", rule: "ENDPOINT_DEPRECATED", path: p, method: mUp, message: "Endpoint " + mUp + " '" + p + "' marked deprecated." });
      }

      const oldParams = collectParams(oldSpec, oldItem, oldOp);
      const newParams = collectParams(newSpec, newItem, newOp);

      for (const [key, np] of newParams.entries()) {
        if (!oldParams.has(key)) {
          const isReq = Boolean(np.required) || np.in === "path";
          findings.push({
            severity: isReq ? "BREAKING" : "SAFE",
            rule: isReq ? "REQUIRED_PARAM_ADDED" : "OPTIONAL_PARAM_ADDED",
            path: p,
            method: mUp,
            message: "New " + (isReq ? "required" : "optional") + " " + np.in + " parameter '" + np.name + "' added.",
          });
        }
      }

      for (const [key, op] of oldParams.entries()) {
        if (!newParams.has(key)) {
          findings.push({ severity: "BREAKING", rule: "PARAM_REMOVED", path: p, method: mUp, message: "Parameter '" + op.name + "' (" + op.in + ") removed." });
          continue;
        }
        const np = newParams.get(key);
        if (!op.required && np.required) {
          findings.push({ severity: "BREAKING", rule: "PARAM_BECAME_REQUIRED", path: p, method: mUp, message: "Parameter '" + op.name + "' became required." });
        }
        if (!op.deprecated && np.deprecated) {
          findings.push({ severity: "WARNING", rule: "PARAM_DEPRECATED", path: p, method: mUp, message: "Parameter '" + op.name + "' marked deprecated." });
        }
        const os = paramSchema(oldSpec, op);
        const ns = paramSchema(newSpec, np);
        if (os.type && ns.type && os.type !== ns.type) {
          findings.push({ severity: "BREAKING", rule: "PARAM_TYPE_CHANGED", path: p, method: mUp, message: "Parameter '" + op.name + "' type changed from '" + os.type + "' to '" + ns.type + "'." });
        }
        if (Array.isArray(os.enum) && Array.isArray(ns.enum)) {
          const removed = os.enum.filter((v) => !ns.enum.includes(v));
          if (removed.length) {
            findings.push({ severity: "BREAKING", rule: "PARAM_ENUM_REMOVED", path: p, method: mUp, message: "Parameter '" + op.name + "' removed enum values: " + removed.join(", ") + "." });
          }
        }
      }

      const oldRb = getRequestBody(oldSpec, oldItem, oldOp);
      const newRb = getRequestBody(newSpec, newItem, newOp);
      if (!oldRb.required && newRb.required) {
        findings.push({ severity: "BREAKING", rule: "REQUEST_BODY_BECAME_REQUIRED", path: p, method: mUp, message: "Request body became required." });
      }
      for (const ct of Object.keys(oldRb.content)) {
        if (!Object.prototype.hasOwnProperty.call(newRb.content, ct)) {
          findings.push({ severity: "BREAKING", rule: "REQUEST_CONTENT_TYPE_REMOVED", path: p, method: mUp, message: "Request content-type '" + ct + "' removed." });
          continue;
        }
        const of = flattenProps(oldSpec, oldRb.content[ct]);
        const nf = flattenProps(newSpec, newRb.content[ct]);
        for (const r of nf.required) {
          if (!of.required.has(r)) {
            findings.push({ severity: "BREAKING", rule: "REQUIRED_REQUEST_PROP_ADDED", path: p, method: mUp, message: "Request (" + ct + ") added required property '" + r + "'." });
          }
        }
        for (const prop of Object.keys(of.props)) {
          if (nf.props[prop] && of.props[prop].type && nf.props[prop].type && of.props[prop].type !== nf.props[prop].type) {
            findings.push({ severity: "BREAKING", rule: "REQUEST_PROP_TYPE_CHANGED", path: p, method: mUp, message: "Request property '" + prop + "' type changed from '" + of.props[prop].type + "' to '" + nf.props[prop].type + "'." });
          }
        }
      }

      const oldResps = getResponses(oldSpec, oldOp);
      const newResps = getResponses(newSpec, newOp);
      for (const code of Object.keys(oldResps)) {
        if (!Object.prototype.hasOwnProperty.call(newResps, code)) {
          if (code.startsWith("2")) {
            findings.push({ severity: "BREAKING", rule: "RESPONSE_2XX_REMOVED", path: p, method: mUp, message: "Response status '" + code + "' removed." });
          }
          continue;
        }
        for (const ct of Object.keys(oldResps[code])) {
          if (!Object.prototype.hasOwnProperty.call(newResps[code], ct)) {
            findings.push({ severity: "BREAKING", rule: "RESPONSE_CONTENT_TYPE_REMOVED", path: p, method: mUp, message: "Response " + code + " content-type '" + ct + "' removed." });
            continue;
          }
          const of = flattenProps(oldSpec, oldResps[code][ct]);
          const nf = flattenProps(newSpec, newResps[code][ct]);
          for (const prop of Object.keys(of.props)) {
            if (!Object.prototype.hasOwnProperty.call(nf.props, prop)) {
              findings.push({ severity: "BREAKING", rule: "RESPONSE_PROP_REMOVED", path: p, method: mUp, message: "Response " + code + " (" + ct + ") removed property '" + prop + "'." });
            } else if (of.props[prop].type && nf.props[prop].type && of.props[prop].type !== nf.props[prop].type) {
              findings.push({ severity: "BREAKING", rule: "RESPONSE_PROP_TYPE_CHANGED", path: p, method: mUp, message: "Response " + code + " (" + ct + ") property '" + prop + "' type changed from '" + of.props[prop].type + "' to '" + nf.props[prop].type + "'." });
            }
          }
          for (const prop of Object.keys(nf.props)) {
            if (!Object.prototype.hasOwnProperty.call(of.props, prop)) {
              findings.push({ severity: "SAFE", rule: "RESPONSE_PROP_ADDED", path: p, method: mUp, message: "Response " + code + " (" + ct + ") added property '" + prop + "'." });
            }
          }
        }
      }
    }
  }

  return findings;
}

function formatDiffReport(findings, baselineLabel, currentLabel) {
  const breaking = findings.filter((f) => f.severity === "BREAKING").length;
  const warning = findings.filter((f) => f.severity === "WARNING").length;
  const safe = findings.filter((f) => f.severity === "SAFE").length;
  const lines = [
    "# OpenAPI Breaking-Change Diff Report",
    "",
    "- **Baseline:** " + baselineLabel,
    "- **Current:** " + currentLabel,
    "- **Breaking:** " + breaking + " | **Warnings:** " + warning + " | **Safe / Additive:** " + safe,
    "",
  ];
  if (!findings.length) {
    lines.push("No differences detected.");
    return lines.join("\n");
  }
  lines.push("| Severity | Rule | Endpoint | Message |");
  lines.push("| --- | --- | --- | --- |");
  for (const f of findings) {
    lines.push("| **" + f.severity + "** | " + f.rule + " | " + f.method + " " + f.path + " | " + f.message + " |");
  }
  return lines.join("\n");
}

module.exports = {
  isOpenApiText,
  parseSimpleYaml,
  parseSpec,
  analyzeSpec,
  diffSpecs,
  formatDiffReport,
};
