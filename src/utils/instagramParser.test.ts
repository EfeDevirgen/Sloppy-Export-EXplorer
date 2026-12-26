import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { fixInstagramEncoding, formatBytes, slugifyFilename } from './encoding';
import {
  detectCommonRootPrefix,
  extractTopHashtags,
  extractUsernameFromInstagramUrl,
  parseHtmlMediaExport,
  parseHtmlProfileExport,
  parseHtmlRelationshipsExport,
  parseHtmlSavedExport,
  parseInstagramZip,
  parsePostsJson,
  parseProfileJson,
  parseRelationshipsJson,
  parseSavedJson,
} from './instagramParser';
import { buildOrganizedRestorationZip } from './exportOrganizer';
import { analyzeFollowingNetwork } from './networkAnalysis';
import { compareInstagramArchives } from './archiveComparison';
import {
  enforceSelectionCap,
  getNextBatchRange,
  MAX_SAFE_TAB_SELECTION,
  parseAccountRangeInput,
  selectAllWithCap,
  selectNextBatch,
  selectRangeWithCap,
  toggleHandleWithCap,
} from './clipboardAndDownload';
import type {
  FollowingAccount,
  ParsedInstagramArchive,
  ProcessingProgress,
  StatusLogEntry,
} from '../types/archive';

function encodeMojibake(str: string): string {
  const bytes = new TextEncoder().encode(str);
  return Array.from(bytes, (b) => String.fromCharCode(b)).join('');
}

test('fixInstagramEncoding repairs Latin-1 double-encoded UTF-8 emojis and accents', () => {
  const mojibake = encodeMojibake('Kyoto dusk 🏮 & Mira Lindström');
  assert.notEqual(mojibake, 'Kyoto dusk 🏮 & Mira Lindström');

  const res = fixInstagramEncoding(mojibake);
  assert.equal(res.wasFixed, true);
  assert.equal(res.text, 'Kyoto dusk 🏮 & Mira Lindström');

  const ascii = fixInstagramEncoding('Simple caption');
  assert.equal(ascii.wasFixed, false);
  assert.equal(ascii.text, 'Simple caption');

  const alreadyValid = fixInstagramEncoding('Already clean 📷');
  assert.equal(alreadyValid.wasFixed, false);
  assert.equal(alreadyValid.text, 'Already clean 📷');
});

test('formatBytes, slugifyFilename, and extractUsernameFromInstagramUrl work reliably', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(1536), '1.5 KB');
  assert.equal(slugifyFilename('Café in Kyoto 🏮!', 'post'), 'cafe-in-kyoto');
  assert.equal(slugifyFilename('   ', 'fallback-post'), 'fallback-post');

  assert.equal(
    extractUsernameFromInstagramUrl('https://www.instagram.com/_u/modern.meta.user'),
    'modern.meta.user'
  );
  assert.equal(
    extractUsernameFromInstagramUrl('https://www.instagram.com/classic_user/'),
    'classic_user'
  );
  assert.equal(extractUsernameFromInstagramUrl('https://www.instagram.com/p/C8xyz/'), '');
});

test('detectCommonRootPrefix strips wrapper directories but preserves known IG roots', () => {
  assert.equal(
    detectCommonRootPrefix([
      'instagram-user-2026/your_instagram_activity/media/posts_1.json',
      'instagram-user-2026/media/posts/photo.jpg',
    ]),
    'instagram-user-2026/'
  );
  assert.equal(detectCommonRootPrefix(['media/posts/a.jpg', 'media/stories/b.jpg']), '');
});

test('parsePostsJson groups carousels and extracts hashtags & decoded captions', () => {
  const raw = [
    {
      title: encodeMojibake('Carousel trip 🌊 #travel #kyoto #Travel'),
      creation_timestamp: 1700000000,
      media: [
        {
          uri: 'media/posts/slide1.jpg',
          media_metadata: { photo_metadata: { exif_data: [{ place_name: 'Lisbon' }] } },
        },
        { uri: 'media/posts/slide2.jpg' },
      ],
    },
  ];

  const { posts, encodingFixes } = parsePostsJson(raw, 'post', 'posts_1.json');
  assert.equal(posts.length, 1);
  assert.equal(posts[0].isCarousel, true);
  assert.equal(posts[0].media.length, 2);
  assert.equal(posts[0].caption, 'Carousel trip 🌊 #travel #kyoto #Travel');
  assert.equal(posts[0].location, 'Lisbon');
  assert.equal(encodingFixes, 1);

  const tags = extractTopHashtags(posts);
  assert.deepEqual(tags, [
    { tag: '#travel', count: 2 },
    { tag: '#kyoto', count: 1 },
  ]);
});

