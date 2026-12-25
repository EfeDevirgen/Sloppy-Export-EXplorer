import JSZip from 'jszip';
import type { OrganizedPost, ParsedInstagramArchive } from '../types/archive';
import {
  formatIsoDatePrefix,
  formatTimestampDateTime,
  getFileExtension,
  slugifyFilename,
} from './encoding';

export interface OrganizedExportOptions {
  includeStories?: boolean;
  includeReels?: boolean;
  includeFollowingCsv?: boolean;
  onProgress?: (percent: number, label: string) => void;
}

function buildPostCaptionTxt(post: OrganizedPost, index: number): string {
  const lines = [
    `Post #${String(index + 1).padStart(2, '0')}`,
    `Original Date: ${formatTimestampDateTime(post.creationTimestamp)}`,
  ];
  if (post.location) {
    lines.push(`Location: ${post.location}`);
  }
  lines.push(`Slides: ${post.media.length}`);
  lines.push('----------------------------------------');
  lines.push('');
  lines.push(post.caption || '(No caption)');
  lines.push('');
  return lines.join('\n');
}

function escapeCsvCell(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/**
 * Packages the parsed Instagram archive into a clean, human-friendly folder structure
 * designed specifically for manually restoring content onto a new Instagram account:
 *
 *   01_Profile/profile_details.txt
 *   02_Posts/2025-04-12_01_kyoto-dusk/caption.txt + slide_01.jpg ...
 *   03_Stories/2025-04-12_01_story/caption.txt + media_01.jpg
 *   04_Reels/...
 *   05_Following_List.csv
 *   06_Saved_Posts.txt
 *   RESTORE_CHECKLIST.md
 */
export async function buildOrganizedRestorationZip(
  archive: ParsedInstagramArchive,
  options: OrganizedExportOptions = {}
): Promise<Blob> {
  const {
    includeStories = true,
    includeReels = true,
    includeFollowingCsv = true,
    onProgress,
  } = options;

  const outZip = new JSZip();
  onProgress?.(5, 'Creating profile summary...');

  // 01_Profile
  const profileFolder = outZip.folder('01_Profile')!;
  const profileText = [
    'INSTAGRAM PROFILE RESTORATION SHEET',
    '===================================',
    `Username: ${archive.profile.username ? '@' + archive.profile.username : '(not listed)'}`,
    `Display Name: ${archive.profile.fullName || '(not listed)'}`,
    `Website: ${archive.profile.website || '(not listed)'}`,
    '',
    'Bio:',
    archive.profile.bio || '(empty)',
    '',
  ].join('\n');
  profileFolder.file('profile_details.txt', profileText);

  if (archive.profile.profilePhoto?.blob) {
    const ext = getFileExtension(archive.profile.profilePhoto.fileName, 'jpg');
    profileFolder.file(`profile_photo.${ext}`, archive.profile.profilePhoto.blob);
  }

  // 02_Posts (chronological oldest-first so users can repost in original order!)
  const postsChrono = [...archive.posts].sort(
    (a, b) => a.creationTimestamp - b.creationTimestamp
  );
  const postsFolder = outZip.folder('02_Posts')!;

  postsChrono.forEach((post, idx) => {
    const datePrefix = formatIsoDatePrefix(post.creationTimestamp);
    const num = String(idx + 1).padStart(3, '0');
    const slug = slugifyFilename(post.caption, 'post', 28);
    const folderName = `${num}_${datePrefix}_${slug}`;
    const postDir = postsFolder.folder(folderName)!;

    postDir.file('caption.txt', buildPostCaptionTxt(post, idx));

    post.media.forEach((asset, mIdx) => {
      if (asset.blob) {
        const ext = getFileExtension(asset.fileName, asset.kind === 'video' ? 'mp4' : 'jpg');
        const slideName =
          post.media.length > 1
            ? `slide_${String(mIdx + 1).padStart(2, '0')}.${ext}`
            : `media.${ext}`;
        postDir.file(slideName, asset.blob);
      }
    });
  });

  onProgress?.(40, 'Organizing stories and reels...');

  if (includeStories && archive.stories.length > 0) {
    const storiesFolder = outZip.folder('03_Stories')!;
    const storiesChrono = [...archive.stories].sort(
      (a, b) => a.creationTimestamp - b.creationTimestamp
    );
    storiesChrono.forEach((story, idx) => {
      const datePrefix = formatIsoDatePrefix(story.creationTimestamp);
      const num = String(idx + 1).padStart(3, '0');
      const asset = story.media[0];
      if (asset?.blob) {
        const ext = getFileExtension(asset.fileName, asset.kind === 'video' ? 'mp4' : 'jpg');
        storiesFolder.file(`${num}_${datePrefix}_story.${ext}`, asset.blob);
      }
      if (story.caption) {
        storiesFolder.file(`${num}_${datePrefix}_caption.txt`, story.caption);
      }
    });
  }

  if (includeReels && archive.reels.length > 0) {
    const reelsFolder = outZip.folder('04_Reels')!;
    const reelsChrono = [...archive.reels].sort(
      (a, b) => a.creationTimestamp - b.creationTimestamp
    );
    reelsChrono.forEach((reel, idx) => {
      const datePrefix = formatIsoDatePrefix(reel.creationTimestamp);
      const num = String(idx + 1).padStart(3, '0');
      const slug = slugifyFilename(reel.caption, 'reel', 24);
      const dir = reelsFolder.folder(`${num}_${datePrefix}_${slug}`)!;
      dir.file('caption.txt', buildPostCaptionTxt(reel, idx));
      reel.media.forEach((asset, mIdx) => {
        if (asset.blob) {
          const ext = getFileExtension(asset.fileName, 'mp4');
          dir.file(`reel_${String(mIdx + 1).padStart(2, '0')}.${ext}`, asset.blob);
        }
      });
    });
  }

  onProgress?.(65, 'Building following CSV and restore checklist...');

  if (includeFollowingCsv && archive.following.length > 0) {
    const csvRows = [
      'Username,Profile URL,Followed Date',
      ...archive.following.map((acc) =>
        [
          escapeCsvCell(`@${acc.username}`),
          escapeCsvCell(acc.href),
          escapeCsvCell(formatIsoDatePrefix(acc.timestamp)),
        ].join(',')
      ),
    ];
    outZip.file('05_Following_List.csv', csvRows.join('\n'));
  }

  if (archive.savedItems.length > 0) {
    const savedLines = archive.savedItems.map(
      (item, idx) =>
        `${idx + 1}. [${item.collectionName}] ${item.title}${item.href ? ` — ${item.href}` : ''}`
    );
    outZip.file('06_Saved_Posts.txt', savedLines.join('\n'));
  }

  const checklist = [
    '# Instagram Account Restoration Checklist',
    '',
    `Source Archive: ${archive.fileName}`,
    `Profile: ${archive.profile.username ? '@' + archive.profile.username : 'Unknown'}`,
    '',
    '## Step 1: Restore Profile Details',
    '- Open `01_Profile/profile_details.txt` and paste your Display Name, Bio, and Website.',
    '- Upload `01_Profile/profile_photo.*` if included.',
    '',
    `## Step 2: Repost Your Feed (${postsChrono.length} posts, oldest to newest)`,
    ...postsChrono.map((p, idx) => {
      const date = formatIsoDatePrefix(p.creationTimestamp);
      const preview = (p.caption || 'No caption').replace(/\s+/g, ' ').slice(0, 64);
      return `- [ ] ${String(idx + 1).padStart(3, '0')} (${date}) — ${preview}`;
    }),
    '',
    `## Step 3: Re-follow Key Accounts (${archive.following.length} accounts)`,
    '- Open `05_Following_List.csv` to visit and re-follow accounts at a natural pace.',
    '',
  ].join('\n');

  outZip.file('RESTORE_CHECKLIST.md', checklist);

  onProgress?.(80, 'Compressing organized ZIP bundle...');

  const blob = await outZip.generateAsync(
    { type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } },
    (metadata) => {
      const mapped = 80 + (metadata.percent / 100) * 20;
      onProgress?.(Math.round(mapped), 'Compressing organized ZIP bundle...');
    }
  );

  onProgress?.(100, 'Organized ZIP ready');
  return blob;
}

export async function buildSinglePostZip(post: OrganizedPost, index: number): Promise<Blob> {
  const zip = new JSZip();
  zip.file('caption.txt', buildPostCaptionTxt(post, index));
  post.media.forEach((asset, mIdx) => {
    if (asset.blob) {
      const ext = getFileExtension(asset.fileName, asset.kind === 'video' ? 'mp4' : 'jpg');
      const name =
        post.media.length > 1
          ? `slide_${String(mIdx + 1).padStart(2, '0')}.${ext}`
          : `media.${ext}`;
      zip.file(name, asset.blob);
    }
  });
  return zip.generateAsync({ type: 'blob' });
}
