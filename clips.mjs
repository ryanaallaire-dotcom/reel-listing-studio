import fs from "fs"; import { execFileSync } from "child_process";
const list = JSON.parse(fs.readFileSync("clips.json")); fs.mkdirSync("out",{recursive:true});
const rep=[];
const stack = (ks, out) => execFileSync("ffmpeg",["-loglevel","error","-y",...ks.flatMap(k=>["-i",`f${k}.png`]),"-filter_complex",`hstack=inputs=${ks.length}`,"-q:v","3",out]);
for (const c of list) {
  try {
    if (c.kb) {   // in-house camera push on a still photo: upscaled first so the move is smooth, no AI redraw
      const r = await fetch(c.img); fs.writeFileSync("in.jpg", Buffer.from(await r.arrayBuffer()));
      const q = JSON.parse(execFileSync("ffprobe",["-v","error","-select_streams","v:0","-show_entries","stream=width,height","-of","json","in.jpg"]).toString()).streams[0];
      const OW=1072, OH=Math.round(OW*q.height/q.width/2)*2, N=Math.round((c.kb.dur||5)*24), Z=c.kb.z||1.1, cx=c.kb.cx??0.5, cy=c.kb.cy??0.5;
      const e=`(0.5-0.5*cos(PI*on/${N-1}))`;
      const vf=`scale=${OW*4}:${OH*4}:flags=lanczos,zoompan=z='1+${Z-1}*${e}':x='(iw-iw/zoom)*${cx}':y='(ih-ih/zoom)*${cy}':d=${N}:s=${OW}x${OH}:fps=24,format=yuv420p`;
      execFileSync("ffmpeg",["-loglevel","error","-y","-i","in.jpg","-vf",vf,"-frames:v",String(N),"-an","-c:v","libx264","-crf","16","-preset","slow","-movflags","+faststart",`out/${c.name}.mp4`]);
      execFileSync("ffmpeg",["-loglevel","error","-y","-i",`out/${c.name}.mp4`,"-frames:v","1","-q:v","2",`out/${c.name}-poster.jpg`]);
      fs.copyFileSync(`out/${c.name}.mp4`,"in.mp4");
    } else {
    const r = await fetch(c.url); const b = Buffer.from(await r.arrayBuffer()); fs.writeFileSync("in.mp4", b);
    if (c.trim) {   // cut the clip, keep full quality, save the cut file and its first frame
      const a=["-loglevel","error","-y","-ss",String(c.trim.ss||0),"-i","in.mp4"]; if (c.trim.to) a.push("-t",String(c.trim.to-(c.trim.ss||0)));
      execFileSync("ffmpeg",[...a,"-an","-c:v","libx264","-crf","16","-preset","slow","-pix_fmt","yuv420p","-movflags","+faststart",`out/${c.name}.mp4`]);
      execFileSync("ffmpeg",["-loglevel","error","-y","-i",`out/${c.name}.mp4`,"-frames:v","1","-q:v","2",`out/${c.name}-poster.jpg`]);
      fs.copyFileSync(`out/${c.name}.mp4`,"in.mp4");
    }
    }
    if (c.keep) fs.copyFileSync("in.mp4",`out/${c.name}.mp4`);
    const p = JSON.parse(execFileSync("ffprobe",["-v","error","-select_streams","v:0","-count_frames","-show_entries","stream=width,height,nb_read_frames,r_frame_rate,duration","-show_entries","format=duration","-of","json","in.mp4"]).toString());
    const s=p.streams[0]; const dur=+p.format.duration;
    const n = c.ts ? c.ts.length : c.dense ? 10 : 5; const W = c.W || (c.dense ? 360 : 300);
    const ts = c.ts || Array.from({length:n},(_,k)=> k===n-1 ? dur-0.08 : 0.05 + k*(dur-0.13)/(n-1));
    ts.forEach((t,k)=>execFileSync("ffmpeg",["-loglevel","error","-y","-ss",String(t),"-i","in.mp4","-frames:v","1","-vf",(c.crop?`crop=${c.crop},`:"")+`scale=${W}:-2`,`f${k}.png`]));
    if (c.ts) stack(c.ts.map((_,k)=>k), `out/${c.name}-t.jpg`);
    else if (n===5) stack([0,1,2,3,4], `out/${c.name}.jpg`);
    else { stack([0,1,2,3,4], `out/${c.name}-a.jpg`); stack([5,6,7,8,9], `out/${c.name}-b.jpg`); }
    rep.push({name:c.name,w:s.width,h:s.height,frames:+s.nb_read_frames,fps:s.r_frame_rate,dur});
    console.log("ok",c.name,s.width+"x"+s.height,dur,s.nb_read_frames);
  } catch(e){ console.log("fail",c.name,e.message); rep.push({name:c.name,error:e.message}); }
}
fs.writeFileSync("out/clips-report.json",JSON.stringify(rep,null,1));
