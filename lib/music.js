// Music library: ready-made background songs people can pick in the Studio (Music > Music library).
// Each song is AI-made (Stable Audio 2.5 on fal), about 150 s, loudness-matched to -16 LUFS, MP3 192k.
// The server fetches each file once from the AI service's storage and serves it from this site
// (/media/music/<id>.mp3), so the Studio can decode it into the video's audio. The Studio loops a song with a
// crossfade when the video runs longer than the song, and fades it out with the rest of the mix at the end.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { fetchToFile } from "./safe-fetch.js";

const FAL = "https://v3b.fal.media/files/b/";
// mood order is the order the picker shows; the Studio keeps its own copy of id/title/mood (test/run.mjs checks they match)
export const MUSIC = [
  { id: "bright",    mood: "upbeat",    title: "Bright Open House", desc: "Feel-good pop",           url: FAL + "0ab5ca67/9csAZsOt6ZJuSmy9vAbVh_merged_output.mp3" },
  { id: "house",     mood: "upbeat",    title: "Downtown Groove",   desc: "Smooth deep house",       url: FAL + "0ab5ca66/DqZsIkfJvZJgwrwby9Ilx_merged_output.mp3" },
  { id: "porch",     mood: "upbeat",    title: "Front Porch",       desc: "Warm acoustic guitar",    url: FAL + "0ab5ca62/35NXP32XltmIrmiweMPM1_merged_output.mp3" },
  { id: "penthouse", mood: "luxury",    title: "Penthouse Lounge",  desc: "Sleek lounge beat",       url: FAL + "0ab5ca66/__jWGpR7G58tNaq143X18_merged_output.mp3" },
  { id: "estate",    mood: "luxury",    title: "Grand Estate",      desc: "Piano and strings",       url: FAL + "0ab5ca67/8xIA0FQi4wMioRcMcu2Am_merged_output.mp3" },
  { id: "jazz",      mood: "luxury",    title: "Evening Jazz",      desc: "Smooth jazz",             url: FAL + "0ab5ca67/zfAUsZwc-eM7sg02Vh3mR_merged_output.mp3" },
  { id: "lofi",      mood: "chill",     title: "Lo-fi Living",      desc: "Relaxed lo-fi beat",      url: FAL + "0ab5ca67/CO6BO7ygFhUMznSVKoe3I_merged_output.mp3" },
  { id: "coastal",   mood: "chill",     title: "Coastal Breeze",    desc: "Laid-back tropical",      url: FAL + "0ab5ca66/0liW-0l3kV7GFst8VAAIX_merged_output.mp3" },
  { id: "golden",    mood: "chill",     title: "Golden Hour",       desc: "Soft ambient",            url: FAL + "0ab5ca67/KRY1c60mJzxcwgjuV1It5_merged_output.mp3" },
  { id: "reveal",    mood: "cinematic", title: "The Reveal",        desc: "Epic build",              url: FAL + "0ab5ca67/KL2VpxYeTXoAYoWgs43PT_merged_output.mp3" },
  { id: "chapter",   mood: "cinematic", title: "New Chapter",       desc: "Inspiring piano",         url: FAL + "0ab5ca67/ZiDNQxLohsp2uf5EaO-sE_merged_output.mp3" },
  { id: "modern",    mood: "cinematic", title: "Modern Lines",      desc: "Minimal electronic",      url: FAL + "0ab5ca67/xLxXfyS3M1s5nt_SZivv6_merged_output.mp3" },
];
const BY_ID = new Map(MUSIC.map(s => [s.id, s]));
export const musicSong = id => BY_ID.get(id) || null;

const MUSIC_DIR = path.join(process.env.CLIP_DIR || path.join(os.tmpdir(), "rls-clips"), "music");
const inflight = new Map();
// the local copy for a song id, fetched once; null for an unknown id
export function musicFile(id) {
  const song = musicSong(id); if (!song) return null;
  // the file name carries a hash of the source address, so a replaced song is fetched fresh
  const file = path.join(MUSIC_DIR, `${id}-${crypto.createHash("sha1").update(song.url).digest("hex").slice(0, 10)}.mp3`);
  if (fs.existsSync(file)) return Promise.resolve(file);
  if (!inflight.has(file)) inflight.set(file, (async () => {
    fs.mkdirSync(MUSIC_DIR, { recursive: true });
    const tmp = `${file}.${crypto.randomBytes(4).toString("hex")}.part`;
    const r = await fetchToFile(song.url, tmp, { timeout: 90000, maxBytes: 20e6 });
    if (r.status >= 400 || !r.size) { fs.rmSync(tmp, { force: true }); throw Object.assign(new Error("That song isn't available right now."), { status: 502 }); }
    fs.renameSync(tmp, file); return file;
  })().finally(() => inflight.delete(file)));
  return inflight.get(file);
}
let warm = null;   // the first Studio visit fetches the whole library in the background, two at a time
export function warmMusic() {
  if (warm) return warm; const list = MUSIC.map(s => s.id);
  const work = async () => { for (let id; (id = list.shift());) { try { await musicFile(id); } catch (e) { console.error("music", id, e.message); } } };
  return (warm = Promise.all([work(), work()]));
}
