// Watches a saved video start to finish: length, black or frozen stretches, sound level every half second, and a picture sheet
import { execFileSync, spawnSync } from "node:child_process"; import fs from "node:fs";
export function watch(file, sheet) {
  const pr = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", file]).toString());
  const v = pr.streams.find(s => s.codec_type === "video"), a = pr.streams.find(s => s.codec_type === "audio");
  const o = { file: file.split(/[\\/]/).pop(), mb: +(pr.format.size / 1048576).toFixed(1), dur: +(+pr.format.duration).toFixed(2), v: `${v.codec_name} ${v.width}x${v.height} ${v.nb_frames || "?"}f ${(+v.duration || 0).toFixed(2)}s`, a: a ? `${a.codec_name} ${(+a.duration || 0).toFixed(2)}s start ${a.start_time}` : "NO SOUND" };
  const r = spawnSync("ffmpeg", ["-hide_banner", "-i", file, "-vf", "scale=270:-2,blackdetect=d=0.15:pix_th=0.06,freezedetect=n=-55dB:d=0.7", "-an", "-f", "null", "-"], { maxBuffer: 1e9 }).stderr.toString();
  o.black = [...r.matchAll(/black_start:([\d.]+) black_end:([\d.]+)/g)].map(m => [+(+m[1]).toFixed(2), +(+m[2]).toFixed(2)]);
  const fs0 = [...r.matchAll(/freeze_start: ([\d.]+)/g)].map(m => +m[1]), fe = [...r.matchAll(/freeze_end: ([\d.]+)/g)].map(m => +m[1]); o.freeze = fs0.map((s, i) => [+s.toFixed(2), fe[i] ? +fe[i].toFixed(2) : "end"]);
  if (a) { const pcm = execFileSync("ffmpeg", ["-v", "error", "-i", file, "-ac", "1", "-ar", "8000", "-f", "f32le", "-"], { maxBuffer: 1e9 }), x = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.length >> 2), w = 2000, db = [];
    for (let i = 0; i + w <= x.length; i += w) { let s = 0; for (let k = i; k < i + w; k++) s += x[k] * x[k]; db.push(Math.round(20 * Math.log10(Math.sqrt(s / w) + 1e-6))); }
    o.db = db; o.quiet = db.map((d, i) => [i * .25, d]).filter(([t, d]) => d < -45 && t > .5 && t < o.dur - 1.2); }
  if (sheet) { const n = Math.ceil(o.dur / 2.5), land = v.width > v.height; execFileSync("ffmpeg", ["-v", "error", "-y", "-i", file, "-vf", `fps=1/2.5,scale=${land ? 240 : 120}:-2,tile=${land ? 8 : 16}x${Math.ceil(n / (land ? 8 : 16))}`, "-frames:v", "1", sheet]); }
  return o;
}
if (process.argv[2]) { const o = watch(process.argv[2], process.argv[3]); console.log(JSON.stringify(o)); }
