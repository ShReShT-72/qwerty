import fs from 'node:fs/promises';
import path from 'node:path';
import type { AuctionState, SavedAuctionMeta } from '../shared/types.ts';

const DATA_DIR = path.resolve(process.cwd(), '.data', 'auctions');
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function resolveSafeAuctionPath(auctionId: string): string {
  if (!UUID_REGEX.test(auctionId)) {
    throw new Error('Invalid auction identifier format.');
  }
  const candidate = path.resolve(DATA_DIR, `${auctionId}.json`);
  if (!candidate.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Resolved path escapes storage directory.');
  }
  return candidate;
}

async function ensureStorageDir(): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
}

export async function saveAuctionToDisk(state: AuctionState): Promise<void> {
  await ensureStorageDir();
  const targetPath = resolveSafeAuctionPath(state.id);
  const tempPath = `${targetPath}.${Date.now()}.tmp`;
  await fs.writeFile(tempPath, JSON.stringify(state, null, 2), 'utf8');
  await fs.rename(tempPath, targetPath);
}

export async function loadAuctionFromDisk(auctionId: string): Promise<AuctionState | null> {
  try {
    const targetPath = resolveSafeAuctionPath(auctionId);
    const raw = await fs.readFile(targetPath, 'utf8');
    return JSON.parse(raw) as AuctionState;
  } catch (err: unknown) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') {
      return null;
    }
    throw err;
  }
}

export async function deleteAuctionFromDisk(auctionId: string): Promise<boolean> {
  try {
    const targetPath = resolveSafeAuctionPath(auctionId);
    await fs.unlink(targetPath);
    return true;
  } catch (err: unknown) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') {
      return false;
    }
    throw err;
  }
}

export async function listSavedAuctions(): Promise<SavedAuctionMeta[]> {
  await ensureStorageDir();
  const files = await fs.readdir(DATA_DIR);
  const items: SavedAuctionMeta[] = [];

  for (const file of files) {
    if (!file.endsWith('.json')) continue;
    const id = file.slice(0, -5);
    if (!UUID_REGEX.test(id)) continue;
    try {
      const state = await loadAuctionFromDisk(id);
      if (!state) continue;
      const userFranchise = state.franchises[state.config.userFranchise];
      items.push({
        id: state.id,
        auctionName: state.config.auctionName,
        mode: state.config.mode,
        userFranchise: state.config.userFranchise,
        phase: state.phase,
        lotNumber: state.lotNumber,
        totalLots: state.queuePlayerIds.length,
        userPurseRemainingLakhs: userFranchise?.purseRemainingLakhs ?? 0,
        userSquadCount: userFranchise?.squad.length ?? 0,
        updatedAt: state.updatedAt,
        createdAt: state.createdAt
      });
    } catch {
      // Skip corrupted save files cleanly
    }
  }

  items.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  return items;
}
