import fs from 'node:fs';
const d=JSON.parse(fs.readFileSync('data/cards.json','utf8'));
const K=['element','planet','metal','color','number','direction','era'];
const W={entry:3,volume:2,book:1};
const sc=c=>K.filter(k=>c[k]&&c[k]!=='—').length*2+(W[c.citeLevel]||1)*3;
const arr=d.cards.map(c=>({id:c.id,n:c.name_cn,r:c.rarity,s:sc(c)})).sort((a,b)=>b.s-a.s);
let rank=0,prev=null,same=0;
for(const x of arr){same++; if(x.s!==prev){rank+=(same-1);same=1;prev=x.s;} x.rank=rank;}
const byRank={};for(const x of arr)byRank[x.rank]=(byRank[x.rank]||0)+1;
console.log('score range',arr[0].s,arr[arr.length-1].s,'ur',arr.filter(x=>x.r==='UR').length);
console.log('top ranks',JSON.stringify(Object.entries(byRank).slice(0,6)));
console.log('tie tiers',Object.keys(byRank).length);
console.log(arr.slice(0,4).map(x=>`${x.rank} ${x.n} ${x.r} s${x.s}`).join(' | '));
console.log('tail',arr.slice(-3).map(x=>`${x.rank} ${x.n} ${x.r} s${x.s}`).join(' | '));
