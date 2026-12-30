import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

export class Store {
  constructor(directory) {
    mkdirSync(directory, { recursive: true });
    this.db = new DatabaseSync(path.join(directory, 'localflix.sqlite'));
    this.db.exec(`PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS movies (id TEXT PRIMARY KEY, payload TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS progress (
        viewer TEXT NOT NULL, movie TEXT NOT NULL, position REAL NOT NULL,
        duration REAL NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY(viewer, movie)
      );`);
  }
  cachedMovies() {
    return new Map(this.db.prepare('SELECT id, payload FROM movies').all().map(row => [row.id, JSON.parse(row.payload)]));
  }
  replaceMovies(movies) {
    const insert = this.db.prepare('INSERT INTO movies (id, payload) VALUES (?, ?)');
    this.db.exec('BEGIN');
    try {
      this.db.exec('DELETE FROM movies');
      for (const movie of movies.values()) insert.run(movie.id, JSON.stringify(movie));
      this.db.exec('DELETE FROM progress WHERE movie NOT IN (SELECT id FROM movies)');
      this.db.exec('COMMIT');
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  progress(viewer) {
    return Object.fromEntries(this.db.prepare('SELECT movie, position, duration, updated FROM progress WHERE viewer = ?').all(viewer).map(({ movie, ...value }) => [movie, value]));
  }
  saveProgress(viewer, movie, position, duration) {
    this.db.prepare(`INSERT INTO progress VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(viewer, movie) DO UPDATE SET position=excluded.position, duration=excluded.duration, updated=excluded.updated`)
      .run(viewer, movie, position, duration, Date.now());
  }
  close() { this.db.close(); }
}
