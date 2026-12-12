/** What an idea names outright, found by rules: where it runs and what it has to deal with. */

export type Signal =
  | "web"
  | "mobile"
  | "desktop"
  | "cli"
  | "extension"
  | "bot"
  | "game"
  | "library"
  | "api"
  | "accounts"
  | "payments"
  | "data"
  | "realtime"
  | "ai"
  | "notify"
  | "files"
  | "places"
  | "sensitive"
  | "stack"
  | "audience";

const SIGNALS: [Signal, RegExp][] = [
  [
    "web",
    /\b(web ?apps?|web ?sites?|web ?pages?|webapp|dashboard|saas|landing page|in (the|a) browser|blog|online (shop|store|tool))\b/gi,
  ],
  ["mobile", /\b(ios|android|iphone|ipad|mobile|phone app|on (a|my|your|their|the) phones?)\b/gi],
  [
    "desktop",
    /\b(desktop|mac app|macos|windows app|menu ?bar|on (a|my|your|their) (computer|laptop|mac))\b/gi,
  ],
  ["cli", /\b(cli|command[- ]line|terminal)\b/gi],
  ["extension", /\b(extension|plug-?in|add-?on)\b/gi],
  ["bot", /\b((discord|slack|telegram|whatsapp|chat) ?bot|chatbot|bot)\b/gi],
  ["game", /\b(game|gameplay|multiplayer|puzzle game|platformer|roguelike)\b/gi],
  [
    "library",
    /\b(sdk|npm (package|library)|(python|javascript|typescript|rust|go|open[- ]source) (package|library)|library for developers)\b/gi,
  ],
  ["api", /\b(apis?|webhooks?|rest|graphql|backend service)\b/gi],
  [
    "accounts",
    /\b(sign(s|ing)? ?(in|up)|log(s|ging)? ?in|accounts?|users|profiles?|members?|friends|teams?|teammates|roommates|households?|invites?|followers?|classmates)\b/gi,
  ],
  [
    "payments",
    /\b(payments?|pays?|paid|subscriptions?|checkout|stripe|billing|sells?|selling|buy(s|ing|ers?)?|marketplace|orders?|donations?)\b/gi,
  ],
  [
    "data",
    /\b(sav(e|es|ing)|stor(e|es|ing) (data|notes|records)|track(s|er|ing)?|histor(y|ies)|log(s|ging)?|records?|notes?|lists?|collections?|journal|inventory|bookings?|recipes?|tasks?|budgets?|expenses?|chores?|habits?)\b/gi,
  ],
  [
    "realtime",
    /\b(real[- ]?time|live (updates?|chat|scores?|editing)|chat|messag(es?|ing)|collaborat\w+|multiplayer|sync(s|ed|ing)?|at the same time)\b/gi,
  ],
  [
    "ai",
    /\b(ai|a\.i\.|llms?|gpt|claude|gemini|chatgpt|machine learning|language models?|summari[sz](e|es|ing)|transcri(be|bes|bing|ption))\b/gi,
  ],
  [
    "notify",
    /\b(remind(s|er|ers|ing)?|notif(y|ies|ications?)|alerts?|emails?|sms|text messages?|nudges?)\b/gi,
  ],
  [
    "files",
    /\b(upload(s|ing|ed)?|photos?|images?|pictures?|videos?|pdfs?|attachments?|recordings?|scan(s|ning)?)\b/gi,
  ],
  ["places", /\b(maps?|location|near(by| me| you)|gps|routes?|directions)\b/gi],
  [
    "sensitive",
    /\b(health|medical|patients?|doctors?|medications?|medicines?|therap(y|ist|ists)|mental|kids?|child(ren)?|students?|bank(s|ing)?|finances?|legal|passports?)\b/gi,
  ],
  [
    "stack",
    /\b(react|next\.?js|vue|svelte|swift(ui)?|kotlin|flutter|react native|python|django|flask|fastapi|rails|ruby|rust|golang|typescript|javascript|node(\.?js)?|unity|godot|unreal|postgres|sqlite|firebase|supabase)\b/gi,
  ],
  [
    "audience",
    /\b(for (my|our|people|teams?|students?|teachers?|parents?|developers?|designers?|small|families|anyone who|freelancers?|musicians?|runners?|beginners?|couples?|roommates|friends|kids|families|clubs?|shops?|restaurants?)|where (people|students|users)|(helps?|lets?) [a-z]+s\b)/gi,
  ],
];

/** "no accounts", "without any payments", "doesn't need a server" */
const NEGATED =
  /\b(no|not|without|never|don'?t|doesn'?t|isn'?t|won'?t|avoid(ing)?)\b[\w\s'-]{0,18}$/i;

/** What the text asks for; something only named to rule it out doesn't count. */
export function findSignals(text: string): Set<Signal> {
  const found = new Set<Signal>();
  for (const [signal, re] of SIGNALS) {
    for (const m of text.matchAll(re)) {
      const before = text.slice(Math.max(0, m.index - 32), m.index);
      // A new clause starts afresh: "not a website, a phone app".
      if (NEGATED.test(before.split(/[.,;:!?\n]|\bbut\b/).at(-1)!)) continue;
      found.add(signal);
      break;
    }
  }
  return found;
}

/** What the text says it will not have: "no accounts". */
export function ruledOut(text: string): Set<Signal> {
  const found = findSignals(text);
  return new Set(SIGNALS.filter(([s, re]) => !found.has(s) && text.match(re)).map(([s]) => s));
}
