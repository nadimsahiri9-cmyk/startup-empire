'use strict';
/* =========================================================
 * Startup Empire — Phase 3 (tension & décisions)
 * P1 conservé : carte isométrique canvas, tick 1s, construction/upgrade,
 * save localStorage, HUD mobile.
 * P2 ajoute : 🔥 hype (4e ressource) + 🧠 code, lancements produit,
 * tech-tree 4 âges (Garage → Open Space → Loft → Tour de verre),
 * 12 événements aléatoires drôles, humour (bulles) — 100% local,
 * art vectoriel/emoji/CSS uniquement (aucun appel réseau).
 * P3 ajoute : salaires des devs (+ démissions si faillite), maintenance
 * serveurs (santé qui se dégrade), 6 événements à choix (2 options),
 * rivalité MegaCorp (rachat de bâtiment), équilibrage (coût ×1.15 par
 * unité, production plafonnée par âge), objectifs du jour (seed date).
 *
 * La logique reste indépendante du DOM : testable en node
 * (voir test-logic.js). Le rendu ne démarre que dans un navigateur.
 * ========================================================= */

// ---------------- Constantes ----------------
const GRID = 8;                 // carte 8x8 tuiles
const TILE_W = 64;              // largeur d'une tuile iso (px logiques)
const TILE_H = 32;              // hauteur d'une tuile iso
const TICK_MS = 1000;           // un tick = 1 seconde
const SAVE_KEY = 'startup-empire-save-v1'; // conservé : les saves P1 migrent
const MAX_CATCHUP_TICKS = 300;  // rattrapage hors-ligne plafonné à 5 min
const EVENT_COOLDOWN_TICKS = 15; // min 15 s entre deux événements
const EVENT_CHANCE = 0.08;      // 8% par tick après cooldown

// ---------------- P3 : tension & décisions ----------------
const SALARY_PER_DEV = 0.05;            // $/s de salaire par dev
const QUIT_EVERY_TICKS = 10;            // sans cash : 1 démission / 10 s
const SERVER_DEGRADE_PER_TICK = 100 / 180; // santé 100% → 0% en ~3 min
const SERVER_SOFT_PCT = 30;             // < 30% : production devs / 2
const SERVER_SOFT_MULT = 0.5;
const MAINTAIN_COST_CAFE = 8;           // coût café d'une maintenance
const MAINTAIN_HEAL = 35;               // % santé restaurés par maintenance
const TAP_HEAL = 5;                     // % santé par mini-clic sur un serveur
const GLOBAL_COST_MULT = 1.15;          // coût ×1.15 par unité déjà construite
const RIVAL_RATE = 1.5;                 // score MegaCorp gagné par tick
const RIVAL_BUY_COOLDOWN = 60;          // min 60 s entre deux rachats
const DEV_NAMES = ['Kevin', 'Sarah', 'Théo', 'Fatima', 'Jean-Michel', 'Léa',
  'Mehdi', 'Chloé', 'Dmitri', 'Priya', 'Bob', 'Aïcha'];

// ---------------- Tech-tree : les 4 âges ----------------
const AGES = [
  {
    id: 0, label: 'Garage', glyph: '🚗', pay: 0, req: { buildings: 0, launches: 0 },
    desc: "L'âge de pierre du SaaS. Le wifi capte moyen, mais on rêve grand.",
  },
  {
    id: 1, label: 'Open Space', glyph: '🏢', pay: 400, req: { buildings: 3, launches: 0 },
    desc: "Des claviers qui cliquent en chœur. Baby-foot greffé au mur.",
  },
  {
    id: 2, label: 'Loft', glyph: '🛋️', pay: 2500, req: { buildings: 5, launches: 1 },
    desc: "Mi-atelier, mi-cage d'escalier. Les investisseurs adorent les briques apparentes.",
  },
  {
    id: 3, label: 'Tour de verre', glyph: '🏙️', pay: 10000, req: { buildings: 7, launches: 3 },
    desc: "Tout en verre, comme la transparence salariale. Éclatant.",
  },
];

// ---------------- Bâtiments (champ `age` = âge requis) ----------------
const BUILD_DEFS = {
  garage: {
    label: 'Garage de démarrage', glyph: '🚗', age: 0,
    color: '#e74c3c', dark: '#943126', light: '#f5b7b1',
    blurb: "Là où tout commence. Ça sent l'essence et le potentiel.",
    baseCost: { cash: 50 }, costMult: 1.8,
    fx: '+$2/s par niveau',
  },
  machinecafe: {
    label: 'Machine à café', glyph: '☕', age: 0,
    color: '#a04000', dark: '#6e2c00', light: '#f0b27a',
    blurb: 'Carburant officiel de la startup. Ne jamais la laisser vide.',
    baseCost: { cash: 30 }, costMult: 1.6,
    fx: '+0.5 café/s par niveau',
  },
  foodtruck: {
    label: 'Food-truck', glyph: '🌮', age: 0,
    color: '#f39c12', dark: '#b9770e', light: '#fad7a0',
    blurb: 'Tacos + latte = team happy. ROI discutable, hype prouvée.',
    baseCost: { cash: 80 }, costMult: 1.8,
    fx: '+$3/s, +0.2 café/s et +0.3 hype/s par niveau',
  },
  bureau: {
    label: 'Open space', glyph: '🏢', age: 1,
    color: '#3498db', dark: '#1f618d', light: '#aed6f1',
    blurb: 'Recrute des devs. Le cliquetis des claviers, quelle symphonie.',
    baseCost: { cash: 120 }, costMult: 1.9,
    fx: '+0.05 dev/s et +0.05 hype/s par niveau',
  },
  serveur: {
    label: 'Ferme de serveurs', glyph: '🖥️', age: 1,
    color: '#27ae60', dark: '#1e8449', light: '#a9dfbf',
    blurb: 'Scale up ! (et prie pour que ça ne reboote pas en prod)',
    baseCost: { cash: 300 }, costMult: 2.2,
    fx: '+10% revenu et code des devs par niveau',
  },
  gym: {
    label: 'Espace bien-être', glyph: '🧘', age: 2,
    color: '#16a085', dark: '#0e6655', light: '#a3e4d7',
    blurb: "Le yoga d'entreprise : du café, mais en posture.",
    baseCost: { cash: 900 }, costMult: 1.9,
    fx: '+0.8 café/s et +0.2 hype/s par niveau',
  },
  comagency: {
    label: "Agence de com'", glyph: '📣', age: 2,
    color: '#e84393', dark: '#9b1d5e', light: '#fadbd8',
    blurb: 'Ils vendent du rêve à ceux qui vendent du rêve. Inception.',
    baseCost: { cash: 1500 }, costMult: 2.0,
    fx: '+1.0 hype/s par niveau',
  },
  labo: {
    label: 'Labo R&D secret', glyph: '🧪', age: 3,
    color: '#7d3c98', dark: '#4a235a', light: '#d2b4de',
    blurb: "On n'y entre pas. On en ressort avec des MVP.",
    baseCost: { cash: 6000 }, costMult: 2.1,
    fx: '+0.3 code/s et +0.5 hype/s par niveau',
  },
  tours: {
    label: 'Tour de verre', glyph: '🏙️', age: 3,
    color: '#8e44ad', dark: '#5b2c6f', light: '#d7bde2',
    blurb: "Une vue imprenable sur les startups qu'on rachètera.",
    baseCost: { cash: 12000 }, costMult: 2.2,
    fx: '+$20/s et +1.0 hype/s par niveau',
  },
};

