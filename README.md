# Despise Reborn

A 3D roguelike dungeon crawler where the whole world is drawn in glowing ASCII characters.

Each run takes 10 to 15 minutes: a new random world every time, five floors deep, mixing open grass clearings and dungeon halls, fast hack-and-slash fights, and shards you keep between runs for permanent upgrades.

**Play it:** https://rchivr.github.io/despise--reborn/

## Controls

| Action | Keyboard | Phone |
| --- | --- | --- |
| Move | WASD or arrow keys | Drag on the left side of the screen |
| Sword strike (hold for a 3-hit combo) | J or Enter | STRIKE button |
| Dash (dodges hits) | Shift or K | DASH button |
| Fire ring | Space | FIRE button |

## Project layout

```
index.html      the page: HUD and buttons
styles.css      how the page and controls look
src/main.js     the game: world, player, enemies, effects, ASCII renderer
```

## Run it on your computer

Open the folder in VS Code, install the **Live Preview** extension, right-click `index.html` and choose **Show Preview**.

## How the ASCII look works

The 3D scene is rendered to a tiny image, one pixel per character cell. A shader then swaps each pixel for a character, using denser ones (`. : - = + * % # @`) for brighter pixels and keeping the pixel's color. Bright things like flames and spells also spill a soft glow into nearby cells.

Built with [three.js](https://threejs.org/).
