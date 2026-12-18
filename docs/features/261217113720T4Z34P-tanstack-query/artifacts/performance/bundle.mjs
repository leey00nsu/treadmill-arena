import fs from "node:fs";import z from "node:zlib";
(async()=>{for(let path of ['/','/arena','/shop','/me','/rankings','/racers']){
const r=await fetch('http://127.0.0.1:3503'+path,{redirect:'manual'})
const files=[...new Set([...((await r.text()).matchAll(/src="\/_next\/(static\/[^"?]+\.js)/g))].map(m=>m[1]))]
console.log(JSON.stringify({path,status:r.status,files,gzip:files.reduce((s,f)=>s+z.gzipSync(fs.readFileSync('.next/'+f)).length,0)}))}})()
