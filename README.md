# Tower Defense

> Build and upgrade towers along the road to stop 15 waves of monsters reaching your castle.

![Tower Defense screenshot](screenshot.webp)

**Play it live:** <https://devinleetech.com/games/tower-defense/index.html>  
Part of my [browser games collection](https://devinleetech.com/games.html) · Category: Strategy and simulation · Build level: Advanced

## How to play

- Pick a tower in the shop, then tap a grass square to build it. Tap a tower to upgrade or sell it.
- Monsters walk the road toward your castle. Every one that gets through costs lives.
- Build in peace between waves, then press **Send wave**. Survive all 15 waves to win.

| Tower | Cost | What it does |
|---|---|---|
| Archer | 50 | Fast and cheap all-rounder |
| Cannon | 90 | Slow shots that blast groups |
| Frost | 70 | Slows several monsters |
| Zap | 110 | Lightning jumps between monsters |

## Features

- Four tower types, each with three upgrade levels
- 15 waves on a winding 10 x 10 road
- Gold and lives that depend on difficulty (Easy 160 gold / 25 lives, Normal 120 / 20, Hard 110 / 14)
- Sell towers back for 70% of what you spent, pause, 2x speed and a best-wave scoreboard

## What I built and what it shows

- Made monsters follow a **route** along the road and towers pick targets by range, using tables for range, damage and speed at every level.
- Implemented several tower behaviours: splash damage, slowing, and chain lightning.
- Balanced the waves and the economy so each difficulty is winnable but different.
- On a laptop or desktop the menus and buttons move into one side column so the play area can use most of the screen; on a phone held upright everything stacks.

## Tech

Everything is drawn in code on an HTML5 `<canvas>` with a fixed logical size that is scaled to the screen, so the same game logic works on a phone and on a big monitor. There are no image or sound files: the art is drawn with canvas commands and the sounds are generated with the Web Audio API. It is a static site: no server, no build step and no external libraries, so it runs from any static host (I use GitHub and Cloudflare Pages).

## Files

```text
index.html  Page layout
style.css   All styling
script.js   Map, waves, towers, shooting, drawing, shop, scoreboard
```

## Run it on your own computer

Open `index.html` in a browser. Nothing else is needed. (Optional: run `python3 -m http.server 8000` in this folder and open <http://localhost:8000/index.html>.)

## Customising

`TOWERS` (cost, range, damage and cooldown per level), `DIFFS` and the wave list near the top of `script.js`. Each file starts with comments explaining how it is organised.

## Saved data

Preferences and the scoreboard, in `localStorage`. If the browser blocks storage (for example in private mode) the game still works, it just won't remember anything.

## Notes

- The **Back to Games** link in `index.html` points to `../../games.html`, the Games page of my website. If you run this folder on its own, change or remove that link.
- Works with mouse, touch and keyboard where the game allows it, on both phones and desktops.