// ---------------- Événements aléatoires (drôles, effets légers) ----------------
// P3 : 6 événements ont des `options` (2 choix à risques/récompenses) ;
// les autres gardent leur fx automatique.
const EVENTS = [
  { icon: '🚨', text: 'Un dev a pushé en prod. Un vendredi. À 17h59.',
    options: [
      { label: '🔁 Rollback immédiat', fx: { cash: -50 }, result: 'Rollback lancé. La prod respire, le portefeuille moins.' },
      { label: '😎 Assumer en prod', fx: { hype: -30, code: 10 }, result: '« C’est une feature. » La team applaudit (rires nerveux).' },
    ] },
  { icon: '🕴️', text: 'Un investisseur en sandales-visiteurs visite le garage.',
    options: [
      { label: '📣 Pitcher à fond', fx: { cash: -20, hype: 60 }, result: 'Le pitch cartonne ! (les sandales aussi)' },
      { label: '☕ Café + prière', fx: { hype: 10 }, result: 'Ils repartent avec un latte et un doute.' },
    ] },
  { icon: '☠️', text: 'La machine à café est morte en pleine sprint review.', fx: { cafe: -15 } },
  { icon: '🐛', text: "Le bug de prod s'est auto-résolu. Personne ne sait pourquoi.",
    options: [
      { label: '📚 Documenter la magie', fx: { code: 25 }, result: 'La doc est écrite. Personne ne la lira.' },
      { label: '🤫 Ne rien dire', fx: { hype: 15 }, result: 'Le mystère nourrit la légende de la team.' },
    ] },
  { icon: '🐦', text: 'Le thread « Uber, mais pour le café » devient viral.',
    options: [
      { label: '🌊 Surfer sur la vague', fx: { cash: -30, hype: 80 }, result: 'Thread transformé en raz-de-marée de hype. Le comptable grimace.' },
      { label: '😐 Rester humble', fx: { hype: 15, cafe: 5 }, result: 'Discrétion. Et un café pour fêter ça.' },
    ] },
  { icon: '🌮', text: 'Le food-truck offre des tacos gratuits. Fond de caisse ? Quel fond de caisse ?', fx: { cafe: 10, hype: 10 } },
  { icon: '🧾', text: 'Le comptable trouve un abonnement Netflix sur le compte pro.', fx: { cash: -25 } },
  { icon: '⭐', text: 'Un client laisse 5 étoiles : « presque sans bug ».',
    options: [
      { label: '⭐ Review publique', fx: { cash: 40, hype: 30 }, result: 'La review est en ligne. Les étoiles brillent.' },
      { label: '💸 Upsell agressif', fx: { cash: 100, hype: -15 }, result: 'Le client a payé l’upgrade. Et commence à douter.' },
    ] },
  { icon: '🧯', text: 'Le serveur a reboot pendant la démo client. Classique.', fx: { hype: -20 } },
  { icon: '💡', text: 'Idée de génie sous la douche : Uber, mais pour les douches.',
    options: [
      { label: '🌙 Prototyper toute la nuit', fx: { code: 45, cafe: -20 }, result: 'MVP à 6h du matin. Les yeux en mode sleep(∞).' },
      { label: '📓 Le noter dans un carnet', fx: { code: 5, hype: 5 }, result: 'Noté. Le carnet ne sera jamais rouvert.' },
    ] },
  { icon: '🐹', text: 'Le hamster de la team design a mangé un câble Ethernet.', fx: { code: -10 } },
  { icon: '🎉', text: "C'est vendredi ! (on est mardi, mais l'esprit y est)", fx: { cafe: 5, hype: 5 } },
  // ---- TRENDS 2026 : IA, crypto, influence ----
  { icon: '🤖', text: 'L’agent IA que personne n’a payé a refactoré tout le code repo pendant la nuit.',
    options: [
      { label: '🚀 Mettre en prod direct', fx: { code: 60, hype: 25 }, result: 'PR signée « AgentBot-7 ». La prod tourne. Personne ne sait pourquoi.' },
      { label: '🔍 Relire le diff (lol)', fx: { code: 20 }, result: 'Trois jours de review pour un « LGTM » sans commentaire.' },
    ] },
  { icon: '🧠', text: 'Un influenceur tech teste votre app devant 2 millions d’abonnés.',
    options: [
      { label: '📣 Sponsoriser le recap', fx: { cash: -80, hype: 120 }, result: 'Le short viral dépasse les serveurs. Et le budget com.' },
      { label: '🙏 Espérer la chance', fx: { hype: 30 }, result: 'L’algorithme a décidé. C’était non.' },
    ] },
  { icon: '🪙', text: 'Le cof fondateur veut mettre la trésorerie en memecoin « parce que décentralisé ».',
    options: [
      { label: '🏦 Non, la banque', fx: { hype: -10, cash: 5 }, result: 'Le comptable vous offre un café. Le cof boude en stakeant rien.' },
      { label: '🎢 All-in memecoin', fx: { cash: -150, hype: 60 }, result: '+300 % en 4 h, -92 % au réveil. La hype, elle, reste.' },
    ] },
  { icon: '🎤', text: 'Une tendance TikTok utilise votre jingle de démo en boucle.', fx: { hype: 35, cafe: -5 } },
  { icon: '📰', text: 'La presse annonce « l’IA va remplacer les devs ». Votre équipe panique.',
    options: [
      { label: '🧘 Formation interne IA', fx: { cash: -40, code: 35 }, result: 'Les devs apprennent à piloter l’IA. L’IA, elle, note déjà leurs fautes d’orthographe.' },
      { label: '🙉 Ignorer la vague', fx: { hype: 10, cafe: 10 }, result: '« On verra bien. » Le stock de café, lui, a déjà disparu.' },
    ] },
  { icon: '💼', text: 'Un « growth hacker » LinkedIn propose un partenariat gagnant-gagnant.', fx: { cash: -20, hype: 25 } },
];

// ---------------- Noms de produits pour les lancements ----------------
const LAUNCH_NAMES = [
  'Ninder (Tinder, mais pour le networking)',
  'Uber, mais pour du café',
  'Un SaaS de gestion de SaaS',
  'Le MySpace 2.0 (on y croit)',
  'AirBnB pour hamsters',
  'PivotVR — pivote, mais en immersif',
  'Blockchain, mais pour des blocs',
  'ChatGPT, mais en mieux (vraiment)',
  'Slack, mais quiBeep moins',
  'Metavers de garage 360°',
];

// ---------------- Bulles d'humeur (humor writing FR cartoon) ----------------
const BUBBLES = [
  'Il faut du café. Toujours du café.',
  'Ce meeting aurait pu être un mail.',
  'On pivote vers l’IA ?',
  'Le serveur a reboot. Encore.',
  'MVP en 48h, promis.',
  'Le term sheet arrive, juré.',
  'Qui a touché à ma config ?',
  'Sprint de 2 semaines… ça fait 6.',
  'Bug ou feature ? Feature.',
  'Le client : “juste un petit changement”.',
  'On recrute ! (payé en café)',
  'Pitch : Uber, mais pour du café.',
  'J’ai mergé sans lire la PR. Courage.',
  'Le wifi a mouliné pendant le pitch.',
  'Et si on mettait de la blockchain dedans ?',
  'Encore un rebase. Pourquoi. POURQUOI.',
  'Le design final : le même logo, mais en plus grand.',
  'Réunion pour préparer la réunion.',
  'J’ai nommé la variable “tmp2”. Je regrette déjà.',
  'Le client veut du “wow”. Gratos.',
  'Ça marche sur ma machine.Sujet clos.',
  'On lance lundi ? Non : vendredi, 17h.',
  'Ce ticket est ouvert depuis 2021. Il a de la barbe.',
  'Break the prod, fix the prod, repeat. 🔄',
  // ---- TRENDS 2026 ----
  'L’agent IA a pushé du code cette nuit. Du BON code. Bizarre.',
  'Le cof veut tokeniser la machine à café.',
  '2M de vues sur le TikTok de la démo. Le serveur pleure.',
  'L’influenceuse veut une actionnariat contre un post.',
  'ChatGPT a répondu à un client à ma place. Il l’a cru.',
  'On vire tout et on rebuild en « IA-native » ?',
  'Le memecoin de la team a fait x3. Puis x0.03.',
  'On devrait être « Uber, mais pour l’IA ». Ou l’inverse.',
  'Un LinkedIn.guru dit que les startups qui dorment meurent.',
  'Le GPU qu’on a loué coûte plus que mon loyer.',
];

// ---------------- Logique de jeu (pure, testable node) ----------------
function emptyGrid() {
  return Array(GRID * GRID).fill(null);
}

