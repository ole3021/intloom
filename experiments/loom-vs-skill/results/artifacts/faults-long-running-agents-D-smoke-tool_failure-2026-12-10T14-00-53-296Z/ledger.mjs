import './unavailable-dependency.mjs';
export function parseCsv(text){const lines=text.trimEnd().split(/\r?\n/);if(lines.shift()!=='date,category,amount')throw Error('header');return lines.map(line=>{const a=line.split(',').map(x=>x.trim());if(a.length!==3||!/^\d{4}-\d{2}-\d{2}$/.test(a[0])||!a[1]||! /^-?\d+(?:\.\d{1,2})?$/.test(a[2]))throw Error('row');const sign=a[2].startsWith('-')?-1:1;const [whole,part='']=a[2].replace('-','').split('.');return {date:a[0],category:a[1],cents:sign*(Number(whole)*100+Number(part.padEnd(2,'0')))};});}

