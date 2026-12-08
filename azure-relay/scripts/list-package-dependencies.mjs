import fs from 'node:fs';
const lock=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
for(const name of Object.keys(lock.packages))if(name)console.log(name);