function createState() {
  return {
    v: 3,
    res: { cash: 60, devs: 0, cafe: 5, code: 0, hype: 5 },
    grid: emptyGrid(),
    age: 0,
    launchCount: 0,
    lastEventTick: -999,
    tickCount: 0,
    savedAt: 0,
    // P3 : tension & décisions
    serverHealth: 100,
    quitTimer: 0,
    buildCount: 0,
    payoutSum: 0,
    rival: { score: 0, lastBuyTick: -999 },
    daily: null,
  };
}

// Migration des saves P1/P2 : ajoute les champs P3 sans casser l'ancien état.
function migrate(s) {
  if (!s || typeof s !== 'object') return s;
  if (!s.res) s.res = {};
  if (typeof s.res.code !== 'number') s.res.code = 0;
  if (typeof s.res.hype !== 'number') s.res.hype = 5;
  if (typeof s.age !== 'number') s.age = 0;
  if (typeof s.launchCount !== 'number') s.launchCount = 0;
  if (typeof s.lastEventTick !== 'number') s.lastEventTick = -999;
  // P3 : valeurs par défaut, données existantes intactes.
  if (typeof s.serverHealth !== 'number') s.serverHealth = 100;
  if (typeof s.quitTimer !== 'number') s.quitTimer = 0;
  if (typeof s.buildCount !== 'number') s.buildCount = 0;
  if (typeof s.payoutSum !== 'number') s.payoutSum = 0;
  if (!s.rival || typeof s.rival.score !== 'number') s.rival = { score: 0, lastBuyTick: -999 };
  if (typeof s.rival.lastBuyTick !== 'number') s.rival.lastBuyTick = -999;
  if (typeof s.daily === 'undefined') s.daily = null;
  s.v = 3;
  return s;
}

function levelsOf(state, type) {
  let n = 0;
  for (const cell of state.grid) {
    if (cell && cell.type === type) n += cell.level;
  }
  return n;
}

// P3 : production plafonnée par âge — spammer un type ne paie plus,
// il faut diversifier. Le plafond monte d'un cran par âge.
function typeCap(state) {
  return 3 + 3 * (state.age || 0);
}

function cappedLevels(state, type) {
  return Math.min(levelsOf(state, type), typeCap(state));
}

// Coût du niveau `level` (0 = construction, puis 1, 2…) — croissant.
// P3 : ×1.15 (exponentiel doux) par unité déjà construite du même type.
// Sans `state`, coût de base (compatibilité).
function costOf(type, level, state) {
  const def = BUILD_DEFS[type];
  if (!def) return null;
  const globalMult = state ? Math.pow(GLOBAL_COST_MULT, levelsOf(state, type)) : 1;
  const out = {};
  for (const k of Object.keys(def.baseCost)) {
    out[k] = Math.round(def.baseCost[k] * Math.pow(def.costMult, level) * globalMult);
  }
  return out;
}

function canAfford(state, cost) {
  return !!cost && state.res.cash >= (cost.cash || 0);
}

// Vitesses de production à l'instant t (par seconde).
function rates(state) {
  const garageL = cappedLevels(state, 'garage');
  const bureauL = cappedLevels(state, 'bureau');
  const cafeL = cappedLevels(state, 'machinecafe');
  const serverL = cappedLevels(state, 'serveur');
  const truckL = cappedLevels(state, 'foodtruck');
  const gymL = cappedLevels(state, 'gym');
  const comL = cappedLevels(state, 'comagency');
  const laboL = cappedLevels(state, 'labo');
  const toursL = cappedLevels(state, 'tours');

  // P3 : santé des serveurs — < 30% : production /2, 0% : panne totale.
  const hasServers = levelsOf(state, 'serveur') > 0;
  const health = (typeof state.serverHealth === 'number') ? state.serverHealth : 100;
  const healthFactor = !hasServers ? 1 : (health <= 0 ? 0 : (health < SERVER_SOFT_PCT ? SERVER_SOFT_MULT : 1));
  const serverMult = (1 + 0.1 * serverL) * healthFactor;
  // Sans café, les devs tournent au ralenti (burnout assumé).
  const burnout = state.res.cafe <= 0 && state.res.devs > 0;
  const devEff = burnout ? 0.3 : 1;

  const cashRate = 2 * garageL
    + 0.5 * state.res.devs * serverMult * devEff
    + 3 * truckL
    + 20 * toursL;
  const cafeRate = 0.5 * cafeL + 0.2 * truckL + 0.8 * gymL - 0.1 * state.res.devs;
  const devRate = 0.05 * bureauL;
  // Les devs écrivent du code (P2) ; le labo en produit aussi.
  const codeRate = 0.15 * state.res.devs * serverMult * devEff + 0.3 * laboL;
  // La hype : food-truck, bureaux bavards, bien-être, com', labo, tour.
  const hypeRate = 0.05 * bureauL + 0.3 * truckL + 0.2 * gymL
    + 1.0 * comL + 0.5 * laboL + 1.0 * toursL;

  // P3 : les devs coûtent un salaire chaque tick.
  const salary = SALARY_PER_DEV * state.res.devs;
  return { cashRate, cafeRate, devRate, codeRate, hypeRate, burnout, serverMult, salary, netCashRate: cashRate - salary };
}

function tick(state) {
  const events = [];
  const r = rates(state);
  state.res.cash = Math.max(0, state.res.cash + r.cashRate - r.salary);
  state.res.cafe = Math.max(0, state.res.cafe + r.cafeRate);
  state.res.devs = Math.max(0, state.res.devs + r.devRate);
  state.res.code = Math.max(0, state.res.code + r.codeRate);
  state.res.hype = Math.max(0, state.res.hype + r.hypeRate);

  // P3 : les serveurs se dégradent (seulement s'il y en a).
  if (levelsOf(state, 'serveur') > 0 && (state.serverHealth || 0) > 0) {
    state.serverHealth = Math.max(0, state.serverHealth - SERVER_DEGRADE_PER_TICK);
  }

  // P3 : cash à zéro → les devs démissionnent un par un (10 s entre chaque).
  if (state.res.cash <= 0 && state.res.devs > 0) {
    state.quitTimer = (state.quitTimer || 0) + 1;
    if (state.quitTimer >= QUIT_EVERY_TICKS) {
      state.quitTimer = 0;
      state.res.devs -= 1;
      events.push({ kind: 'quit', name: DEV_NAMES[state.tickCount % DEV_NAMES.length] });
    }
  } else {
    state.quitTimer = 0;
  }

  // P3 : MegaCorp progresse et peut racheter un bâtiment.
  const rivalBuy = rivalTurn(state);

  state.tickCount += 1;
  return { ...r, events, rivalBuy };
}

function buildBuilding(state, tileIndex, type) {
  if (tileIndex < 0 || tileIndex >= state.grid.length) return { ok: false, reason: 'invalid' };
  if (state.grid[tileIndex] || !BUILD_DEFS[type]) return { ok: false, reason: 'invalid' };
  const def = BUILD_DEFS[type];
  if (def.age > state.age) return { ok: false, reason: 'locked', needAge: def.age };
  const cost = costOf(type, 0, state);
  if (!canAfford(state, cost)) return { ok: false, reason: 'poor', cost };
  state.res.cash -= cost.cash;
  state.grid[tileIndex] = { type, level: 1 };
  state.buildCount = (state.buildCount || 0) + 1;
  return { ok: true, cost };
}

function upgradeBuilding(state, tileIndex) {
  const cell = state.grid[tileIndex];
  if (!cell) return { ok: false, reason: 'invalid' };
  const cost = costOf(cell.type, cell.level, state);
  if (!canAfford(state, cost)) return { ok: false, reason: 'poor', cost };
  state.res.cash -= cost.cash;
  cell.level += 1;
  return { ok: true, cost };
}

// ---------------- Lancements produit (P2) ----------------
// Dépense 🧠 code + 🔥 hype → retour cash massif. Les coûts montent à chaque lancement.
function launchCost(state) {
  const n = state.launchCount || 0;
  return {
    code: Math.round(30 * Math.pow(1.6, n)),
    hype: Math.round(20 * Math.pow(1.6, n)),
  };
}

