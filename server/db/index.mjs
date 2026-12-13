import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { applySchema } from './schema.mjs';
import { seedDemoHousehold } from './seed.mjs';

export function openDatabase(dbPath = process.env.DB_PATH || path.resolve(process.cwd(), 'data/backpackbrief.sqlite')) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }

  applySchema(db);
  seedDemoHousehold(db);

  return db;
}
