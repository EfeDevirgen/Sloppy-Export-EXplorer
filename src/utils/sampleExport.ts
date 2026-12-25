import JSZip from 'jszip';

const SAMPLE_PHOTOS = {
  kyoto: '/src/assets/images/sample_kyoto_street_1798148023309.jpg',
  espresso: '/src/assets/images/sample_espresso_pour_1798148022509.jpg',
  coastal: '/src/assets/images/sample_coastal_trail_1798148023232.jpg',
  ceramic: '/src/assets/images/sample_ceramic_studio_1798148023089.jpg',
} as const;

/**
 * Intentionally mimics Instagram's Latin-1 double-encoded UTF-8 JSON export quirk
 * so users see the automatic encoding repair work on emojis and accented text!
 */
function encodeLikeInstagramMojibake(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

async function fetchImageBytes(url: string): Promise<Uint8Array> {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  } catch {
    // Tiny valid 1x1 JPEG fallback if offline/unit test environment
    return new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01, 0x00,
      0x48, 0x00, 0x48, 0x00, 0x00, 0xff, 0xdb, 0x00, 0x43, 0x00, 0xff, 0xd9,
    ]);
  }
}

/**
 * Constructs a genuine, spec-compliant Meta Accounts Center Instagram export `.zip` File
 * in memory (complete with wrapper folder, Latin-1 mojibake captions, carousels, stories,
 * profile JSON, following list, saved collections, and real JPEG media files).
 */