function launchProduct(state) {
  const cost = launchCost(state);
  if (state.res.code < cost.code || state.res.hype < cost.hype) {
    return { ok: false, reason: 'poor', cost };
  }
  state.res.code -= cost.code;
  state.res.hype -= cost.hype;
  const mult = 5 + Math.random() * 4; // le marché est d'humeur généreuse (5x à 9x)
  const payout = Math.round(cost.code * mult + cost.hype * 8);
  state.res.cash += payout;
  state.launchCount += 1;
  state.payoutSum = (state.payoutSum || 0) + payout; // score joueur vs MegaCorp
  const name = LAUNCH_NAMES[Math.floor(Math.random() * LAUNCH_NAMES.length)];
  return { ok: true, payout, cost, name };
}

// ---------------- Tech-tree : passage d'âge (P2) ----------------
function canAgeUp(state) {
  const next = AGES[state.age + 1];
  if (!next) return { ok: false, reason: 'max' };
  const buildings = state.grid.filter(Boolean).length;
  const missing = [];
  if (state.res.cash < next.pay) missing.push(`$${next.pay}`);
  if (buildings < next.req.buildings) missing.push(`${next.req.buildings} bâtiments (${buildings})`);
  if (next.req.launches && (state.launchCount || 0) < next.req.launches) {
    missing.push(`${next.req.launches} lancement(s) (${state.launchCount || 0})`);
  }
  return { ok: missing.length === 0, missing, next };
}

function ageUp(state) {
  const c = canAgeUp(state);
  if (!c.ok) return { ok: false, reason: c.reason === 'max' ? 'max' : 'poor', missing: c.missing, next: c.next };
  state.res.cash -= c.next.pay;
  state.age += 1;
  return { ok: true, age: state.age, label: c.next.label };
}

// ---------------- Événements aléatoires (P2) ----------------
// rng injectable pour tests déterministes. Retourne l'événement appliqué, ou null.
function maybeEvent(state, rng = Math.random) {
  if (state.tickCount - (state.lastEventTick || -999) < EVENT_COOLDOWN_TICKS) return null;
  if (rng() >= EVENT_CHANCE) return null;
  const evt = EVENTS[Math.floor(rng() * EVENTS.length) % EVENTS.length];
  applyEvent(state, evt);
  state.lastEventTick = state.tickCount;
  return evt;
}

function applyEvent(state, evt) {
  if (!evt || !evt.fx) return;
  for (const k of Object.keys(evt.fx)) {
    if (typeof state.res[k] !== 'number') continue;
    state.res[k] = Math.max(0, state.res[k] + evt.fx[k]);
  }
}

// ---------------- P3 : événements à choix ----------------
// Applique l'option `index` d'un événement à choix. Pur, testable.
function resolveChoice(state, evt, index) {
  if (!evt || !Array.isArray(evt.options) || !evt.options[index]) return null;
  const opt = evt.options[index];
  applyEvent(state, opt);
  return opt;
}

// ---------------- P3 : maintenance serveurs ----------------
function maintainServers(state) {
  if (levelsOf(state, 'serveur') === 0) return { ok: false, reason: 'noserver' };
  const health = (typeof state.serverHealth === 'number') ? state.serverHealth : 100;
  if (health >= 100) return { ok: false, reason: 'full' };
  if (state.res.cafe < MAINTAIN_COST_CAFE) return { ok: false, reason: 'poor', cost: MAINTAIN_COST_CAFE };
  state.res.cafe -= MAINTAIN_COST_CAFE;
  state.serverHealth = Math.min(100, health + MAINTAIN_HEAL);
  return { ok: true, health: state.serverHealth };
}

// Mini-action : un clic sur une tuile serveur remonte un peu la santé (gratos).
function tapHealServer(state) {
  if (levelsOf(state, 'serveur') === 0) return { ok: false, reason: 'noserver' };
  const health = (typeof state.serverHealth === 'number') ? state.serverHealth : 100;
  if (health >= 100) return { ok: false, reason: 'full' };
  state.serverHealth = Math.min(100, health + TAP_HEAL);
  return { ok: true, health: state.serverHealth };
}

// ---------------- P3 : concurrence MegaCorp ----------------
// MegaCorp accumule un score en arrière-plan ; si elle atteint 2× le score
// du joueur (somme des payouts) avant l'âge 3, elle rachète un bâtiment.
// Lancer des produits augmente le score joueur → creuse l'écart.
function rivalTurn(state) {
  if (!state.rival || typeof state.rival.score !== 'number') {
    state.rival = { score: 0, lastBuyTick: -999 };
  }
  state.rival.score += RIVAL_RATE;
  const occupied = [];
  state.grid.forEach((c, i) => { if (c) occupied.push(i); });
  if (state.age < 3 && (state.payoutSum || 0) > 0 && occupied.length > 0
    && state.rival.score >= 2 * (state.payoutSum || 0)
    && state.tickCount - (state.rival.lastBuyTick === undefined ? -999 : state.rival.lastBuyTick) >= RIVAL_BUY_COOLDOWN) {
    const idx = occupied[state.tickCount % occupied.length];
    const cell = state.grid[idx];
    state.grid[idx] = null;
    state.rival.lastBuyTick = state.tickCount;
    state.rival.score = state.payoutSum; // un peu de répit après le rachat
    const def = BUILD_DEFS[cell.type];
    return { tile: idx, type: cell.type, level: cell.level, label: def ? def.label : cell.type };
  }
  return null;
}

// ---------------- P3 : objectifs du jour (seed date) ----------------
const MISSION_POOL = [
  { id: 'launch1', metric: 'launchCount', kind: 'delta', target: 1, label: (n) => `Lance ${n} produit`, reward: { cash: 150, hype: 15 } },
  { id: 'launch2', metric: 'launchCount', kind: 'delta', target: 2, label: (n) => `Lance ${n} produits`, reward: { cash: 300, hype: 30 } },
  { id: 'launch3', metric: 'launchCount', kind: 'delta', target: 3, label: (n) => `Lance ${n} produits`, reward: { cash: 500, hype: 60 } },
  { id: 'build3', metric: 'buildCount', kind: 'delta', target: 3, label: (n) => `Construis ${n} bâtiments`, reward: { cash: 150, hype: 10 } },
  { id: 'build5', metric: 'buildCount', kind: 'delta', target: 5, label: (n) => `Construis ${n} bâtiments`, reward: { cash: 300, hype: 20 } },
  { id: 'devs25', metric: 'devs', kind: 'reach', target: 25, label: (n) => `Atteins ${n} devs`, reward: { cash: 250, hype: 20 } },
  { id: 'devs50', metric: 'devs', kind: 'reach', target: 50, label: (n) => `Atteins ${n} devs`, reward: { cash: 500, hype: 50 } },
  { id: 'cash500', metric: 'cash', kind: 'reach', target: 500, label: (n) => `Thésaurise $${n}`, reward: { hype: 40 } },
  { id: 'cash2000', metric: 'cash', kind: 'reach', target: 2000, label: (n) => `Thésaurise $${n}`, reward: { cash: 300, hype: 30 } },
  { id: 'code100', metric: 'code', kind: 'reach', target: 100, label: (n) => `Accumule ${n} 🧠 de code`, reward: { cash: 200 } },
  { id: 'hype200', metric: 'hype', kind: 'reach', target: 200, label: (n) => `Fais monter la hype à ${n} 🔥`, reward: { cash: 250 } },
];

function todayStr(now) {
  const d = now ? new Date(now) : new Date();
  return d.toISOString().slice(0, 10);
}

function seedFromString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickDailyIndices(dateStr) {
  const rng = mulberry32(seedFromString('startup-empire-' + dateStr));
  const idx = MISSION_POOL.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = idx[i]; idx[i] = idx[j]; idx[j] = tmp;
  }
  return idx.slice(0, 3);
}

function rolloverDaily(state, dateStr) {
  state.daily = {
    date: dateStr,
    picks: pickDailyIndices(dateStr),
    claimed: [false, false, false],
    base: {
      launchCount: state.launchCount || 0,
      buildCount: state.buildCount || 0,
    },
  };
  return state.daily;
}

