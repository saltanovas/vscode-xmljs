'use strict';
// Runs every test file in its own process (each loads the extension fresh) and summarizes.
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const files = fs
    .readdirSync(__dirname)
    .filter((f) => f.endsWith('.test.js'))
    .sort();
let failed = 0;
for (const file of files) {
    const res = spawnSync(process.execPath, [path.join(__dirname, file)], { encoding: 'utf8' });
    const last = (res.stdout.trim().split('\n').pop() || '').trim();
    if (res.status === 0) {
        console.log(`ok    ${file}  ${last}`);
    } else {
        failed++;
        console.log(`FAIL  ${file}\n${res.stdout}${res.stderr}`);
    }
}
console.log(failed ? `\n${failed} of ${files.length} test files failed` : `\nall ${files.length} test files passed`);
process.exit(failed ? 1 : 0);
