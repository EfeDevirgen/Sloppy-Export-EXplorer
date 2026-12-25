import type {
  FollowingAccount,
  OrganizedPost,
  ParsedInstagramArchive,
  SavedItem,
} from '../types/archive';
import { normalizeInstagramHandle } from './networkAnalysis';

export interface ComparedAccount extends FollowingAccount {
  wasOldMutual: boolean;
  wasOldCloseFriend: boolean;
  followsNewAccount: boolean;
  priorityRank: number;
}

export interface ArchiveComparisonResult {
  oldAccountLabel: string;
  newAccountLabel: string;

  /** People followed on the OLD account who are NOT followed on the NEW account yet */
  missingFollowing: ComparedAccount[];
  /** People followed on BOTH old and new accounts */
  alreadyFollowed: ComparedAccount[];
  /** People followed ONLY on the new account (fresh follows) */
  newOnlyFollowing: FollowingAccount[];

  /** Old followers who have NOT followed the new account yet */
  unreconnectedFollowers: ComparedAccount[];
  /** Old followers who already follow the new account */
  reconnectedFollowers: ComparedAccount[];

  /** Old close friends who are not yet in the new account's close friends list */
  missingCloseFriends: ComparedAccount[];

  /** Old saved links/posts not present in the new account's saved list */
  missingSavedItems: SavedItem[];
  alreadySavedItems: SavedItem[];

  /** Old feed posts whose captions have not been detected on the new account */
  missingPosts: OrganizedPost[];
  matchedPosts: OrganizedPost[];

  hasOldFollowing: boolean;
  hasNewFollowing: boolean;
  hasOldFollowers: boolean;
  hasNewFollowers: boolean;

  stats: {
    followingMigratedPercent: number;
    followersReconnectedPercent: number;
    closeFriendsMigratedPercent: number;
    savedMigratedPercent: number;
    postsMatchedPercent: number;
  };
}

export function normalizeInstagramUrlForCompare(href: string): string {
  if (!href) return '';
  try {
    const u = new URL(href.trim());
    return `${u.hostname.replace(/^www\./, '').toLowerCase()}${u.pathname.replace(/\/+$/, '').toLowerCase()}`;
  } catch {
    return href.trim().replace(/\/+$/, '').toLowerCase();
  }
}

