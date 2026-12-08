import fs from "fs"; import { execFileSync } from "child_process";
const list = JSON.parse(fs.readFileSync("crops.json")); fs.mkdirSync("out",{recursive:true});
for (const c of list) {
  try {
    const r = await fetch(c.url); const b = Buffer.from(await r.arrayBuffer()); fs.writeFileSync("in.jpg", b);
    const W=1536,H=2752; const w=Math.round(c.w*W/2)*2,h=Math.round(c.h*H/2)*2,x=Math.round(c.x*W),y=Math.round(c.y*H);
    execFileSync("ffmpeg",["-loglevel","error","-y","-i","in.jpg","-vf",`crop=${w}:${h}:${x}:${y},scale='min(1100,iw)':-2`,"-q:v","3",`out/${c.name}.jpg`]);
    console.log("ok",c.name,r.status,b.length);
  } catch(e){ console.log("fail",c.name,e.message); }
}