test('parseProfileJson supports media_map_data profile photos and localized field labels', () => {
  const profileRaw = {
    profile_user: [
      {
        media_map_data: {
          'Profile Photo': { uri: 'media/profile/avatar_2026.jpg' },
        },
        string_map_data: {
          'Kullanıcı Adı': { value: 'efe.archive' },
          Ad: { value: encodeMojibake('Efe Devirgen') },
          Biyografi: { value: 'Photography & code' },
          'Web Sitesi': { value: 'https://efe.example' },
        },
      },
    ],
  };
  const { profile, profilePhotoUri } = parseProfileJson(profileRaw);
  assert.equal(profile.username, 'efe.archive');
  assert.equal(profile.fullName, 'Efe Devirgen');
  assert.equal(profile.bio, 'Photography & code');
  assert.equal(profile.website, 'https://efe.example');
  assert.equal(profilePhotoUri, 'media/profile/avatar_2026.jpg');
});

test('parseRelationshipsJson handles 2025/2026 Meta following.json without value field (/_u/ URL + title)', () => {
  const followingRaw = {
    relationships_following: [
      {
        title: 'friend_from_title',
        string_list_data: [
          { href: 'https://www.instagram.com/_u/friend_from_title', timestamp: 1710000000 },
        ],
      },
      {
        string_list_data: [
          { href: 'https://www.instagram.com/_u/friend_only_in_url', timestamp: 1710000500 },
        ],
      },
    ],
  };
  const { accounts } = parseRelationshipsJson(followingRaw, 'following');
  assert.equal(accounts.length, 2);
  assert.equal(accounts[0].username, 'friend_from_title');
  assert.equal(accounts[1].username, 'friend_only_in_url');
});

test('parseSavedJson handles saved_collections.json collection headers + links', () => {
  const raw = {
    saved_saved_collections: [
      { string_map_data: { Name: { value: 'Design Refs' } } },
      {
        title: 'studio.ref',
        string_map_data: {
          'Added Time': { href: 'https://www.instagram.com/p/C9xRef/', timestamp: 1760000000 },
        },
      },
    ],
  };
  const { items } = parseSavedJson(raw);
  assert.equal(items.length, 1);
  assert.equal(items[0].collectionName, 'Design Refs');
  assert.equal(items[0].title, 'studio.ref');
  assert.equal(items[0].href, 'https://www.instagram.com/p/C9xRef/');
});

