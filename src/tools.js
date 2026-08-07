const { applyFilters, aggregate } = require("./boardService");

const TOOL_DEFS = [
  {
    name: "get_data_overview",
    description:
      "Get a summary of both boards: record counts, date range, data quality (missing fields, unparseable values), and the distinct values seen for key categorical fields (sector, status/stage). Call this FIRST in a conversation, or whenever you're unsure what values/fields exist, before filtering or aggregating.",
    input_schema: {
      type: "object",
      properties: {
        source: {
          type: "string",
          enum: ["work_orders", "deals", "both"],
          description: "Which board(s) to summarize",
        },
      },
      required: ["source"],
    },
  },
  {
    name: "query_records",
    description:
      "Fetch normalized, cleaned records from a board, optionally filtered. Use this to answer questions that need to look at underlying rows (e.g. list open deals in a sector). Returns up to 200 matching records plus the true total match count.",
    input_schema: {
      type: "object",
      properties: {
        source: { type: "string", enum: ["work_orders", "deals"] },
        filters: {
          type: "array",
          description:
            "List of filters, ANDed together. field must be a canonical field name returned by get_data_overview (e.g. sector, status, stage, client, revenue, value, startDate, expectedCloseDate).",
          items: {
            type: "object",
            properties: {
              field: { type: "string" },
              op: { type: "string", enum: ["eq", "contains", "gte", "lte", "gt", "lt", "in"] },
              value: {},
            },
            required: ["field", "op", "value"],
          },
        },
        limit: { type: "integer", description: "Max records to return (default 50, max 200)" },
      },
      required: ["source"],
    },
  },
  {
    name: "aggregate_data",
    description:
      "Compute accurate sums/averages/counts over a board, grouped by a field, with optional filters applied first. ALWAYS use this instead of eyeballing/summing numbers yourself — it is exact and reports how many records had missing data for the metric so you can caveat the answer.",
    input_schema: {
      type: "object",
      properties: {
        source: { type: "string", enum: ["work_orders", "deals"] },
        filters: {
          type: "array",
          items: {
            type: "object",
            properties: {
              field: { type: "string" },
              op: { type: "string", enum: ["eq", "contains", "gte", "lte", "gt", "lt", "in"] },
              value: {},
            },
            required: ["field", "op", "value"],
          },
        },
        groupBy: { type: "string", description: "Canonical field to group by, e.g. sector, status, stage, owner. Omit for a single total." },
        metric: { type: "string", description: "Canonical numeric field to aggregate, e.g. revenue, value, probability. Omit for count." },
        aggFunc: { type: "string", enum: ["sum", "avg", "count", "min", "max"] },
      },
      required: ["source", "aggFunc"],
    },
  },
];

function buildToolHandlers(boardService) {
  async function resolveSource(source) {
    return source === "deals" ? boardService.getDeals() : boardService.getWorkOrders();
  }

  function fieldSample(records, field, n = 12) {
    const vals = records.map((r) => r[field]).filter((v) => v !== null && v !== undefined);
    return [...new Set(vals)].slice(0, n);
  }

  async function get_data_overview({ source }) {
    const sources = source === "both" ? ["work_orders", "deals"] : [source];
    const result = {};
    for (const s of sources) {
      const data = await resolveSource(s);
      const sampleFields = s === "deals" ? ["sector", "stage", "owner"] : ["sector", "status", "projectManager"];
      const dates = data.records.map((r) => r.startDate || r.expectedCloseDate || r.createdDate).filter(Boolean).sort();
      result[s] = {
        boardName: data.boardName,
        totalRecords: data.totalRecords,
        recordsWithDataQualityIssues: data.recordsWithIssues,
        totalIssueCount: data.totalIssueCount,
        dateRange: dates.length ? { earliest: dates[0], latest: dates[dates.length - 1] } : null,
        distinctValues: Object.fromEntries(sampleFields.map((f) => [f, fieldSample(data.records, f)])),
        fetchedAt: data.fetchedAt,
      };
    }
    return result;
  }

  async function query_records({ source, filters = [], limit = 50 }) {
    const data = await resolveSource(source);
    const filtered = applyFilters(data.records, filters);
    const capped = Math.min(limit || 50, 200);
    return {
      totalMatches: filtered.length,
      returned: Math.min(filtered.length, capped),
      records: filtered.slice(0, capped).map(({ _dataQualityIssues, ...rest }) => rest),
      note: filtered.length > capped ? `Only the first ${capped} of ${filtered.length} matches are shown.` : undefined,
    };
  }

  async function aggregate_data({ source, filters = [], groupBy, metric, aggFunc }) {
    const data = await resolveSource(source);
    const filtered = applyFilters(data.records, filters);
    const result = aggregate(filtered, { groupBy, metric, aggFunc });
    return {
      matchingRecords: filtered.length,
      groupBy: groupBy || null,
      metric: metric || null,
      aggFunc,
      result,
    };
  }

  return { get_data_overview, query_records, aggregate_data };
}

module.exports = { TOOL_DEFS, buildToolHandlers };
