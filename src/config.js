// Despise Reborn: game data. Sins, stats, weapons, spells and NPC encounters.
// Everything here is plain data, so the game can be tuned without touching code.

export const CELL = 2;          // size of one map cell in world units
export const WALL_H = 3;        // base wall height

// ---------- The seven sins: one floor each, Sloth at the top, Pride (the kingdom) at the bottom ----------
// colors: fog, sky light, ground light, wall, floor, grass hue (0-1), accent (glowing things)
// mobs: [swarm, grunt, brute] as { name, shape, color, eye }
export const SINS = [
  {
    id: 'sloth', name: 'Sloth', place: 'The Fogbound Hollow', element: 'time',
    fog: 0x141a18, fogNear: 10, fogFar: 30, sky: 0xc4d2cc, ground: 0x2a3028, wall: 0x8a9090, floor: 0x5a5e5a, grassHue: 0.3, grassSat: 0.32,
    accent: [1.4, 1.9, 2.8], outdoor: 0.75, trees: ['dead', 'round', 'willow'], props: ['bones', 'lantern', 'rock', 'web', 'stump'],
    decor: ['log', 'reeds', 'pond', 'stump', 'rock', 'web', 'tent', 'sleeper', 'mushroom', 'bush'], decorDensity: 0.16, mist: true,
    mobs: [
      { name: 'Drifter', shape: 'orb', color: 0x8a96b8, eye: [1.6, 2.2, 3.4] },
      { name: 'Sleeper', shape: 'robe', color: 0x6a7088, eye: [2.2, 2.6, 3.6] },
      { name: 'Stone Idler', shape: 'robe', color: 0x585c6c, eye: [2.6, 2.8, 3.4] },
    ],
    boss: { name: 'Acedia, the Unwaking', shape: 'robe', color: 0x7a80a0, eye: [2.4, 3, 4.4] },
  },
  {
    id: 'gluttony', name: 'Gluttony', place: 'The Rotting Sewers', element: 'void',
    fog: 0x141c0c, fogNear: 14, fogFar: 36, sky: 0xc8d8a0, ground: 0x3a3a20, wall: 0x6a7050, floor: 0x585e40, grassHue: 0.2, grassSat: 0.55,
    accent: [2.0, 2.8, 0.6], outdoor: 0.3, trees: ['dead'], props: ['barrel', 'bones', 'mushroom'],
    decor: ['barrel','bones','mushroom','pond','log'], decorDensity: 0.06,
    mobs: [
      { name: 'Sewer Rat', shape: 'rat', color: 0x6a5a48, eye: [3.4, 1.2, 0.6] },
      { name: 'Glutton', shape: 'robe', color: 0x7a7040, eye: [3, 2.6, 0.5] },
      { name: 'Bloated One', shape: 'robe', color: 0x6a7a30, eye: [2.4, 3.2, 0.4] },
    ],
    boss: { name: 'Gorvan, the Endless Maw', shape: 'robe', color: 0x8a8a30, eye: [3.4, 3.4, 0.4] },
  },
  {
    id: 'lust', name: 'Lust', place: 'The Velvet Gallery', element: 'mind',
    fog: 0x22101e, fogNear: 16, fogFar: 40, sky: 0xf0c8e8, ground: 0x3a2034, wall: 0xb08aa8, floor: 0x7a5a72, grassHue: 0.88, grassSat: 0.45,
    accent: [3.0, 1.2, 2.4], outdoor: 0.35, trees: ['round'], props: ['statue', 'lantern', 'banner'],
    decor: ['statue','bush','banner','pond'], decorDensity: 0.06,
    mobs: [
      { name: 'Siren', shape: 'orb', color: 0xd890c8, eye: [3.4, 1.4, 2.8], ranged: true },
      { name: 'Charmer', shape: 'robe', color: 0x9a5a8a, eye: [3.4, 1.2, 2.4] },
      { name: 'Velvet Brute', shape: 'robe', color: 0x6a2a5a, eye: [3.6, 1.0, 2.0] },
    ],
    boss: { name: 'Lady Venna of the Gallery', shape: 'robe', color: 0xc070b0, eye: [4, 1.4, 3.4] },
  },
  {
    id: 'envy', name: 'Envy', place: 'The Serpent Gardens', element: 'mimic',
    fog: 0x0c1c14, fogNear: 16, fogFar: 40, sky: 0xb8f0c8, ground: 0x203a28, wall: 0x5a8a68, floor: 0x40604a, grassHue: 0.36, grassSat: 0.6,
    accent: [0.6, 3.2, 1.4], outdoor: 0.65, trees: ['round', 'pine'], props: ['rock', 'statue', 'bush'],
    decor: ['bush','rock','statue','pond','stump'], decorDensity: 0.06,
    mobs: [
      { name: 'Serpent', shape: 'rat', color: 0x4a8a50, eye: [1.0, 3.6, 1.2] },
      { name: 'Copycat', shape: 'robe', color: 0x3a6a48, eye: [1.2, 3.4, 1.6] },
      { name: 'Coil Brute', shape: 'robe', color: 0x2a5a38, eye: [1.4, 3.6, 1.0] },
    ],
    boss: { name: 'Ophis, Who Wants', shape: 'robe', color: 0x40a060, eye: [1.4, 4, 1.4] },
  },
  {
    id: 'greed', name: 'Greed', place: 'The Gilded Mines', element: 'gravity',
    fog: 0x1c1408, fogNear: 14, fogFar: 36, sky: 0xffe0a0, ground: 0x3a2c18, wall: 0x9a8050, floor: 0x6a5838, grassHue: 0.12, grassSat: 0.55,
    accent: [3.4, 2.4, 0.6], outdoor: 0.3, trees: ['pine'], props: ['crate', 'barrel', 'gold'],
    decor: ['crate','barrel','gold','rock'], decorDensity: 0.06,
    mobs: [
      { name: 'Goblin', shape: 'imp', color: 0x6a8a3a, eye: [3.6, 2.8, 0.4] },
      { name: 'Mimic', shape: 'chest', color: 0x8a6a30, eye: [3.6, 0.8, 0.4] },
      { name: 'Vault Golem', shape: 'robe', color: 0x8a7a50, eye: [3.6, 2.6, 0.6] },
    ],
    boss: { name: 'Baron Aurum', shape: 'robe', color: 0xc8a040, eye: [4, 3, 0.6] },
  },
  {
    id: 'wrath', name: 'Wrath', place: 'The Ashen Front', element: 'fire',
    fog: 0x200a04, fogNear: 14, fogFar: 36, sky: 0xffb890, ground: 0x3a1a10, wall: 0x6a4038, floor: 0x4a3028, grassHue: 0.06, grassSat: 0.5,
    accent: [3.8, 1.4, 0.3], outdoor: 0.5, trees: ['dead'], props: ['rock', 'bones', 'ember'],
    decor: ['rock','bones','ember','stump','log'], decorDensity: 0.06,
    mobs: [
      { name: 'Ash Spirit', shape: 'orb', color: 0xc85a30, eye: [4, 1.6, 0.3] },
      { name: 'Berserker', shape: 'robe', color: 0x7a3028, eye: [4, 1.0, 0.3] },
      { name: 'Ember Brute', shape: 'robe', color: 0x5a2a20, eye: [4, 2.0, 0.4] },
    ],
    boss: { name: 'Ignar, the Seething', shape: 'robe', color: 0xb04020, eye: [4.4, 1.8, 0.3] },
  },
  {
    id: 'pride', name: 'Pride', place: 'The Kingdom', element: 'light',
    fog: 0x1a1a24, fogNear: 18, fogFar: 46, sky: 0xffffff, ground: 0x6a6460, wall: 0xe8e4d8, floor: 0xb8b2a4, grassHue: 0.3, grassSat: 0.5,
    accent: [3.4, 3.2, 2.2], outdoor: 0.45, trees: ['round', 'pine'], props: ['statue', 'banner', 'gold'],
    decor: ['statue','bush','banner','pond','rock'], decorDensity: 0.06,
    mobs: [
      { name: 'Cherub', shape: 'orb', color: 0xf0e8d0, eye: [3.6, 3.4, 2.4] },
      { name: 'Living Statue', shape: 'statue', color: 0xe0dcd0, eye: [3.6, 3.2, 1.6] },
      { name: 'Royal Guard', shape: 'robe', color: 0x3a4a8a, eye: [3.4, 3.2, 2.0] },
    ],
    boss: { name: 'King Aurel the Undying', shape: 'robe', color: 0xd8c070, eye: [4.4, 4.2, 3.0], king: true },
  },
];

