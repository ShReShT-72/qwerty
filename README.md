# IPL AI Auction Simulator

Playable IPL Mega Auction and full-season tournament simulator built with React, Vite, TypeScript, and Express.

## Running Locally (₹0 Cost)

Running locally requires **no cloud services, no billing account, and no paid APIs**. The default persistence backend is local disk (`PERSISTENCE_BACKEND=disk`).

### Prerequisites
- **Node.js v22+** (the server entry point `server.ts` runs directly with Node's native TypeScript support; tested with Node `v22.24.0`).
- **npm** (included with Node.js).

### 1. Install Dependencies
```bash
npm install
```

### 2. Build the Production Frontend
```bash
npm run build
```

### 3. Start the Express Server
```bash
npm start
```
The app will be available at `http://localhost:3000`.

For local development with Vite middleware:
```bash
npm run dev
```

To run the TypeScript check:
```bash
npm run lint
```

## Where Your Game Data Is Stored

By default, all saved auctions, season snapshots, and live matches are saved on your local disk under:
- `.data/auctions/` — Mega Auction states (`<id>.json` and `<id>.meta.json` index)
- `.data/seasons/` — Tournament seasons, fixtures, live matches, and scorecards (`<id>.json` and `<id>.meta.json` index)

You can optionally point local storage at a custom folder using the `IPL_DATA_DIR` environment variable.

> **Important:** Local `.data/` files survive application restarts and computer reboots, **but they are not protected against hardware failure, OS wipes, or accidental deletion.** Always keep portable `.iplgame.json` backups in a second location.

## Exporting and Restoring Portable Backups (`.iplgame.json`)

1. **Export a backup:** Click **SAVE GAME** from the auction room, tournament views, live match screen, or **Saved Games** to download a complete, SHA-256 checksummed `.iplgame.json` file to your computer.
2. **Keep safe copies:** Export after completing the Mega Auction, every ~10 matches, before the Playoffs, and before any schedule reset or app update. Store a copy on an external drive or a free personal cloud folder.
3. **Restore a backup:** Open **Restore Game** (from the Home screen or **Saved Games**), select any `.iplgame.json` file, review the **Restore Verification Checklist**, and choose **Restore as New Game** (recommended) or **Replace Existing Game**.
4. **Deleting saved games:** Deleting a game inside **Saved Games** removes only the server/local `.data/` copy. Files you already downloaded (`.iplgame.json`) remain untouched on your device.
