import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

// Every test file gets its own throwaway DATA_DIR, so no test writes app.db
// (or a JSON store) into the repo. A file that needs a specific dir sets
// DATA_DIR itself before importing a store.
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'strava-test-'));
