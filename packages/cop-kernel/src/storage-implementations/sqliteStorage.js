import { DatabaseSync } from "node:sqlite";
import { SQLITE_SCHEMA, CURRENT_SCHEMA_VERSION } from "./sqliteSchema.js";

export function createNodeSqliteStorage(options) {
  const { ERROR_CODES } = options;
  const filename = options.filename ?? "cop_kernel.db";
  let db;
  function initializeDb() {
    const native = new DatabaseSync(filename);
    db = {
      exec: (sql) => native.exec(sql),
      run: (sql, ...params) =>
        native
          .prepare(sql)
          .run(...(params.length === 1 && Array.isArray(params[0]) ? params[0] : params)),
      get: (sql, ...params) => {
        const row = native.prepare(sql).get(...params);
        return row === undefined ? undefined : { ...row };
      },
      all: (sql, ...params) =>
        native
          .prepare(sql)
          .all(...params)
          .map((row) => ({ ...row })),
      close: () => native.close(),
    };
    try {
      native.exec("BEGIN IMMEDIATE");
      initializeSchema();
      native.exec("COMMIT");
    } catch (error) {
      if (native.isTransaction) native.exec("ROLLBACK");
      native.close();
      throw error;
    }
  }
  function checkTableSchema(db, tableName, expectedColumns) {
    const columns = new Set(db.all(`PRAGMA table_info(${tableName})`).map((row) => row.name));
    for (const column of expectedColumns) {
      if (!columns.has(column)) throw new Error(`Schema mismatch: ${tableName}.${column}`);
    }
  }

  function initializeSchema() {
    // Gestion du versionnement du schéma
    db.exec(SQLITE_SCHEMA.schemaVersion);

    // Vérifier la version actuelle du schéma
    const currentVersionRow = db.get(
      `SELECT version FROM schema_version ORDER BY version DESC LIMIT 1`
    );
    const currentDbVersion = currentVersionRow ? currentVersionRow.version : 0;

    if (currentDbVersion < CURRENT_SCHEMA_VERSION) {
      // Appliquer le schéma centralisé
      db.exec(SQLITE_SCHEMA.logicalAgents);
      db.exec(SQLITE_SCHEMA.tasks);
      db.exec(SQLITE_SCHEMA.steps);
      db.exec(SQLITE_SCHEMA.debugLogs);
      db.exec(SQLITE_SCHEMA.events);

      // Mettre à jour la version du schéma
      db.run(`INSERT INTO schema_version (version, applied_at) VALUES (?, ?)`, [
        CURRENT_SCHEMA_VERSION,
        new Date().toISOString(),
      ]);
    }

    // Vérifier les schémas des tables
    checkTableSchema(db, "logicalAgents", ["logical_agent_id", "logical_agent_name", "status"]);
    checkTableSchema(db, "tasks", ["id", "status", "version"]);
    checkTableSchema(db, "steps", ["id", "task_id", "status", "output"]);
    checkTableSchema(db, "debugLogs", ["id", "message", "level", "timestamp"]);
    checkTableSchema(db, "events", ["id", "type", "payload", "timestamp"]);

    // Artifacts and fileStorage are not supported in this implementation
  }

  // Initialize the database connection and schema
  initializeDb();

  return {
    options: { type: "node-sqlite" },
    logicalAgents: {
      async upsert(identity) {
        try {
          await db.run(
            `INSERT INTO logicalAgents (logical_agent_id, logical_agent_name, status) VALUES (?, ?, ?) ON CONFLICT(logical_agent_id) DO UPDATE SET logical_agent_name = EXCLUDED.logical_agent_name, status = EXCLUDED.status`,
            identity.logical_agent_id,
            identity.logical_agent_name,
            identity.status
          );
          return { ok: true, identity };
        } catch (error) {
          return { ok: false, code: ERROR_CODES.DB_ERROR, error };
        }
      },
      async getById(logical_agent_id) {
        try {
          const row = await db.get(
            `SELECT * FROM logicalAgents WHERE logical_agent_id = ?`,
            logical_agent_id
          );
          if (row) {
            return { ok: true, identity: row };
          } else {
            return { ok: false, code: ERROR_CODES.NOT_FOUND };
          }
        } catch (error) {
          return { ok: false, code: ERROR_CODES.DB_ERROR, error };
        }
      },
      async getByName(logical_agent_name) {
        try {
          const row = await db.get(
            `SELECT * FROM logicalAgents WHERE logical_agent_name = ?`,
            logical_agent_name
          );
          if (row) {
            return { ok: true, identity: row };
          } else {
            return { ok: false, code: ERROR_CODES.NOT_FOUND };
          }
        } catch (error) {
          return { ok: false, code: ERROR_CODES.DB_ERROR, error };
        }
      },
      async list() {
        try {
          const rows = await db.all(`SELECT * FROM logicalAgents`);
          return { ok: true, identities: rows };
        } catch (error) {
          return { ok: false, code: ERROR_CODES.DB_ERROR, error };
        }
      },
      async updateStatus(logical_agent_id, status) {
        try {
          await db.run(
            `UPDATE logicalAgents SET status = ? WHERE logical_agent_id = ?`,
            status,
            logical_agent_id
          );
          const { identity } = await this.getById(logical_agent_id);
          return { ok: true, identity };
        } catch (error) {
          return { ok: false, code: ERROR_CODES.DB_ERROR, error };
        }
      },
    },
    tasks: {
      async upsert(task) {
        try {
          const currentTask = await this.get(task.id);
          let newVersion = 1;
          if (currentTask.ok) {
            newVersion = currentTask.task.version + 1;
          }
          await db.run(
            `INSERT INTO tasks (id, status, version) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET status = EXCLUDED.status, version = EXCLUDED.version`,
            task.id,
            task.status,
            newVersion
          );
          return { ok: true, task: { ...task, version: newVersion } };
        } catch (error) {
          return { ok: false, code: ERROR_CODES.DB_ERROR, error };
        }
      },
      async get(id) {
        try {
          const row = await db.get(`SELECT * FROM tasks WHERE id = ?`, id);
          if (row) {
            return { ok: true, task: row };
          } else {
            return { ok: false, code: ERROR_CODES.NOT_FOUND };
          }
        } catch (error) {
          return { ok: false, code: ERROR_CODES.DB_ERROR, error };
        }
      },
      async list() {
        try {
          const rows = await db.all(`SELECT * FROM tasks`);
          return { ok: true, tasks: rows };
        } catch (error) {
          return { ok: false, code: ERROR_CODES.DB_ERROR, error };
        }
      },
      async update(id, patch) {
        try {
          const currentTask = await this.get(id);
          if (!currentTask.ok) {
            return { ok: false, code: ERROR_CODES.NOT_FOUND };
          }
          if (currentTask.task.version !== patch.version) {
            return { ok: false, code: ERROR_CODES.OPTIMISTIC_LOCK_FAIL };
          }
          const newVersion = currentTask.task.version + 1;
          await db.run(
            `UPDATE tasks SET status = ?, version = ? WHERE id = ? AND version = ?`,
            patch.status,
            newVersion,
            id,
            patch.version
          );
          const { task } = await this.get(id);
          return { ok: true, task };
        } catch (error) {
          return { ok: false, code: ERROR_CODES.DB_ERROR, error };
        }
      },
    },
    steps: {
      async upsert(step) {
        try {
          await db.run(
            `INSERT INTO steps (id, task_id, status, output) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET task_id = EXCLUDED.task_id, status = EXCLUDED.status, output = EXCLUDED.output`,
            step.id,
            step.task_id,
            step.status,
            step.output
          );
          return { ok: true, step };
        } catch (error) {
          return { ok: false, code: ERROR_CODES.DB_ERROR, error };
        }
      },
      async listByTask(task_id) {
        try {
          const rows = await db.all(`SELECT * FROM steps WHERE task_id = ?`, task_id);
          return { ok: true, steps: rows };
        } catch (error) {
          return { ok: false, code: ERROR_CODES.DB_ERROR, error };
        }
      },
      async update(task_id, step_id, patch) {
        try {
          await db.run(
            `UPDATE steps SET status = ?, output = ? WHERE task_id = ? AND id = ?`,
            patch.status,
            patch.output,
            task_id,
            step_id
          );
          const row = await db.get(
            `SELECT * FROM steps WHERE task_id = ? AND id = ?`,
            task_id,
            step_id
          );
          if (row) {
            return { ok: true, step: row };
          } else {
            return { ok: false, code: ERROR_CODES.NOT_FOUND };
          }
        } catch (error) {
          return { ok: false, code: ERROR_CODES.DB_ERROR, error };
        }
      },
    },
    debugLogs: {
      async insert(log) {
        try {
          await db.run(
            `INSERT INTO debugLogs (message, level, timestamp) VALUES (?, ?, ?)`,
            log.message,
            log.level,
            new Date().toISOString()
          );
          return { ok: true };
        } catch (error) {
          return { ok: false, code: ERROR_CODES.DB_ERROR, error };
        }
      },
    },
    events: {
      async insert(event) {
        try {
          await db.run(
            `INSERT INTO events (type, payload, timestamp) VALUES (?, ?, ?)`,
            event.type,
            JSON.stringify(event.payload),
            new Date().toISOString()
          );
          return { ok: true, event };
        } catch (error) {
          return { ok: false, code: ERROR_CODES.DB_ERROR, error };
        }
      },
    },
    artifacts: {
      async insert() {
        return {
          ok: false,
          code: ERROR_CODES.DB_ERROR,
          error: "Artifacts not supported in Node.js SQLite",
        };
      },
    },
    fileStorage: {
      async uploadArtifact() {
        return {
          ok: false,
          code: ERROR_CODES.DB_ERROR,
          error: "File storage not supported in Node.js SQLite",
        };
      },
      async downloadArtifact() {
        return {
          ok: false,
          code: ERROR_CODES.NOT_FOUND,
          error: "File storage not supported in Node.js SQLite",
        };
      },
      async getPublicUrl() {
        return {
          ok: false,
          code: ERROR_CODES.NOT_FOUND,
          error: "File storage not supported in Node.js SQLite",
        };
      },
    },
    async clearCache() {
      await db.close();
      try {
        const fs = await import("node:fs/promises");
        if (filename !== ":memory:") await fs.unlink(filename);
      } catch (error) {}
      await initializeDb();
      return { ok: true };
    },
    async close() {
      await db.close();
      return { ok: true };
    },
  };
}