test('HTML-format parsers extract profile, following, saved links, and posts from real Meta HTML structure', () => {
  const profileHtml = `
    <div class="pam">
      <img src="media/profile/my_avatar.jpg" />
      <table>
        <tr><td>Username</td><td><div>html.user</div></td></tr>
        <tr><td>Name</td><td><div>Taylor Reed</div></td></tr>
        <tr><td>Bio</td><td><div>Building things<br/>Seattle</div></td></tr>
        <tr><td>Website</td><td><div>https://taylor.dev</div></td></tr>
      </table>
    </div>
  `;
  const prof = parseHtmlProfileExport(profileHtml);
  assert.equal(prof.profile.username, 'html.user');
  assert.equal(prof.profile.fullName, 'Taylor Reed');
  assert.equal(prof.profile.bio, 'Building things\nSeattle');
  assert.equal(prof.profile.website, 'https://taylor.dev');
  assert.equal(prof.profilePhotoUri, 'media/profile/my_avatar.jpg');

  const followingHtml = `
    <div class="pam">
      <a target="_blank" href="https://www.instagram.com/_u/creator.one">creator.one</a>
      <div>Jan 14, 2026 4:10 pm</div>
    </div>
    <div class="pam">
      <a target="_blank" href="https://www.instagram.com/creator.two">creator.two</a>
      <div>Feb 02, 2026 9:00 am</div>
    </div>
  `;
  const following = parseHtmlRelationshipsExport(followingHtml, 'following');
  assert.equal(following.length, 2);
  assert.equal(following[0].username, 'creator.one');
  assert.ok(following[0].timestamp > 0);
  assert.equal(following[1].username, 'creator.two');

  const savedHtml = `
    <div class="pam">
      <h2>architecture.daily</h2>
      <a href="https://www.instagram.com/p/C9HtmlSaved1/">https://www.instagram.com/p/C9HtmlSaved1/</a>
      <div>Mar 10, 2026 11:22 am</div>
    </div>
  `;
  const saved = parseHtmlSavedExport(savedHtml);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].title, 'architecture.daily');
  assert.equal(saved[0].href, 'https://www.instagram.com/p/C9HtmlSaved1/');

  const postHtml = `
    <div class="pam">
      <h2>Sunset walk &amp; coffee</h2>
      <img src="media/posts/202504/sunset.jpg" />
      <div>Apr 14, 2025, 6:15 PM</div>
    </div>
  `;
  const posts = parseHtmlMediaExport(postHtml, 'post', 'posts_1.html');
  assert.equal(posts.length, 1);
  assert.equal(posts[0].caption, 'Sunset walk & coffee');
});

test('parseInstagramZip handles a complete HTML-format Instagram export ZIP end-to-end', async () => {
  const zip = new JSZip();
  const root = zip.folder('instagram-html.tester-2026-04-20-abc')!;
  const fakeJpg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);

  root.file('media/posts/202604/pic1.jpg', fakeJpg);
  root.file('media/profile/avatar.jpg', fakeJpg);
  root.file(
    'your_instagram_activity/media/posts_1.html',
    `<div class="pam"><h2>Hello HTML #restored</h2><img src="media/posts/202604/pic1.jpg" /><div>Apr 18, 2026 2:00 PM</div></div>`
  );
  root.file(
    'personal_information/personal_information/personal_information.html',
    `<table><tr><td>Username</td><td>html.tester</td></tr><tr><td>Bio</td><td>HTML export bio</td></tr></table>`
  );
  root.file(
    'connections/followers_and_following/following.html',
    `<div><a href="https://www.instagram.com/_u/alice.photo">alice.photo</a><div>Apr 01, 2026 10:00 AM</div></div>`
  );
  root.file(
    'connections/followers_and_following/close_friends.html',
    `<div><a href="https://www.instagram.com/_u/alice.photo">alice.photo</a><div>Apr 01, 2026 10:05 AM</div></div>`
  );
  root.file(
    'your_instagram_activity/saved/saved_posts.html',
    `<div><h2>saved.creator</h2><a href="https://www.instagram.com/p/C9TestHtml/">Saved Link</a><div>Apr 12, 2026 8:00 AM</div></div>`
  );

  const buffer = await zip.generateAsync({ type: 'uint8array' });
  const parsed = await parseInstagramZip(
    buffer,
    { fileName: 'instagram-html.tester-2026-04-20-abc.zip', fileSizeBytes: buffer.byteLength },
    { createObjectUrls: false }
  );

  assert.equal(parsed.stats.detectedFormat, 'html');
  assert.equal(parsed.posts.length, 1);
  assert.equal(parsed.profile.username, 'html.tester');
  assert.equal(parsed.profile.bio, 'HTML export bio');
  assert.ok(parsed.profile.profilePhoto);
  assert.equal(parsed.following.length, 1);
  assert.equal(parsed.following[0].username, 'alice.photo');
  assert.equal(parsed.closeFriends.length, 1);
  assert.equal(parsed.savedItems.length, 1);
  assert.equal(parsed.savedItems[0].title, 'saved.creator');
  assert.equal(parsed.hashtags[0].tag, '#restored');
  assert.ok(parsed.manifest.length >= 7);
});

