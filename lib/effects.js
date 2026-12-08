// Listing effects: what an agent picks per photo ("water ripples", "a boat glides by", "a dog walks across the lawn")
// and the sounds that go under the video. The Studio sends only the keys; the wording sent to the AI is decided here.
//
// Two kinds of effect:
//  - "life": brings something that is ALREADY in the photo to life (the lake ripples, the boat at the dock bobs).
//  - "add":  adds something the photo doesn't show (a dog, people, a passing boat). These show things that don't come
//            with the home, so they're off by default, never go in the MLS version, and the shot is labeled in the video.

export const EFFECTS = {
  // brought to life (only what the photo already shows)
  water:   { kind: "life", where: "any", label: "Water ripples",   sound: "water", say: "The water ripples and sparkles naturally in the light, with small gentle waves moving across it. Nothing drops into the water and nothing splashes." },
  waves:   { pro: true, kind: "life", where: "ext", label: "Waves roll in",   sound: "ocean", say: "Ocean waves roll in steadily and break softly on the shore with white foam, then wash back out." },
  boat:    { pro: true, kind: "life", where: "ext", label: "Boat moves",      sound: "lake",  say: "The boat already on the water rocks gently in place on the small waves, staying at its spot. It stays the same boat, the same size and color." },
  clouds:  { kind: "life", where: "ext", label: "Clouds drift",    sound: "wind",  say: "The clouds drift steadily across the sky like a smooth time-lapse, and the sunlight shifts softly over the scene. The house and ground stay perfectly still." },
  trees:   { kind: "life", where: "ext", label: "Trees sway",      sound: "birds", say: "The trees and grass already in the scene sway gently in a light breeze, staying rooted in their places." },
  flag:    { pro: true, kind: "life", where: "ext", label: "Flag waves",      sound: "wind",  say: "The flag already in the photo waves steadily in the breeze." },
  fountain:{ pro: true, kind: "life", where: "ext", label: "Fountain flows",  sound: "fountain", say: "The fountain already in the photo sprays and splashes steadily, its water catching the light." },
  fire:    { kind: "life", where: "any", label: "Fire flickers",   sound: "fire",  say: "Warm flames flicker steadily in the fireplace that is already there, casting a soft moving glow." },
  fan:     { kind: "life", where: "int", label: "Fan spins",       sound: "",      say: "The ceiling fan blades spin steadily and visibly the entire time." },
  // added life (shows something that isn't in the photo)
  boat_pass:{ pro: true, kind: "add", where: "ext", label: "Boat glides by",  sound: "lake",  needs: /water|lake|ocean|river|bay|sea|pond|canal|dock|pool/i,
    say: "A small white motorboat glides slowly across the open water in the distance from left to right, leaving a soft white wake. It stays small, on the water and fully inside the frame the whole time." },
  dog:     { pro: true, kind: "add", where: "ext", label: "Dog walks by",     sound: "birds",
    say: "A friendly golden retriever trots calmly across the lawn from left to right with a natural four-legged gait. The whole dog stays fully inside the frame the entire time and is never cut off by the edges." },
  people:  { pro: true, kind: "add", where: "ext", label: "People stroll",    sound: "birds",
    say: "A couple walks slowly and naturally along the path in the background, small in the frame, seen from a distance with no close-up faces. They stay fully inside the frame the entire time." },
  birds:   { pro: true, kind: "add", where: "ext", label: "Birds fly over",   sound: "birds",
    say: "Three white seagulls glide slowly across the sky above the home from left to right, clearly visible against the sky, small but easy to see, flapping their wings naturally and staying inside the frame." },
};
export const EFFECT_KEYS = Object.keys(EFFECTS);
export const isAdded = k => EFFECTS[k]?.kind === "add";
// these need the stronger effects model; fans, fire, water ripples, clouds and trees stay on the standard model
export const needsEffectModel = keys => keys.some(k => EFFECTS[k]?.pro);

// pick the effects that are allowed for this shot: outdoor-only effects never run indoors, at most 3 at once
// (models do one or two things well; four things at once is how rooms start melting), and only one added thing.
export function cleanEffects(list, { outdoor = false, allowAdded = true } = {}) {
  if (!Array.isArray(list)) return [];
  const out = []; let added = 0;
  for (const k of new Set(list)) {
    const e = EFFECTS[k]; if (!e) continue;
    if (e.where === "ext" && !outdoor) continue;
    if (e.where === "int" && outdoor) continue;
    if (e.kind === "add") { if (!allowAdded || added >= 1) continue; added++; }
    out.push(k); if (out.length >= 3) break;
  }
  return out;
}