// ---------- Spells (Q). They come from sinning; right click is always block ----------
export const SPELLS = {
  time:    { name: 'Stillness',    icon: '◷', mana: 30, cd: 6,   sin: 'sloth',    desc: 'Slows every enemy nearby.' },
  void:    { name: 'Void Maw',     icon: '●', mana: 35, cd: 5,   sin: 'gluttony', desc: 'A black hole that pulls in and devours.' },
  mind:    { name: 'Enthrall',     icon: '♥', mana: 30, cd: 6,   sin: 'lust',     desc: 'Charms an enemy to fight for you.' },
  mimic:   { name: 'Mirror Self',  icon: '◊', mana: 25, cd: 6,   sin: 'envy',     desc: 'A decoy of you that draws attacks, then bursts.' },
  gravity: { name: 'Gravity Well', icon: '⊕', mana: 25, cd: 4,   sin: 'greed',    desc: 'Drags enemies together and slams them down.' },
  fire:    { name: 'Fire Ring',    icon: '✶', mana: 30, cd: 3,   sin: 'wrath',    desc: 'A ring of fire bursts out around you.' },
  light:   { name: 'Judgement',    icon: '✚', mana: 25, cd: 2.5, sin: 'pride',    desc: 'A lance of light along your aim.' },
};

// ---------- Weapons. Two-handed ones replace the shield with their own art ----------
export const WEAPONS = {
  sword:     { name: 'Knight\'s Sword', twoHanded: false, dmg: 10, cd: 0.2, range: 2.0, arc: 2.2, desc: 'Sword and shield. Reliable.' },
  hooked:    { name: 'Hooked Swords', twoHanded: true, dmg: 8, cd: 0.14, range: 2.1, arc: 2.4, needs: ['envy', 'greed'], art: 'Hook Pull', desc: 'Fast twin blades. Right click hooks an enemy to you.' },
  hammer:    { name: 'Great Hammer', twoHanded: true, dmg: 24, cd: 0.45, range: 2.6, arc: 3.0, needs: ['wrath', 'pride'], art: 'Earthbreaker', desc: 'Slow, crushing. Right click slams the ground.' },
  whip:      { name: 'Kusarigama', twoHanded: true, dmg: 10, cd: 0.22, range: 3.8, arc: 1.2, needs: ['gluttony', 'lust'], art: 'Reaping Spin', desc: 'Long reach. Right click spins the chain around you.' },
  oathblade: { name: 'The Oathblade', twoHanded: true, dmg: 18, cd: 0.22, range: 2.8, arc: 2.8, needs: ['sloth', 'gluttony', 'lust', 'envy', 'greed', 'wrath', 'pride'], art: 'Absolution', desc: 'Earned by sparing every sin. Right click sends a holy wave.' },
};

