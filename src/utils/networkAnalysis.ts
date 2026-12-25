import type { FollowingAccount } from '../types/archive';

export function normalizeInstagramHandle(username: string): string {
  return username.trim().replace(/^@/, '').toLowerCase();
}

export interface NetworkAnalysisResult {
  hasFollowersData: boolean;
  followerSet: Set<string>;
  closeFriendSet: Set<string>;
  mutuals: FollowingAccount[];
  notFollowingBack: FollowingAccount[];
}

export function analyzeFollowingNetwork(
  following: FollowingAccount[],
  followers: FollowingAccount[],
  closeFriends: FollowingAccount[]
): NetworkAnalysisResult {
  const followerSet = new Set(
    followers.map((f) => normalizeInstagramHandle(f.username)).filter(Boolean)
  );
  const closeFriendSet = new Set(
    closeFriends.map((c) => normalizeInstagramHandle(c.username)).filter(Boolean)
  );
  const hasFollowersData = followerSet.size > 0;

  const mutuals: FollowingAccount[] = [];
  const notFollowingBack: FollowingAccount[] = [];

  for (const account of following) {
    const normalized = normalizeInstagramHandle(account.username);
    if (!normalized) continue;
    if (followerSet.has(normalized)) {
      mutuals.push(account);
    } else if (hasFollowersData) {
      notFollowingBack.push(account);
    }
  }

  return {
    hasFollowersData,
    followerSet,
    closeFriendSet,
    mutuals,
    notFollowingBack,
  };
}