export async function createSampleInstagramExportZip(): Promise<File> {
  const [kyotoBytes, espressoBytes, coastalBytes, ceramicBytes] = await Promise.all([
    fetchImageBytes(SAMPLE_PHOTOS.kyoto),
    fetchImageBytes(SAMPLE_PHOTOS.espresso),
    fetchImageBytes(SAMPLE_PHOTOS.coastal),
    fetchImageBytes(SAMPLE_PHOTOS.ceramic),
  ]);

  const zip = new JSZip();
  const root = zip.folder('instagram-mira.studio-2026-04-18-export')!;

  // 1. Media assets stored in Instagram's real date-sharded folder layout
  root.file('media/posts/202509/kyoto_lanterns_01.jpg', kyotoBytes);
  root.file('media/posts/202509/coastal_trail_02.jpg', coastalBytes);
  root.file('media/posts/202511/morning_espresso_01.jpg', espressoBytes);
  root.file('media/posts/202601/ceramic_shelves_01.jpg', ceramicBytes);
  root.file('media/posts/202601/ceramic_detail_02.jpg', espressoBytes);
  root.file('media/stories/202603/story_coastal_golden_hour.jpg', coastalBytes);
  root.file('media/stories/202603/story_kiln_unload.jpg', ceramicBytes);
  root.file('media/reels/202602/reel_kyoto_walk.jpg', kyotoBytes);
  root.file('media/profile/mira_avatar.jpg', espressoBytes);

  // 2. Posts JSON (includes a 2-slide travel carousel, single photo posts, and mojibake emojis/accents)
  const postsJson = [
    {
      title: encodeLikeInstagramMojibake(
        'Fresh stoneware batch drying before the first bisque firing 🏺\nTesting raw iron-speckled clay from the coast this week.\n\n#ceramics #stoneware #studiopottery'
      ),
      creation_timestamp: 1768417200,
      media: [
        {
          uri: 'media/posts/202601/ceramic_shelves_01.jpg',
          creation_timestamp: 1768417200,
          media_metadata: {
            photo_metadata: {
              exif_data: [{ place_name: 'Portland, Oregon' }],
            },
          },
        },
        {
          uri: 'media/posts/202601/ceramic_detail_02.jpg',
          creation_timestamp: 1768417205,
        },
      ],
    },
    {
      title: encodeLikeInstagramMojibake(
        'Quiet Tuesday ritual — flat white in the new speckled cup and twenty pages of morning sketches ☕️📓'
      ),
      creation_timestamp: 1763456400,
      media: [
        {
          uri: 'media/posts/202511/morning_espresso_01.jpg',
          creation_timestamp: 1763456400,
          media_metadata: {
            photo_metadata: {
              exif_data: [{ place_name: 'Kōhī Roasters' }],
            },
          },
        },
      ],
    },
    {
      title: encodeLikeInstagramMojibake(
        'Two evenings of rain in Gion and the ridge trail back home 🏮🌊\nSwipe for the fog rolling off the cliffs at dusk.\n\n#kyoto #35mm #travelarchive'
      ),
      creation_timestamp: 1757869200,
      media: [
        {
          uri: 'media/posts/202509/kyoto_lanterns_01.jpg',
          creation_timestamp: 1757869200,
          media_metadata: {
            photo_metadata: {
              exif_data: [{ place_name: 'Gion, Kyoto' }],
            },
          },
        },
        {
          uri: 'media/posts/202509/coastal_trail_02.jpg',
          creation_timestamp: 1757869210,
        },
      ],
    },
    {
      title: encodeLikeInstagramMojibake(
        'Last light along the coastal bluff. Five miles out, zero cell service, worth every step.'
      ),
      creation_timestamp: 1752174000,
      media: [
        {
          uri: 'media/posts/202509/coastal_trail_02.jpg',
          creation_timestamp: 1752174000,
          media_metadata: {
            photo_metadata: {
              exif_data: [{ place_name: 'Big Sur Coastline' }],
            },
          },
        },
      ],
    },
  ];
  root.file('your_instagram_activity/media/posts_1.json', JSON.stringify(postsJson, null, 2));

  // 3. Stories JSON
  const storiesJson = {
    ig_stories: [
      {
        uri: 'media/stories/202603/story_kiln_unload.jpg',
        creation_timestamp: 1773946800,
        title: encodeLikeInstagramMojibake('Kiln opening day — zero cracks on the tall vessels! ✨'),
      },
      {
        uri: 'media/stories/202603/story_coastal_golden_hour.jpg',
        creation_timestamp: 1772650800,
        title: encodeLikeInstagramMojibake('Golden hour check-in from the ridge'),
      },
    ],
  };
  root.file('your_instagram_activity/media/stories.json', JSON.stringify(storiesJson, null, 2));

  // 4. Reels JSON
  const reelsJson = {
    ig_reels_media: [
      {
        media: [
          {
            uri: 'media/reels/202602/reel_kyoto_walk.jpg',
            creation_timestamp: 1770836400,
            title: encodeLikeInstagramMojibake(
              'Rainy lantern walk through Kyoto backstreets (shot on 35mm) 🌧️🏮'
            ),
          },
        ],
      },
    ],
  };
  root.file('your_instagram_activity/media/reels.json', JSON.stringify(reelsJson, null, 2));

  // 5. Profile info & profile photo JSON
  const profileJson = {
    profile_user: [
      {
        string_map_data: {
          Username: { value: 'mira.studio' },
          Name: { value: encodeLikeInstagramMojibake('Mira Lindström') },
          Bio: {
            value: encodeLikeInstagramMojibake(
              'Ceramicist & 35mm traveler 🏺\nSmall-batch stoneware in Portland.\nNew shop drops every first Sunday ↓'
            ),
          },
          Website: { value: 'https://mirastudio.craft' },
          Email: { value: 'hello@mirastudio.craft' },
        },
      },
    ],
  };
  root.file(
    'personal_information/personal_information/personal_information.json',
    JSON.stringify(profileJson, null, 2)
  );
  root.file(
    'your_instagram_activity/media/profile_photos.json',
    JSON.stringify(
      {
        ig_profile_picture: [
          {
            uri: 'media/profile/mira_avatar.jpg',
            creation_timestamp: 1750000000,
          },
        ],
      },
      null,
      2
    )
  );

  // 6. Following & Followers JSON
  const followingJson = {
    relationships_following: [
      {
        title: 'kyoto.analog',
        string_list_data: [
          { href: 'https://www.instagram.com/kyoto.analog', value: 'kyoto.analog', timestamp: 1771000000 },
        ],
      },
      {
        title: 'nordic.clayworks',
        string_list_data: [
          { href: 'https://www.instagram.com/nordic.clayworks', value: 'nordic.clayworks', timestamp: 1769500000 },
        ],
      },
      {
        title: 'pacific.trailnotes',
        string_list_data: [
          { href: 'https://www.instagram.com/pacific.trailnotes', value: 'pacific.trailnotes', timestamp: 1767200000 },
        ],
      },
      {
        title: 'kohi.roasters',
        string_list_data: [
          { href: 'https://www.instagram.com/kohi.roasters', value: 'kohi.roasters', timestamp: 1764800000 },
        ],
      },
      {
        title: 'glaze.chemistry.lab',
        string_list_data: [
          { href: 'https://www.instagram.com/glaze.chemistry.lab', value: 'glaze.chemistry.lab', timestamp: 1761200000 },
        ],
      },
      {
        title: 'studio.hinoki',
        string_list_data: [
          { href: 'https://www.instagram.com/studio.hinoki', value: 'studio.hinoki', timestamp: 1758900000 },
        ],
      },
    ],
  };
  root.file(
    'connections/followers_and_following/following.json',
    JSON.stringify(followingJson, null, 2)
  );

  const followersJson = [
    {
      string_list_data: [
        { href: 'https://www.instagram.com/nordic.clayworks', value: 'nordic.clayworks', timestamp: 1769500050 },
      ],
    },
    {
      string_list_data: [
        { href: 'https://www.instagram.com/kohi.roasters', value: 'kohi.roasters', timestamp: 1764800090 },
      ],
    },
    {
      string_list_data: [
        { href: 'https://www.instagram.com/elena.films', value: 'elena.films', timestamp: 1762100000 },
      ],
    },
  ];
  root.file(
    'connections/followers_and_following/followers_1.json',
    JSON.stringify(followersJson, null, 2)
  );

  const closeFriendsJson = {
    relationships_close_friends: [
      {
        title: 'nordic.clayworks',
        string_list_data: [
          { href: 'https://www.instagram.com/_u/nordic.clayworks', timestamp: 1769500000 },
        ],
      },
      {
        title: 'kohi.roasters',
        string_list_data: [
          { href: 'https://www.instagram.com/_u/kohi.roasters', timestamp: 1764800000 },
        ],
      },
    ],
  };
  root.file(
    'connections/followers_and_following/close_friends.json',
    JSON.stringify(closeFriendsJson, null, 2)
  );

  // 7. Saved posts & collections JSON
  const savedJson = {
    saved_saved_media: [
      {
        title: 'nordic.clayworks',
        string_map_data: {
          'Saved on': {
            href: 'https://www.instagram.com/p/C8xSampleGlaze1/',
            timestamp: 1770120000,
          },
        },
      },
      {
        title: 'kyoto.analog',
        string_map_data: {
          'Saved on': {
            href: 'https://www.instagram.com/p/C7ySampleKyoto2/',
            timestamp: 1766100000,
          },
        },
      },
      {
        title: 'glaze.chemistry.lab',
        string_map_data: {
          'Saved on': {
            href: 'https://www.instagram.com/p/C6zSampleKiln3/',
            timestamp: 1762400000,
          },
        },
      },
    ],
  };
  root.file('your_instagram_activity/saved/saved_posts.json', JSON.stringify(savedJson, null, 2));

  const savedCollectionsJson = {
    saved_saved_collections: [
      {
        string_map_data: {
          Name: { value: 'Ceramics Inspiration' },
        },
      },
      {
        title: 'studio.hinoki',
        string_map_data: {
          'Added Time': {
            href: 'https://www.instagram.com/p/C9aSampleWheel4/',
            timestamp: 1771200000,
          },
        },
      },
    ],
  };
  root.file(
    'your_instagram_activity/saved/saved_collections.json',
    JSON.stringify(savedCollectionsJson, null, 2)
  );

  const blob = await zip.generateAsync({ type: 'blob' });
  return new File([blob], 'instagram-mira.studio-2026-04-18-export.zip', {
    type: 'application/zip',
  });
}

