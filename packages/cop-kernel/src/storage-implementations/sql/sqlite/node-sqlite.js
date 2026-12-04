import { DatabaseSync } from "node:sqlite";

// Keep the asynchronous connection contract while using the built-in SQLite engine.
export class NodeSqliteConnection {
  constructor(db) {
    this.db = db;
  }

  async run(sql, params) {
    const result = this.db.prepare(sql).run(...bindings(params));
    return { rowsAffected: result.changes, lastInsertId: result.lastInsertRowid };
  }

  async get(sql, params) {
    const row = this.db.prepare(sql).get(...bindings(params));
    return row === undefined ? undefined : { ...row };
  }

  async all(sql, params) {
    return this.db
      .prepare(sql)
      .all(...bindings(params))
      .map((row) => ({ ...row }));
  }

  async exec(sql) {
    this.db.exec(sql);
  }
  async close() {
    this.db.close();
  }

  async transaction(callback) {
    this.db.exec("BEGIN TRANSACTION");
    try {
      const trx = {
        run: this.run.bind(this),
        get: this.get.bind(this),
        all: this.all.bind(this),
        exec: this.exec.bind(this),
        beginTransaction: async () => {},
        commit: async () => this.db.exec("COMMIT"),
        rollback: async () => this.db.exec("ROLLBACK"),
        close: async () => {},
      };
      const result = await callback(trx);
      if (this.db.isTransaction) this.db.exec("COMMIT");
      return result;
    } catch (error) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK");
      throw error;
    }
  }
}

function bindings(params) {
  return params === undefined ? [] : Array.isArray(params) ? params : [params];
}

export async function createNodeSqliteConnection(config) {
  return new NodeSqliteConnection(new DatabaseSync(config.uri));
}
