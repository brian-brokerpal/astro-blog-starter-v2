-- Hard stop at 50 newly generated public Property Reports per UTC calendar month.
-- Stores only an opaque idempotency key and month; no address or personal data.
CREATE TABLE IF NOT EXISTS property_report_requests (
  report_key TEXT PRIMARY KEY,
  month_key TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_property_report_requests_month
  ON property_report_requests(month_key, created_at);
