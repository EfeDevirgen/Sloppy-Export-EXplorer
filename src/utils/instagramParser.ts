import JSZip from 'jszip';
import type {
  FollowingAccount,
  HashtagStat,
  InstagramProfile,
  LogLevel,
  MediaAsset,
  OrganizedPost,
  ParsedInstagramArchive,
  PostCategory,
  ProcessingProgress,
  SavedItem,
  StatusLogEntry,
  ZipManifestEntry,
} from '../types/archive';
import {
  detectMediaKind,
  fixInstagramEncoding,
  formatBytes,
  formatLogTime,
} from './encoding';

export interface ParseCallbacks {
  onProgress?: (progress: ProcessingProgress) => void;
  onLog?: (entry: StatusLogEntry) => void;
  /** Disable Object URL creation in Node.js unit tests */
  createObjectUrls?: boolean;
  /** Optional tiny yield delay between major stages so the UI paints smooth progress */
  yieldBetweenStages?: boolean;
}

interface RawMediaItem {
  uri?: string;
  title?: string;
  creation_timestamp?: number;
  media_metadata?: {
    photo_metadata?: {
      exif_data?: Array<{
        latitude?: number;
        longitude?: number;
        place_name?: string;
        location?: string;
      }>;
    };
    video_metadata?: {
      exif_data?: Array<{
        latitude?: number;
        longitude?: number;
        place_name?: string;
        location?: string;
      }>;
    };
  };
}

interface RawPostContainer {
  title?: string;
  creation_timestamp?: number;
  media?: RawMediaItem[];
  uri?: string;
}

function makeLogId(counter: number): string {
  return `log_${Date.now()}_${counter}`;
}

function stripLeadingRootFolder(zipPath: string, commonPrefix: string): string {
  const normalized = zipPath.replace(/^\/+/, '');
  if (commonPrefix && normalized.startsWith(commonPrefix)) {
    return normalized.slice(commonPrefix.length);
  }
  return normalized;
}

export function detectCommonRootPrefix(paths: string[]): string {
  const files = paths.filter((p) => !p.endsWith('/') && !p.startsWith('__MACOSX/'));
  if (files.length === 0) return '';
  const firstSegments = files.map((p) => {
    const idx = p.indexOf('/');
    return idx > 0 ? p.slice(0, idx + 1) : '';
  });
  const candidate = firstSegments[0];
  if (!candidate) return '';
  const allShare = firstSegments.every((seg) => seg === candidate);
  if (!allShare) return '';

  const knownTopFolders = new Set([
    'media/',
    'content/',
    'your_instagram_activity/',
    'connections/',
    'personal_information/',
    'followers_and_following/',
    'logged_information/',
    'messages/',
    'saved/',
    'security_and_login_information/',
    'ads_information/',
    'preferences/',
    'start_here.html',
  ]);
  return knownTopFolders.has(candidate.toLowerCase()) ? '' : candidate;
}

function extractLocation(item?: RawMediaItem): string | undefined {
  const photoExif = item?.media_metadata?.photo_metadata?.exif_data;
  const videoExif = item?.media_metadata?.video_metadata?.exif_data;
  const list = photoExif || videoExif || [];
  for (const entry of list) {
    if (entry.place_name) return entry.place_name;
    if (entry.location) return entry.location;
    if (typeof entry.latitude === 'number' && typeof entry.longitude === 'number') {
      return `${entry.latitude.toFixed(4)}, ${entry.longitude.toFixed(4)}`;
    }
  }
  return undefined;
}

export function extractUsernameFromInstagramUrl(href: string): string {
  if (!href) return '';
  try {
    const url = new URL(href);
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts.length === 0) return '';
    // Modern Meta exports use https://www.instagram.com/_u/username
    if (parts[0] === '_u' && parts[1]) {
      return decodeURIComponent(parts[1]).replace(/^@/, '').trim();
    }
    const reserved = new Set(['p', 'reel', 'reels', 'stories', 'explore', 'tv', 'accounts']);
    if (!reserved.has(parts[0].toLowerCase())) {
      return decodeURIComponent(parts[0]).replace(/^@/, '').trim();
    }
  } catch {
    const match = href.match(/instagram\.com\/(?:_u\/)?([A-Za-z0-9._]{1,40})/i);
    if (match && !['p', 'reel', 'reels', 'stories'].includes(match[1].toLowerCase())) {
      return match[1];
    }
  }
  return '';
}

export function parsePostsJson(
  raw: unknown,
  category: PostCategory,
  sourceFile: string
): { posts: OrganizedPost[]; encodingFixes: number } {
  let encodingFixes = 0;
  let items: RawPostContainer[] = [];

  if (Array.isArray(raw)) {
    items = raw as RawPostContainer[];
  } else if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    const arrayKey = Object.keys(obj).find((k) => Array.isArray(obj[k]));
    if (arrayKey) {
      items = obj[arrayKey] as RawPostContainer[];
    }
  }

  const posts: OrganizedPost[] = [];

  items.forEach((entry, idx) => {
    const mediaList: RawMediaItem[] = Array.isArray(entry.media)
      ? entry.media
      : entry.uri
      ? [
          {
            uri: entry.uri,
            title: entry.title,
            creation_timestamp: entry.creation_timestamp,
          },
        ]
      : [];

    if (mediaList.length === 0) return;

    const rawCaption =
      entry.title ||
      mediaList.find((m) => typeof m.title === 'string' && m.title.trim())?.title ||
      '';
    const decodedCaption = fixInstagramEncoding(rawCaption);
    if (decodedCaption.wasFixed) encodingFixes++;

    const creationTimestamp =
      entry.creation_timestamp ||
      mediaList.find((m) => typeof m.creation_timestamp === 'number')?.creation_timestamp ||
      0;

    let location: string | undefined;

    const assets: MediaAsset[] = mediaList
      .filter((m) => typeof m.uri === 'string' && m.uri.trim().length > 0)
      .map((m, mIdx) => {
        const uri = m.uri!.trim();
        const fileName = uri.split('/').pop() || `media_${idx + 1}_${mIdx + 1}.jpg`;
        const itemCap = fixInstagramEncoding(m.title || '');
        if (itemCap.wasFixed) encodingFixes++;

        const loc = extractLocation(m);
        if (loc && !location) {
          const decodedLoc = fixInstagramEncoding(loc);
          if (decodedLoc.wasFixed) encodingFixes++;
          location = decodedLoc.text;
        }

        return {
          id: `${category}_${idx}_${mIdx}_${fileName}`,
          uri,
          zipPath: null,
          fileName,
          kind: detectMediaKind(uri),
          caption: itemCap.text || undefined,
          creationTimestamp: m.creation_timestamp || creationTimestamp,
          location: loc,
        };
      });

    if (assets.length === 0) return;

    posts.push({
      id: `${category}_${creationTimestamp || idx}_${idx}_${assets[0].fileName}`,
      category,
      caption: decodedCaption.text.trim(),
      creationTimestamp,
      location,
      media: assets,
      isCarousel: assets.length > 1,
      sourceFile,
    });
  });

  return { posts, encodingFixes };
}

