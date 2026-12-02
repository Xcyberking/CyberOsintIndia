"use client";

import { useMemo } from "react";

type Props = { result: unknown; title: string };

const PRIVATE_FIELD = /^(name|full.?name|first.?name|last.?name|father.?name|f.?name|mother.?name|address|home.?address|street|phone|mobile|alt|alternate.?number|email|aadhaar|aadhar|pan|passport|dob|date.?of.?birth|id|identity|identifier|customer.?id|person.?id)$/i;

function redact(value: unknown, key = ""): unknown {
  if (PRIVATE_FIELD.test(key.replace(/[_s-]/g, ""))) return "[REDACTED]";
  if (Array.isArray(value)) return value.map((item) => redact(item));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([childKey, child]) => [childKey, redact(child, childKey)]));
  }
  return value;
}

function isHtmlChallenge(value: string): boolean {
  return /<!doctype\s+html|<html[\s>]|<script[\s>]|document\.cookie|location\.href/i.test(value);
}

function parsePayload(input: unknown): { payload: unknown; htmlChallenge: boolean } {
  let value = input;
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    if (Object.keys(record).length === 1 && typeof record.response === "string") value = record.response;
  }
  if (typeof value === "string") {
    if (isHtmlChallenge(value)) return { payload: null, htmlChallenge: true };
    const trimmed = value.trim();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try { value = JSON.parse(trimmed) as unknown; } catch { /* Keep ordinary text intact. */ }
    }
  }
  return { payload: redact(value), htmlChallenge: false };
}

function flatten(value: unknown, prefix = ""): Array<{ key: string; value: unknown }> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) => {
      const label = prefix ? prefix + " / " + key : key;
      if (child && typeof child === "object" && !Array.isArray(child)) return flatten(child, label);
      return [{ key: label, value: child }];
    });
  }
  if (Array.isArray(value)) {
    return value.flatMap((child, index) => flatten(child, prefix ? prefix + " / " + (index + 1) : "Result " + (index + 1)));
  }
  return [{ key: prefix || "Response", value }];
}

export default function ApiResponseViewer({ result, title }: Props) {
  const parsed = useMemo(() => parsePayload(result), [result]);
  const rows = useMemo(() => flatten(parsed.payload), [parsed.payload]);
  const formatted = useMemo(() => JSON.stringify(parsed.payload, null, 2) ?? "null", [parsed.payload]);
  const copy = async () => { try { await navigator.clipboard.writeText(formatted); } catch { /* Clipboard may be unavailable. */ } };

  return (
    <section className="api-result-panel" aria-live="polite">
      <div className="api-result-heading">
        <div>
          <span className="api-result-kicker">API RESPONSE</span>
          <h3>{title} response</h3>
          <small>{parsed.htmlChallenge ? "Upstream HTML challenge detected" : rows.length + " response fields"}</small>
        </div>
        {!parsed.htmlChallenge && <button className="secondary-btn" type="button" onClick={() => void copy()}>Copy formatted JSON</button>}
      </div>
      {parsed.htmlChallenge ? (
        <div className="api-field-card api-single-value" role="status">
          <strong>HTML / JavaScript challenge detected</strong>
          <p className="notice">The upstream service returned a browser-verification page instead of API data. No script or challenge code is displayed as a successful result. Use an official API endpoint or contact the API provider.</p>
        </div>
      ) : (
        <>
          <div className="api-result-grid">
            {rows.length ? rows.map((row, index) => (
              <article className="api-field-card" key={row.key + "-" + index}>
                <div className="api-field-label">{row.key.replace(/[_-]/g, " ")}</div>
                <div className="api-field-value" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                  {row.value === null || row.value === undefined || row.value === "" ? "—" : typeof row.value === "object" ? JSON.stringify(row.value) : String(row.value)}
                </div>
              </article>
            )) : <article className="api-field-card api-single-value"><div className="api-field-value api-muted">No response content.</div></article>}
          </div>
          <details className="api-raw-details">
            <summary>View privacy-filtered JSON</summary>
            <div className="api-json-toolbar"><small>Formatted response · private fields masked</small><button className="secondary-btn" type="button" onClick={() => void copy()}>Copy</button></div>
            <pre>{formatted}</pre>
          </details>
        </>
      )}
    </section>
  );
}
