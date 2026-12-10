# Despise Reborn

A 3D roguelike where the whole world is drawn in glowing ASCII characters.

In this world magic comes from sinning. Each run takes you down through seven floors, one for each deadly sin (Sloth, Gluttony, Lust, Envy, Greed, Wrath, and Pride, the kingdom itself), to the hundred-year-old King at the bottom. Every floor ends in a boss you can kill, to take that sin's magic, or spare, to unlock two-handed weapons. Strangers along the way offer power for a price, and each choice pushes you toward the Crown or the Rebels. Shards you collect buy permanent upgrades from the Trader at camp.

**Play it:** https://rchivr.github.io/Despise--Reborn/

## Controls

| Action | Keyboard and mouse | Phone |
| --- | --- | --- |
| Move | WASD | Drag on the left side of the screen |
| Attack (hold for a 3-hit combo) | Left click | ATTACK button |
| Block with the shield (weapon art with two-handed weapons) | Hold right click | BLOCK button |
| Cast your spell | Q | SPELL button |
| Switch spell | Mouse wheel or 1-7 | NEXT SPELL button |
| Dash (dodges hits) | Shift | DASH button |
| Talk to a stranger | E | Tap the prompt |
| Map (pauses the game, drag to move, scroll to zoom) | M or Tab | MAP button |

## Project layout

```
index.html       the page: HUD, map, dialogs, camp
styles.css       how all of that looks
src/config.js    game data: sins, bosses, spells, weapons, stats, encounters, endings
src/dungeon.js   builds a new random floor every run
src/save.js      the save file kept in your browser
src/ui.js        HUD, map, dialogs, camp and end screens
src/main.js      the game: 3D world, player, enemies, combat, ASCII renderer
```

## Run it on your computer

Open the folder in VS Code, install the **Live Preview** extension, right-click `index.html` and choose **Show Preview**.

## How the ASCII look works

The 3D scene is rendered to a small image with 2x2 pixels for every character cell. A shader compares those four pixels with all 95 printable ASCII characters and picks the one whose shape fits best, so a bright top edge gets a different symbol than a bright bottom corner. Where the depth jumps, at the edge of a tree, a wall or a monster, it draws an outline with `| - / \` instead. Characters (the knight, strangers and monsters) are drawn a second time on their own layer, so they stay sharp and never blend into the grass. Only things that give off light, like fire, spells and glowing eyes, spill a soft glow into nearby cells.

Built with [three.js](https://threejs.org/).