test('parseInstagramZip unpacks JSON ZIP, emits progress & logs, and builds organized export ZIP', async () => {
  const zip = new JSZip();
  const root = zip.folder('instagram-demo-2026')!;
  const fakeJpg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);

  root.file('media/posts/202601/photo1.jpg', fakeJpg);
  root.file('media/posts/202601/photo2.jpg', fakeJpg);
  root.file(
    'your_instagram_activity/media/posts_1.json',
    JSON.stringify([
      {
        title: encodeMojibake('First restored post 📷 #archive'),
        creation_timestamp: 1768000000,
        media: [
          { uri: 'media/posts/202601/photo1.jpg', creation_timestamp: 1768000000 },
          { uri: 'media/posts/202601/photo2.jpg', creation_timestamp: 1768000005 },
        ],
      },
    ])
  );
  root.file(
    'personal_information/personal_information/personal_information.json',
    JSON.stringify({
      profile_user: [
        {
          string_map_data: {
            Username: { value: 'demo.user' },
            Bio: { value: 'Hello world' },
          },
        },
      ],
    })
  );
  root.file(
    'connections/followers_and_following/following.json',
    JSON.stringify({
      relationships_following: [
        {
          string_list_data: [
            {
              value: 'studio.friend',
              href: 'https://www.instagram.com/studio.friend',
              timestamp: 1768000000,
            },
          ],
        },
      ],
    })
  );

  const buffer = await zip.generateAsync({ type: 'uint8array' });
  const progressEvents: ProcessingProgress[] = [];
  const logs: StatusLogEntry[] = [];

  const parsed = await parseInstagramZip(
    buffer,
    { fileName: 'instagram-demo-2026.zip', fileSizeBytes: buffer.byteLength },
    {
      createObjectUrls: false,
      onProgress: (p) => progressEvents.push(p),
      onLog: (l) => logs.push(l),
    }
  );

  assert.equal(parsed.posts.length, 1);
  assert.equal(parsed.posts[0].caption, 'First restored post 📷 #archive');
  assert.equal(parsed.stats.mediaLinkedCount, 2);
  assert.equal(parsed.profile.username, 'demo.user');
  assert.equal(parsed.following.length, 1);
  assert.equal(progressEvents[progressEvents.length - 1].phase, 'complete');
  assert.equal(progressEvents[progressEvents.length - 1].percent, 100);
  assert.ok(logs.length >= 4);

  const organizedBlob = await buildOrganizedRestorationZip(parsed);
  const organizedZip = await JSZip.loadAsync(await organizedBlob.arrayBuffer());
  const outPaths = Object.keys(organizedZip.files);

  assert.ok(outPaths.includes('01_Profile/profile_details.txt'));
  assert.ok(outPaths.includes('05_Following_List.csv'));
  assert.ok(outPaths.includes('RESTORE_CHECKLIST.md'));
  assert.ok(outPaths.some((p) => p.startsWith('02_Posts/') && p.endsWith('caption.txt')));
});

test('parseInstagramZip rejects invalid non-ZIP files cleanly with error status', async () => {
  const invalidBytes = new TextEncoder().encode('not a zip file');
  const progressEvents: ProcessingProgress[] = [];
  const logs: StatusLogEntry[] = [];

  await assert.rejects(
    () =>
      parseInstagramZip(
        invalidBytes,
        { fileName: 'notes.txt', fileSizeBytes: invalidBytes.byteLength },
        {
          createObjectUrls: false,
          onProgress: (p) => progressEvents.push(p),
          onLog: (l) => logs.push(l),
        }
      ),
    /Could not open ZIP archive/
  );

  assert.equal(progressEvents[progressEvents.length - 1].phase, 'error');
  assert.ok(logs.some((l) => l.level === 'error'));
});