// ---------- The six stats, bought from the Trader between runs ----------
export const STATS = [
  { id: 'vigor',     name: 'Vigor',        desc: '+20 max health' },
  { id: 'endurance', name: 'Endurance',    desc: 'More dash charges, faster recharge' },
  { id: 'strength',  name: 'Strength',     desc: '+12% weapon damage' },
  { id: 'luck',      name: 'Luck',         desc: 'More shards from enemies' },
  { id: 'mind',      name: 'Mind',         desc: '+10 max mana' },
  { id: 'intel',     name: 'Intelligence', desc: '+12% spell damage' },
];
export const STAT_MAX = 10;
export const statCost = lvl => 12 + lvl * 10;

// ---------- Random NPC encounters, two per sin ----------
// Each option: sin points gained (magic of this floor's sin), faction ('kingdom' or 'rebels'),
// and an immediate effect: shards, heal (fraction of max HP), mana.
export const ENCOUNTERS = {
  sloth: [
    { who: 'A wounded scout', text: 'A rebel scout lies bleeding in the fog. "Royal hounds are close. Hide me... please."',
      options: [
        { label: 'Walk on. Not your fight.', sin: 1, faction: 'kingdom', result: 'You leave them to the hounds. The fog feels lighter on your shoulders.' },
        { label: 'Drag them into cover', faction: 'rebels', heal: -0.1, result: 'Your arms burn, but the scout lives. "The Rebels won\'t forget."' },
      ] },
    { who: 'A dozing sentry', text: 'A royal sentry snores at his post while the bell he should ring hangs silent.',
      options: [
        { label: 'Sit down and rest beside him', sin: 1, faction: 'kingdom', heal: 0.35, result: 'You sleep. Somewhere, a village burns without warning.' },
        { label: 'Ring the bell yourself', faction: 'rebels', shards: 4, result: 'Lights wake across the hollow. A grateful villager presses shards into your hand.' },
      ] },
  ],
  gluttony: [
    { who: 'A hoarder', text: 'A fat merchant guards sacks of grain while beggars starve outside his gate. "Help me keep them out and you can eat your fill."',
      options: [
        { label: 'Eat, and keep them out', sin: 1, faction: 'kingdom', heal: 0.5, result: 'You feast. The beggars\' cries fade behind the gate.' },
        { label: 'Open the gate', faction: 'rebels', shards: 3, result: 'The crowd surges in. One of them slips you shards and a rebel token.' },
      ] },
    { who: 'A sewer alchemist', text: '"Rot-wine, friend. One sip and you won\'t feel a thing for hours. Two sips and you won\'t feel anything ever again."',
      options: [
        { label: 'Drink deep', sin: 1, faction: 'rebels', mana: 40, result: 'The world tilts. Power floods in on a sour tide.' },
        { label: 'Refuse and report him', faction: 'kingdom', shards: 4, result: 'A royal patrol hauls him off and pays you for the tip.' },
      ] },
  ],
  lust: [
    { who: 'A gallery curator', text: 'The curator shows you a captive singer in a gilded cage. "Name your price. She\'s yours to own."',
      options: [
        { label: 'Buy her as your property', sin: 1, faction: 'kingdom', result: 'Her song is yours now. It is a very sad song.' },
        { label: 'Smash the cage', faction: 'rebels', heal: -0.1, result: 'Glass cuts your hands. She flees into the dark, humming a rebel tune.' },
      ] },
    { who: 'A noble\'s steward', text: '"My lord can make you a captain. He only asks that you lend him your... complete obedience. Tonight."',
      options: [
        { label: 'Use the noble, then discard him', sin: 1, faction: 'rebels', shards: 6, result: 'You take his favour and his purse, and leave him wanting.' },
        { label: 'Decline politely', faction: 'kingdom', result: 'The steward bows. "The Crown remembers manners."' },
      ] },
  ],
  envy: [
    { who: 'A rival knight', text: 'A decorated knight brags about the medal you were promised. His armour is unlocked and unguarded.',
      options: [
        { label: 'Sabotage his armour', sin: 1, faction: 'rebels', result: 'Tomorrow his straps will fail. The medal will be yours.' },
        { label: 'Let him have his glory', faction: 'kingdom', heal: 0.2, result: 'You let it go. It feels oddly like a weight lifted.' },
      ] },
    { who: 'A frightened clerk', text: '"Someone has to hang for the missing tax silver. Help me frame the rebel cobbler, and you\'ll share the reward."',
      options: [
        { label: 'Plant the evidence', sin: 1, faction: 'kingdom', shards: 5, result: 'The cobbler is dragged away, shouting. The silver is warm in your palm.' },
        { label: 'Warn the cobbler', faction: 'rebels', result: 'He escapes through the gardens and whispers your name to the Rebels.' },
      ] },
  ],
  greed: [
    { who: 'A slaver', text: 'A slaver drives chained miners deeper. "Help me deliver them and I\'ll split the Crown\'s pay."',
      options: [
        { label: 'Take the gold', sin: 1, faction: 'kingdom', shards: 8, result: 'The chains rattle on into the dark. Your purse is heavy.' },
        { label: 'Break the chains', faction: 'rebels', heal: -0.15, result: 'The slaver fights, then flees. The miners take up picks beside the Rebels.' },
      ] },
    { who: 'A sick child', text: 'A feverish child clutches a vial of medicine worth a fortune on the black market.',
      options: [
        { label: 'Take the vial', sin: 1, faction: 'rebels', shards: 7, result: 'The child is too weak to hold on. The fence pays well.' },
        { label: 'Give them your own rations', faction: 'kingdom', heal: -0.1, mana: 20, result: 'A royal healer passing by thanks you and blesses your mind.' },
      ] },
  ],
  wrath: [
    { who: 'A captured deserter', text: 'The deserter who left your old squad to die kneels in the ash. No one would ever know.',
      options: [
        { label: 'Take your revenge', sin: 1, faction: 'kingdom', result: 'It is done in a red moment. The Crown calls it justice.' },
        { label: 'Let him go', faction: 'rebels', heal: 0.25, result: 'He weeps and runs to the Rebel lines. Your hands stop shaking.' },
      ] },
    { who: 'A mocking soldier', text: 'A drunk soldier spits at your feet and insults your dead. Your vision goes red.',
      options: [
        { label: 'Beat him senseless', sin: 1, faction: 'rebels', mana: 30, result: 'You don\'t stop when you should. The fire in you roars.' },
        { label: 'Walk away', faction: 'kingdom', shards: 3, result: 'His captain apologises and pays for his insolence.' },
      ] },
  ],
  pride: [
    { who: 'The royal herald', text: '"The bridge ahead is cracked, but a hero like you would never take the long way, would you? The crowd is watching."',
      options: [
        { label: 'Lead them across', sin: 1, faction: 'kingdom', shards: 6, result: 'You cross to cheers. Behind you, the bridge gives way under the crowd.' },
        { label: 'Take the long way', faction: 'rebels', heal: 0.2, result: 'They call you a coward. Everyone lives.' },
      ] },
    { who: 'A palace guard', text: '"The King asks you to ignore the screams from the lower vaults. Loyal heroes don\'t ask questions."',
      options: [
        { label: 'Ignore them. You are loyal.', sin: 1, faction: 'kingdom', mana: 30, result: 'You stand tall in the King\'s favour. The screams stop eventually.' },
        { label: 'Open the vaults', faction: 'rebels', result: 'Prisoners spill out, rebels among them. The guard calls you a traitor.' },
      ] },
  ],
};