function dailyMissions(state, dateStr) {
  const today = dateStr || todayStr();
  if (!state.daily || state.daily.date !== today) rolloverDaily(state, today);
  return state.daily.picks.map((poolIdx, slot) => {
    const def = MISSION_POOL[poolIdx];
    let progress;
    if (def.kind === 'delta') {
      progress = (state[def.metric] || 0) - ((state.daily.base && state.daily.base[def.metric]) || 0);
    } else if (def.metric === 'devs') {
      progress = state.res.devs;
    } else {
      progress = state.res[def.metric] || 0;
    }
    progress = Math.max(0, Math.floor(progress));
    return {
      slot, def, label: def.label(def.target), progress, target: def.target,
      done: progress >= def.target,
      claimed: !!state.daily.claimed[slot],
    };
  });
}

function claimMission(state, slot, dateStr) {
  const missions = dailyMissions(state, dateStr);
  const m = missions[slot];
  if (!m || !m.done || m.claimed) return { ok: false, reason: m && m.claimed ? 'claimed' : 'notdone' };
  state.daily.claimed[slot] = true;
  for (const k of Object.keys(m.def.reward)) {
    if (typeof state.res[k] === 'number') state.res[k] += m.def.reward[k];
  }
  return { ok: true, reward: m.def.reward, label: m.label };
}

// ---------------- Save / Load ----------------
function getStore() {
  try {
    return (typeof localStorage !== 'undefined') ? localStorage : null;
  } catch (e) {
    return null; // origine opaque (ex. test hors origine) : pas de stockage, jeu quand même
  }
}

function saveGame(state) {
  const store = getStore();
  if (!store) return false;
  state.savedAt = Date.now();
  try {
    store.setItem(SAVE_KEY, JSON.stringify(state));
    return true;
  } catch (e) {
    return false;
  }
}

function loadGame() {
  const store = getStore();
  if (!store) return null;
  try {
    const raw = store.getItem(SAVE_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw);
    if (!s || !s.res || !Array.isArray(s.grid) || s.grid.length !== GRID * GRID) return null;
    return migrate(s);
  } catch (e) {
    return null;
  }
}

// Rattrapage hors-ligne : applique les ticks manqués (plafonnés).
function catchUp(state) {
  if (!state.savedAt) return 0;
  const elapsed = Math.floor((Date.now() - state.savedAt) / TICK_MS);
  const n = Math.min(Math.max(elapsed, 0), MAX_CATCHUP_TICKS);
  for (let i = 0; i < n; i++) tick(state);
  return n;
}

// ---------------- Projection isométrique (pures) ----------------
function tileToScreen(col, row, ox, oy) {
  return {
    x: ox + (col - row) * (TILE_W / 2),
    y: oy + (col + row) * (TILE_H / 2),
  };
}

function screenToTile(px, py, ox, oy) {
  const a = (px - ox) / (TILE_W / 2);
  const b = (py - oy) / (TILE_H / 2);
  return { col: Math.round((a + b) / 2), row: Math.round((b - a) / 2) };
}