function assignProfileFieldByLabel(
  profile: Partial<InstagramProfile>,
  extraFields: Array<{ label: string; value: string }>,
  rawLabel: string,
  rawValue: string
): void {
  const label = rawLabel.trim();
  const value = rawValue.trim();
  if (!label || !value) return;

  const lower = label.toLowerCase();

  if (
    lower === 'username' ||
    lower === 'user name' ||
    lower === 'kullanıcı adı' ||
    lower === 'benutzername' ||
    lower === 'nombre de usuario' ||
    lower === "nom d'utilisateur"
  ) {
    if (!profile.username) profile.username = value.replace(/^@/, '');
    return;
  }
  if (
    lower === 'name' ||
    lower === 'full name' ||
    lower === 'ad' ||
    lower === 'isim' ||
    lower === 'nombre' ||
    lower === 'nom'
  ) {
    if (!profile.fullName) profile.fullName = value;
    return;
  }
  if (
    lower === 'bio' ||
    lower === 'biography' ||
    lower === 'biyografi' ||
    lower === 'biografía' ||
    lower === 'biographie' ||
    lower === 'steckbrief'
  ) {
    if (!profile.bio) profile.bio = value;
    return;
  }
  if (
    lower === 'website' ||
    lower === 'external url' ||
    lower === 'web sitesi' ||
    lower === 'sitio web' ||
    lower === 'site web' ||
    lower.includes('website')
  ) {
    if (!profile.website) profile.website = value;
    return;
  }
  if (
    lower === 'email' ||
    lower === 'email address' ||
    lower === 'e-posta' ||
    lower === 'e-posta adresi' ||
    lower === 'correo electrónico' ||
    lower === 'adresse e-mail'
  ) {
    if (!profile.email) profile.email = value;
    return;
  }
  if (
    lower === 'phone number' ||
    lower === 'phone' ||
    lower === 'telefon numarası' ||
    lower === 'telefon' ||
    lower === 'número de teléfono' ||
    lower === 'numéro de téléphone'
  ) {
    if (!profile.phoneNumber) profile.phoneNumber = value;
    return;
  }
  if (
    lower === 'date of birth' ||
    lower === 'birthday' ||
    lower === 'doğum tarihi' ||
    lower === 'geburtsdatum'
  ) {
    if (!profile.dateOfBirth) profile.dateOfBirth = value;
    return;
  }
  if (lower === 'gender' || lower === 'cinsiyet' || lower === 'geschlecht') {
    if (!profile.gender) profile.gender = value;
    return;
  }
  if (lower === 'private account' || lower === 'gizli hesap') {
    if (!profile.privateAccount) profile.privateAccount = value;
    return;
  }

  // Keep useful extra non-empty profile fields (like Pronouns, Account based in, Category, etc.)
  const skipNoise = new Set(['phone confirmed', 'email confirmed', 'language']);
  if (!skipNoise.has(lower) && value.length <= 400) {
    if (!extraFields.some((f) => f.label.toLowerCase() === lower)) {
      extraFields.push({ label, value });
    }
  }
}

export function parseProfileJson(raw: unknown): {
  profile: Partial<InstagramProfile>;
  profilePhotoUri?: string;
  encodingFixes: number;
} {
  let encodingFixes = 0;
  const profile: Partial<InstagramProfile> = {};
  const extraFields: Array<{ label: string; value: string }> = [];
  let profilePhotoUri: string | undefined;

  if (!raw || typeof raw !== 'object') return { profile, encodingFixes };

  // Recursively collect any string_map_data and media_map_data blocks inside the JSON
  // so variations like profile_user, profile_account_insights, or raw arrays all work seamlessly.
  const visited = new Set<unknown>();
  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object' || visited.has(node)) return;
    visited.add(node);

    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }

    const rec = node as Record<string, unknown>;

    if (rec.string_map_data && typeof rec.string_map_data === 'object') {
      const map = rec.string_map_data as Record<string, { value?: string; href?: string }>;
      for (const [k, entry] of Object.entries(map)) {
        const rawVal = entry?.value || entry?.href || '';
        if (typeof rawVal === 'string' && rawVal.trim()) {
          const fixed = fixInstagramEncoding(rawVal);
          if (fixed.wasFixed) encodingFixes++;
          assignProfileFieldByLabel(profile, extraFields, k, fixed.text);
        }
      }
    }

    if (rec.media_map_data && typeof rec.media_map_data === 'object') {
      const mediaMap = rec.media_map_data as Record<string, { uri?: string }>;
      for (const entry of Object.values(mediaMap)) {
        if (entry?.uri && !profilePhotoUri) {
          profilePhotoUri = entry.uri.trim();
        }
      }
    }

    // Also handle flat profile JSON objects (older Meta exports: { username, name, bio, website, email })
    for (const [k, v] of Object.entries(rec)) {
      if (typeof v === 'string' && v.trim()) {
        if (
          ['username', 'name', 'full_name', 'bio', 'biography', 'website', 'email', 'phone_number'].includes(
            k.toLowerCase()
          )
        ) {
          const fixed = fixInstagramEncoding(v);
          if (fixed.wasFixed) encodingFixes++;
          assignProfileFieldByLabel(
            profile,
            extraFields,
            k.replace(/_/g, ' '),
            fixed.text
          );
        }
      } else if (v && typeof v === 'object' && k !== 'string_map_data' && k !== 'media_map_data') {
        walk(v);
      }
    }
  };

  walk(raw);

  if (extraFields.length > 0) {
    profile.extraFields = extraFields;
  }

  return { profile, profilePhotoUri, encodingFixes };
}

export function parseRelationshipsJson(
  raw: unknown,
  relationship: FollowingAccount['relationship']
): { accounts: FollowingAccount[]; encodingFixes: number } {
  let encodingFixes = 0;
  let rows: unknown[] = [];

  if (Array.isArray(raw)) {
    rows = raw;
  } else if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    const arrayKey = Object.keys(obj).find((k) => Array.isArray(obj[k]));
    if (arrayKey) {
      rows = obj[arrayKey] as unknown[];
    }
  }

  const accounts: FollowingAccount[] = [];
  const seen = new Set<string>();

  rows.forEach((row, idx) => {
    if (!row || typeof row !== 'object') return;
    const entry = row as {
      title?: string;
      string_list_data?: Array<{ href?: string; value?: string; timestamp?: number }>;
    };

    const listData = entry.string_list_data?.[0];
    // Modern 2025/2026 Meta exports sometimes put the username in `title` and omit `string_list_data[0].value`,
    // or put it only in `href` (https://www.instagram.com/_u/username).
    const rawUsername =
      listData?.value ||
      entry.title ||
      (listData?.href ? extractUsernameFromInstagramUrl(listData.href) : '') ||
      '';
    const fixed = fixInstagramEncoding(rawUsername);
    if (fixed.wasFixed) encodingFixes++;
    const username = fixed.text.trim().replace(/^@/, '');
    if (!username || seen.has(username.toLowerCase())) return;
    seen.add(username.toLowerCase());

    const href =
      listData?.href || `https://www.instagram.com/${encodeURIComponent(username)}`;
    const timestamp = typeof listData?.timestamp === 'number' ? listData.timestamp : 0;

    accounts.push({
      id: `${relationship}_${username.toLowerCase()}_${idx}`,
      username,
      href,
      timestamp,
      relationship,
    });
  });

  return { accounts, encodingFixes };
}