test('analyzeFollowingNetwork identifies non-followers case-insensitively and guards against missing followers data', () => {
  const mk = (
    username: string,
    relationship: FollowingAccount['relationship']
  ): FollowingAccount => ({
    id: `acc_${username}`,
    username,
    href: `https://www.instagram.com/${username}`,
    timestamp: 1768000000,
    relationship,
  });

  const following = [
    mk('Alice.Studio', 'following'),
    mk('brand.account', 'following'),
    mk('celebrity_chef', 'following'),
  ];
  const followers = [mk('alice.studio', 'follower'), mk('fan.only', 'follower')];
  const closeFriends = [mk('Alice.Studio', 'close_friend')];

  const result = analyzeFollowingNetwork(following, followers, closeFriends);
  assert.equal(result.hasFollowersData, true);
  assert.deepEqual(
    result.mutuals.map((a) => a.username),
    ['Alice.Studio']
  );
  assert.deepEqual(
    result.notFollowingBack.map((a) => a.username),
    ['brand.account', 'celebrity_chef']
  );

  // When followers file was not included in the ZIP, do not falsely flag everyone as not following back
  const noFollowersResult = analyzeFollowingNetwork(following, [], closeFriends);
  assert.equal(noFollowersResult.hasFollowersData, false);
  assert.equal(noFollowersResult.notFollowingBack.length, 0);
  assert.equal(noFollowersResult.mutuals.length, 0);
});

test('compareInstagramArchives detects missing following sorted by priority, unreconnected followers, saved links, and posts', () => {
  const mkAcc = (
    username: string,
    relationship: FollowingAccount['relationship'],
    timestamp = 1768000000
  ): FollowingAccount => ({
    id: `${relationship}_${username}`,
    username,
    href: `https://www.instagram.com/${username}`,
    timestamp,
    relationship,
  });

  const makeArchive = (
    username: string,
    overrides: Partial<ParsedInstagramArchive>
  ): ParsedInstagramArchive => ({
    archiveId: `arch_${username}`,
    fileName: `${username}.zip`,
    fileSizeBytes: 1024,
    parsedAt: 1770000000,
    profile: {
      username,
      fullName: username,
      bio: '',
      website: '',
      email: '',
      phoneNumber: '',
      dateOfBirth: '',
      gender: '',
    },
    posts: [],
    archivedPosts: [],
    stories: [],
    reels: [],
    following: [],
    followers: [],
    closeFriends: [],
    savedItems: [],
    hashtags: [],
    manifest: [],
    stats: {
      totalZipEntries: 5,
      detectedFormat: 'json',
      postsCount: 0,
      archivedPostsCount: 0,
      storiesCount: 0,
      reelsCount: 0,
      mediaLinkedCount: 0,
      mediaMissingCount: 0,
      followingCount: 0,
      followersCount: 0,
      closeFriendsCount: 0,
      savedCount: 0,
      encodingFixesCount: 0,
    },
    ...overrides,
  });

  const oldArchive = makeArchive('old.account', {
    following: [
      mkAcc('regular.page', 'following', 1770000000),
      mkAcc('best.friend', 'following', 1760000000),
      mkAcc('old.mutual', 'following', 1765000000),
      mkAcc('Already.Followed', 'following', 1769000000),
    ],
    followers: [
      mkAcc('best.friend', 'follower'),
      mkAcc('old.mutual', 'follower'),
      mkAcc('reconnected.fan', 'follower'),
    ],
    closeFriends: [mkAcc('best.friend', 'close_friend')],
    savedItems: [
      {
        id: 's1',
        title: 'creator.one',
        collectionName: 'All Saved',
        href: 'https://www.instagram.com/p/ABC123/',
        timestamp: 1768000000,
      },
      {
        id: 's2',
        title: 'creator.two',
        collectionName: 'Design',
        href: 'https://www.instagram.com/p/XYZ789/',
        timestamp: 1769000000,
      },
    ],
    posts: [
      {
        id: 'p1',
        category: 'post',
        caption: 'Morning coffee in Portland ☕️',
        creationTimestamp: 1768000000,
        media: [],
        isCarousel: false,
        sourceFile: 'posts_1.json',
      },
      {
        id: 'p2',
        category: 'post',
        caption: 'Unreposted sunset trail photo',
        creationTimestamp: 1769000000,
        media: [],
        isCarousel: false,
        sourceFile: 'posts_1.json',
      },
    ],
  });

  const newArchive = makeArchive('new.account', {
    following: [
      mkAcc('already.followed', 'following', 1775000000),
      mkAcc('brand.new.follow', 'following', 1776000000),
    ],
    followers: [mkAcc('reconnected.fan', 'follower', 1775000000)],
    closeFriends: [],
    savedItems: [
      {
        id: 'ns1',
        title: 'creator.one',
        collectionName: 'All Saved',
        href: 'https://instagram.com/p/abc123',
        timestamp: 1775000000,
      },
    ],
    posts: [
      {
        id: 'np1',
        category: 'post',
        caption: '  Morning   coffee in Portland ☕️ ',
        creationTimestamp: 1775000000,
        media: [],
        isCarousel: false,
        sourceFile: 'posts_1.json',
      },
    ],
  });

  const diff = compareInstagramArchives(oldArchive, newArchive);

  // Missing following sorted by priority: Close Friend -> Old Mutual -> Regular
  assert.deepEqual(
    diff.missingFollowing.map((a) => a.username),
    ['best.friend', 'old.mutual', 'regular.page']
  );
  assert.equal(diff.missingFollowing[0].wasOldCloseFriend, true);
  assert.equal(diff.missingFollowing[1].wasOldMutual, true);

  // Case-insensitive match for already followed
  assert.deepEqual(
    diff.alreadyFollowed.map((a) => a.username),
    ['Already.Followed']
  );
  assert.deepEqual(
    diff.newOnlyFollowing.map((a) => a.username),
    ['brand.new.follow']
  );

  // Followers recovery
  assert.deepEqual(
    diff.unreconnectedFollowers.map((a) => a.username),
    ['best.friend', 'old.mutual']
  );
  assert.deepEqual(
    diff.reconnectedFollowers.map((a) => a.username),
    ['reconnected.fan']
  );

  // Close friends, saved items, and posts
  assert.deepEqual(
    diff.missingCloseFriends.map((a) => a.username),
    ['best.friend']
  );
  assert.deepEqual(
    diff.missingSavedItems.map((s) => s.title),
    ['creator.two']
  );
  assert.deepEqual(
    diff.missingPosts.map((p) => p.id),
    ['p2']
  );
  assert.deepEqual(
    diff.matchedPosts.map((p) => p.id),
    ['p1']
  );
  assert.equal(diff.stats.followingMigratedPercent, 25);
  assert.equal(diff.stats.postsMatchedPercent, 50);
});