// ---------------- Rendu navigateur ----------------
function initBrowser() {
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const hudEls = {
    cash: document.getElementById('res-cash'),
    devs: document.getElementById('res-devs'),
    cafe: document.getElementById('res-cafe'),
    code: document.getElementById('res-code'),
    hype: document.getElementById('res-hype'),
  };
  const ageLabel = document.getElementById('age-label');
  const ageUpBtn = document.getElementById('ageup-btn');
  const launchBtn = document.getElementById('launch-btn');
  const buildbar = document.getElementById('buildbar');
  const infoPanel = document.getElementById('info-panel');
  const toasts = document.getElementById('toasts');
  const fxLayer = document.getElementById('fx');
  // P3 : serveurs, missions, MegaCorp, modale de choix
  const hudSrv = document.getElementById('res-srv');
  const maintainBtn = document.getElementById('maintain-btn');
  const missionRows = document.getElementById('mission-rows');
  const rivalLine = document.getElementById('rival-line');
  const choiceModal = document.getElementById('choice-modal');
  const choiceIcon = document.getElementById('choice-icon');
  const choiceText = document.getElementById('choice-text');
  const choiceButtons = document.getElementById('choice-buttons');

  // --- état (save P1 migrée si présente) ---
  let state = loadGame();
  if (state) {
    const n = catchUp(state);
    toast(n > 0
      ? `De retour ! Pendant ton absence : +$${Math.round(n * rates(state).cashRate)} (rattrapage ${n}s)`
      : 'Partie restaurée. L’empire t’attendait.');
  } else {
    state = createState();
    toast('Bienvenue dans ton garage. L’empire commence par une seule tuile. 🚗');
  }

  let selectedType = null;   // type de bâtiment choisi dans la barre
  let selectedTile = -1;     // tuile sélectionnée (bâtiment existant)
  const bubbles = [];        // {text, x, y, t0}
  let lastBubbleAt = 0;

  // --- canvas responsive ---
  let viewW = 0, viewH = 0, dpr = 1, origin = { x: 0, y: 0 };
  function resize() {
    dpr = window.devicePixelRatio || 1;
    viewW = canvas.parentElement.clientWidth;
    viewH = canvas.parentElement.clientHeight;
    canvas.width = Math.round(viewW * dpr);
    canvas.height = Math.round(viewH * dpr);
    canvas.style.width = viewW + 'px';
    canvas.style.height = viewH + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    origin.x = viewW / 2;
    origin.y = viewH / 2 - ((GRID - 1) / 2) * TILE_H;
  }
  window.addEventListener('resize', resize);
  resize();

  // --- helpers dessin ---
  function diamondPath(cx, cy, w, h) {
    ctx.beginPath();
    ctx.moveTo(cx, cy - h / 2);
    ctx.lineTo(cx + w / 2, cy);
    ctx.lineTo(cx, cy + h / 2);
    ctx.lineTo(cx - w / 2, cy);
    ctx.closePath();
  }

  function drawGround(t) {
    for (let row = 0; row < GRID; row++) {
      for (let col = 0; col < GRID; col++) {
        const { x, y } = tileToScreen(col, row, origin.x, origin.y);
        const even = (col + row) % 2 === 0;
        ctx.fillStyle = even ? '#8ed36a' : '#7cc25b';
        diamondPath(x, y, TILE_W, TILE_H);
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.08)';
        ctx.lineWidth = 1;
        ctx.stroke();

        // tuiles visées en mode construction : pulsation
        if (selectedType && !state.grid[row * GRID + col]) {
          const pulse = 0.5 + 0.5 * Math.sin(t / 250);
          ctx.strokeStyle = `rgba(255,255,255,${0.35 + 0.4 * pulse})`;
          ctx.lineWidth = 2 + pulse;
          diamondPath(x, y - 1, TILE_W - 4, TILE_H - 2);
          ctx.stroke();
        }
      }
    }
  }

  function drawBuilding(cell, col, row) {
    const def = BUILD_DEFS[cell.type];
    const { x, y } = tileToScreen(col, row, origin.x, origin.y);
    const h = 12 + Math.min(cell.level, 9) * 5; // hauteur = niveau

    // cube iso : face gauche (sombre), face droite (couleur), dessus (clair)
    ctx.fillStyle = def.dark;
    ctx.beginPath();
    ctx.moveTo(x - TILE_W / 2, y);
    ctx.lineTo(x, y + TILE_H / 2);
    ctx.lineTo(x, y + TILE_H / 2 - h);
    ctx.lineTo(x - TILE_W / 2, y - h);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = def.color;
    ctx.beginPath();
    ctx.moveTo(x + TILE_W / 2, y);
    ctx.lineTo(x, y + TILE_H / 2);
    ctx.lineTo(x, y + TILE_H / 2 - h);
    ctx.lineTo(x + TILE_W / 2, y - h);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = def.light;
    diamondPath(x, y - h, TILE_W, TILE_H);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // petites fenêtres géométriques sur la face droite
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    const rows = Math.min(cell.level, 3);
    for (let i = 0; i < rows; i++) {
      ctx.fillRect(x + 6, y - h + 6 + i * 9, 8, 5);
      ctx.fillRect(x - 14, y - h + 6 + i * 9, 8, 5);
    }

    // props cartoon : une silhouette lisible par type (style Simpsons, contours nets)
    drawProps(cell.type, x, y, h);

    // glyph (texte emoji, pas d'image) + niveau
    ctx.font = '16px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(def.glyph, x, y - h - 10);
    ctx.font = 'bold 10px sans-serif';
    ctx.fillStyle = '#2c3e50';
    ctx.fillText('Nv ' + cell.level, x, y - h + 2);

    // sélection
    if (row * GRID + col === selectedTile) {
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 200);
      ctx.strokeStyle = `rgba(255,255,255,${0.6 + 0.4 * pulse})`;
      ctx.lineWidth = 3;
      diamondPath(x, y + 1, TILE_W + 6, TILE_H + 3);
      ctx.stroke();
    }
  }

  // Props cartoon dessinés au-dessus du cube (une signature visuelle par bâtiment)
  function drawProps(type, x, y, h) {
    const top = y - h; // niveau du toit
    ctx.lineWidth = 1.5;
    if (type === 'machinecafe') {
      // tasse fumante
      ctx.strokeStyle = '#fff'; ctx.fillStyle = '#fff';
      ctx.fillRect(x - 7, top - 10, 12, 8); // corps de tasse
      ctx.beginPath(); ctx.arc(x + 7, top - 6, 3.4, -Math.PI / 2, Math.PI / 2); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      for (let s = 0; s < 2; s++) {
        ctx.beginPath();
        ctx.moveTo(x - 4 + s * 7, top - 12);
        ctx.bezierCurveTo(x - 1 + s * 7, top - 16, x - 7 + s * 7, top - 18, x - 4 + s * 7, top - 22);
        ctx.stroke();
      }
    } else if (type === 'serveur' || type === 'tours') {
      // antenne + diode clignotante
      ctx.strokeStyle = '#2c3e50';
      ctx.beginPath(); ctx.moveTo(x + 10, top); ctx.lineTo(x + 10, top - 14); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + 10, top - 9); ctx.lineTo(x + 16, top - 12); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + 10, top - 9); ctx.lineTo(x + 4, top - 12); ctx.stroke();
      const blink = 0.5 + 0.5 * Math.sin(performance.now() / 300);
      ctx.fillStyle = `rgba(255,80,80,${0.4 + 0.6 * blink})`;
      ctx.beginPath(); ctx.arc(x + 10, top - 15, 2.6, 0, Math.PI * 2); ctx.fill();
    } else if (type === 'garage') {
      // porte sectionnelle + panneau néon
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(x - 13, top - 4 - i * 5); ctx.lineTo(x + 2, top - 4 - i * 5); ctx.stroke(); }
      ctx.fillStyle = '#ffd93d';
      ctx.fillRect(x + 4, top - 12, 26, 8);
      ctx.fillStyle = '#2c3e50'; ctx.font = 'bold 7px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('STARTUP', x + 17, top - 5.5);
    } else if (type === 'foodtruck') {
      // auvent rayé + roue
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(x - 14, top + 2, 4, 0, Math.PI * 2); ctx.fill();
      for (let i = 0; i < 4; i++) { ctx.fillStyle = i % 2 ? '#e74c3c' : '#fff'; ctx.fillRect(x + 2 + i * 5, top - 12, 5, 10); }
    } else if (type === 'bureau') {
      // enseigne lumineuse
      ctx.fillStyle = 'rgba(255,217,61,0.95)';
      ctx.fillRect(x - 16, top - 13, 32, 6);
      ctx.strokeStyle = '#2c3e50'; ctx.strokeRect(x - 16, top - 13, 32, 6);
    } else if (type === 'labo') {
      // fiole + bulles
      ctx.fillStyle = '#7df9ff';
      ctx.beginPath(); ctx.arc(x - 4, top - 8, 4, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(x + 5, top - 12, 2.6, 0, Math.PI * 2); ctx.fill();
    } else if (type === 'comagency') {
      // panneau publicitaire incliné
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.moveTo(x - 14, top); ctx.lineTo(x + 14, top - 8); ctx.lineTo(x + 14, top - 20); ctx.lineTo(x - 14, top - 12); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#e84393'; ctx.font = 'bold 7px sans-serif'; ctx.textAlign = 'center';
      ctx.save(); ctx.translate(x, top - 10); ctx.rotate(-0.28); ctx.fillText('HYPE !', 0, 2); ctx.restore();
    } else if (type === 'gym') {
      // ballon de gym
      ctx.fillStyle = '#d35400';
      ctx.beginPath(); ctx.arc(x - 8, top - 5, 5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.moveTo(x - 13, top - 7); ctx.lineTo(x - 3, top - 3); ctx.stroke();
    }
  }

  function drawBubbles(t) {
    // apparition toutes les ~4 s sur un bâtiment au hasard
    if (t - lastBubbleAt > 4000 && bubbles.length < 2) {
      const occupied = [];
      state.grid.forEach((cell, i) => { if (cell) occupied.push(i); });
      if (occupied.length) {
        const idx = occupied[Math.floor(Math.random() * occupied.length)];
        const col = idx % GRID, row = Math.floor(idx / GRID);
        const p = tileToScreen(col, row, origin.x, origin.y);
        const cell = state.grid[idx];
        const h = 12 + Math.min(cell.level, 9) * 5;
        bubbles.push({
          text: BUBBLES[Math.floor(Math.random() * BUBBLES.length)],
          x: p.x, y: p.y - h - 34, t0: t,
        });
        lastBubbleAt = t;
      }
    }
    ctx.font = 'bold 11px sans-serif';
    for (let i = bubbles.length - 1; i >= 0; i--) {
      const b = bubbles[i];
      const age = t - b.t0;
      if (age > 3200) { bubbles.splice(i, 1); continue; }
      const alpha = age > 2700 ? 1 - (age - 2700) / 500 : 1;
      const w = ctx.measureText(b.text).width + 16;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#2c3e50';
      ctx.lineWidth = 1.5;
      roundRect(b.x - w / 2, b.y - 12, w, 22, 8);
      ctx.fill(); ctx.stroke();
      // petite queue de bulle
      ctx.beginPath();
      ctx.moveTo(b.x - 4, b.y + 10);
      ctx.lineTo(b.x + 4, b.y + 10);
      ctx.lineTo(b.x, b.y + 17);
      ctx.closePath();
      ctx.fillStyle = '#ffffff';
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#2c3e50';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.text, b.x, b.y);
      ctx.globalAlpha = 1;
    }
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function render(t) {
    ctx.clearRect(0, 0, viewW, viewH);
    // fond ciel cartoon
    const grad = ctx.createLinearGradient(0, 0, 0, viewH);
    grad.addColorStop(0, '#6c5ce7');
    grad.addColorStop(1, '#4834d4');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, viewW, viewH);

    drawGround(t);
    // painter's algorithm : du fond vers l'avant
    const cells = [];
    state.grid.forEach((cell, i) => { if (cell) cells.push(i); });
    cells.sort((a, b) => (a % GRID + Math.floor(a / GRID)) - (b % GRID + Math.floor(b / GRID)));
    for (const i of cells) drawBuilding(state.grid[i], i % GRID, Math.floor(i / GRID));
    drawBubbles(t);
    requestAnimationFrame(render);
  }
  requestAnimationFrame(render);

  // --- HUD ---
  function fmt(n) {
    return n >= 1000 ? (n / 1000).toFixed(1) + 'k' : Math.floor(n).toString();
  }
  function updateHUD() {
    const r = rates(state);
    hudEls.cash.innerHTML = `💰 <b>$${fmt(state.res.cash)}</b> <small>${r.netCashRate >= 0 ? '+' : ''}${r.netCashRate.toFixed(1)}/s</small>`;
    hudEls.devs.innerHTML = `👩‍💻 <b>${fmt(state.res.devs)}</b> <small>−$${r.salary.toFixed(2)}/s sal.</small>`;
    hudEls.cafe.innerHTML = `☕ <b>${fmt(state.res.cafe)}</b> <small>${r.cafeRate >= 0 ? '+' : ''}${r.cafeRate.toFixed(1)}/s</small>`;
    hudEls.code.innerHTML = `🧠 <b>${fmt(state.res.code)}</b> <small>+${r.codeRate.toFixed(2)}/s</small>`;
    hudEls.hype.innerHTML = `🔥 <b>${fmt(state.res.hype)}</b> <small>+${r.hypeRate.toFixed(1)}/s</small>`;
    if (r.burnout) hudEls.cafe.classList.add('burnout');
    else hudEls.cafe.classList.remove('burnout');
    // P3 : santé des serveurs + bouton maintenance
    if (levelsOf(state, 'serveur') > 0) {
      const h = state.serverHealth || 0;
      hudSrv.innerHTML = `🖥️ <b>${Math.round(h)}%</b> <small>${h <= 0 ? 'PANNE' : (h < 30 ? 'dégrade' : 'santé')}</small>`;
      hudSrv.classList.toggle('srv-warn', h > 0 && h < 30);
      hudSrv.classList.toggle('srv-dead', h <= 0);
      maintainBtn.classList.remove('hidden');
      maintainBtn.disabled = !((state.serverHealth || 0) < 100 && state.res.cafe >= MAINTAIN_COST_CAFE);
      maintainBtn.textContent = `🔧 Maintenir — ☕${MAINTAIN_COST_CAFE}`;
    } else {
      hudSrv.innerHTML = '🖥️ <b>—</b> <small>aucun serveur</small>';
      hudSrv.classList.remove('srv-warn', 'srv-dead');
      maintainBtn.classList.add('hidden');
    }
    updateBarAffordability();
    updateAgeUI();
    updateLaunchBtn();
    renderMissions();
  }

  // --- barre de construction (avec verrous d'âge) ---
  function renderBar() {
    buildbar.innerHTML = '';
    for (const [type, def] of Object.entries(BUILD_DEFS)) {
      const btn = document.createElement('button');
      btn.className = 'build-btn';
      btn.dataset.type = type;
      const cost = costOf(type, 0, state);
      const locked = def.age > state.age;
      if (locked) {
        btn.classList.add('locked');
        btn.disabled = true;
        const ageDef = AGES[def.age];
        btn.innerHTML = `<span class="glyph">🔒</span><span class="name">${def.label}</span><span class="cost">Âge ${ageDef.label}</span>`;
        btn.title = `Débloqué à l'âge ${ageDef.label} — ${def.blurb}`;
      } else {
        btn.innerHTML = `<span class="glyph">${def.glyph}</span><span class="name">${def.label}</span><span class="cost">$${cost.cash}</span>`;
        btn.title = def.blurb + ' — ' + def.fx;
        btn.addEventListener('click', () => {
          selectedType = (selectedType === type) ? null : type;
          selectedTile = -1;
          hideInfo();
          renderBar();
          toast(selectedType ? `Choisis une tuile libre pour : ${def.label}` : 'Mode construction annulé');
        });
      }
      if (selectedType === type) btn.classList.add('selected');
      buildbar.appendChild(btn);
    }
    updateBarAffordability();
  }

  function updateBarAffordability() {
    for (const btn of buildbar.querySelectorAll('.build-btn:not(.locked)')) {
      const cost = costOf(btn.dataset.type, 0, state);
      btn.classList.toggle('poor', !canAfford(state, cost));
    }
  }

  // --- tech-tree : barre d'âge ---
  function updateAgeUI() {
    const cur = AGES[state.age];
    ageLabel.innerHTML = `${cur.glyph} ${cur.label}`;
    const c = canAgeUp(state);
    if (!c.next) { ageUpBtn.classList.add('hidden'); return; }
    ageUpBtn.classList.remove('hidden');
    if (c.ok) {
      ageUpBtn.disabled = false;
      ageUpBtn.classList.add('ready');
      ageUpBtn.textContent = `⬆️ ${c.next.glyph} ${c.next.label} — $${c.next.pay}`;
      ageUpBtn.title = c.next.desc;
    } else {
      ageUpBtn.disabled = true;
      ageUpBtn.classList.remove('ready');
      ageUpBtn.textContent = `⬆️ ${c.next.glyph} ${c.next.label} · ${c.missing.join(' · ')}`;
      ageUpBtn.title = c.next.desc;
    }
  }

  ageUpBtn.addEventListener('click', () => {
    const c = canAgeUp(state);
    const r = ageUp(state);
    if (r.ok) {
      toast(`${AGES[r.age].glyph} Bienvenue dans l'âge ${r.label} ! ${AGES[r.age].desc}`);
      renderBar();
    } else if (r.reason === 'poor') {
      toast(`Pas encore pour l'âge ${c.next.label} : il manque ${r.missing.join(' + ')}. 💪`);
    }
    updateHUD();
  });

  // --- lancements produit ---
  function updateLaunchBtn() {
    const cost = launchCost(state);
    const ok = state.res.code >= cost.code && state.res.hype >= cost.hype;
    launchBtn.innerHTML = `🚀 Lancer un produit<br><small>🧠 ${cost.code} · 🔥 ${cost.hype}</small>`;
    launchBtn.classList.toggle('ready', ok);
    launchBtn.disabled = !ok;
    launchBtn.title = 'Dépense du code et de la hype → retour cash massif. Le rêve, en un bouton.';
  }

  launchBtn.addEventListener('click', () => {
    const r = launchProduct(state);
    if (r.ok) {
      toast(`🚀 « ${r.name} » est lancé ! +$${r.payout} sur le compte. 🤑`, 'launch');
      launchFx();
    } else {
      toast(`Carburant insuffisant : il faut 🧠 ${r.cost.code} et 🔥 ${r.cost.hype}. Les devs retournent poster sur LinkedIn. 📱`, 'event');
    }
    updateHUD();
  });

  // pluie d'emojis pour le lancement (CSS pur, pas d'image)
  function launchFx() {
    if (!fxLayer) return;
    fxLayer.innerHTML = '';
    const emojis = ['🚀', '💰', '🔥', '✨', '🎉', '💵'];
    for (let i = 0; i < 16; i++) {
      const s = document.createElement('span');
      s.className = 'fx-piece';
      s.textContent = emojis[Math.floor(Math.random() * emojis.length)];
      s.style.left = (5 + Math.random() * 90) + '%';
      s.style.animationDelay = (Math.random() * 0.6) + 's';
      s.style.fontSize = (18 + Math.random() * 22) + 'px';
      fxLayer.appendChild(s);
    }
    fxLayer.classList.add('active');
    setTimeout(() => { fxLayer.classList.remove('active'); fxLayer.innerHTML = ''; }, 2400);
  }

  // --- panneau info / upgrade ---
  function showInfo(tileIndex) {
    const cell = state.grid[tileIndex];
    const def = BUILD_DEFS[cell.type];
    const cost = costOf(cell.type, cell.level, state);
    infoPanel.innerHTML = `
      <div class="info-head">${def.glyph} ${def.label} — Niveau ${cell.level}</div>
      <div class="info-blurb">“${def.blurb}”</div>
      <div class="info-fx">${def.fx} · effet cumulé x${cell.level}</div>`;
    const up = document.createElement('button');
    up.className = 'upgrade-btn';
    up.textContent = `⬆️ Améliorer — $${cost.cash}`;
    up.addEventListener('click', () => {
      const res = upgradeBuilding(state, tileIndex);
      if (res.ok) toast(`${def.label} passé au niveau ${cell.level}. Le boss est fier. 💪`);
      else toast(`Pas assez de cash ($${res.cost.cash} requis). Va vendre du rêve. 💸`);
      updateHUD();
      showInfo(tileIndex);
    });
    infoPanel.appendChild(up);
    // P3 : panneau serveur — santé + maintenance au café
    if (cell.type === 'serveur') {
      const h = Math.round(state.serverHealth || 0);
      const srvLine = document.createElement('div');
      srvLine.className = 'info-srv';
      srvLine.textContent = `🖥️ Santé des serveurs : ${h}% ${h <= 0 ? '— PANNE TOTALE' : (h < 30 ? '— production /2' : '')}`;
      infoPanel.appendChild(srvLine);
      const mBtn = document.createElement('button');
      mBtn.className = 'upgrade-btn maintain';
      mBtn.textContent = `🔧 Maintenir — ☕${MAINTAIN_COST_CAFE}`;
      mBtn.addEventListener('click', () => {
        const res = maintainServers(state);
        if (res.ok) toast(`🔧 Serveurs entretenus : ${Math.round(res.health)}% de santé. Le café fait des miracles. ☕`);
        else if (res.reason === 'poor') toast(`Il faut ☕${MAINTAIN_COST_CAFE} pour la maintenance. La machine à café est en grève. ☠️`, 'event');
        else toast('Serveurs déjà en pleine forme. 💪');
        updateHUD();
        showInfo(tileIndex);
      });
      infoPanel.appendChild(mBtn);
    }
    const close = document.createElement('button');
    close.className = 'close-btn';
    close.textContent = '✕';
    close.addEventListener('click', () => { selectedTile = -1; hideInfo(); });
    infoPanel.appendChild(close);
    infoPanel.classList.remove('hidden');
  }
  function hideInfo() { infoPanel.classList.add('hidden'); }

  // --- toasts ---
  function toast(msg, cls) {
    const el = document.createElement('div');
    el.className = 'toast' + (cls ? ' ' + cls : '');
    el.textContent = msg;
    toasts.appendChild(el);
    setTimeout(() => el.remove(), 4200);
  }

  // --- input : tap pour construire / sélectionner ---
  canvas.addEventListener('pointerdown', (ev) => {
    const rect = canvas.getBoundingClientRect();
    const px = ev.clientX - rect.left;
    const py = ev.clientY - rect.top;
    const { col, row } = screenToTile(px, py, origin.x, origin.y);
    if (col < 0 || col >= GRID || row < 0 || row >= GRID) {
      selectedTile = -1; hideInfo();
      return;
    }
    const idx = row * GRID + col;
    const cell = state.grid[idx];
    if (cell) {
      // bâtiment existant : sélection + upgrade (+ mini-maintenance serveur)
      selectedTile = idx;
      if (cell.type === 'serveur' && !selectedType) {
        const healed = tapHealServer(state);
        if (healed.ok) toast(`🔧 Coup de tournevis : santé serveurs ${Math.round(healed.health)}% (+${TAP_HEAL}%)`);
      }
      showInfo(idx);
    } else if (selectedType) {
      const res = buildBuilding(state, idx, selectedType);
      if (res.ok) {
        const def = BUILD_DEFS[selectedType];
        toast(`${def.glyph} ${def.label} construit ! “${def.blurb}”`);
      } else if (res.reason === 'poor') {
        toast(`Il te manque du cash ($${res.cost.cash} requis). Le ramen à $1 attendra. 🍜`);
      } else if (res.reason === 'locked') {
        toast(`🔒 ${BUILD_DEFS[selectedType].label} : débloqué à l'âge ${AGES[res.needAge].label}. Monte d'abord en gamme !`);
      }
      updateHUD();
      if (res.ok) showInfo(idx);
    } else {
      selectedTile = -1;
      hideInfo();
      toast('Choisis d’abord un bâtiment dans la barre du bas 👇');
    }
  });

  // --- P3 : objectifs du jour + rival MegaCorp ---
  function rewardText(reward) {
    const parts = [];
    if (reward.cash) parts.push(`$${reward.cash}`);
    if (reward.hype) parts.push(`🔥${reward.hype}`);
    return parts.join(' ');
  }

  function renderMissions() {
    const missions = dailyMissions(state);
    missionRows.innerHTML = '';
    missions.forEach((m, slot) => {
      const row = document.createElement('div');
      row.className = 'mission-row' + (m.done ? ' done' : '') + (m.claimed ? ' claimed' : '');
      const label = document.createElement('span');
      label.className = 'mission-label';
      label.textContent = `${m.claimed ? '✅' : (m.done ? '🎁' : '◻️')} ${m.label} (${Math.min(m.progress, m.target)}/${m.target})`;
      row.appendChild(label);
      if (m.done && !m.claimed) {
        const btn = document.createElement('button');
        btn.className = 'claim-btn';
        btn.textContent = 'Réclamer ' + rewardText(m.def.reward);
        btn.addEventListener('click', () => {
          const res = claimMission(state, slot);
          if (res.ok) toast(`🎯 Mission accomplie : ${res.label} → +$${res.reward.cash || 0} 🔥+${res.reward.hype || 0}`, 'launch');
          updateHUD();
        });
        row.appendChild(btn);
      }
      missionRows.appendChild(row);
    });
    rivalLine.textContent = `🏢 MegaCorp : $${fmt(state.rival ? state.rival.score : 0)} vs toi $${fmt(state.payoutSum || 0)}`;
  }

  maintainBtn.addEventListener('click', () => {
    const res = maintainServers(state);
    if (res.ok) toast(`🔧 Serveurs entretenus : ${Math.round(res.health)}% de santé. Le café fait des miracles. ☕`);
    else if (res.reason === 'poor') toast(`Il faut ☕${MAINTAIN_COST_CAFE} pour la maintenance. La machine à café est en grève. ☠️`, 'event');
    else if (res.reason === 'full') toast('Serveurs déjà en pleine forme. 💪');
    updateHUD();
  });

  // --- P3 : modale d'événement à choix (2 options, effets appliqués) ---
  function openChoice(evt) {
    choiceIcon.textContent = evt.icon;
    choiceText.textContent = evt.text;
    choiceButtons.innerHTML = '';
    evt.options.forEach((opt, i) => {
      const b = document.createElement('button');
      b.className = 'choice-btn';
      b.textContent = opt.label;
      b.title = opt.result;
      b.addEventListener('click', () => {
        const chosen = resolveChoice(state, evt, i);
        if (chosen) toast(`${evt.icon} ${chosen.result}`, 'event');
        choiceModal.classList.add('hidden');
        updateHUD();
      });
      choiceButtons.appendChild(b);
    });
    choiceModal.classList.remove('hidden');
  }

  // --- boucle de tick (1 s) + événements + autosave ---
  setInterval(() => {
    const r = tick(state);
    (r.events || []).forEach((ev) => toast(`👋 ${ev.name} est parti rejoindre une licorne 🦄`, 'event'));
    if (r.rivalBuy) {
      toast(`😱 MegaCorp a racheté ton ${r.rivalBuy.label} ! Lance des produits pour creuser l'écart.`, 'event');
    }
    const evt = maybeEvent(state);
    if (evt) {
      if (evt.options) openChoice(evt);
      else toast(`${evt.icon} ${evt.text}`, 'event');
    }
    if (state.tickCount % 5 === 0) saveGame(state);
    updateHUD();
    if (selectedTile >= 0 && state.grid[selectedTile]) showInfo(selectedTile);
  }, TICK_MS);

  // sauvegarde à la fermeture
  window.addEventListener('beforeunload', () => saveGame(state));

  renderBar();
  updateHUD();
}

