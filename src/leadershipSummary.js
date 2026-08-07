/**
 * "Help prepare data for leadership updates" — interpreted as: generate a
 * ready-to-paste executive brief (for a board deck / weekly leadership email)
 * covering pipeline health, delivery status, and flagged risks, built from
 * live monday.com data, with data-quality caveats made explicit rather than
 * silently smoothed over. See DECISION_LOG.md for the interpretation rationale.
 *
 * This is exposed as a special conversational trigger — the agent detects
 * requests like "prepare a leadership update" and follows the structured
 * format baked into the system prompt, using the same tools. This file
 * provides a deterministic non-LLM fallback/starting scaffold that pulls
 * the raw numbers, so the brief is grounded even before the LLM prose runs.
 */
const { aggregate } = require("./boardService");

async function buildLeadershipDataPack(boardService) {
  const [workOrders, deals] = await Promise.all([
    boardService.getWorkOrders(),
    boardService.getDeals(),
  ]);

  const openDeals = deals.records.filter(
    (d) => d.stage && !["Won", "Lost", "Cancelled"].includes(d.stage)
  );
  const wonDeals = deals.records.filter((d) => d.stage === "Won");
  const activeWorkOrders = workOrders.records.filter(
    (w) => w.status && !["Completed", "Cancelled"].includes(w.status)
  );

  return {
    generatedAt: new Date().toISOString(),
    pipeline: {
      totalOpenDeals: openDeals.length,
      openPipelineValue: aggregate(openDeals, { metric: "value", aggFunc: "sum" }).all,
      wonDealsThisDataset: wonDeals.length,
      wonValue: aggregate(wonDeals, { metric: "value", aggFunc: "sum" }).all,
      bySector: aggregate(openDeals, { groupBy: "sector", metric: "value", aggFunc: "sum" }),
      byStage: aggregate(deals.records, { groupBy: "stage", aggFunc: "count" }),
    },
    operations: {
      totalWorkOrders: workOrders.totalRecords,
      activeWorkOrders: activeWorkOrders.length,
      byStatus: aggregate(workOrders.records, { groupBy: "status", aggFunc: "count" }),
      bySector: aggregate(workOrders.records, { groupBy: "sector", metric: "revenue", aggFunc: "sum" }),
    },
    dataQuality: {
      workOrders: {
        recordsWithIssues: workOrders.recordsWithIssues,
        totalRecords: workOrders.totalRecords,
      },
      deals: {
        recordsWithIssues: deals.recordsWithIssues,
        totalRecords: deals.totalRecords,
      },
    },
  };
}

module.exports = { buildLeadershipDataPack };
