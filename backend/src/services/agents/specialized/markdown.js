/** Generic, readable Markdown rendering of an artifact's content (used by the "md" download of artifacts without files). */
const scalar = (v) => v !== null && v !== undefined && typeof v !== "object";
const pretty = (k) => k.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase());

function item(o) {
  const head = [o.id, o.title || o.name || o.method && `${o.method} ${o.path}` || o.path || o.requirementId].filter(Boolean).join(" ");
  const rest = Object.entries(o)
    .filter(([k, v]) => !["id", "title", "name", "content"].includes(k) && v !== "" && v !== null && v !== undefined && !(Array.isArray(v) && !v.length))
    .map(([k, v]) => `${pretty(k)}: ${scalar(v) ? v : Array.isArray(v) ? v.map((x) => (scalar(x) ? x : x.name ? `${x.name}${x.type ? `:${x.type}` : ""}` : x.ref || JSON.stringify(x))).join(", ") : JSON.stringify(v)}`);
  return `- **${head || "Item"}**${rest.length ? `\n  - ${rest.join("\n  - ")}` : ""}`;
}

function toMarkdown(title, content, meta = []) {
  const out = [`# ${title}`, "", ...meta, ""];
  for (const [key, value] of Object.entries(content)) {
    if (key === "files") continue;
    if (scalar(value)) out.push(`## ${pretty(key)}`, "", String(value), "");
    else if (Array.isArray(value)) {
      if (!value.length) continue;
      out.push(`## ${pretty(key)}`, "", ...value.map((x) => (scalar(x) ? `- ${x}` : item(x))), "");
    } else out.push(`## ${pretty(key)}`, "", ...Object.entries(value).map(([k, v]) => `- ${pretty(k)}: ${scalar(v) ? v : JSON.stringify(v)}`), "");
  }
  for (const f of content.files || []) out.push(`## File: ${f.path}`, "", "```" + (f.language || ""), f.content, "```", "");
  return out.join("\n");
}

module.exports = { toMarkdown };
