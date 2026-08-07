/**
 * Offline integration check: fakes MondayClient so we can verify the
 * normalize -> filter -> aggregate pipeline end to end without network access.
 * Run with: node test/mock-integration.test.js
 */
const assert = require("assert");
const { BoardService, applyFilters, aggregate } = require("../src/boardService");
const { buildToolHandlers } = require("../src/tools");

function col(title, text) {
  return { title, text, type: "text", raw: null };
}

class FakeMondayClient {
  async findBoard(hint) {
    if (/work/i.test(hint)) return { id: "1", name: "Work Order Tracker" };
    if (/deal/i.test(hint)) return { id: "2", name: "Deal Funnel" };
    return null;
  }
  async getBoardItems(boardId) {
    if (boardId === "1") {
      return {
        boardId, boardName: "Work Order Tracker",
        items: [
          { id: "w1", name: "WO-1", values: { c1: col("Client", "Acme"), c2: col("Sector", "Energy"), c3: col("Status", "In Progress"), c4: col("Start Date", "01/03/2024"), c5: col("Revenue", "₹2.5L") } },
          { id: "w2", name: "WO-2", values: { c1: col("Client", "Globex"), c2: col("Sector", "energy "), c3: col("Status", "completed"), c4: col("Start Date", "N/A"), c5: col("Revenue", "") } },
          { id: "w3", name: "WO-3", values: { c1: col("Client", "Initech"), c2: col("Sector", "Mining"), c3: col("Status", "In Progress"), c4: col("Start Date", "2024-05-01"), c5: col("Revenue", "80000") } },
        ],
      };
    }
    if (boardId === "2") {
      return {
        boardId, boardName: "Deal Funnel",
        items: [
          { id: "d1", name: "D-1", values: { c1: col("Client", "Umbrella"), c2: col("Sector", "Energy"), c3: col("Stage", "Negotiation"), c4: col("Deal Value", "1.2Cr"), c5: col("Expected Close", "15/09/2026") } },
          { id: "d2", name: "D-2", values: { c1: col("Client", "Soylent"), c2: col("Sector", "ENERGY"), c3: col("Stage", "Closed Won"), c4: col("Deal Value", "45L"), c5: col("Expected Close", "01/01/2026") } },
          { id: "d3", name: "D-3", values: { c1: col("Client", "Hooli"), c2: col("Sector", "Government"), c3: col("Stage", "Qualified"), c4: col("Deal Value", ""), c5: col("Expected Close", "") } },
        ],
      };
    }
    throw new Error("unknown board");
  }
}

(async () => {
  const boardService = new BoardService(new FakeMondayClient(), {
    workOrdersBoardName: "Work Order",
    dealsBoardName: "Deal",
  });

  const wo = await boardService.getWorkOrders();
  assert.strictEqual(wo.totalRecords, 3);
  assert.strictEqual(wo.records[0].sector, "Energy");
  assert.strictEqual(wo.records[1].sector, "Energy"); // trimmed + cased
  assert.strictEqual(wo.records[1].startDate, null); // "N/A" unparseable -> null, flagged
  assert.ok(wo.records[1]._dataQualityIssues.includes("missing:startDate") || wo.records[1]._dataQualityIssues.some(i => i.includes('startDate')));
  console.log("✓ work orders normalize correctly");

  const deals = await boardService.getDeals();
  assert.strictEqual(deals.records[0].value, 12000000); // 1.2Cr
  assert.strictEqual(deals.records[1].value, 4500000); // 45L
  assert.strictEqual(deals.records[1].stage, "Won");
  console.log("✓ deals normalize correctly (Indian currency shorthand parsed)");

  const energyOpenDeals = applyFilters(deals.records, [
    { field: "sector", op: "eq", value: "Energy" },
    { field: "stage", op: "eq", value: "Negotiation" },
  ]);
  assert.strictEqual(energyOpenDeals.length, 1);
  console.log("✓ multi-field filtering works");

  const agg = aggregate(deals.records, { groupBy: "sector", metric: "value", aggFunc: "sum" });
  assert.strictEqual(agg["Energy"].value, 16500000);
  console.log("✓ aggregation by sector works:", agg);

  const handlers = buildToolHandlers(boardService);
  const overview = await handlers.get_data_overview({ source: "both" });
  assert.ok(overview.work_orders.totalRecords === 3);
  assert.ok(overview.deals.distinctValues.sector.includes("Energy"));
  console.log("✓ tool handler get_data_overview works");

  const qr = await handlers.query_records({ source: "deals", filters: [{ field: "sector", op: "eq", value: "Energy" }] });
  assert.strictEqual(qr.totalMatches, 2);
  console.log("✓ tool handler query_records works");

  const ad = await handlers.aggregate_data({ source: "deals", groupBy: "stage", aggFunc: "count" });
  console.log("✓ tool handler aggregate_data works:", ad.result);

  console.log("\nALL MOCK INTEGRATION CHECKS PASSED ✔");
})().catch((err) => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});
