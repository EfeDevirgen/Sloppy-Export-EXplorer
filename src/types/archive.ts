export type LogLevel = 'info' | 'success' | 'warn' | 'error';

export interface StatusLogEntry {
  id: string;
  timestamp: string;
  level: LogLevel;
  stage: string;
  message: string;
  detail?: string;
}

export type ProcessingPhase =
  | 'idle'
  | 'reading'
  | 'scanning'
  | 'parsing'
  | 'linking_media'
  | 'organizing'
  | 'complete'
  | 'error';

export interface ProcessingProgress {
  phase: ProcessingPhase;
  percent: number;
  currentStepLabel: string;
  processedEntries: number;
  totalEntries: number;
  elapsedMs: number;
  fileName: string | null;
  fileSizeBytes: number;
  errorMessage?: string;
}

export type MediaKind = 'image' | 'video' | 'unknown';

export interface MediaAsset {
  id: string;
  uri: string;
  zipPath: string | null;
  fileName: string;
  kind: MediaKind;
  caption?: string;
  creationTimestamp: number;
  location?: string;
  objectUrl?: string;
  blob?: Blob;
  sizeBytes?: number;
}

export type PostCategory = 'post' | 'archived_post' | 'story' | 'reel';

export interface OrganizedPost {
  id: string;
  category: PostCategory;
  caption: string;
  creationTimestamp: number;
  location?: string;
  media: MediaAsset[];
  isCarousel: boolean;
  sourceFile: string;
}

export interface InstagramProfile {
  username: string;
  fullName: string;
  bio: string;
  website: string;
  email: string;
  phoneNumber: string;
  dateOfBirth: string;
  gender: string;
  privateAccount?: string;
  profilePhoto?: MediaAsset;
  extraFields?: Array<{ label: string; value: string }>;
}

export interface FollowingAccount {
  id: string;
  username: string;
  href: string;
  timestamp: number;
  relationship: 'following' | 'follower' | 'close_friend' | 'pending_request';
}

export interface SavedItem {
  id: string;
  title: string;
  collectionName: string;
  href: string;
  timestamp: number;
}

export interface HashtagStat {
  tag: string;
  count: number;
}

export interface ZipManifestEntry {
  normalizedPath: string;
  actualPath: string;
  kind: 'json' | 'html' | 'media' | 'other';
  status: 'parsed' | 'media_linked' | 'skipped' | 'unrecognized';
  category?: string;
}

export interface ArchiveStats {
  totalZipEntries: number;
  detectedFormat: 'json' | 'html' | 'media_only' | 'mixed';
  postsCount: number;
  archivedPostsCount: number;
  storiesCount: number;
  reelsCount: number;
  mediaLinkedCount: number;
  mediaMissingCount: number;
  followingCount: number;
  followersCount: number;
  closeFriendsCount: number;
  savedCount: number;
  encodingFixesCount: number;
}

export interface ParsedInstagramArchive {
  archiveId: string;
  fileName: string;
  fileSizeBytes: number;
  parsedAt: number;
  profile: InstagramProfile;
  posts: OrganizedPost[];
  archivedPosts: OrganizedPost[];
  stories: OrganizedPost[];
  reels: OrganizedPost[];
  following: FollowingAccount[];
  followers: FollowingAccount[];
  closeFriends: FollowingAccount[];
  savedItems: SavedItem[];
  hashtags: HashtagStat[];
  manifest: ZipManifestEntry[];
  stats: ArchiveStats;
}

export interface RestorationProgressMap {
  restoredPostIds: Record<string, boolean>;
  refollowedUsernames: Record<string, boolean>;
  restoredProfileFields: Record<string, boolean>;
}

export type WorkspaceSection =
  | 'import'
  | 'posts'
  | 'stories_reels'
  | 'profile'
  | 'following'
  | 'saved'
  | 'compare';

export type AppTheme = 'light' | 'dark' | 'amoled';
