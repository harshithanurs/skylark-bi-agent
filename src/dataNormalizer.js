/**
 * Data resilience layer.
 * Real-world monday.com exports from CSV are messy: inconsistent date formats,
 * mixed casing on sector/status names, currency strings with symbols/commas,
 * blank cells, duplicate-looking labels ("Energy" vs "energy " vs "ENERGY SECTOR").
 * This module turns a raw item (from mondayClient) into a clean, typed record
 * and tracks *what it had to fix or guess* so the agent can disclose caveats.
 */
const _ = require("lodash");

// Canonical sector buckets — extend as real data reveals more variants.
const SECTOR_ALIASES = {
  energy: "Energy",
  power: "Energy",
  solar: "Energy",
  renewable: "Energy",
  oil: "Energy",
  gas: "Energy",
  mining: "Mining",
  mines: "Mining",
  infra: "Infrastructure",
  infrastructure: "Infrastructure",
  construction: "Infrastructure",
  agri: "Agriculture",
  agriculture: "Agriculture",
  farming: "Agriculture",
  telecom: "Telecom",
  telecommunications: "Telecom",
  government: "Government",
  govt: "Government",
  defense: "Defense",
  defence: "Defense",
  insurance: "Insurance",
  logistics: "Logistics",
  survey: "Surveying/Mapping",
  surveying: "Surveying/Mapping",
  mapping: "Surveying/Mapping",
};

const STATUS_ALIASES = {
  won: "Won",
  closed_won: "Won",
  "closed won": "Won",
  lost: "Lost",
  closed_lost: "Lost",
  "closed lost": "Lost",
  open: "Open",
  ongoing: "In Progress",
  "in progress": "In Progress",
  inprogress: "In Progress",
  wip: "In Progress",
  completed: "Completed",
  complete: "Completed",
  done: "Completed",
  cancelled: "Cancelled",
  canceled: "Cancelled",
  "on hold": "On Hold",
  hold: "On Hold",
  pending: "Pending",
  new: "New",
  qualified: "Qualified",
  proposal: "Proposal Sent",
  negotiation: "Negotiation",
};

function cleanText(val) {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  if (s === "" || /^(n\/?a|null|none|-|--|tbd|unknown)$/i.test(s)) return null;
  return s;
}

function normalizeCategorical(val, aliasMap) {
  const cleaned = cleanText(val);
  if (!cleaned) return null;
  const key = cleaned.toLowerCase().replace(/[_-]+/g, " ").trim();
  if (aliasMap[key]) return aliasMap[key];
  // try token-level match, e.g. "energy sector" -> contains "energy"
  const tokens = key.split(/\s+/);
  for (const t of tokens) {
    if (aliasMap[t]) return aliasMap[t];
  }
  return _.startCase(key);
}

/** Parse a wide variety of date string formats into ISO (YYYY-MM-DD) or null. */
function normalizeDate(val) {
  const cleaned = cleanText(val);
  if (!cleaned) return null;

  // monday.com date columns often already give ISO or ISO-datetime text
  const isoMatch = cleaned.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;

  // DD/MM/YYYY or MM/DD/YYYY or DD-MM-YYYY — ambiguous, assume DD/MM/YYYY
  // (Skylark is India-based; document this assumption in the Decision Log)
  let m = cleaned.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (m) {
    let [, a, b, year] = m;
    a = parseInt(a, 10);
    b = parseInt(b, 10);
    let day = a, month = b;
    if (a > 12) { day = a; month = b; }
    else if (b > 12) { day = b; month = a; }
    // else ambiguous -> default DD/MM
    const mm = String(month).padStart(2, "0");
    const dd = String(day).padStart(2, "0");
    return `${year}-${mm}-${dd}`;
  }

  // "Jan 5, 2024" / "5 Jan 2024" / "January 5 2024"
  const parsed = new Date(cleaned);
  if (!isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }

  return null; // unparseable — caller should flag as data-quality issue
}

/** Parse currency-ish strings ("$1,200", "INR 45,000", "45k") into a number. */
function normalizeCurrency(val) {
  const cleaned = cleanText(val);
  if (!cleaned) return null;
  let s = cleaned.replace(/[₹$,\s]/g, "").toUpperCase();
  let multiplier = 1;
  if (s.endsWith("K")) { multiplier = 1_000; s = s.slice(0, -1); }
  if (s.endsWith("L")) { multiplier = 100_000; s = s.slice(0, -1); } // lakh
  if (s.endsWith("CR")) { multiplier = 10_000_000; s = s.slice(0, -2); } // crore
  if (s.endsWith("M")) { multiplier = 1_000_000; s = s.slice(0, -1); }
  s = s.replace(/[A-Z]/g, "");
  const num = parseFloat(s);
  if (isNaN(num)) return null;
  return num * multiplier;
}

function normalizeNumber(val) {
  const cleaned = cleanText(val);
  if (!cleaned) return null;
  const num = parseFloat(String(cleaned).replace(/,/g, ""));
  return isNaN(num) ? null : num;
}

/**
 * Convert a raw monday item into a clean flat record.
 * fieldMap: { canonicalName: { matchTitles: [...], kind: 'text'|'date'|'currency'|'category:sector'|'category:status'|'number' } }
 * Column matching is done by fuzzy title match so this survives renamed columns.
 */
function normalizeItem(item, fieldMap) {
  const record = { _itemId: item.id, _itemName: item.name };
  const issues = [];

  // Build a lookup of this item's column titles -> value objects
  const valuesByTitle = {};
  for (const colId of Object.keys(item.values)) {
    const v = item.values[colId];
    if (v.title) valuesByTitle[v.title.toLowerCase().trim()] = v;
  }

  for (const [canonical, def] of Object.entries(fieldMap)) {
    let matched = null;
    for (const titleHint of def.matchTitles) {
      const hint = titleHint.toLowerCase();
      const key = Object.keys(valuesByTitle).find(
        (t) => t === hint || t.includes(hint)
      );
      if (key) { matched = valuesByTitle[key]; break; }
    }

    if (!matched || matched.text === "" || matched.text === null) {
      record[canonical] = null;
      issues.push(`missing:${canonical}`);
      continue;
    }

    const raw = matched.text;
    switch (def.kind) {
      case "date": {
        const d = normalizeDate(raw);
        record[canonical] = d;
        if (!d) issues.push(`unparseable_date:${canonical}(${raw})`);
        break;
      }
      case "currency": {
        const n = normalizeCurrency(raw);
        record[canonical] = n;
        if (n === null) issues.push(`unparseable_currency:${canonical}(${raw})`);
        break;
      }
      case "number": {
        const n = normalizeNumber(raw);
        record[canonical] = n;
        if (n === null) issues.push(`unparseable_number:${canonical}(${raw})`);
        break;
      }
      case "category:sector":
        record[canonical] = normalizeCategorical(raw, SECTOR_ALIASES);
        break;
      case "category:status":
        record[canonical] = normalizeCategorical(raw, STATUS_ALIASES);
        break;
      default:
        record[canonical] = cleanText(raw);
    }
  }

  record._dataQualityIssues = issues;
  return record;
}

module.exports = {
  cleanText,
  normalizeCategorical,
  normalizeDate,
  normalizeCurrency,
  normalizeNumber,
  normalizeItem,
  SECTOR_ALIASES,
  STATUS_ALIASES,
};
