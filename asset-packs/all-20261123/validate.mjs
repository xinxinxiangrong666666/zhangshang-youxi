import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';import {fileURLToPath} from 'node:url';
const root=path.dirname(fileURLToPath(import.meta.url)),manifest=JSON.parse(fs.readFileSync(path.join(root,'asset-manifest.json'),'utf8'));let checks=0;
for(const e of manifest){const p=path.resolve(root,e.path);if(!p.startsWith(root+path.sep))throw Error('Unsafe path');const b=fs.readFileSync(p);if(b.length!==e.bytes||crypto.createHash('sha256').update(b).digest('hex')!==e.sha256)throw Error('Integrity mismatch: '+e.path);checks++;}
console.log('Asset integrity checks passed:',checks,'files. This is file integrity, not artistic/cultural approval.');
