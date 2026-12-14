import fs from 'node:fs';
fs.mkdirSync('dist/server-build/server/migrations', { recursive: true });
for (const f of fs.readdirSync('server/migrations')) fs.copyFileSync(`server/migrations/${f}`, `dist/server-build/server/migrations/${f}`);
console.log('Migrations copiées.');
