# Pokémon Factions (demo)

A competitive real-time strategy web game with small squads of Pokémon, for PC and mobile. This repository is the demo.

- Game design: [wiki/Home.md](wiki/Home.md)
- Instructions for Claude Code: [CLAUDE.md](CLAUDE.md)
- Demo road map: [plans/Roadmap.md](plans/Roadmap.md)
- The playable view/art prototype (Vite + TypeScript + PixiJS): the game source is in `src/`, sprites in `public/sprites/`, and the GitHub Pages build in `docs/`.
  - Prototype notes: [PROTOTYPE.md](PROTOTYPE.md)
  - Report on view styles: [REPORT.md](REPORT.md)
  - Sprite credits: [CREDITS.md](CREDITS.md)

## Run it

```sh
npm install
npm run dev      # local dev server
npm run build    # type-check and build to docs/ for GitHub Pages
npm test         # automatic checks (determinism, data, text, maps, painting)
```

Pokémon Factions is a personal fan project. Pokémon and all related names and characters belong to Nintendo, The Pokémon Company and Game Freak. Pokémon sprites come from the PMD Collab; their artists are credited in `CREDITS.md`.
