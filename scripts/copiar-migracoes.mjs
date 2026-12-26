// O tsc só leva arquivos TypeScript para dist/.
import fs from 'node:fs';
fs.cpSync('src/db/migracoes', 'dist/db/migracoes', { recursive: true });
