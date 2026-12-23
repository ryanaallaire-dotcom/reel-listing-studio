// Add-on effects ("Add life"): something the listing photo doesn't show, like a boat gliding by, a dog crossing
// the lawn or people in the pool. The Studio sends only the key; the wording sent to the AI is decided here.
// These show things that don't come with the home, so they're off unless the agent picks one, only for outdoor
// shots, never in the MLS version, and the shot is labeled "Digitally enhanced" in the video.

export const EFFECTS = {
  boat_pass: { label: "Boat glides by", subject: "the boat", water: true,
    say: "A small white motorboat glides slowly across the open water in the distance from left to right, leaving a soft white wake. It stays small, on the water and fully inside the frame the whole time." },
  sailboat: { label: "Sailboat drifts by", subject: "the sailboat", water: true,
    say: "A small white sailboat with its sail up drifts slowly across the open water in the distance from left to right. It stays small, upright, on the water and fully inside the frame the whole time." },
  canoe: { label: "Canoe paddles by", subject: "the canoe and its paddler", water: true,
    say: "A person paddles a red canoe slowly across the calm water from left to right with smooth, natural paddle strokes. The canoe stays on the water, small in the frame and fully inside it the whole time." },
  kayak: { label: "Kayak paddles by", subject: "the kayak and its paddler", water: true,
    say: "A person paddles a yellow kayak slowly across the calm water from left to right, the double-bladed paddle dipping in a steady natural rhythm. The kayak stays on the water, small in the frame and fully inside it the whole time." },
  paddleboard: { label: "Paddleboarder glides by", subject: "the paddleboarder", water: true,
    say: "A person stands on a paddleboard and glides slowly across the calm water from left to right with easy paddle strokes. They stay on the water, small in the frame and fully inside it the whole time." },
  lake_swim: { label: "Swimmers in the lake", subject: "the two swimmers", water: true,
    say: "Two people swim slowly and calmly in the open water a little way out from the shore, heads and shoulders above the water, leaving small ripples. They are seen from a distance with no close-up faces and stay in the water and fully inside the frame the whole time." },
  swimmers: { label: "People in the pool", subject: "the two swimmers", pool: true,
    say: "Two adults enjoy the pool: one swims slowly across the water with calm, natural strokes and the other relaxes in the water at the pool edge. They are seen from a distance with no close-up faces, the water ripples gently around them, and they stay in the pool and fully inside the frame the whole time." },
  dog: { label: "Dog runs by", subject: "the dog",
    say: "A friendly golden retriever trots happily across the lawn from left to right with a natural four-legged gait. The whole dog stays fully inside the frame the entire time and is never cut off by the edges." },
  people: { label: "People stroll", subject: "the two people",
    say: "A couple walks slowly and naturally along the path in the background, small in the frame, seen from a distance with no close-up faces. They stay fully inside the frame the entire time." },
  birds: { label: "Birds fly over", subject: "the birds",
    say: "Three white seagulls glide slowly across the sky above the home from left to right, clearly visible against the sky, small but easy to see, flapping their wings naturally and staying inside the frame." },
};
export const EFFECT_KEYS = Object.keys(EFFECTS);

// one added thing per shot, outdoor shots only (models do one new thing well; two is how a dog ends up on a boat)
export function cleanEffects(list, { outdoor = false } = {}) {
  if (!outdoor || !Array.isArray(list)) return [];
  const k = list.find(x => typeof x === "string" && EFFECTS[x]);
  return k ? [k] : [];
}

// The prompt lines for the chosen add-on. The usual "nothing new appears" rule names the one thing that may appear,
// so nothing else sneaks in.
export function effectLines(keys) {
  const e = keys.map(k => EFFECTS[k]).filter(Boolean);
  if (!e.length) return null;
  return {
    lead: e.map(x => x.say).join(" "),
    rule: `Apart from ${e.map(x => x.subject).join(" and ")}, nothing new appears and nothing disappears. Buildings, windows, rooflines and the ground stay perfectly straight and unchanged.`,
  };
}

// words that keep the model from adding people or pets have to come out of the "avoid" list when the agent asked for them
export function negativeFor(base, keys) {
  let n = base;
  if (!keys.length) return n;
  if (keys.includes("dog")) n = n.replace(/,?\s*pets\b/g, "").replace(/,?\s*animals\b/g, "");
  if (keys.some(k => !["boat_pass", "sailboat", "dog", "birds"].includes(k))) n = n.replace(/,?\s*people\b/g, "").replace(/,?\s*person\b/g, "");
  if (keys.includes("birds")) n = n.replace(/,?\s*birds\b/g, "");
  n = n.replace(/,?\s*new objects\b/g, "").replace(/,?\s*objects entering the frame\b/g, "").replace(/,?\s*objects appearing\b/g, "");
  if (keys.includes("dog")) n += ", extra legs, missing legs, two dogs, dog cut off at the edge, dog walking out of frame, deformed animal";
  if (keys.includes("people")) n += ", close-up faces, deformed hands, extra limbs, people cut off at the edge, crowd";
  if (keys.includes("lake_swim")) n += ", close-up faces, deformed bodies, extra limbs, people standing on the water, people on land, crowd, big splashes";
  if (keys.some(k => ["sailboat", "canoe", "kayak", "paddleboard"].includes(k))) n += ", boat on land, boat flying, boat changing shape, several boats, paddler falling, deformed body, extra limbs, close-up faces, ripple rings, splash";
  if (keys.includes("swimmers")) n += ", close-up faces, deformed bodies, extra limbs, people standing on the pool deck, people walking out of the pool, people floating in the air, crowd, big splashes";
  if (keys.includes("boat_pass")) n += ", boat on land, boat flying, boat changing shape, several boats, ripple rings, splash, something dropping into the water";
  if (keys.includes("birds")) n += ", birds landing on the house, birds flying at the camera, deformed birds, a flock covering the sky";
  return n.replace(/^,\s*/, "");
}