// The prompt lines for the chosen effects. Added things go in their own sentence, and the usual
// "nothing new appears" rule names the one thing that may appear, so nothing else sneaks in.
export function effectLines(keys) {
  const life = keys.filter(k => !isAdded(k)).map(k => EFFECTS[k].say);
  const add = keys.filter(isAdded).map(k => EFFECTS[k].say);
  const subject = keys.filter(isAdded).map(k => ({ boat_pass: "the boat", dog: "the dog", people: "the two people", birds: "the birds" }[k])).filter(Boolean);
  const rule = subject.length
    ? `Apart from ${subject.join(" and ")}, nothing new appears and nothing disappears. Buildings, windows, rooflines and the ground stay perfectly straight and unchanged.`
    : "Only things already in the photo move; nothing new appears.";
  return { lead: [...add, ...life].join(" "), rule, added: subject.length > 0 };
}
// words that keep the model from adding people or pets have to come out of the "avoid" list when the agent asked for them
export function negativeFor(base, keys) {
  let n = base;
  if (keys.includes("dog")) n = n.replace(/,?\s*pets\b/g, "");
  if (keys.includes("people")) n = n.replace(/,?\s*people\b/g, "").replace(/,?\s*person\b/g, "");
  if (keys.some(isAdded)) n = n.replace(/,?\s*new objects\b/g, "").replace(/,?\s*objects entering the frame\b/g, "");
  if (keys.includes("dog")) n += ", extra legs, missing legs, two dogs, dog cut off at the edge, dog walking out of frame, deformed animal";
  if (keys.includes("people")) n += ", close-up faces, deformed hands, extra limbs, people cut off at the edge, crowd";
  if (keys.includes("boat_pass") || keys.includes("boat")) n += ", boat on land, boat flying, boat changing shape, several boats";
  if (keys.includes("birds")) n += ", birds landing on the house, birds flying at the camera, deformed birds, a flock covering the sky";
  // a still lake or pool sometimes grows ripple rings from nothing, as if a stone dropped in
  if (keys.some(k => ["water", "boat", "boat_pass"].includes(k))) n += ", ripple rings, concentric circles in the water, splash, something dropping into the water, fish jumping";
  return n.replace(/^,\s*/, "");
}

// Ambient sound beds. Files live in /media/amb/<key>.mp3 (seamless loops). The Studio picks one per shot.
export const AMBIENCE = {
  ocean:    { label: "Ocean waves",       prompt: "Gentle ocean waves rolling onto a sandy beach, soft surf and foam, calm seaside ambience, no music, no voices, no seagulls screaming" },
  lake:     { label: "Lake shore",        prompt: "Calm lake shore ambience, small waves lapping against a wooden dock, light breeze, a few distant songbirds, no music, no voices, no motors" },
  birds:    { label: "Morning birds",     prompt: "Peaceful suburban backyard morning ambience, gentle songbirds chirping, soft breeze in leaves, no music, no voices, no traffic, no dogs" },
  wind:     { label: "Breeze",            prompt: "Soft steady breeze through trees and grass, open countryside ambience, calm, no music, no voices, no birds" },
  fire:     { label: "Crackling fire",    prompt: "Cozy fireplace crackling and popping softly in a quiet living room, warm and close, no music, no voices" },
  rain:     { label: "Soft rain",         prompt: "Soft steady rain falling on a roof and garden, cozy and calm, no thunder, no music, no voices" },
  fountain: { label: "Fountain",          prompt: "Garden water fountain splashing gently in a quiet courtyard, a few distant birds, no music, no voices" },
  city:     { label: "City evening",      prompt: "Distant city evening ambience from a high-rise balcony, soft traffic hum far below, gentle breeze, no horns, no sirens, no music, no clear voices" },
  crowd:    { label: "Open house crowd",  prompt: "Relaxed open house ambience, a few people chatting softly and indistinctly in another room, footsteps on hardwood, no music, no clear words" },
  room:     { label: "Quiet room",        prompt: "Very quiet indoor room tone of a calm sunny home, faint air and distant outdoor birds through a window, no music, no voices" },
};
export const AMBIENCE_KEYS = Object.keys(AMBIENCE);
// Where each bed was made (the AI service's storage). The server fetches a missing one once and serves it from this
// site, the same way the business example clips work, so nothing has to be copied into the repo by hand.
// A file at public/media/amb/<key>.mp3 wins if one is ever added.
export const AMBIENCE_BASE = "https://v3b.fal.media/files/b/";
export const AMBIENCE_SRC = {
  ocean:    "0ab5a5db/ALiuyAhixzOsshgsH_QMf_generated_audio_1.mp3",
  lake:     "0ab5a5dd/QynEgSt9ytYI2LgTIreva_generated_audio_1.mp3",
  birds:    "0ab5a5db/LvnFUMRapIFOo2_XFfzWb_generated_audio_1.mp3",
  wind:     "0ab5a5dc/kAUzXAyllA52255BVet1T_generated_audio_1.mp3",
  fire:     "0ab5a5dd/5oOtDJwesiHojPIF1Ia7I_generated_audio_1.mp3",
  rain:     "0ab5a5dc/bF8lomb98e4fAnNhYip4L_generated_audio_1.mp3",
  fountain: "0ab5a5db/slbnIGqiofXr1VlcysfRA_generated_audio_1.mp3",
  city:     "0ab5a5dc/3NYLXeIw12wsByKID9Pmy_generated_audio_1.mp3",
  crowd:    "0ab5a5dd/vJrHCmnBAKjjAe3KT7qGV_generated_audio_1.mp3",
  room:     "0ab5a5de/44f1omlQ_DMRJ5r2ihka6_generated_audio_1.mp3",
};


// sound for one finished clip ("what this shot sounds like"), written for the video-to-sound model
export function clipSoundPrompt({ kind = "int", live = [], effects = [] } = {}) {
  const want = new Set();
  for (const k of effects) { const s = EFFECTS[k]?.sound; if (s && AMBIENCE[s]) want.add(AMBIENCE[s].label.toLowerCase()); }
  if (live.includes("fireplace")) want.add("crackling fire");
  if (live.some(k => ["pool", "water", "hot_tub"].includes(k))) want.add("gentle water");
  const base = kind === "ext" ? "Natural outdoor ambience for a calm, upscale home" : "Quiet natural room ambience in a calm, upscale home";
  return `${base}${want.size ? `: ${[...want].join(", ")}` : ""}. Soft, realistic and calm, mixed low like a high-end real estate film.`;
}
export const CLIP_SOUND_NEGATIVE = "music, singing, speech, voices, talking, dialogue, narration, screaming, sirens, alarms, car horns, dogs barking loudly, gunshots, explosions, loud bangs";
