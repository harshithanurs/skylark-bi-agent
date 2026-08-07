/**
 * These maps tell the normalizer which monday.com column titles correspond
 * to which canonical field. Matching is fuzzy (substring, case-insensitive),
 * so small renames in monday.com won't break the agent. Add more matchTitles
 * as you see your real column names.
 */

const WORK_ORDERS_SCHEMA = {
  client: { matchTitles: ["client", "customer", "account"], kind: "text" },
  sector: { matchTitles: ["sector", "industry", "vertical"], kind: "category:sector" },
  status: { matchTitles: ["status", "stage", "state"], kind: "category:status" },
  startDate: { matchTitles: ["start date", "start", "kickoff"], kind: "date" },
  endDate: { matchTitles: ["end date", "completion date", "close date", "delivery date"], kind: "date" },
  revenue: { matchTitles: ["revenue", "value", "order value", "contract value", "amount"], kind: "currency" },
  location: { matchTitles: ["location", "site", "city", "region"], kind: "text" },
  projectManager: { matchTitles: ["project manager", "pm", "owner", "assigned to"], kind: "text" },
  serviceType: { matchTitles: ["service", "service type", "project type", "scope"], kind: "text" },
};

const DEALS_SCHEMA = {
  client: { matchTitles: ["client", "company", "account", "deal name"], kind: "text" },
  sector: { matchTitles: ["sector", "industry", "vertical"], kind: "category:sector" },
  stage: { matchTitles: ["stage", "status", "pipeline stage"], kind: "category:status" },
  value: { matchTitles: ["deal value", "value", "amount", "revenue"], kind: "currency" },
  probability: { matchTitles: ["probability", "win probability", "confidence"], kind: "number" },
  expectedCloseDate: { matchTitles: ["expected close", "close date", "target close"], kind: "date" },
  owner: { matchTitles: ["owner", "sales rep", "assigned to", "rep"], kind: "text" },
  createdDate: { matchTitles: ["created", "created date", "date created"], kind: "date" },
};

module.exports = { WORK_ORDERS_SCHEMA, DEALS_SCHEMA };
