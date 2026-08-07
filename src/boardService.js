const _ = require("lodash");
const { normalizeItem } = require("./dataNormalizer");
const { WORK_ORDERS_SCHEMA, DEALS_SCHEMA } = require("./boardSchemas");

const CACHE_TTL_MS = 5 * 60 * 1000; // 5 min — data is "dynamic" per requirement but boards don't need refetch every message

class BoardService {
  constructor(mondayClient, config) {
    this.monday = mondayClient;
    this.workOrdersBoardHint = config.workOrdersBoardName || "Work Order";
    this.dealsBoardHint = config.dealsBoardName || "Deal";
    this._cache = { workOrders: null, deals: null, at: { workOrders: 0, deals: 0 } };
  }

  async _getNormalized(kind) {
    const now = Date.now();
    if (this._cache[kind] && now - this._cache.at[kind] < CACHE_TTL_MS) {
      return this._cache[kind];
    }
    const hint = kind === "workOrders" ? this.workOrdersBoardHint : this.dealsBoardHint;
    const schema = kind === "workOrders" ? WORK_ORDERS_SCHEMA : DEALS_SCHEMA;

    const board = await this.monday.findBoard(hint);
    if (!board) {
      throw new Error(
        `Could not find a monday.com board matching "${hint}". Check MONDAY_WORK_ORDERS_BOARD / MONDAY_DEALS_BOARD env vars and confirm the API token has access.`
      );
    }
    const raw = await this.monday.getBoardItems(board.id);
    const normalized = raw.items.map((item) => normalizeItem(item, schema));

    const totalIssues = normalized.reduce((s, r) => s + r._dataQualityIssues.length, 0);
    const result = {
      boardId: board.id,
      boardName: raw.boardName,
      records: normalized,
      fetchedAt: new Date().toISOString(),
      totalRecords: normalized.length,
      recordsWithIssues: normalized.filter((r) => r._dataQualityIssues.length > 0).length,
      totalIssueCount: totalIssues,
    };
    this._cache[kind] = result;
    this._cache.at[kind] = now;
    return result;
  }

  async getWorkOrders() {
    return this._getNormalized("workOrders");
  }

  async getDeals() {
    return this._getNormalized("deals");
  }

  invalidateCache() {
    this._cache = { workOrders: null, deals: null, at: { workOrders: 0, deals: 0 } };
  }
}

/** Generic filter: array of {field, op, value} applied to normalized records. */
function applyFilters(records, filters = []) {
  return records.filter((r) =>
    filters.every((f) => {
      const v = r[f.field];
      if (v === null || v === undefined) return false;
      switch (f.op) {
        case "eq":
          return String(v).toLowerCase() === String(f.value).toLowerCase();
        case "contains":
          return String(v).toLowerCase().includes(String(f.value).toLowerCase());
        case "gte":
          return v >= f.value;
        case "lte":
          return v <= f.value;
        case "gt":
          return v > f.value;
        case "lt":
          return v < f.value;
        case "in":
          return (f.value || []).map((x) => String(x).toLowerCase()).includes(String(v).toLowerCase());
        default:
          return true;
      }
    })
  );
}

/** Group + aggregate helper used by the agent's analysis tool. */
function aggregate(records, { groupBy, metric, aggFunc }) {
  const groups = groupBy
    ? _.groupBy(records, (r) => r[groupBy] ?? "(Unspecified)")
    : { all: records };

  const out = {};
  for (const [key, rows] of Object.entries(groups)) {
    const nonNullValues = metric ? rows.map((r) => r[metric]).filter((v) => v !== null && v !== undefined) : [];
    let value;
    switch (aggFunc) {
      case "sum":
        value = _.sumBy(nonNullValues, Number);
        break;
      case "avg":
        value = nonNullValues.length ? _.meanBy(nonNullValues, Number) : null;
        break;
      case "count":
        value = rows.length;
        break;
      case "min":
        value = nonNullValues.length ? Math.min(...nonNullValues.map(Number)) : null;
        break;
      case "max":
        value = nonNullValues.length ? Math.max(...nonNullValues.map(Number)) : null;
        break;
      default:
        value = rows.length;
    }
    out[key] = { value, recordCount: rows.length, missingMetricCount: rows.length - nonNullValues.length };
  }
  return out;
}

module.exports = { BoardService, applyFilters, aggregate };