export function parseSavedJson(raw: unknown): {
  items: SavedItem[];
  encodingFixes: number;
} {
  let encodingFixes = 0;
  let rows: unknown[] = [];

  if (Array.isArray(raw)) {
    rows = raw;
  } else if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    const arrayKey = Object.keys(obj).find((k) => Array.isArray(obj[k]));
    if (arrayKey) {
      rows = obj[arrayKey] as unknown[];
    }
  }

  const items: SavedItem[] = [];
  let currentCollection = 'All Saved';

  rows.forEach((row, idx) => {
    if (!row || typeof row !== 'object') return;
    const entry = row as {
      title?: string;
      string_map_data?: Record<string, { href?: string; value?: string; timestamp?: number }>;
      string_list_data?: Array<{ href?: string; value?: string; timestamp?: number }>;
    };

    const map = entry.string_map_data || {};
    const mapEntries = Object.entries(map);

    // Detect collection header rows in saved_collections.json (has Name value, no href anywhere)
    const hasAnyHref =
      mapEntries.some(([, v]) => Boolean(v?.href)) ||
      Boolean(entry.string_list_data?.some((v) => Boolean(v?.href)));

    const nameEntry = map['Name'] || map['Collection Name'] || map['Ad'];
    if (nameEntry?.value && !hasAnyHref) {
      const colFixed = fixInstagramEncoding(nameEntry.value);
      if (colFixed.wasFixed) encodingFixes++;
      currentCollection = colFixed.text.trim() || 'All Saved';
      return;
    }

    const linkedEntry =
      map['Saved on'] ||
      map['Added Time'] ||
      mapEntries.find(([, v]) => Boolean(v?.href))?.[1] ||
      mapEntries[0]?.[1] ||
      entry.string_list_data?.[0];

    const href = linkedEntry?.href || '';
    const rawTitle =
      entry.title ||
      (nameEntry?.value && hasAnyHref ? nameEntry.value : '') ||
      linkedEntry?.value ||
      (href ? extractUsernameFromInstagramUrl(href) : '') ||
      `Saved post ${idx + 1}`;
    const fixedTitle = fixInstagramEncoding(rawTitle);
    if (fixedTitle.wasFixed) encodingFixes++;

    const timestamp = typeof linkedEntry?.timestamp === 'number' ? linkedEntry.timestamp : 0;

    if (fixedTitle.text.trim() || href) {
      items.push({
        id: `saved_${idx}_${timestamp}_${href.slice(-8)}`,
        title: fixedTitle.text.trim() || 'Saved Instagram Post',
        collectionName: currentCollection,
        href,
        timestamp,
      });
    }
  });

  return { items, encodingFixes };
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#039;|&#x27;/gi, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      try {
        return String.fromCodePoint(parseInt(hex, 16));
      } catch {
        return '';
      }
    })
    .replace(/&#(\d+);/g, (_, num) => {
      try {
        return String.fromCodePoint(Number(num));
      } catch {
        return '';
      }
    });
}

function stripHtmlTags(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s+/g, '\n')
    .trim();
}

function tryParseHumanDate(text: string): number {
  const dateMatch = text.match(
    /([A-Z][a-z]{2,8}\s+\d{1,2},\s+\d{4}(?:,?\s+\d{1,2}:\d{2}\s*(?:AM|PM|am|pm)?)?)/
  );
  if (dateMatch) {
    const parsed = Date.parse(dateMatch[1]);
    if (!Number.isNaN(parsed)) return Math.floor(parsed / 1000);
  }
  const isoMatch = text.match(/(\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2})?)/);
  if (isoMatch) {
    const parsed = Date.parse(isoMatch[1]);
    if (!Number.isNaN(parsed)) return Math.floor(parsed / 1000);
  }
  return 0;
}

/**
 * Pure-TypeScript parser for Instagram HTML-format media exports (posts, stories, reels, archived posts).
 */
export function parseHtmlMediaExport(
  html: string,
  category: PostCategory,
  sourceFile: string
): OrganizedPost[] {
  const posts: OrganizedPost[] = [];
  const imgOrVideoRegex = /<(?:img|video)[^>]+src=["']([^"']+)["'][^>]*>/gi;
  const matches: Array<{ uri: string; index: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = imgOrVideoRegex.exec(html)) !== null) {
    const uri = m[1].trim();
    if (uri && !uri.startsWith('data:')) {
      matches.push({ uri, index: m.index });
    }
  }

  matches.forEach((match, idx) => {
    const windowStart = Math.max(0, match.index - 500);
    const windowEnd = Math.min(html.length, match.index + 500);
    const snippet = html.slice(windowStart, windowEnd);

    const headingMatch = snippet.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i);
    const captionRaw = headingMatch ? stripHtmlTags(headingMatch[1]) : '';
    const ts = tryParseHumanDate(snippet);

    const fileName = match.uri.split('/').pop() || `${category}_${idx + 1}.jpg`;
    posts.push({
      id: `${category}_html_${idx}_${fileName}`,
      category,
      caption: captionRaw,
      creationTimestamp: ts,
      media: [
        {
          id: `${category}_html_media_${idx}_${fileName}`,
          uri: match.uri,
          zipPath: null,
          fileName,
          kind: detectMediaKind(match.uri),
          creationTimestamp: ts,
        },
      ],
      isCarousel: false,
      sourceFile,
    });
  });

  return posts;
}

/**
 * Pure-TypeScript parser for Instagram HTML-format personal_information.html & profile_information.html.
 * Handles Meta's table-based (`<tr><td>Label</td><td>Value</td></tr>`) and card/div-based layouts.
 */