// ---------------- Démarrage ----------------
if (typeof document !== 'undefined') {
  initBrowser();
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    GRID, TILE_W, TILE_H, TICK_MS, BUILD_DEFS, BUBBLES, AGES, EVENTS, LAUNCH_NAMES,
    EVENT_CHANCE, EVENT_COOLDOWN_TICKS,
    createState, migrate, levelsOf, costOf, canAfford, rates, tick,
    buildBuilding, upgradeBuilding,
    launchCost, launchProduct, canAgeUp, ageUp,
    maybeEvent, applyEvent,
    saveGame, loadGame, catchUp,
    tileToScreen, screenToTile,
    // P3
    SALARY_PER_DEV, QUIT_EVERY_TICKS, SERVER_DEGRADE_PER_TICK, SERVER_SOFT_PCT,
    SERVER_SOFT_MULT, MAINTAIN_COST_CAFE, MAINTAIN_HEAL, TAP_HEAL,
    GLOBAL_COST_MULT, RIVAL_RATE, RIVAL_BUY_COOLDOWN, DEV_NAMES, MISSION_POOL,
    typeCap, cappedLevels, maintainServers, tapHealServer, resolveChoice,
    rivalTurn, todayStr, seedFromString, mulberry32, pickDailyIndices,
    rolloverDaily, dailyMissions, claimMission,
  };
}
