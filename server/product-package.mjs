import { createHash } from 'node:crypto';
import { readFile, lstat, writeFile } from 'node:fs/promises';
import path from 'node:path';

const sha = value=>createHash('sha256').update(value).digest('hex');
const crcTable=Uint32Array.from({length:256},(_,value)=>{let crc=value;for(let i=0;i<8;i++)crc=crc&1?0xedb88320^(crc>>>1):crc>>>1;return crc>>>0;});
function crc32(bytes){let crc=0xffffffff;for(const byte of bytes)crc=crcTable[(crc^byte)&255]^(crc>>>8);return (crc^0xffffffff)>>>0;}

// ZIP store format (UTF-8 names, no external archiver or dependency).
export function buildZip(entries){
  const data=[],central=[];let offset=0,centralSize=0;
  for(const entry of entries){
    if(!/^[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)*$/.test(entry.path)||entry.path.split('/').some(part=>part==='.'||part==='..'))throw new Error('不安全 ZIP 路径');
    const name=Buffer.from(entry.path),bytes=Buffer.from(entry.content),crc=crc32(bytes);
    const local=Buffer.alloc(30);local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(20,4);local.writeUInt16LE(0x800,6);local.writeUInt16LE(0x21,12);
    local.writeUInt32LE(crc,14);local.writeUInt32LE(bytes.length,18);local.writeUInt32LE(bytes.length,22);local.writeUInt16LE(name.length,26);
    data.push(local,name,bytes);
    const record=Buffer.alloc(46);record.writeUInt32LE(0x02014b50,0);record.writeUInt16LE(20,4);record.writeUInt16LE(20,6);record.writeUInt16LE(0x800,8);record.writeUInt16LE(0x21,14);
    record.writeUInt32LE(crc,16);record.writeUInt32LE(bytes.length,20);record.writeUInt32LE(bytes.length,24);record.writeUInt16LE(name.length,28);record.writeUInt32LE(offset,42);
    central.push(record,name);centralSize+=record.length+name.length;offset+=local.length+name.length+bytes.length;
  }
  const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);end.writeUInt32LE(centralSize,12);end.writeUInt32LE(offset,16);
  return Buffer.concat([...data,...central,end]);
}

export async function readProductEntries(product,paths){
  const entries=[];
  for(const name of paths){
    if(!/^[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)*$/.test(name)||name.split('/').some(part=>part==='.'||part==='..'))throw new Error('不安全产物路径');
    const target=path.resolve(product,...name.split('/'));
    if(!target.startsWith(path.resolve(product)+path.sep))throw new Error('产物路径超出工作区');
    const info=await lstat(target);
    if(!info.isFile()||info.isSymbolicLink()||info.size>512*1024)throw new Error('产物不是受控普通文件：'+name);
    // Also reject symlinked ancestor directories inside the product.
    let dir=path.dirname(target);
    while(dir!==path.resolve(product)){const parent=await lstat(dir);if(!parent.isDirectory()||parent.isSymbolicLink())throw new Error('产物目录异常');dir=path.dirname(dir);}
    entries.push({path:name,content:await readFile(target)});
  }
  return entries;
}
export function entriesHash(entries){return sha(JSON.stringify(entries.map(entry=>({path:entry.path,sha256:sha(entry.content)}))));}

export async function writeProductPackage(root,version,entries,evidence){
  const manifest={version,files:entries.map(entry=>({path:entry.path,bytes:entry.content.length,sha256:sha(entry.content)})),evidence};
  const archive=buildZip([...entries,{path:'delivery/manifest.json',content:JSON.stringify(manifest,null,2)+'\n'}]);
  const destination=path.join(root,'sequence-'+version+'.zip');
  await writeFile(destination,archive);
  return {name:'sequence-'+version+'.zip',kind:'product-zip',path:destination,sizeBytes:archive.length,sha256:sha(archive),metadata:{version}};
}