export function parseHtmlProfileExport(html: string): {
  profile: Partial<InstagramProfile>;
  profilePhotoUri?: string;
} {
  const profile: Partial<InstagramProfile> = {};
  const extraFields: Array<{ label: string; value: string }> = [];
  let profilePhotoUri: string | undefined;

  // Check for profile photo image tag inside personal_information.html
  const imgMatch = html.match(/<img[^>]+src=["']([^"']+)["'][^>]*>/i);
  if (imgMatch && !imgMatch[1].startsWith('data:')) {
    profilePhotoUri = imgMatch[1].trim();
  }

  // Pattern 1: Meta HTML table rows (<tr><td>Label</td><td><div>Value</div></td></tr>)
  const trRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let trMatch: RegExpExecArray | null;
  while ((trMatch = trRegex.exec(html)) !== null) {
    const rowHtml = trMatch[1];
    const cells: string[] = [];
    const tdRegex = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi;
    let tdMatch: RegExpExecArray | null;
    while ((tdMatch = tdRegex.exec(rowHtml)) !== null) {
      cells.push(stripHtmlTags(tdMatch[1]));
    }
    if (cells.length >= 2) {
      assignProfileFieldByLabel(profile, extraFields, cells[0], cells[1]);
    }
  }

  // Pattern 2: Meta HTML label/value div pairs inside section blocks (e.g. <div>Username</div><div>value</div>)
  const knownLabels = [
    'Username',
    'Name',
    'Full Name',
    'Bio',
    'Biography',
    'Website',
    'Email',
    'Email Address',
    'Phone Number',
    'Date of Birth',
    'Gender',
    'Private Account',
    'Kullanıcı Adı',
    'Biyografi',
    'Web Sitesi',
    'E-posta',
  ];
  for (const label of knownLabels) {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const divPairRegex = new RegExp(
      `<(?:div|span|dt|th|h[23])[^>]*>\\s*${escaped}\\s*<\\/(?:div|span|dt|th|h[23])>\\s*<(?:div|span|dd|td|p)[^>]*>([\\s\\S]*?)<\\/(?:div|span|dd|td|p)>`,
      'i'
    );
    const pairMatch = html.match(divPairRegex);
    if (pairMatch) {
      const value = stripHtmlTags(pairMatch[1]);
      assignProfileFieldByLabel(profile, extraFields, label, value);
    }
  }

  if (extraFields.length > 0) {
    profile.extraFields = extraFields;
  }

  return { profile, profilePhotoUri };
}

/**
 * Pure-TypeScript parser for Instagram HTML-format following.html, followers_1.html, close_friends.html.
 */
