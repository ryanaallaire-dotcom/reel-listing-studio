import fs from "fs"; import { execFileSync } from "child_process";
const list = JSON.parse(fs.readFileSync("clips.json")); fs.mkdirSync("out",{recursive:true});
const rep=[];
for (const c of list) {
  try {
    const r = await fetch(c.url); const b = Buffer.from(await r.arrayBuffer()); fs.writeFileSync("in.mp4", b);
    const p = JSON.parse(execFileSync("ffprobe",["-v","error","-select_streams","v:0","-count_frames","-show_entries","stream=width,height,nb_read_frames,r_frame_rate,duration","-show_entries","format=duration","-of","json","in.mp4"]).toString());
    const s=p.streams[0]; const dur=+p.format.duration;
    const ts=[0.05,1.2,2.4,3.6,dur-0.08];
    ts.forEach((t,k)=>execFileSync("ffmpeg",["-loglevel","error","-y","-ss",String(t),"-i","in.mp4","-frames:v","1","-vf","scale=300:-2",`f${k}.png`]));
    execFileSync("ffmpeg",["-loglevel","error","-y","-i","f0.png","-i","f1.png","-i","f2.png","-i","f3.png","-i","f4.png","-filter_complex","hstack=inputs=5","-q:v","3",`out/${c.name}.jpg`]);
    rep.push({name:c.name,w:s.width,h:s.height,frames:+s.nb_read_frames,fps:s.r_frame_rate,dur});
    console.log("ok",c.name,s.width+"x"+s.height,dur,s.nb_read_frames);
  } catch(e){ console.log("fail",c.name,e.message); rep.push({name:c.name,error:e.message}); }
}
fs.writeFileSync("out/clips-report.json",JSON.stringify(rep,null,1));
