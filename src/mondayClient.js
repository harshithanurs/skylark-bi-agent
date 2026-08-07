/**
 * Read-only monday.com API client.
 * Uses the monday.com GraphQL API (v2) to pull board metadata + items dynamically.
 * NOTHING here is hardcoded to a specific board schema — column titles are
 * discovered at query time so this survives renamed/reordered columns.
 */
const axios = require("axios");

const MONDAY_API_URL = "https://api.monday.com/v2";

class MondayClient {
  constructor(apiToken) {
    if (!apiToken) {
      throw new Error("MONDAY_API_TOKEN is required");
    }
    this.token = apiToken;
    this._boardCache = null;
    this._boardCacheAt = 0;
  }

  async _request(query, variables = {}) {
    try {
      const res = await axios.post(
        MONDAY_API_URL,
        { query, variables },
        {
          headers: {
            Authorization: this.token,
            "Content-Type": "application/json",
            "API-Version": "2024-10",
          },
          timeout: 20000,
        }
      );
      if (res.data.errors) {
        throw new Error(
          "monday.com API error: " + JSON.stringify(res.data.errors)
        );
      }
      return res.data.data;
    } catch (err) {
      if (err.response) {
        throw new Error(
          `monday.com API request failed (${err.response.status}): ${JSON.stringify(
            err.response.data
          )}`
        );
      }
      throw err;
    }
  }

  /** List all boards visible to the token, with light caching (60s). */
  async listBoards({ force = false } = {}) {
    const now = Date.now();
    if (!force && this._boardCache && now - this._boardCacheAt < 60_000) {
      return this._boardCache;
    }
    const query = `
      query {
        boards (limit: 50) {
          id
          name
          description
          state
        }
      }
    `;
    const data = await this._request(query);
    this._boardCache = data.boards.filter((b) => b.state === "active");
    this._boardCacheAt = now;
    return this._boardCache;
  }

  /**
   * Find a board by fuzzy name match (e.g. "work order" matches
   * "Work Order Tracker"). Returns null if nothing matches.
   */
  async findBoard(nameHint) {
    const boards = await this.listBoards();
    const hint = nameHint.toLowerCase();
    let match = boards.find((b) => b.name.toLowerCase() === hint);
    if (!match) {
      match = boards.find((b) => b.name.toLowerCase().includes(hint));
    }
    if (!match) {
      // token overlap fallback
      const hintTokens = hint.split(/\s+/).filter(Boolean);
      match = boards.find((b) => {
        const nameLower = b.name.toLowerCase();
        return hintTokens.some((t) => t.length > 2 && nameLower.includes(t));
      });
    }
    return match || null;
  }

  /**
   * Pull every item + column value for a board, paginating via cursor.
   * Returns { boardId, boardName, columns: [{id,title,type}], items: [{id,name,values:{title:text}}] }
   */
  async getBoardItems(boardId, { limit = 500 } = {}) {
    let cursor = null;
    const items = [];
    let columns = [];
    let boardName = "";

    do {
      const query = `
        query ($boardId: [ID!], $cursor: String) {
          boards (ids: $boardId) {
            name
            columns { id title type }
            items_page (limit: 100, cursor: $cursor) {
              cursor
              items {
                id
                name
                column_values {
                  id
                  text
                  type
                  value
                }
              }
            }
          }
        }
      `;
      const data = await this._request(query, { boardId: [boardId], cursor });
      const board = data.boards[0];
      if (!board) break;
      boardName = board.name;
      columns = board.columns;
      const page = board.items_page;
      for (const item of page.items) {
        const values = {};
        for (const cv of item.column_values) {
          values[cv.id] = { title: null, text: cv.text, type: cv.type, raw: cv.value };
        }
        items.push({ id: item.id, name: item.name, values });
      }
      cursor = page.cursor;
      if (items.length >= limit) break;
    } while (cursor);

    // attach human-readable titles to each column value
    const columnTitleById = Object.fromEntries(columns.map((c) => [c.id, c.title]));
    for (const item of items) {
      for (const colId of Object.keys(item.values)) {
        item.values[colId].title = columnTitleById[colId] || colId;
      }
    }

    return { boardId, boardName, columns, items: items.slice(0, limit) };
  }
}

module.exports = { MondayClient };