export function normalizeCaptionForCompare(caption: string): string {
  return caption
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function safePercent(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.min(100, Math.round((part / total) * 100));
}

function deduplicateByHandle(list: FollowingAccount[]): FollowingAccount[] {
  const seen = new Set<string>();
  const out: FollowingAccount[] = [];
  for (const item of list) {
    const key = normalizeInstagramHandle(item.username);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

/**
 * Compares an Old Instagram Account export against a New Instagram Account export
 * to pinpoint who still needs to be re-followed, which followers haven't reconnected yet,
 * missing Close Friends, missing Saved links, and unreposted feed posts.
 */
export function compareInstagramArchives(
  oldArchive: ParsedInstagramArchive,
  newArchive: ParsedInstagramArchive
): ArchiveComparisonResult {
  const oldFollowing = deduplicateByHandle(oldArchive.following);
  const newFollowing = deduplicateByHandle(newArchive.following);
  const oldFollowers = deduplicateByHandle(oldArchive.followers);
  const newFollowers = deduplicateByHandle(newArchive.followers);
  const oldCloseFriends = deduplicateByHandle(oldArchive.closeFriends);
  const newCloseFriends = deduplicateByHandle(newArchive.closeFriends);

  const oldFollowingSet = new Set(oldFollowing.map((a) => normalizeInstagramHandle(a.username)));
  const newFollowingSet = new Set(newFollowing.map((a) => normalizeInstagramHandle(a.username)));
  const oldFollowerSet = new Set(oldFollowers.map((a) => normalizeInstagramHandle(a.username)));
  const newFollowerSet = new Set(newFollowers.map((a) => normalizeInstagramHandle(a.username)));
  const oldCloseSet = new Set(oldCloseFriends.map((a) => normalizeInstagramHandle(a.username)));
  const newCloseSet = new Set(newCloseFriends.map((a) => normalizeInstagramHandle(a.username)));

  const enrichAccount = (acc: FollowingAccount): ComparedAccount => {
    const key = normalizeInstagramHandle(acc.username);
    const wasOldCloseFriend = oldCloseSet.has(key);
    const wasOldMutual = oldFollowerSet.has(key) && oldFollowingSet.has(key);
    const followsNewAccount = newFollowerSet.has(key);

    // Priority: 0 = Close Friend, 1 = Old Mutual, 2 = Follows New Account, 3 = Regular
    let priorityRank = 3;
    if (wasOldCloseFriend) priorityRank = 0;
    else if (wasOldMutual) priorityRank = 1;
    else if (followsNewAccount) priorityRank = 2;

    return {
      ...acc,
      wasOldMutual,
      wasOldCloseFriend,
      followsNewAccount,
      priorityRank,
    };
  };

  const sortByPriorityThenDate = (a: ComparedAccount, b: ComparedAccount) => {
    if (a.priorityRank !== b.priorityRank) return a.priorityRank - b.priorityRank;
    return b.timestamp - a.timestamp;
  };

  // 1. Following diff
  const missingFollowing: ComparedAccount[] = [];
  const alreadyFollowed: ComparedAccount[] = [];

  for (const acc of oldFollowing) {
    const key = normalizeInstagramHandle(acc.username);
    const enriched = enrichAccount(acc);
    if (newFollowingSet.has(key)) {
      alreadyFollowed.push(enriched);
    } else {
      missingFollowing.push(enriched);
    }
  }
  missingFollowing.sort(sortByPriorityThenDate);
  alreadyFollowed.sort(sortByPriorityThenDate);

  const newOnlyFollowing = newFollowing.filter(
    (acc) => !oldFollowingSet.has(normalizeInstagramHandle(acc.username))
  );

  // 2. Followers recovery diff
  const unreconnectedFollowers: ComparedAccount[] = [];
  const reconnectedFollowers: ComparedAccount[] = [];

  for (const acc of oldFollowers) {
    const key = normalizeInstagramHandle(acc.username);
    const enriched = enrichAccount(acc);
    if (newFollowerSet.has(key)) {
      reconnectedFollowers.push(enriched);
    } else {
      unreconnectedFollowers.push(enriched);
    }
  }
  unreconnectedFollowers.sort(sortByPriorityThenDate);
  reconnectedFollowers.sort(sortByPriorityThenDate);

  // 3. Close Friends diff
  const missingCloseFriends: ComparedAccount[] = [];
  for (const acc of oldCloseFriends) {
    const key = normalizeInstagramHandle(acc.username);
    if (!newCloseSet.has(key)) {
      missingCloseFriends.push(enrichAccount(acc));
    }
  }
  missingCloseFriends.sort(sortByPriorityThenDate);

  // 4. Saved items diff (match by normalized URL or fallback title)
  const newSavedKeys = new Set<string>();
  for (const item of newArchive.savedItems) {
    const urlKey = normalizeInstagramUrlForCompare(item.href);
    if (urlKey) newSavedKeys.add(`url:${urlKey}`);
    if (item.title) newSavedKeys.add(`title:${item.title.trim().toLowerCase()}`);
  }

  const missingSavedItems: SavedItem[] = [];
  const alreadySavedItems: SavedItem[] = [];
  for (const item of oldArchive.savedItems) {
    const urlKey = normalizeInstagramUrlForCompare(item.href);
    const matched =
      (urlKey && newSavedKeys.has(`url:${urlKey}`)) ||
      (!urlKey && item.title && newSavedKeys.has(`title:${item.title.trim().toLowerCase()}`));
    if (matched) {
      alreadySavedItems.push(item);
    } else {
      missingSavedItems.push(item);
    }
  }

  // 5. Feed Posts diff (match by normalized caption text or first 60 chars)
  const newCaptionFullSet = new Set<string>();
  const newCaptionPrefixSet = new Set<string>();
  for (const post of [...newArchive.posts, ...newArchive.archivedPosts]) {
    const norm = normalizeCaptionForCompare(post.caption);
    if (norm.length > 0) {
      newCaptionFullSet.add(norm);
      if (norm.length >= 24) {
        newCaptionPrefixSet.add(norm.slice(0, 60));
      }
    }
  }

  const missingPosts: OrganizedPost[] = [];
  const matchedPosts: OrganizedPost[] = [];
  for (const post of oldArchive.posts) {
    const norm = normalizeCaptionForCompare(post.caption);
    const isMatched =
      norm.length > 0 &&
      (newCaptionFullSet.has(norm) ||
        (norm.length >= 24 && newCaptionPrefixSet.has(norm.slice(0, 60))));
    if (isMatched) {
      matchedPosts.push(post);
    } else {
      missingPosts.push(post);
    }
  }

  const oldAccountLabel = oldArchive.profile.username
    ? `@${oldArchive.profile.username}`
    : oldArchive.fileName;
  const newAccountLabel = newArchive.profile.username
    ? `@${newArchive.profile.username}`
    : newArchive.fileName;

  return {
    oldAccountLabel,
    newAccountLabel,
    missingFollowing,
    alreadyFollowed,
    newOnlyFollowing,
    unreconnectedFollowers,
    reconnectedFollowers,
    missingCloseFriends,
    missingSavedItems,
    alreadySavedItems,
    missingPosts,
    matchedPosts,
    hasOldFollowing: oldFollowing.length > 0,
    hasNewFollowing: newFollowing.length > 0,
    hasOldFollowers: oldFollowers.length > 0,
    hasNewFollowers: newFollowers.length > 0,
    stats: {
      followingMigratedPercent: safePercent(alreadyFollowed.length, oldFollowing.length),
      followersReconnectedPercent: safePercent(reconnectedFollowers.length, oldFollowers.length),
      closeFriendsMigratedPercent: safePercent(
        oldCloseFriends.length - missingCloseFriends.length,
        oldCloseFriends.length
      ),
      savedMigratedPercent: safePercent(alreadySavedItems.length, oldArchive.savedItems.length),
      postsMatchedPercent: safePercent(matchedPosts.length, oldArchive.posts.length),
    },
  };
}