test('selection cap enforces 50-account max by default and unlocks cleanly when overridden', () => {
  const accounts = Array.from({ length: 65 }, (_, i) => `user_${i + 1}`);
  assert.equal(MAX_SAFE_TAB_SELECTION, 50);

  // Select All without override stops at 50
  const capped = selectAllWithCap(accounts, false);
  assert.equal(capped.capped, true);
  assert.equal(capped.count, 50);
  assert.equal(Object.keys(capped.next).length, 50);
  assert.equal(capped.next['user_50'], true);
  assert.equal(capped.next['user_51'], undefined);

  // Trying to select a 51st account while capped is blocked
  const blocked = toggleHandleWithCap(capped.next, 'user_51', accounts, false);
  assert.equal(blocked.hitCap, true);
  assert.equal(blocked.next['user_51'], undefined);

  // Deselecting an already-selected account always works
  const deselected = toggleHandleWithCap(capped.next, 'user_1', accounts, false);
  assert.equal(deselected.hitCap, false);
  assert.equal(deselected.next['user_1'], undefined);

  // With cap overridden, Select All picks all 65 accounts
  const unlimited = selectAllWithCap(accounts, true);
  assert.equal(unlimited.capped, false);
  assert.equal(unlimited.count, 65);
  assert.equal(unlimited.next['user_65'], true);

  // Restoring cap trims selection back to 50
  const trimmed = enforceSelectionCap(unlimited.next, accounts, 50);
  assert.equal(Object.keys(trimmed).length, 50);
  assert.equal(trimmed['user_50'], true);
  assert.equal(trimmed['user_51'], undefined);
});

