import fs from "fs"; import { execFileSync } from "child_process";
const list = JSON.parse(fs.readFileSync("crops.json")); fs.mkdirSync("out",{recursive:true});
for (const c of list) {
  try {
    const r = await fetch(c.url); const b = Buffer.from(await r.arrayBuffer()); fs.writeFileSync("in.jpg", b);
    const vf = `crop=trunc(iw*${c.w}/2)*2:trunc(ih*${c.h}/2)*2:trunc(iw*${c.x}):trunc(ih*${c.y}),scale=${c.out||1100}:-2:flags=lanczos`;
    execFileSync("ffmpeg",["-loglevel","error","-y","-i","in.jpg","-vf",vf,"-q:v","3",`out/${c.name}.jpg`]);
    console.log("ok",c.name,r.status,b.length);
  } catch(e){ console.log("fail",c.name,e.message); }
}
