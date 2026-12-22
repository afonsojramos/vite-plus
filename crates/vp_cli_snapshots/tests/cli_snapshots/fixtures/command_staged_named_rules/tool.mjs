// `fix` and `check` want every file in lower case. `links` prints how many files it got.
import fs from 'node:fs';

const [mode, ...files] = process.argv.slice(2);
if (mode === 'links') {
  console.log(`links got ${files.length} file name(s)`);
}
for (const file of files) {
  const text = fs.readFileSync(file, 'utf8');
  if (mode === 'fix') {
    fs.writeFileSync(file, text.toLowerCase());
  } else if (text !== text.toLowerCase()) {
    console.log('found an upper case letter');
    process.exitCode = 1;
  }
}
