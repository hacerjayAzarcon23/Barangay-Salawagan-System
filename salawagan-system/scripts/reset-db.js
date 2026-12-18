'use strict';
// Deletes the SQLite file so the next "npm start" creates a fresh database (default admin: admin / admin123).
const fs = require('node:fs');
const path = require('node:path');
const base = path.join(__dirname, '..', 'database', 'salawagan.db');
let removed = 0;
for (const f of [base, base + '-wal', base + '-shm']) { if (fs.existsSync(f)) { fs.unlinkSync(f); removed++; } }
console.log(removed ? 'Database deleted. Run "npm start" to create a fresh one.' : 'No database file found.');