/**
 * Constructs a realistic sample export ZIP for the user's NEW Instagram account
 * (@mira.ceramics.new) that has partially migrated: 2 of 6 followed accounts migrated,
 * 1 brand-new follow, 1 of 3 old followers reconnected, 1 of 2 close friends migrated,
 * 1 of 4 saved posts carried over, and 2 of 4 feed posts already reposted.
 */
export async function createSampleNewAccountExportZip(): Promise<File> {
  const zip = new JSZip();
  const root = zip.folder('instagram-mira.ceramics.new-2026-05-02-export')!;

  // 1. Profile info
  root.file(
    'personal_information/personal_information/personal_information.json',
    JSON.stringify(
      {
        profile_user: [
          {
            string_map_data: {
              Username: { value: 'mira.ceramics.new' },
              Name: { value: encodeLikeInstagramMojibake('Mira Lindström') },
              Bio: { value: 'New account · Small-batch stoneware in Portland.' },
              Website: { value: 'https://mirastudio.craft' },
            },
          },
        ],
      },
      null,
      2
    )
  );

  // 2. Following list on NEW account (migrated 2 from old + 1 new account)
  root.file(
    'connections/followers_and_following/following.json',
    JSON.stringify(
      {
        relationships_following: [
          {
            title: 'nordic.clayworks',
            string_list_data: [
              {
                href: 'https://www.instagram.com/_u/nordic.clayworks',
                value: 'nordic.clayworks',
                timestamp: 1777500000,
              },
            ],
          },
          {
            title: 'kyoto.analog',
            string_list_data: [
              {
                href: 'https://www.instagram.com/_u/kyoto.analog',
                value: 'kyoto.analog',
                timestamp: 1777505000,
              },
            ],
          },
          {
            title: 'portland.kiln.club',
            string_list_data: [
              {
                href: 'https://www.instagram.com/_u/portland.kiln.club',
                value: 'portland.kiln.club',
                timestamp: 1777510000,
              },
            ],
          },
        ],
      },
      null,
      2
    )
  );

  // 3. Followers on NEW account (nordic.clayworks reconnected + 1 new follower; kohi.roasters & elena.films haven't yet)
  root.file(
    'connections/followers_and_following/followers_1.json',
    JSON.stringify(
      [
        {
          string_list_data: [
            {
              href: 'https://www.instagram.com/_u/nordic.clayworks',
              value: 'nordic.clayworks',
              timestamp: 1777501000,
            },
          ],
        },
        {
          string_list_data: [
            {
              href: 'https://www.instagram.com/_u/portland.kiln.club',
              value: 'portland.kiln.club',
              timestamp: 1777512000,
            },
          ],
        },
      ],
      null,
      2
    )
  );

  // 4. Close friends on NEW account (only nordic.clayworks added so far; kohi.roasters missing)
  root.file(
    'connections/followers_and_following/close_friends.json',
    JSON.stringify(
      {
        relationships_close_friends: [
          {
            title: 'nordic.clayworks',
            string_list_data: [
              { href: 'https://www.instagram.com/_u/nordic.clayworks', timestamp: 1777502000 },
            ],
          },
        ],
      },
      null,
      2
    )
  );

  // 5. Saved posts on NEW account (1 of 4 carried over)
  root.file(
    'your_instagram_activity/saved/saved_posts.json',
    JSON.stringify(
      {
        saved_saved_media: [
          {
            title: 'nordic.clayworks',
            string_map_data: {
              'Saved on': {
                href: 'https://www.instagram.com/p/C8xSampleGlaze1/',
                timestamp: 1777520000,
              },
            },
          },
        ],
      },
      null,
      2
    )
  );

  // 6. Posts already reposted on NEW account (2 of 4 reposted)
  root.file(
    'your_instagram_activity/media/posts_1.json',
    JSON.stringify(
      [
        {
          title: encodeLikeInstagramMojibake(
            'Fresh stoneware batch drying before the first bisque firing 🏺\nTesting raw iron-speckled clay from the coast this week.\n\n#ceramics #stoneware #studiopottery'
          ),
          creation_timestamp: 1777530000,
          media: [{ uri: 'media/posts/repost_01.jpg', creation_timestamp: 1777530000 }],
        },
        {
          title: encodeLikeInstagramMojibake(
            'Quiet Tuesday ritual — flat white in the new speckled cup and twenty pages of morning sketches ☕️📓'
          ),
          creation_timestamp: 1777535000,
          media: [{ uri: 'media/posts/repost_02.jpg', creation_timestamp: 1777535000 }],
        },
      ],
      null,
      2
    )
  );

  const blob = await zip.generateAsync({ type: 'blob' });
  return new File([blob], 'instagram-mira.ceramics.new-2026-05-02-export.zip', {
    type: 'application/zip',
  });
}
