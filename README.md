# Despise Reborn

A 3D roguelike dungeon crawler where the whole world is drawn in glowing ASCII characters.

**Play it:** https://rchivr.github.io/despise--reborn/ (once GitHub Pages is on)

## What's here

| File | What it is |
| --- | --- |
| `index.html` | The game: a 3D dungeon hall rendered through an ASCII shader (three.js). |
| `prototypes/ascii-2d.html` | The earlier 2D top-down look test, kept for reference. |

## Controls

- **Move:** WASD or arrow keys, or drag on the left side of the screen on a phone
- **Strike:** J or Enter, or the STRIKE button
- **Fire ring:** Space, or the FIRE button

## Run it on your computer

Open the folder in VS Code, install the **Live Preview** extension, right-click `index.html` and choose **Show Preview**.

## How it works (short version)

The 3D scene is rendered to a tiny image (one pixel per character cell). A shader then swaps every pixel for an ASCII character, picking denser characters (`. : - = + * % # @`) for brighter pixels and keeping the pixel's color. Bright things like flames and spells also bleed a soft glow into nearby cells.
