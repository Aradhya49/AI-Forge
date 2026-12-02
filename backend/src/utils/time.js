/** Short relative label such as "just now", "5 min ago", "3 h ago", "2 d ago". */
function relativeLabel(date, now = Date.now()) {
  const t = date ? new Date(date).getTime() : NaN;
  if (!Number.isFinite(t)) return "";
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}
module.exports = { relativeLabel };