// ---------- What the Jester says at camp ----------
export const JESTER_LINES = [
  'Seven sins, seven doors, one old king who refuses to die. Funny, isn\'t it?',
  'Magic is bought, little knight. The price is always someone else.',
  'The King has lived a hundred years. Ask yourself what he paid for each one.',
  'Spare a sin and you master it. Kill it and it masters you. Ha! Or was it the other way?',
  'The Rebels and the Crown both want you. That should worry you more than it does.',
  'The Trader sells strength. I sell truth. Mine is cheaper and nobody buys it.',
  'You came back again! Death clearly finds you as dull as I do.',
];

// ---------- Endings ----------
export const ENDINGS = {
  A: { title: 'Ending A: The Sinner King', text: 'You cut down the Undying King and lift his crown. It is warm, and it whispers. Every sin you fed on the way down now feeds on you.' },
  B: { title: 'Ending B: The Clean Blade', text: 'You never sinned for power, and the old King cannot understand you. You walk out of his hall with clean hands and no magic at all.' },
  C: { title: 'Ending C: The Grey Knight', text: 'Some sins, not all. You leave the throne room neither saint nor monster, and the kingdom does not know what to make of you.' },
};
export const FACTION_CODA = {
  kingdom: 'The Royal Guild hails you as their champion. Too late, you understand: the Crown was using you all along.',
  rebels: 'The Rebels raise your name as a banner. Whether they follow you or fear you, time will tell.',
  none: 'Neither Crown nor Rebels can claim you. You are your own, for better or worse.',
};