export function parseHtmlRelationshipsExport(
  html: string,
  relationship: FollowingAccount['relationship']
): FollowingAccount[] {
  const accounts: FollowingAccount[] = [];
  const seen = new Set<string>();

  const anchorRegex = /<a[^>]+href=["'](https?:\/\/(?:www\.)?instagram\.com\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  let idx = 0;

  while ((m = anchorRegex.exec(html)) !== null) {
    const href = decodeHtmlEntities(m[1].trim());
    const textLabel = stripHtmlTags(m[2]).replace(/^@/, '').trim();
    const fromUrl = extractUsernameFromInstagramUrl(href);

    const username =
      fromUrl ||
      (textLabel && !textLabel.startsWith('http') && !textLabel.includes(' ') ? textLabel : '');
    if (!username || seen.has(username.toLowerCase())) continue;
    seen.add(username.toLowerCase());

    // Look ahead slightly for the timestamp Meta prints right after the anchor
    const afterSnippet = html.slice(m.index + m[0].length, m.index + m[0].length + 280);
    const timestamp = tryParseHumanDate(afterSnippet);

    accounts.push({
      id: `${relationship}_html_${username.toLowerCase()}_${idx++}`,
      username,
      href,
      timestamp,
      relationship,
    });
  }

  return accounts;
}

/**
 * Pure-TypeScript parser for Instagram HTML-format saved_posts.html & saved_collections.html.
 */
export function parseHtmlSavedExport(html: string): SavedItem[] {
  const items: SavedItem[] = [];
  const seenHrefs = new Set<string>();

  // Split by common Meta HTML card sections if present, or scan all Instagram post/reel anchors
  const anchorRegex =
    /<a[^>]+href=["'](https?:\/\/(?:www\.)?instagram\.com\/(?:p|reel|reels|tv)\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  let idx = 0;

  while ((m = anchorRegex.exec(html)) !== null) {
    const href = decodeHtmlEntities(m[1].trim());
    if (seenHrefs.has(href)) continue;
    seenHrefs.add(href);

    const beforeSnippet = html.slice(Math.max(0, m.index - 450), m.index);
    const afterSnippet = html.slice(m.index + m[0].length, m.index + m[0].length + 320);

    // Closest preceding <h2> usually holds the creator username or collection name
    const h2Matches = [...beforeSnippet.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/gi)];
    const heading = h2Matches.length > 0 ? stripHtmlTags(h2Matches[h2Matches.length - 1][1]) : '';

    // Preceding <h1> or collection marker
    const colMatch = beforeSnippet.match(/Collection\s*Name<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>/i);
    const collectionName = colMatch ? stripHtmlTags(colMatch[1]) : 'All Saved';

    const linkText = stripHtmlTags(m[2]);
    const title =
      heading ||
      (linkText && !linkText.startsWith('http') ? linkText : '') ||
      `Saved post ${idx + 1}`;
    const timestamp = tryParseHumanDate(afterSnippet) || tryParseHumanDate(beforeSnippet);

    items.push({
      id: `saved_html_${idx++}_${timestamp}`,
      title,
      collectionName,
      href,
      timestamp,
    });
  }

  return items;
}

export function extractTopHashtags(posts: OrganizedPost[]): HashtagStat[] {
  const counts = new Map<string, number>();
  const regex = /(^|\s)(#[\p{L}\p{N}_]{2,40})/gu;
  for (const post of posts) {
    if (!post.caption) continue;
    let m: RegExpExecArray | null;
    regex.lastIndex = 0;
    while ((m = regex.exec(post.caption)) !== null) {
      const tag = m[2].toLowerCase();
      counts.set(tag, (counts.get(tag) || 0) + 1);
    }
  }
  return Array.from(counts.entries())
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

export function resolveMediaZipPath(
  uri: string,
  normalizedToActualPath: Map<string, string>,
  fileNameToActualPath: Map<string, string>
): string | null {
  const clean = uri.replace(/^\.?\//, '').replace(/\\/g, '/');
  const lower = clean.toLowerCase();
  if (normalizedToActualPath.has(lower)) {
    return normalizedToActualPath.get(lower)!;
  }
  try {
    const decoded = decodeURIComponent(lower);
    if (normalizedToActualPath.has(decoded)) {
      return normalizedToActualPath.get(decoded)!;
    }
    const fileName = decoded.split('/').pop() || '';
    if (fileName && fileNameToActualPath.has(fileName)) {
      return fileNameToActualPath.get(fileName)!;
    }
  } catch {
    const fileName = lower.split('/').pop() || '';
    if (fileName && fileNameToActualPath.has(fileName)) {
      return fileNameToActualPath.get(fileName)!;
    }
  }
  return null;
}

function tinyYield(enabled: boolean): Promise<void> {
  if (!enabled) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, 16));
}

export function revokeArchiveObjectUrls(archive: ParsedInstagramArchive | null): void {
  if (!archive || typeof URL === 'undefined' || typeof URL.revokeObjectURL !== 'function') {
    return;
  }
  const allPosts = [
    ...archive.posts,
    ...archive.archivedPosts,
    ...archive.stories,
    ...archive.reels,
  ];
  for (const post of allPosts) {
    for (const media of post.media) {
      if (media.objectUrl) {
        URL.revokeObjectURL(media.objectUrl);
      }
    }
  }
  if (archive.profile.profilePhoto?.objectUrl) {
    URL.revokeObjectURL(archive.profile.profilePhoto.objectUrl);
  }
}

function mergeAccountsDedup(
  target: FollowingAccount[],
  incoming: FollowingAccount[]
): number {
  const seen = new Set(target.map((a) => a.username.toLowerCase()));
  let added = 0;
  for (const acc of incoming) {
    if (!seen.has(acc.username.toLowerCase())) {
      seen.add(acc.username.toLowerCase());
      target.push(acc);
      added++;
    }
  }
  return added;
}

function mergeProfile(target: InstagramProfile, incoming: Partial<InstagramProfile>): void {
  if (incoming.username && !target.username) target.username = incoming.username;
  if (incoming.fullName && !target.fullName) target.fullName = incoming.fullName;
  if (incoming.bio && !target.bio) target.bio = incoming.bio;
  if (incoming.website && !target.website) target.website = incoming.website;
  if (incoming.email && !target.email) target.email = incoming.email;
  if (incoming.phoneNumber && !target.phoneNumber) target.phoneNumber = incoming.phoneNumber;
  if (incoming.dateOfBirth && !target.dateOfBirth) target.dateOfBirth = incoming.dateOfBirth;
  if (incoming.gender && !target.gender) target.gender = incoming.gender;
  if (incoming.privateAccount && !target.privateAccount) {
    target.privateAccount = incoming.privateAccount;
  }
  if (incoming.extraFields?.length) {
    const existing = target.extraFields || [];
    for (const field of incoming.extraFields) {
      if (!existing.some((e) => e.label.toLowerCase() === field.label.toLowerCase())) {
        existing.push(field);
      }
    }
    target.extraFields = existing;
  }
}

export async function parseInstagramZip(
  fileOrBuffer: File | ArrayBuffer | Uint8Array,
  meta: { fileName: string; fileSizeBytes: number },
  callbacks: ParseCallbacks = {}
): Promise<ParsedInstagramArchive> {
  const startTime = Date.now();
  let logCounter = 0;
  const shouldCreateUrls = callbacks.createObjectUrls !== false && typeof URL !== 'undefined';
  const shouldYield = callbacks.yieldBetweenStages === true;

  const emitLog = (level: LogLevel, stage: string, message: string, detail?: string) => {
    logCounter += 1;
    callbacks.onLog?.({
      id: makeLogId(logCounter),
      timestamp: formatLogTime(),
      level,
      stage,
      message,
      detail,
    });
  };

  const emitProgress = (
    phase: ProcessingProgress['phase'],
    percent: number,
    currentStepLabel: string,
    processedEntries: number,
    totalEntries: number,
    errorMessage?: string
  ) => {
    callbacks.onProgress?.({
      phase,
      percent: Math.min(100, Math.max(0, Math.round(percent))),
      currentStepLabel,
      processedEntries,
      totalEntries,
      elapsedMs: Date.now() - startTime,
      fileName: meta.fileName,
      fileSizeBytes: meta.fileSizeBytes,
      errorMessage,
    });
  };

  emitProgress('reading', 5, 'Reading ZIP archive into memory...', 0, 0);
  emitLog('info', 'Import', `Opening ${meta.fileName} (${formatBytes(meta.fileSizeBytes)})`);

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(fileOrBuffer);
  } catch (err) {
    const message =
      err instanceof Error
        ? `Could not open ZIP archive: ${err.message}`
        : 'Selected file is not a valid ZIP archive.';
    emitLog('error', 'Import', message);
    emitProgress('error', 0, 'Invalid or corrupted ZIP file', 0, 0, message);
    throw new Error(message);
  }

  await tinyYield(shouldYield);

  const allPaths = Object.keys(zip.files).filter(
    (p) => !zip.files[p].dir && !p.startsWith('__MACOSX/') && !p.endsWith('.DS_Store')
  );

  if (allPaths.length === 0) {
    const msg = 'This ZIP archive is empty and contains no files to organize.';
    emitLog('error', 'Scan', msg);
    emitProgress('error', 0, 'Archive is empty', 0, 0, msg);
    throw new Error(msg);
  }

  const totalEntries = allPaths.length;
  emitProgress('scanning', 18, `Scanning ${totalEntries} files in archive...`, 0, totalEntries);

  const commonPrefix = detectCommonRootPrefix(allPaths);
  if (commonPrefix) {
    emitLog('info', 'Scan', `Detected export wrapper folder "${commonPrefix}"`);
  }

  const normalizedToActualPath = new Map<string, string>();
  const fileNameToActualPath = new Map<string, string>();
  const jsonPaths: Array<{ normalized: string; actual: string }> = [];
  const htmlPaths: Array<{ normalized: string; actual: string }> = [];
  const mediaPaths: Array<{ normalized: string; actual: string }> = [];
  const manifestMap = new Map<string, ZipManifestEntry>();

  for (const actual of allPaths) {
    const normalized = stripLeadingRootFolder(actual, commonPrefix);
    const lower = normalized.toLowerCase();
    normalizedToActualPath.set(lower, actual);
    const fileName = lower.split('/').pop() || '';
    if (fileName && !fileNameToActualPath.has(fileName)) {
      fileNameToActualPath.set(fileName, actual);
    }

    let kind: ZipManifestEntry['kind'] = 'other';
    if (lower.endsWith('.json')) {
      kind = 'json';
      jsonPaths.push({ normalized, actual });
    } else if (lower.endsWith('.html') || lower.endsWith('.htm')) {
      kind = 'html';
      htmlPaths.push({ normalized, actual });
    } else if (detectMediaKind(lower) !== 'unknown') {
      kind = 'media';
      mediaPaths.push({ normalized, actual });
    }

    manifestMap.set(actual, {
      normalizedPath: normalized,
      actualPath: actual,
      kind,
      status: 'skipped',
    });
  }

  const detectedFormat: ParsedInstagramArchive['stats']['detectedFormat'] =
    jsonPaths.length > 0 && htmlPaths.length > 0
      ? 'mixed'
      : jsonPaths.length > 0
      ? 'json'
      : htmlPaths.length > 0
      ? 'html'
      : 'media_only';

  emitLog(
    'success',
    'Scan',
    `Indexed ${totalEntries} files (${jsonPaths.length} JSON, ${htmlPaths.length} HTML, ${mediaPaths.length} media assets)`,
    `Format detected: ${detectedFormat.toUpperCase()}`
  );

  await tinyYield(shouldYield);

  const posts: OrganizedPost[] = [];
  const archivedPosts: OrganizedPost[] = [];
  const stories: OrganizedPost[] = [];
  const reels: OrganizedPost[] = [];
  const following: FollowingAccount[] = [];
  const followers: FollowingAccount[] = [];
  const closeFriends: FollowingAccount[] = [];
  const savedItems: SavedItem[] = [];
  const profile: InstagramProfile = {
    username: '',
    fullName: '',
    bio: '',
    website: '',
    email: '',
    phoneNumber: '',
    dateOfBirth: '',
    gender: '',
  };

  let encodingFixesCount = 0;
  let processed = 0;
  let profilePhotoUri: string | null = null;

  const markParsed = (actual: string, category: string) => {
    const m = manifestMap.get(actual);
    if (m) {
      m.status = 'parsed';
      m.category = category;
    }
  };

  // Step 3A: Parse JSON metadata files
  const totalMetaFiles = jsonPaths.length + htmlPaths.length;
  emitProgress(
    'parsing',
    28,
    `Parsing ${totalMetaFiles} metadata files...`,
    processed,
    totalEntries
  );

  for (let i = 0; i < jsonPaths.length; i++) {
    const { normalized, actual } = jsonPaths[i];
    const lower = normalized.toLowerCase();
    const baseName = lower.split('/').pop() || '';
    processed++;

    const isPosts = /^posts(_\d+)?\.json$/.test(baseName);
    const isArchived = baseName === 'archived_posts.json';
    const isStories = /^stories(_\d+)?\.json$/.test(baseName);
    const isReels = /^reels(_\d+)?\.json$/.test(baseName);
    const isProfile =
      baseName === 'personal_information.json' ||
      baseName === 'instagram_profile_information.json' ||
      baseName === 'profile_information.json' ||
      baseName === 'account_information.json';
    const isProfilePhotos = baseName === 'profile_photos.json';
    const isFollowing = /^following(_\d+)?\.json$/.test(baseName);
    const isFollowers = /^followers(_\d+)?\.json$/.test(baseName);
    const isCloseFriends = baseName === 'close_friends.json';
    const isSaved =
      baseName === 'saved_posts.json' ||
      baseName === 'saved_collections.json' ||
      baseName === 'saved_saved_media.json';

    if (
      !isPosts &&
      !isArchived &&
      !isStories &&
      !isReels &&
      !isProfile &&
      !isProfilePhotos &&
      !isFollowing &&
      !isFollowers &&
      !isCloseFriends &&
      !isSaved
    ) {
      continue;
    }

    try {
      const text = await zip.files[actual].async('string');
      const parsed = JSON.parse(text);

      if (isPosts) {
        const res = parsePostsJson(parsed, 'post', normalized);
        posts.push(...res.posts);
        encodingFixesCount += res.encodingFixes;
        markParsed(actual, 'Posts');
        emitLog('success', 'Parse', `Extracted ${res.posts.length} posts from ${normalized}`);
      } else if (isArchived) {
        const res = parsePostsJson(parsed, 'archived_post', normalized);
        archivedPosts.push(...res.posts);
        encodingFixesCount += res.encodingFixes;
        markParsed(actual, 'Archived Posts');
        emitLog('info', 'Parse', `Extracted ${res.posts.length} archived posts from ${normalized}`);
      } else if (isStories) {
        const res = parsePostsJson(parsed, 'story', normalized);
        stories.push(...res.posts);
        encodingFixesCount += res.encodingFixes;
        markParsed(actual, 'Stories');
        emitLog('success', 'Parse', `Extracted ${res.posts.length} stories from ${normalized}`);
      } else if (isReels) {
        const res = parsePostsJson(parsed, 'reel', normalized);
        reels.push(...res.posts);
        encodingFixesCount += res.encodingFixes;
        markParsed(actual, 'Reels');
        emitLog('success', 'Parse', `Extracted ${res.posts.length} reels from ${normalized}`);
      } else if (isProfile) {
        const res = parseProfileJson(parsed);
        mergeProfile(profile, res.profile);
        if (res.profilePhotoUri && !profilePhotoUri) {
          profilePhotoUri = res.profilePhotoUri;
        }
        encodingFixesCount += res.encodingFixes;
        markParsed(actual, 'Profile & Bio');
        emitLog(
          'success',
          'Parse',
          `Loaded profile details from ${normalized}${
            profile.username ? ` (@${profile.username})` : ''
          }`
        );
      } else if (isProfilePhotos) {
        const res = parsePostsJson(parsed, 'post', normalized);
        if (res.posts[0]?.media[0]?.uri) {
          profilePhotoUri = res.posts[0].media[0].uri;
          markParsed(actual, 'Profile Photo');
          emitLog('info', 'Parse', `Located profile avatar reference in ${normalized}`);
        }
      } else if (isFollowing) {
        const res = parseRelationshipsJson(parsed, 'following');
        const added = mergeAccountsDedup(following, res.accounts);
        encodingFixesCount += res.encodingFixes;
        markParsed(actual, 'Following');
        emitLog('success', 'Parse', `Indexed ${added} followed accounts from ${normalized}`);
      } else if (isFollowers) {
        const res = parseRelationshipsJson(parsed, 'follower');
        const added = mergeAccountsDedup(followers, res.accounts);
        encodingFixesCount += res.encodingFixes;
        markParsed(actual, 'Followers');
        emitLog('info', 'Parse', `Indexed ${added} followers from ${normalized}`);
      } else if (isCloseFriends) {
        const res = parseRelationshipsJson(parsed, 'close_friend');
        const added = mergeAccountsDedup(closeFriends, res.accounts);
        encodingFixesCount += res.encodingFixes;
        markParsed(actual, 'Close Friends');
        emitLog('info', 'Parse', `Indexed ${added} close friends from ${normalized}`);
      } else if (isSaved) {
        const res = parseSavedJson(parsed);
        savedItems.push(...res.items);
        encodingFixesCount += res.encodingFixes;
        markParsed(actual, 'Saved');
        emitLog('success', 'Parse', `Indexed ${res.items.length} saved items from ${normalized}`);
      }
    } catch (err) {
      emitLog(
        'warn',
        'Parse',
        `Skipped unreadable JSON file: ${normalized}`,
        err instanceof Error ? err.message : undefined
      );
    }

    const pct = 28 + ((i + 1) / Math.max(1, totalMetaFiles)) * 30;
    emitProgress('parsing', pct, `Parsing ${baseName}...`, processed, totalEntries);
  }

  // Step 3B: Parse HTML metadata files (full parity for HTML-format Instagram exports!)
  if (htmlPaths.length > 0) {
    for (let i = 0; i < htmlPaths.length; i++) {
      const { normalized, actual } = htmlPaths[i];
      const lower = normalized.toLowerCase();
      const baseName = lower.split('/').pop() || '';
      processed++;

      const isPosts = /^posts(_\d+)?\.html?$/.test(baseName);
      const isArchived = /^archived_posts(_\d+)?\.html?$/.test(baseName);
      const isStories = /^stories(_\d+)?\.html?$/.test(baseName);
      const isReels = /^reels(_\d+)?\.html?$/.test(baseName);
      const isProfile =
        /^personal_information\.html?$/.test(baseName) ||
        /^instagram_profile_information\.html?$/.test(baseName) ||
        /^profile_information\.html?$/.test(baseName) ||
        /^account_information\.html?$/.test(baseName);
      const isProfilePhotos = /^profile_photos\.html?$/.test(baseName);
      const isFollowing = /^following(_\d+)?\.html?$/.test(baseName);
      const isFollowers = /^followers(_\d+)?\.html?$/.test(baseName);
      const isCloseFriends = /^close_friends\.html?$/.test(baseName);
      const isSaved =
        /^saved_posts(_\d+)?\.html?$/.test(baseName) ||
        /^saved_collections(_\d+)?\.html?$/.test(baseName);

      if (
        !isPosts &&
        !isArchived &&
        !isStories &&
        !isReels &&
        !isProfile &&
        !isProfilePhotos &&
        !isFollowing &&
        !isFollowers &&
        !isCloseFriends &&
        !isSaved
      ) {
        continue;
      }

      try {
        const html = await zip.files[actual].async('string');

        if (isPosts && posts.length === 0) {
          const extracted = parseHtmlMediaExport(html, 'post', normalized);
          posts.push(...extracted);
          markParsed(actual, 'Posts (HTML)');
          emitLog('success', 'Parse', `Extracted ${extracted.length} posts from HTML (${normalized})`);
        } else if (isArchived && archivedPosts.length === 0) {
          const extracted = parseHtmlMediaExport(html, 'archived_post', normalized);
          archivedPosts.push(...extracted);
          markParsed(actual, 'Archived Posts (HTML)');
          emitLog(
            'info',
            'Parse',
            `Extracted ${extracted.length} archived posts from HTML (${normalized})`
          );
        } else if (isStories && stories.length === 0) {
          const extracted = parseHtmlMediaExport(html, 'story', normalized);
          stories.push(...extracted);
          markParsed(actual, 'Stories (HTML)');
          emitLog('success', 'Parse', `Extracted ${extracted.length} stories from HTML (${normalized})`);
        } else if (isReels && reels.length === 0) {
          const extracted = parseHtmlMediaExport(html, 'reel', normalized);
          reels.push(...extracted);
          markParsed(actual, 'Reels (HTML)');
          emitLog('success', 'Parse', `Extracted ${extracted.length} reels from HTML (${normalized})`);
        } else if (isProfile) {
          const res = parseHtmlProfileExport(html);
          mergeProfile(profile, res.profile);
          if (res.profilePhotoUri && !profilePhotoUri) {
            profilePhotoUri = res.profilePhotoUri;
          }
          markParsed(actual, 'Profile & Bio (HTML)');
          emitLog(
            'success',
            'Parse',
            `Loaded profile details from HTML (${normalized})${
              profile.username ? ` (@${profile.username})` : ''
            }`
          );
        } else if (isProfilePhotos && !profilePhotoUri) {
          const extracted = parseHtmlMediaExport(html, 'post', normalized);
          if (extracted[0]?.media[0]?.uri) {
            profilePhotoUri = extracted[0].media[0].uri;
            markParsed(actual, 'Profile Photo (HTML)');
            emitLog('info', 'Parse', `Located profile avatar reference in HTML (${normalized})`);
          }
        } else if (isFollowing) {
          const extracted = parseHtmlRelationshipsExport(html, 'following');
          const added = mergeAccountsDedup(following, extracted);
          markParsed(actual, 'Following (HTML)');
          emitLog('success', 'Parse', `Indexed ${added} followed accounts from HTML (${normalized})`);
        } else if (isFollowers) {
          const extracted = parseHtmlRelationshipsExport(html, 'follower');
          const added = mergeAccountsDedup(followers, extracted);
          markParsed(actual, 'Followers (HTML)');
          emitLog('info', 'Parse', `Indexed ${added} followers from HTML (${normalized})`);
        } else if (isCloseFriends) {
          const extracted = parseHtmlRelationshipsExport(html, 'close_friend');
          const added = mergeAccountsDedup(closeFriends, extracted);
          markParsed(actual, 'Close Friends (HTML)');
          emitLog('info', 'Parse', `Indexed ${added} close friends from HTML (${normalized})`);
        } else if (isSaved) {
          const extracted = parseHtmlSavedExport(html);
          savedItems.push(...extracted);
          markParsed(actual, 'Saved (HTML)');
          emitLog('success', 'Parse', `Indexed ${extracted.length} saved items from HTML (${normalized})`);
        }
      } catch (err) {
        emitLog(
          'warn',
          'Parse',
          `Skipped unreadable HTML file: ${normalized}`,
          err instanceof Error ? err.message : undefined
        );
      }

      const pct = 28 + ((jsonPaths.length + i + 1) / Math.max(1, totalMetaFiles)) * 30;
      emitProgress('parsing', pct, `Parsing ${baseName}...`, processed, totalEntries);
    }
  }

  // Fallback: infer username from ZIP wrapper folder name (`instagram-username-2026-...`) if Profile had no username
  if (!profile.username) {
    const folderSource = commonPrefix || meta.fileName;
    const folderMatch = folderSource.match(/instagram-([A-Za-z0-9._]{2,30})-\d{4}-\d{2}-\d{2}/i);
    if (folderMatch) {
      profile.username = folderMatch[1];
      emitLog(
        'info',
        'Profile',
        `Inferred username @${profile.username} from export archive name`
      );
    }
  }

  // Fallback: locate profile photo directly in `media/profile/` if no profile_photos JSON/HTML referenced it
  if (!profilePhotoUri) {
    const profileMedia = mediaPaths.find((p) => p.normalized.toLowerCase().includes('/profile/'));
    if (profileMedia) {
      profilePhotoUri = profileMedia.normalized;
      emitLog('info', 'Profile', `Found profile photo directly at ${profileMedia.normalized}`);
    }
  }

  if (encodingFixesCount > 0) {
    emitLog(
      'info',
      'Decode',
      `Repaired Instagram UTF-8 character encoding across ${encodingFixesCount} caption & text fields`
    );
  }

  await tinyYield(shouldYield);

  // Fallback for media-only ZIPs or zips where metadata didn't match posts
  if (posts.length === 0 && stories.length === 0 && reels.length === 0 && mediaPaths.length > 0) {
    emitLog(
      'warn',
      'Fallback',
      `No Instagram post metadata matched; organizing ${mediaPaths.length} media files directly by folder`
    );
    mediaPaths.forEach(({ normalized, actual }, idx) => {
      const lower = normalized.toLowerCase();
      if (lower.includes('/profile/')) return;
      const category: PostCategory = lower.includes('stories')
        ? 'story'
        : lower.includes('reels')
        ? 'reel'
        : 'post';
      const fileName = normalized.split('/').pop() || `media_${idx + 1}.jpg`;
      const entry: OrganizedPost = {
        id: `fallback_${category}_${idx}_${fileName}`,
        category,
        caption: '',
        creationTimestamp: Math.floor((zip.files[actual].date?.getTime() || Date.now()) / 1000),
        media: [
          {
            id: `fallback_asset_${idx}_${fileName}`,
            uri: normalized,
            zipPath: actual,
            fileName,
            kind: detectMediaKind(normalized),
            creationTimestamp: Math.floor((zip.files[actual].date?.getTime() || Date.now()) / 1000),
          },
        ],
        isCarousel: false,
        sourceFile: normalized,
      };
      if (category === 'story') stories.push(entry);
      else if (category === 'reel') reels.push(entry);
      else posts.push(entry);
    });
  }

  // Diagnostic hints if specific sections were missing from the user's Meta export selection
  if (!profile.fullName && !profile.bio && !profile.email) {
    emitLog(
      'warn',
      'Coverage',
      'No personal_information file found in this ZIP (Meta only includes it when "Personal information" is checked during export)'
    );
  }
  if (following.length === 0) {
    emitLog(
      'warn',
      'Coverage',
      'No following.json or following.html found in this ZIP (check "Followers and following" in Meta Accounts Center to include it)'
    );
  }
  if (savedItems.length === 0) {
    emitLog(
      'info',
      'Coverage',
      'No saved_posts or saved_collections file found in this ZIP'
    );
  }

  // Step 4: Link & extract media blobs for preview & one-click download
  const allPostGroups = [...posts, ...archivedPosts, ...stories, ...reels];
  const allAssets: MediaAsset[] = [];
  for (const p of allPostGroups) {
    for (const m of p.media) allAssets.push(m);
  }

  let profilePhotoAsset: MediaAsset | undefined;
  if (profilePhotoUri) {
    profilePhotoAsset = {
      id: 'profile_photo_primary',
      uri: profilePhotoUri,
      zipPath: null,
      fileName: profilePhotoUri.split('/').pop() || 'profile.jpg',
      kind: detectMediaKind(profilePhotoUri),
      creationTimestamp: 0,
    };
    allAssets.push(profilePhotoAsset);
  }

  let mediaLinkedCount = 0;
  let mediaMissingCount = 0;

  emitProgress(
    'linking_media',
    62,
    `Linking ${allAssets.length} media assets...`,
    processed,
    totalEntries
  );

  for (let i = 0; i < allAssets.length; i++) {
    const asset = allAssets[i];
    const resolvedPath =
      asset.zipPath ||
      resolveMediaZipPath(asset.uri, normalizedToActualPath, fileNameToActualPath);

    if (resolvedPath && zip.files[resolvedPath]) {
      asset.zipPath = resolvedPath;
      const manifestEntry = manifestMap.get(resolvedPath);
      if (manifestEntry) manifestEntry.status = 'media_linked';

      try {
        const blob = await zip.files[resolvedPath].async('blob');
        asset.blob = blob;
        asset.sizeBytes = blob.size;
        if (shouldCreateUrls) {
          asset.objectUrl = URL.createObjectURL(blob);
        }
        mediaLinkedCount++;
      } catch {
        mediaMissingCount++;
        emitLog('warn', 'Media', `Failed to unpack media file: ${resolvedPath}`);
      }
    } else {
      mediaMissingCount++;
      emitLog('warn', 'Media', `Media file not found inside ZIP: ${asset.uri}`);
    }

    processed = Math.min(totalEntries, processed + 1);
    const pct = 62 + ((i + 1) / Math.max(1, allAssets.length)) * 30;
    emitProgress(
      'linking_media',
      pct,
      `Unpacking media ${i + 1} of ${allAssets.length}...`,
      processed,
      totalEntries
    );
  }

  if (profilePhotoAsset && profilePhotoAsset.zipPath) {
    profile.profilePhoto = profilePhotoAsset;
  }

  emitLog(
    'success',
    'Media',
    `Linked ${mediaLinkedCount} media files ready for instant preview & download`,
    mediaMissingCount > 0 ? `${mediaMissingCount} missing references noted` : undefined
  );

  await tinyYield(shouldYield);

  // Step 5: Sort & compute hashtag bank
  emitProgress(
    'organizing',
    95,
    'Finalizing chronological restoration index & hashtag bank...',
    totalEntries,
    totalEntries
  );

  posts.sort((a, b) => b.creationTimestamp - a.creationTimestamp);
  archivedPosts.sort((a, b) => b.creationTimestamp - a.creationTimestamp);
  stories.sort((a, b) => b.creationTimestamp - a.creationTimestamp);
  reels.sort((a, b) => b.creationTimestamp - a.creationTimestamp);
  following.sort((a, b) => b.timestamp - a.timestamp);
  followers.sort((a, b) => b.timestamp - a.timestamp);
  closeFriends.sort((a, b) => b.timestamp - a.timestamp);

  const hashtags = extractTopHashtags([...posts, ...archivedPosts, ...reels]);
  const manifest = Array.from(manifestMap.values()).sort((a, b) =>
    a.normalizedPath.localeCompare(b.normalizedPath)
  );

  const archiveId = `${meta.fileName}_${meta.fileSizeBytes}_${posts.length}_${following.length}`;

  const result: ParsedInstagramArchive = {
    archiveId,
    fileName: meta.fileName,
    fileSizeBytes: meta.fileSizeBytes,
    parsedAt: Date.now(),
    profile,
    posts,
    archivedPosts,
    stories,
    reels,
    following,
    followers,
    closeFriends,
    savedItems,
    hashtags,
    manifest,
    stats: {
      totalZipEntries: totalEntries,
      detectedFormat,
      postsCount: posts.length,
      archivedPostsCount: archivedPosts.length,
      storiesCount: stories.length,
      reelsCount: reels.length,
      mediaLinkedCount,
      mediaMissingCount,
      followingCount: following.length,
      followersCount: followers.length,
      closeFriendsCount: closeFriends.length,
      savedCount: savedItems.length,
      encodingFixesCount,
    },
  };

  emitLog(
    'success',
    'Complete',
    `Archive organized in ${Date.now() - startTime}ms: ${posts.length} posts, ${stories.length} stories, ${reels.length} reels, ${following.length} following, ${savedItems.length} saved`
  );
  emitProgress(
    'complete',
    100,
    'Archive ready for account restoration',
    totalEntries,
    totalEntries
  );

  return result;
}
