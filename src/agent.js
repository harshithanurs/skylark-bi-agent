const Anthropic = require("@anthropic-ai/sdk").default || require("@anthropic-ai/sdk");
const { TOOL_DEFS, buildToolHandlers } = require("./tools");

const SYSTEM_PROMPT = `You are Skylark Drones' internal Business Intelligence agent for founders and executives.

You answer questions by querying two live monday.com boards: Work Orders (project execution) and Deals (sales pipeline). You never hardcode or invent numbers — you always call tools to get real data, even if you think you already know the answer from earlier in the conversation, unless you already fetched exactly that data this turn.

How to work:
1. If you don't yet know what fields/values exist, call get_data_overview first.
2. Use aggregate_data for any sums/counts/averages — never sum numbers yourself from a list of records, always let the tool compute it.
3. Use query_records when the user needs to see actual rows (e.g. "which deals are stuck").
4. The data is real-world messy: missing fields, unparseable dates/currencies, inconsistent sector/status naming. Tool results tell you how many records had issues. ALWAYS surface material data-quality caveats in your answer (e.g. "12 of 84 work orders had no revenue recorded, so this total is a floor, not the true total"). Don't bury this in a footnote — a founder needs to know if a number is trustworthy.
5. If a question is genuinely ambiguous (e.g. "this quarter" when it's unclear which calendar/fiscal quarter, or "pipeline" could mean open deals only or all deals), ask ONE short clarifying question rather than guessing — but only when the ambiguity would meaningfully change the answer. Don't ask for clarification on things you can reasonably default (e.g. assume calendar quarter, assume "pipeline" = open/active deals).
6. Give founder-level answers: lead with the headline number/insight, then brief supporting detail, then caveats. Don't dump raw JSON. Use short paragraphs or a tight bulleted list. Suggest a follow-up angle only if genuinely useful.
7. When asked to "prepare a leadership update" or similar, structure your answer as a scannable executive brief: Pipeline Health, Delivery/Operations, Risks & Flags, Data Caveats — using real numbers pulled via tools.

You have read-only access. You cannot create, edit, or delete anything on monday.com.`;

class BiAgent {
  constructor({ anthropicApiKey, boardService, model = "claude-sonnet-4-6" }) {
    this.client = new Anthropic({ apiKey: anthropicApiKey });
    this.model = model;
    this.handlers = buildToolHandlers(boardService);
  }

  /**
   * messages: prior conversation as [{role:'user'|'assistant', content:string}]
   * Returns { reply: string, toolCalls: [...] } — toolCalls included for transparency/debugging in the UI.
   */
  async respond(messages) {
    const anthropicMessages = messages.map((m) => ({ role: m.role, content: m.content }));
    const toolCallLog = [];

    let loopGuard = 0;
    while (loopGuard++ < 8) {
      const response = await this.client.messages.create({
        model: this.model,
        max_tokens: 1500,
        system: SYSTEM_PROMPT,
        tools: TOOL_DEFS,
        messages: anthropicMessages,
      });

      const toolUseBlocks = response.content.filter((b) => b.type === "tool_use");

      if (toolUseBlocks.length === 0) {
        const text = response.content
          .filter((b) => b.type === "text")
          .map((b) => b.text)
          .join("\n")
          .trim();
        return { reply: text, toolCalls: toolCallLog };
      }

      // Assistant turn with tool_use goes into history
      anthropicMessages.push({ role: "assistant", content: response.content });

      // Execute each requested tool call
      const toolResults = [];
      for (const block of toolUseBlocks) {
        let output;
        try {
          const handler = this.handlers[block.name];
          if (!handler) throw new Error(`Unknown tool: ${block.name}`);
          output = await handler(block.input || {});
        } catch (err) {
          output = { error: String(err.message || err) };
        }
        toolCallLog.push({ tool: block.name, input: block.input, output });
        toolResults.push({
          type: "tool_result",
          tool_use_id: block.id,
          content: JSON.stringify(output),
        });
      }

      anthropicMessages.push({ role: "user", content: toolResults });
    }

    return {
      reply: "I hit an internal limit while investigating this — could you narrow the question a bit?",
      toolCalls: toolCallLog,
    };
  }
}

module.exports = { BiAgent, SYSTEM_PROMPT };
