const CSV_COLUMNS = [
  ["review_id", "Review ID"],
  ["generated_at", "Generated at"],
  ["as_of", "Reviewed as of"],
  ["order_id", "Order ID"],
  ["exception_type", "Exception type"],
  ["priority", "Priority"],
  ["title", "Finding"],
  ["explanation", "Explanation"],
  ["recommended_next_step", "Recommended next step"],
  ["evidence", "Evidence (JSON)"],
  ["external_source_verified", "External source verified"],
  ["external_actions_executed", "External actions executed"]
];

function csvCell(value) {
  let text = value == null ? "" : String(value);
  // Spreadsheet formula injection guard for user-supplied text.
  if (/^\s*[=+@-]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}

export function orderExceptionCsv(review) {
  if (!review || typeof review !== "object" || !Array.isArray(review.exceptions)) {
    throw new TypeError("A valid VIDH order-exception review is required.");
  }
  const rows = [CSV_COLUMNS.map(([, label]) => csvCell(label)).join(",")];
  for (const item of review.exceptions) {
    rows.push([
      review.review_id,
      review.generated_at,
      review.as_of,
      item.order_id,
      item.type,
      item.priority,
      item.title,
      item.explanation,
      item.recommended_next_step,
      JSON.stringify(item.evidence || []),
      review.verification?.external_source_verified === true,
      review.execution?.actions_executed ?? 0
    ].map(csvCell).join(","));
  }
  return "\uFEFF" + rows.join("\r\n") + "\r\n";
}

export function orderExceptionJson(review) {
  if (!review || typeof review !== "object" || !Array.isArray(review.exceptions)) {
    throw new TypeError("A valid VIDH order-exception review is required.");
  }
  return JSON.stringify({
    product: "VIDH",
    review,
    operational_boundary: {
      external_source_verified: review.verification?.external_source_verified === true,
      external_actions_executed: review.execution?.actions_executed ?? 0,
      note: "This file records analysis of supplied records. It does not prove source completeness, external remediation or verified resolution."
    }
  }, null, 2) + "\n";
}