test('selectNextBatch steps cleanly through large account lists 50 at a time', () => {
  const accounts = Array.from({ length: 120 }, (_, i) => `acct_${i + 1}`);

  // Step 1: 0 selected -> selects 1..50
  const batch1 = selectNextBatch(accounts, {});
  assert.equal(batch1.range.startIdx, 0);
  assert.equal(batch1.range.endIdx, 50);
  assert.equal(batch1.range.count, 50);
  assert.equal(batch1.firstUsername, 'acct_1');
  assert.equal(Object.keys(batch1.next).length, 50);
  assert.equal(batch1.next['acct_50'], true);

  // Preview next batch is 51..100
  const preview2 = getNextBatchRange(accounts, batch1.next);
  assert.equal(preview2.startIdx, 50);
  assert.equal(preview2.endIdx, 100);
  assert.equal(preview2.hasNext, true);

  // Step 2: selects 51..100 (replacing 1..50)
  const batch2 = selectNextBatch(accounts, batch1.next);
  assert.equal(batch2.range.startIdx, 50);
  assert.equal(batch2.range.endIdx, 100);
  assert.equal(batch2.firstUsername, 'acct_51');
  assert.equal(batch2.next['acct_1'], undefined);
  assert.equal(batch2.next['acct_51'], true);
  assert.equal(batch2.next['acct_100'], true);

  // Step 3: final partial batch 101..120
  const batch3 = selectNextBatch(accounts, batch2.next);
  assert.equal(batch3.range.startIdx, 100);
  assert.equal(batch3.range.endIdx, 120);
  assert.equal(batch3.range.count, 20);
  assert.equal(batch3.next['acct_100'], undefined);
  assert.equal(batch3.next['acct_101'], true);
  assert.equal(batch3.next['acct_120'], true);

  // Step 4: end of list -> no next batch
  const previewEnd = getNextBatchRange(accounts, batch3.next);
  assert.equal(previewEnd.hasNext, false);
  assert.equal(previewEnd.count, 0);
});

test('selectRangeWithCap parses ranges like 40-56, supports reversed/single values, and respects 50 cap', () => {
  assert.deepEqual(parseAccountRangeInput('40-56'), { start: 40, end: 56 });
  assert.deepEqual(parseAccountRangeInput(' 56 - 40 '), { start: 40, end: 56 });
  assert.deepEqual(parseAccountRangeInput('#12 to #20'), { start: 12, end: 20 });
  assert.deepEqual(parseAccountRangeInput('42'), { start: 42, end: 42 });
  assert.equal(parseAccountRangeInput('0-10'), null);
  assert.equal(parseAccountRangeInput('abc'), null);

  const accounts = Array.from({ length: 120 }, (_, i) => `acct_${i + 1}`);

  // Exact range 40-56 selects 17 accounts inclusive
  const r1 = selectRangeWithCap(accounts, '40-56', false);
  assert.equal(r1.ok, true);
  if (r1.ok) {
    assert.equal(r1.start, 40);
    assert.equal(r1.end, 56);
    assert.equal(r1.count, 17);
    assert.equal(r1.capped, false);
    assert.equal(r1.next['acct_39'], undefined);
    assert.equal(r1.next['acct_40'], true);
    assert.equal(r1.next['acct_56'], true);
    assert.equal(r1.next['acct_57'], undefined);
  }

  // Range > 50 is capped at 50 when not overridden
  const rCapped = selectRangeWithCap(accounts, '10-80', false);
  assert.equal(rCapped.ok, true);
  if (rCapped.ok) {
    assert.equal(rCapped.start, 10);
    assert.equal(rCapped.end, 59);
    assert.equal(rCapped.count, 50);
    assert.equal(rCapped.capped, true);
  }

  // Range > 50 selects all when cap is overridden
  const rOverride = selectRangeWithCap(accounts, '10-80', true);
  assert.equal(rOverride.ok, true);
  if (rOverride.ok) {
    assert.equal(rOverride.start, 10);
    assert.equal(rOverride.end, 80);
    assert.equal(rOverride.count, 71);
    assert.equal(rOverride.capped, false);
  }

  // Out-of-bounds start returns an error
  const rErr = selectRangeWithCap(accounts, '150-160', false);
  assert.equal(rErr.ok, false);
});
