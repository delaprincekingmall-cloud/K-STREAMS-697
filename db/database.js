const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');

const dataDir = path.join(__dirname, '..', 'data');
const dbPath = path.join(dataDir, 'kstreams.json');

if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const defaultData = {
  users: [],
  movies: [],
  genres: [
    { id: 1, name: 'Action' }, { id: 2, name: 'Adventure' }, { id: 3, name: 'Animation' },
    { id: 4, name: 'Comedy' }, { id: 5, name: 'Crime' }, { id: 6, name: 'Documentary' },
    { id: 7, name: 'Drama' }, { id: 8, name: 'Fantasy' }, { id: 9, name: 'Horror' },
    { id: 10, name: 'Mystery' }, { id: 11, name: 'Romance' }, { id: 12, name: 'Sci-Fi' },
    { id: 13, name: 'Thriller' }, { id: 14, name: 'War' }, { id: 15, name: 'Western' },
    { id: 16, name: 'Family' }
  ],
  servers: [],
  movie_genres: [],
  watch_history: [],
  watchlist: [],
  youtube_downloads: [],
  series: [],
  seasons: [],
  episodes: [],
  episode_history: [],
  settings: {
    site_name: 'K STREAMS',
    site_tagline: 'Stream the Extraordinary',
    logo_url: '/images/logo.svg',
    homepage_hero_title: 'Welcome to K STREAMS',
    homepage_hero_subtitle: 'Free public-domain classics and authorized streams. Golden cinema, zero paywall on open titles.',
    membership_info: 'Upgrade to Premium for unlimited access to exclusive titles.'
  },
  activity_logs: [],
  nextId: {
    users: 1, movies: 1, servers: 1, watch_history: 1, activity_logs: 1,
    youtube_downloads: 1, series: 1, seasons: 1, episodes: 1, episode_history: 1
  }
};

function loadDB() {
  try {
    if (fs.existsSync(dbPath)) {
      return JSON.parse(fs.readFileSync(dbPath, 'utf8'));
    }
  } catch (e) {
    console.error('Error reading database, creating new one');
  }
  return JSON.parse(JSON.stringify(defaultData));
}

function saveDB(data) {
  fs.writeFileSync(dbPath, JSON.stringify(data, null, 2), 'utf8');
}

let store = loadDB();

function getNextId(table) {
  const id = store.nextId[table] || 1;
  store.nextId[table] = id + 1;
  return id;
}

function initDatabase() {
  // Ensure newer collections exist on upgraded installs
  if (!store.youtube_downloads) store.youtube_downloads = [];
  if (!store.nextId.youtube_downloads) store.nextId.youtube_downloads = 1;
  if (!store.series) store.series = [];
  if (!store.seasons) store.seasons = [];
  if (!store.episodes) store.episodes = [];
  if (!store.episode_history) store.episode_history = [];
  ['series', 'seasons', 'episodes', 'episode_history'].forEach(k => {
    if (!store.nextId[k]) store.nextId[k] = 1;
  });

  const adminExists = store.users.find(u => u.role === 'admin');
  if (!adminExists) {
    const email = process.env.ADMIN_EMAIL || 'admin@kstreams.local';
    const password = process.env.ADMIN_PASSWORD || 'Admin@KStreams2026!';
    const hash = bcrypt.hashSync(password, 12);
    store.users.push({
      id: getNextId('users'),
      username: 'admin',
      email: email.toLowerCase(),
      password_hash: hash,
      role: 'admin',
      membership: 'premium',
      status: 'active',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    });
    console.log('Default admin created:', email);
  }

  // Remove the old Google sample-bucket demo entries: those URLs are no longer reliable.
  const brokenTitles = new Set(['For Bigger Blazes', 'For Bigger Escapes']);
  const removedIds = store.movies.filter(m => brokenTitles.has(m.title) || String(m.stream_url || '').includes('gtv-videos-bucket')).map(m => m.id);
  if (removedIds.length) {
    store.movies = store.movies.filter(m => !removedIds.includes(m.id));
    store.movie_genres = store.movie_genres.filter(mg => !removedIds.includes(mg.movie_id));
  }
  store.servers = store.servers.filter(server => !String(server.base_url || '').includes('gtv-videos-bucket'));

  // Ensure Internet Archive server always exists
  let iaServer = store.servers.find(s => String(s.base_url || '').includes('archive.org'));
  if (!iaServer) {
    const serverId = getNextId('servers');
    iaServer = {
      id: serverId,
      name: 'Internet Archive Public-Domain Library',
      base_url: 'https://archive.org',
      type: 'embed',
      notes: 'Public-domain / freely licensed catalogue. Check each item page for its rights statement and available download formats.',
      is_active: 1,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    store.servers.push(iaServer);
  }

  // Seed a rich Netflix-style catalogue of public-domain / open-licensed titles if sparse
  // Ensure multiple free content servers exist (not only Internet Archive)
  const ensureServer = (name, base_url, type, notes) => {
    let s = store.servers.find(x => String(x.base_url || '') === base_url || x.name === name);
    if (!s) {
      s = {
        id: getNextId('servers'),
        name,
        base_url,
        type,
        notes,
        is_active: 1,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };
      store.servers.push(s);
    }
    return s;
  };
  ensureServer('Internet Archive Public-Domain Library', 'https://archive.org', 'embed', 'Public-domain & CC catalogue. Check each item rights page.');
  ensureServer('Blender Open Movies', 'https://studio.blender.org', 'mp4', 'CC-licensed open animated films from the Blender Foundation (also mirrored on Archive.org).');
  ensureServer('Wikimedia Commons Video', 'https://commons.wikimedia.org', 'direct', 'Free-licensed and public-domain video files.');
  ensureServer('Library of Congress AV', 'https://www.loc.gov', 'other', 'Historic films and curated audiovisual collections.');
  ensureServer('Direct MP4 / HLS CDN', 'https://', 'mp4', 'Generic direct stream host — set full stream_url on each title.');
  ensureServer('YouTube (via K STREAMS tools)', 'https://www.youtube.com', 'other', 'Search & authorized downloads handled by the YouTube module.');

  if (store.movies.length < 12 || !store.movies.some(m => m.year && m.year >= 2000)) {
    const samples = [
      { title: 'Night of the Living Dead', year: 1968, description: 'George A. Romero\'s landmark zombie horror. A group of strangers barricade themselves in a farmhouse as the dead rise. Classic public-domain release.', id: 'night_of_the_living_dead', is_featured: 1, genres: ['Horror', 'Thriller'], views: 9800 },
      { title: 'His Girl Friday', year: 1940, description: 'Howard Hawks\' lightning-fast screwball comedy. A newspaper editor schemes to keep his star reporter (and ex-wife) on one last story.', id: 'his_girl_friday', is_featured: 1, genres: ['Comedy', 'Romance'], views: 8700 },
      { title: 'The Cabinet of Dr. Caligari', year: 1920, description: 'The definitive German Expressionist horror classic. A hypnotist uses a somnambulist to commit murders in a twisted, angular world.', id: 'DasKabinettdesDoktorCaligariTheCabinetofDrCaligari', is_featured: 1, genres: ['Horror', 'Mystery'], views: 7600 },
      { title: 'Nosferatu', year: 1922, description: 'F.W. Murnau\'s unofficial Dracula adaptation. Count Orlok brings plague and terror to a quiet German town. Silent masterpiece.', id: 'Nosferatu', is_featured: 1, genres: ['Horror', 'Fantasy'], views: 9200 },
      { title: 'The Phantom of the Opera', year: 1925, description: 'Lon Chaney\'s unforgettable performance as the masked Phantom haunting the Paris Opera House. Silent gothic classic.', id: 'ThePhantomoftheOpera', is_featured: 1, genres: ['Horror', 'Drama'], views: 8100 },
      { title: 'Plan 9 from Outer Space', year: 1959, description: 'Ed Wood\'s infamous cult sci-fi. Aliens resurrect the dead to stop humanity from destroying the universe. So-bad-it\'s-good legend.', id: 'plan-9-from-outer-space-1959', is_featured: 0, genres: ['Sci-Fi', 'Horror'], views: 5400 },
      { title: 'House on Haunted Hill', year: 1959, description: 'Vincent Price offers $10,000 to anyone who can survive a night in a haunted mansion. Classic William Castle gimmick thriller.', id: 'house_on_haunted_hill_ipod', is_featured: 1, genres: ['Horror', 'Thriller'], views: 6800 },
      { title: 'Reefer Madness', year: 1938, description: 'The notorious anti-marijuana propaganda film that became a cult comedy classic. "Tell your children" about the dangers of "marihuana".', id: 'reefer_madness1938', is_featured: 0, genres: ['Drama', 'Comedy'], views: 6200 },
      { title: 'Charade', year: 1963, description: 'Audrey Hepburn and Cary Grant in a stylish Parisian romantic thriller. Often called the best Hitchcock film Hitchcock never made.', id: 'Charade', is_featured: 1, genres: ['Romance', 'Thriller', 'Comedy'], views: 7500 },
      { title: 'Detour', year: 1945, description: 'Ultralow-budget film-noir masterpiece. A hitchhiker\'s life spirals into nightmare after a chance encounter. Pure fatalism.', id: 'Detour', is_featured: 0, genres: ['Crime', 'Thriller'], views: 4100 },
      { title: 'The Stranger', year: 1946, description: 'Orson Welles directs and stars as a Nazi war criminal hiding in a quiet American town. Tense postwar thriller.', id: 'TheStranger_0', is_featured: 0, genres: ['Crime', 'Thriller', 'Drama'], views: 3900 },
      { title: 'Suddenly', year: 1954, description: 'Frank Sinatra as a cold-blooded assassin who takes a family hostage while waiting to kill the President. Tight, suspenseful B-noir.', id: 'suddenly', is_featured: 0, genres: ['Crime', 'Thriller'], views: 3600 },
      { title: 'McLintock!', year: 1963, description: 'John Wayne comedy-western. A cattle baron battles his estranged wife, a rival rancher, and Native American rights issues with broad humour.', id: 'mclintok_widescreen', is_featured: 0, genres: ['Western', 'Comedy'], views: 4800 },
      { title: 'Gulliver\'s Travels', year: 1939, description: 'Max Fleischer\'s colourful animated feature based on Swift\'s satire. Lilliputians and giants in a vibrant Technicolor adventure.', id: 'gullivers_travels1939', is_featured: 1, genres: ['Animation', 'Family', 'Adventure'], views: 5200 },
      { title: 'The Lost World', year: 1925, description: 'Stop-motion dinosaurs! Arthur Conan Doyle\'s adventure brought to life by Willis O\'Brien years before King Kong.', id: 'lost_world', is_featured: 0, genres: ['Adventure', 'Sci-Fi', 'Fantasy'], views: 4500 },
      { title: '20,000 Leagues Under the Sea', year: 1916, description: 'Early silent adaptation of Jules Verne\'s submarine classic. One of the first feature-length science-fiction films.', id: '20000LeaguesUndertheSea', is_featured: 0, genres: ['Adventure', 'Sci-Fi'], views: 3100 },
      { title: 'Sita Sings the Blues', year: 2008, description: 'Nina Paley\'s award-winning animated retelling of the Ramayana interwoven with 1920s jazz. Creative Commons licensed masterpiece.', id: 'Sita_Sings_the_Blues', is_featured: 1, genres: ['Animation', 'Musical', 'Drama'], views: 7100 },
      { title: 'Jungle Book', year: 1942, description: 'Sabu stars in this lush Technicolor live-action version of Kipling\'s tales. Exotic adventure from the Korda brothers.', id: 'JungleBook', is_featured: 0, genres: ['Adventure', 'Family'], views: 4300 },
      { title: 'Dressed to Kill', year: 1946, description: 'Basil Rathbone as Sherlock Holmes in one of the later Universal entries. Music boxes hide a deadly secret.', id: 'dressed_to_kill', is_featured: 0, genres: ['Mystery', 'Crime'], views: 2800 },
      { title: 'Abraham Lincoln', year: 1930, description: 'D.W. Griffith\'s sound-era biopic of the 16th President, starring Walter Huston. Ambitious early talkie epic.', id: 'abraham_lincoln', is_featured: 0, genres: ['Drama', 'War'], views: 2200 },
      { title: 'Voyage to the Planet of Prehistoric Women', year: 1967, description: 'Cult sci-fi featuring Venusian women and a stranded Earth crew. Low-budget Roger Corman / Peter Bogdanovich oddity.', id: 'VoyagetothePlanetofPrehistoricWomen', is_featured: 0, genres: ['Sci-Fi', 'Adventure'], views: 3400 },
      { title: 'Bloody Pit of Horror', year: 1965, description: 'Italian gothic horror. A sadistic nobleman traps models in his castle of torture. Campy, colourful, and delightfully over-the-top.', id: 'BloodyPitOfHorror', is_featured: 0, genres: ['Horror'], views: 2900 },
      { title: 'My Favorite Brunette', year: 1947, description: 'Bob Hope plays a baby photographer mistaken for a hard-boiled private eye. Classic Hope–Dorothy Lamour comedy-mystery.', id: 'my_favorite_brunette', is_featured: 0, genres: ['Comedy', 'Mystery'], views: 3300 },
      { title: 'Tarzan\'s Revenge', year: 1938, description: 'Glenn Morris as Tarzan rescues a young woman from a wicked African ruler. Classic jungle serial-style adventure.', id: 'tarzans_revenge', is_featured: 0, genres: ['Adventure', 'Action'], views: 2600 },
      { title: 'The Pied Piper of Hamelin', year: 1957, description: 'Van Johnson stars in this colourful musical retelling of the classic folk tale. Family-friendly fantasy.', id: 'The_Pied_Piper_of_Hamelin', is_featured: 0, genres: ['Family', 'Musical', 'Fantasy'], views: 2700 },
      // 2000s–2020s openly licensed / free films (Blender Foundation, CC, etc.)
      { title: 'Elephants Dream', year: 2006, description: 'The first open movie from the Blender Foundation. Two men explore a surreal mechanical world. Creative Commons licensed.', id: 'ElephantsDream', is_featured: 1, genres: ['Animation', 'Sci-Fi', 'Fantasy'], views: 8900 },
      { title: 'Big Buck Bunny', year: 2008, description: 'Blender Foundation open movie. A giant rabbit decides to teach bullying rodents a lesson. Family-friendly CC animation.', id: 'big_buck_bunny_1080p_stereo', is_featured: 1, genres: ['Animation', 'Family', 'Comedy'], views: 9500 },
      { title: 'Sintel', year: 2010, description: 'Blender open movie about a lone girl searching for her lost dragon companion. Stunning CC-licensed fantasy short/featurette.', id: 'Sintel', is_featured: 1, genres: ['Animation', 'Fantasy', 'Adventure'], views: 9100 },
      { title: 'Tears of Steel', year: 2012, description: 'Blender Foundation live-action / VFX open movie set in a robot-occupied Amsterdam. CC BY licensed.', id: 'Tears-of-Steel', is_featured: 1, genres: ['Sci-Fi', 'Action', 'Drama'], views: 7200 },
      { title: 'Caminandes 1: Llama Drama', year: 2013, description: 'Blender open short. A llama tries to cross a busy road in Patagonia. Fun, free CC animation.', id: 'Caminandes1LlamaDrama', is_featured: 0, genres: ['Animation', 'Comedy', 'Family'], views: 4800 },
      { title: 'Caminandes 2: Gran Dillama', year: 2013, description: 'Blender open short. The llama faces an electric fence and other obstacles. CC licensed.', id: 'Caminandes2GranDillama', is_featured: 0, genres: ['Animation', 'Comedy', 'Family'], views: 4600 },
      { title: 'Caminandes 3: Llamigos', year: 2016, description: 'Blender open short. Two llamas compete for a coveted treat. CC licensed.', id: 'CaminandesLlamigos', is_featured: 0, genres: ['Animation', 'Comedy', 'Family'], views: 4500 },
      { title: 'Cosmos Laundromat: First Cycle', year: 2015, description: 'Blender open movie pilot. A depressed sheep is offered a chance to escape his dull life. CC BY.', id: 'CosmosLaundromatFirstCycle', is_featured: 1, genres: ['Animation', 'Fantasy', 'Comedy'], views: 6800 },
      { title: 'Coffee Run', year: 2020, description: 'Blender open movie short. A high-speed chase through a futuristic city for a cup of coffee. CC licensed.', id: 'coffee-run', is_featured: 1, genres: ['Animation', 'Action', 'Comedy'], views: 5200 },
      { title: 'Sprite Fright', year: 2021, description: 'Blender open movie. Teenagers vs garden gnomes in a horror-comedy short. CC BY licensed.', id: 'sprite-fright', is_featured: 1, genres: ['Animation', 'Horror', 'Comedy'], views: 5600 }
    ];

    const existingTitles = new Set(store.movies.map(m => m.title.toLowerCase()));
    let added = 0;
    for (const m of samples) {
      if (existingTitles.has(m.title.toLowerCase())) continue;
      const movieId = getNextId('movies');
      const streamUrl = `https://archive.org/embed/${m.id}`;
      store.movies.push({
        id: movieId,
        title: m.title,
        year: m.year,
        description: m.description,
        poster_url: `https://archive.org/services/img/${m.id}`,
        is_premium: 0,
        is_featured: m.is_featured ? 1 : 0,
        server_id: iaServer.id,
        stream_path: null,
        stream_url: streamUrl,
        download_url: `https://archive.org/download/${m.id}/`,
        source_url: `https://archive.org/details/${m.id}`,
        views: m.views || Math.floor(Math.random() * 2000) + 500,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      });
      for (const gName of m.genres) {
        const genre = store.genres.find(g => g.name === gName);
        if (genre) store.movie_genres.push({ movie_id: movieId, genre_id: genre.id });
      }
      existingTitles.add(m.title.toLowerCase());
      added++;
    }
    if (added) console.log(`Seeded ${added} public-domain titles from Internet Archive.`);
  }

  // Seed free public-domain series with REAL Internet Archive identifiers (verified MP4s)
  const badSeriesIds = new Set(['FlashGordonSerial', 'BuckRogersSerial', 'ThePhantomEmpire', 'DickTracySerial', 'ZorrosFightingLegion']);
  const hasBrokenSeries = (store.episodes || []).some(e => e.archive_id && badSeriesIds.has(e.archive_id));
  const missingModernSeries = !(store.series || []).some(s => /caminandes|blender open/i.test(s.title || ''));
  if (hasBrokenSeries || (store.series.length > 0 && missingModernSeries && store.series.length < 8)) {
    console.log('Refreshing series catalogue with verified IA episodes + modern open series…');
    store.series = [];
    store.seasons = [];
    store.episodes = [];
    store.nextId.series = 1;
    store.nextId.seasons = 1;
    store.nextId.episodes = 1;
  }
  if (store.series.length === 0) {
    let iaServer = store.servers.find(s => String(s.base_url || '').includes('archive.org'));
    if (!iaServer) {
      const serverId = getNextId('servers');
      iaServer = {
        id: serverId,
        name: 'Internet Archive Public-Domain Library',
        base_url: 'https://archive.org',
        type: 'embed',
        notes: 'Public-domain / freely licensed catalogue.',
        is_active: 1,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };
      store.servers.push(iaServer);
    }

    // Episode helper: real IA identifiers that return MP4 files
    const ep = (n, title, archiveId, intro = 35) => ({
      episode_number: n,
      title,
      duration_sec: 1200,
      stream_url: `https://archive.org/embed/${archiveId}`,
      archive_id: archiveId,
      intro_end_sec: intro,
      credits_start_sec: 1100
    });

    const seriesSeeds = [
      {
        title: 'Flash Gordon Conquers the Universe',
        year: 1940,
        description: 'Buster Crabbe returns as Flash Gordon in this classic Universal serial. Verified public-domain chapters with playable MP4s on the Internet Archive.',
        poster_url: 'https://archive.org/services/img/flash_gordon_ep1',
        is_premium: 0,
        is_featured: 1,
        genres: ['Action', 'Sci-Fi', 'Adventure'],
        seasons: [{
          season_number: 1,
          title: 'Chapters 1–12',
          episodes: [
            ep(1, 'The Purple Death', 'flash_gordon_ep1'),
            ep(2, 'Freezing Torture', 'flash_gordon2'),
            ep(3, 'Walking Bombs', 'flash_gordon4'), // chapter 4 id verified
            ep(4, 'The Destroying Ray', 'flash_gordon5'),
            ep(5, 'The Palace of Evil', 'flash_gordon8'),
            ep(6, 'Climbing Disaster', 'flash_gordon9'),
            ep(7, 'The Land of the Dead', 'flash_gordon10'),
            ep(8, 'The Fiery Tempest', 'flash_gordon11'),
            ep(9, 'Death of a World / Doom of the Universe', 'flash_gordon12')
          ]
        }]
      },
      {
        title: "Zorro's Black Whip",
        year: 1944,
        description: "Republic serial. A masked heroine protects a frontier town. Each chapter streams from verified Internet Archive MP4 sources.",
        poster_url: 'https://archive.org/services/img/zorros_black_whip_chapter1',
        is_premium: 0,
        is_featured: 1,
        genres: ['Action', 'Adventure', 'Western'],
        seasons: [{
          season_number: 1,
          title: 'Season 1',
          episodes: [
            ep(1, 'The Masked Avenger', 'zorros_black_whip_chapter1'),
            ep(2, 'Tomb of Terror', 'zorros_black_whip_chapter2'),
            ep(3, 'Mob Murder', 'zorros_black_whip_chapter3'),
            ep(4, 'Detour to Death', 'zorros_black_whip_chapter4'),
            ep(5, 'Take Off That Mask!', 'zorros_black_whip_chapter5'),
            ep(6, 'Fatal Gold', 'zorros_black_whip_chapter6')
          ]
        }]
      },
      {
        title: 'Ace Drummond',
        year: 1936,
        description: 'Aviation adventure serial based on the comic strip. Chapters hosted on the Internet Archive with direct MP4 playback.',
        poster_url: 'https://archive.org/services/img/ace_drummond1',
        is_premium: 0,
        is_featured: 1,
        genres: ['Action', 'Adventure'],
        seasons: [{
          season_number: 1,
          title: 'Season 1',
          episodes: [
            ep(1, 'Where East Meets West', 'ace_drummond1'),
            ep(2, 'The Invisible Enemy', 'ace_drummond2'),
            ep(3, 'The Sacred Jewel of Genghis Khan', 'ace_drummond3'),
            ep(4, 'The Menace from the Sky', 'ace_drummond4'),
            ep(5, 'The Race for Life', 'ace_drummond6'),
            ep(6, 'The Flying Coffin', 'ace_drummond7')
          ]
        }]
      },
      {
        title: 'Planet Outlaws (Buck Rogers)',
        year: 1953,
        description: 'Feature compilation of the Buck Rogers serial — a complete public-domain sci-fi adventure available as MP4 on the Internet Archive.',
        poster_url: 'https://archive.org/services/img/planet_outlaws_ipod',
        is_premium: 0,
        is_featured: 1,
        genres: ['Sci-Fi', 'Action', 'Adventure'],
        seasons: [{
          season_number: 1,
          title: 'Feature',
          episodes: [
            ep(1, 'Planet Outlaws', 'planet_outlaws_ipod', 50)
          ]
        }]
      },
      {
        title: 'Three Stooges Classics',
        year: 1930,
        description: 'A collection of classic Three Stooges shorts available as public-domain / freely hosted MP4s on the Internet Archive.',
        poster_url: 'https://archive.org/services/img/3stooges',
        is_premium: 0,
        is_featured: 1,
        genres: ['Comedy', 'Family'],
        seasons: [{
          season_number: 1,
          title: 'Shorts',
          episodes: [
            ep(1, 'Three Stooges Volume (Archive Collection)', '3stooges', 10)
          ]
        }]
      },
      {
        title: 'Caminandes',
        year: 2013,
        description: 'Blender Foundation open animated shorts (2013–2016). A llama’s misadventures in Patagonia. Creative Commons licensed, free to stream.',
        poster_url: 'https://archive.org/services/img/Caminandes1LlamaDrama',
        is_premium: 0,
        is_featured: 1,
        genres: ['Animation', 'Comedy', 'Family'],
        seasons: [{
          season_number: 1,
          title: 'Open Shorts',
          episodes: [
            ep(1, 'Llama Drama', 'Caminandes1LlamaDrama', 5),
            ep(2, 'Gran Dillama', 'Caminandes2GranDillama', 5),
            ep(3, 'Llamigos', 'CaminandesLlamigos', 5)
          ]
        }]
      },
      {
        title: 'Blender Open Movies',
        year: 2006,
        description: 'Flagship open movies from the Blender Foundation (2006–2021). All Creative Commons licensed and free to enjoy.',
        poster_url: 'https://archive.org/services/img/Sintel',
        is_premium: 0,
        is_featured: 1,
        genres: ['Animation', 'Sci-Fi', 'Fantasy'],
        seasons: [{
          season_number: 1,
          title: 'Open Features & Shorts',
          episodes: [
            ep(1, 'Elephants Dream (2006)', 'ElephantsDream', 20),
            ep(2, 'Big Buck Bunny (2008)', 'big_buck_bunny_1080p_stereo', 15),
            ep(3, 'Sintel (2010)', 'Sintel', 25),
            ep(4, 'Tears of Steel (2012)', 'Tears-of-Steel', 30),
            ep(5, 'Cosmos Laundromat (2015)', 'CosmosLaundromatFirstCycle', 20),
            ep(6, 'Coffee Run (2020)', 'coffee-run', 10),
            ep(7, 'Sprite Fright (2021)', 'sprite-fright', 10)
          ]
        }]
      }
    ];

    for (const s of seriesSeeds) {
      const seriesId = getNextId('series');
      store.series.push({
        id: seriesId,
        title: s.title,
        year: s.year,
        description: s.description,
        poster_url: s.poster_url || '',
        backdrop_url: s.backdrop_url || '',
        is_premium: s.is_premium ? 1 : 0,
        is_featured: s.is_featured ? 1 : 0,
        server_id: iaServer.id,
        views: Math.floor(Math.random() * 5000) + 1000,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      });
      for (const gName of (s.genres || [])) {
        const genre = store.genres.find(g => g.name === gName);
        // series genres stored as names on series object for simplicity
      }
      store.series[store.series.length - 1].genres = s.genres || [];

      for (const season of s.seasons) {
        const seasonId = getNextId('seasons');
        store.seasons.push({
          id: seasonId,
          series_id: seriesId,
          season_number: season.season_number,
          title: season.title || `Season ${season.season_number}`,
          poster_url: season.poster_url || s.poster_url || '',
          created_at: new Date().toISOString()
        });
        for (const ep of season.episodes) {
          const epId = getNextId('episodes');
          store.episodes.push({
            id: epId,
            series_id: seriesId,
            season_id: seasonId,
            season_number: season.season_number,
            episode_number: ep.episode_number,
            title: ep.title,
            description: ep.description || '',
            duration_sec: ep.duration_sec || null,
            poster_url: ep.poster_url || '',
            stream_url: ep.stream_url || null,
            archive_id: ep.archive_id || null,
            download_url: ep.archive_id ? `https://archive.org/download/${ep.archive_id}/` : null,
            server_id: iaServer.id,
            intro_end_sec: ep.intro_end_sec || 0,
            credits_start_sec: ep.credits_start_sec || null,
            is_premium: s.is_premium ? 1 : 0,
            views: 0,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
          });
        }
      }
    }
    console.log(`Seeded ${store.series.length} free public-domain series with seasons & episodes.`);
  }

  saveDB(store);
  console.log('Database initialized successfully (JSON version - works on Windows).');
}

// API that the routes will use
const api = {
  getUserByEmail(email) {
    return store.users.find(u => u.email.toLowerCase() === String(email).toLowerCase()) || null;
  },
  getUserById(id) {
    return store.users.find(u => u.id === parseInt(id)) || null;
  },
  createUser({ username, email, password_hash }) {
    const user = {
      id: getNextId('users'), username, email: email.toLowerCase(), password_hash,
      role: 'user', membership: 'free', status: 'active',
      created_at: new Date().toISOString(), updated_at: new Date().toISOString()
    };
    store.users.push(user);
    saveDB(store);
    return user;
  },
  updateUser(id, updates) {
    const user = store.users.find(u => u.id === parseInt(id));
    if (!user) return null;
    Object.assign(user, updates, { updated_at: new Date().toISOString() });
    saveDB(store);
    return user;
  },
  deleteUser(id) {
    store.users = store.users.filter(u => u.id !== parseInt(id));
    saveDB(store);
  },
  getAllUsers() {
    return store.users.map(u => ({
      id: u.id, username: u.username, email: u.email, role: u.role,
      membership: u.membership, status: u.status, created_at: u.created_at
    }));
  },

  getAllMovies() {
    return store.movies.slice().sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  },
  getMovieById(id) {
    return store.movies.find(m => m.id === parseInt(id)) || null;
  },
  getMovieGenres(movieId) {
    return store.movie_genres
      .filter(mg => mg.movie_id === parseInt(movieId))
      .map(l => {
        const g = store.genres.find(x => x.id === l.genre_id);
        return g ? g.name : null;
      }).filter(Boolean);
  },
  createMovie(data) {
    const movie = {
      id: getNextId('movies'), title: data.title, year: data.year || null,
      description: data.description || null, poster_url: data.poster_url || null,
      backdrop_url: data.backdrop_url || null,
      is_premium: data.is_premium ? 1 : 0, is_featured: data.is_featured ? 1 : 0,
      server_id: data.server_id || null, stream_path: data.stream_path || null,
      stream_url: data.stream_url || null,
      download_url: data.download_url || null,
      source_url: data.source_url || null,
      views: 0,
      created_at: new Date().toISOString(), updated_at: new Date().toISOString()
    };
    store.movies.push(movie);
    if (data.genres && Array.isArray(data.genres)) {
      data.genres.forEach(gid => store.movie_genres.push({ movie_id: movie.id, genre_id: parseInt(gid) }));
    }
    saveDB(store);
    return movie;
  },
  updateMovie(id, data) {
    const movie = store.movies.find(m => m.id === parseInt(id));
    if (!movie) return null;
    movie.title = data.title;
    movie.year = data.year || null;
    movie.description = data.description || null;
    movie.poster_url = data.poster_url || movie.poster_url;
    if (data.backdrop_url !== undefined) movie.backdrop_url = data.backdrop_url;
    movie.is_premium = data.is_premium ? 1 : 0;
    movie.is_featured = data.is_featured ? 1 : 0;
    movie.server_id = data.server_id || null;
    movie.stream_path = data.stream_path || null;
    movie.stream_url = data.stream_url || null;
    if (data.download_url !== undefined) movie.download_url = data.download_url || null;
    if (data.source_url !== undefined) movie.source_url = data.source_url || null;
    movie.updated_at = new Date().toISOString();
    store.movie_genres = store.movie_genres.filter(mg => mg.movie_id !== movie.id);
    if (data.genres && Array.isArray(data.genres)) {
      data.genres.forEach(gid => store.movie_genres.push({ movie_id: movie.id, genre_id: parseInt(gid) }));
    }
    saveDB(store);
    return movie;
  },
  deleteMovie(id) {
    store.movies = store.movies.filter(m => m.id !== parseInt(id));
    store.movie_genres = store.movie_genres.filter(mg => mg.movie_id !== parseInt(id));
    saveDB(store);
  },
  incrementViews(id) {
    const movie = store.movies.find(m => m.id === parseInt(id));
    if (movie) { movie.views = (movie.views || 0) + 1; saveDB(store); }
  },

  getAllServers() {
    return store.servers.map(s => ({
      ...s,
      movie_count: store.movies.filter(m => m.server_id === s.id).length
    }));
  },
  getServerById(id) {
    return store.servers.find(s => s.id === parseInt(id)) || null;
  },
  createServer(data) {
    const server = {
      id: getNextId('servers'), name: data.name, base_url: data.base_url,
      type: data.type || 'mp4', notes: data.notes || null,
      is_active: data.is_active ? 1 : 0,
      created_at: new Date().toISOString(), updated_at: new Date().toISOString()
    };
    store.servers.push(server);
    saveDB(store);
    return server;
  },
  updateServer(id, data) {
    const server = store.servers.find(s => s.id === parseInt(id));
    if (!server) return null;
    Object.assign(server, {
      name: data.name, base_url: data.base_url, type: data.type || 'mp4',
      notes: data.notes || null, is_active: data.is_active ? 1 : 0,
      updated_at: new Date().toISOString()
    });
    saveDB(store);
    return server;
  },
  deleteServer(id) {
    store.movies.forEach(m => { if (m.server_id === parseInt(id)) m.server_id = null; });
    store.servers = store.servers.filter(s => s.id !== parseInt(id));
    saveDB(store);
  },

  getAllGenres() { return store.genres; },

  isInWatchlist(userId, movieId) {
    return store.watchlist.some(w => w.user_id === parseInt(userId) && w.movie_id === parseInt(movieId));
  },
  toggleWatchlist(userId, movieId) {
    const idx = store.watchlist.findIndex(w => w.user_id === parseInt(userId) && w.movie_id === parseInt(movieId));
    if (idx >= 0) {
      store.watchlist.splice(idx, 1);
      saveDB(store);
      return false;
    }
    store.watchlist.push({ user_id: parseInt(userId), movie_id: parseInt(movieId), added_at: new Date().toISOString() });
    saveDB(store);
    return true;
  },
  getWatchlist(userId) {
    return store.watchlist
      .filter(w => w.user_id === parseInt(userId))
      .map(w => {
        const m = store.movies.find(x => x.id === w.movie_id);
        return m ? { ...m, added_at: w.added_at } : null;
      }).filter(Boolean);
  },

  addHistory(userId, movieId, progress = 0) {
    store.watch_history.push({
      id: getNextId('watch_history'),
      user_id: parseInt(userId), movie_id: parseInt(movieId),
      progress, watched_at: new Date().toISOString()
    });
    saveDB(store);
  },
  getHistory(userId, limit = 20) {
    return store.watch_history
      .filter(h => h.user_id === parseInt(userId))
      .sort((a, b) => new Date(b.watched_at) - new Date(a.watched_at))
      .slice(0, limit)
      .map(h => {
        const m = store.movies.find(x => x.id === h.movie_id);
        return m ? { ...m, watched_at: h.watched_at, progress: h.progress } : null;
      }).filter(Boolean);
  },

  getSettings() { return { ...store.settings }; },
  updateSettings(updates) {
    Object.assign(store.settings, updates);
    saveDB(store);
  },

  logActivity(adminId, action, details, ip) {
    store.activity_logs.unshift({
      id: getNextId('activity_logs'), admin_id: adminId, action, details,
      ip_address: ip || null, created_at: new Date().toISOString()
    });
    if (store.activity_logs.length > 100) store.activity_logs = store.activity_logs.slice(0, 100);
    saveDB(store);
  },
  getRecentLogs(limit = 10) {
    return store.activity_logs.slice(0, limit).map(l => {
      const admin = store.users.find(u => u.id === l.admin_id);
      return { ...l, username: admin ? admin.username : null };
    });
  },

  getStats() {
    return {
      users: store.users.length,
      movies: store.movies.length,
      freeMovies: store.movies.filter(m => !m.is_premium).length,
      premiumMovies: store.movies.filter(m => m.is_premium).length,
      series: (store.series || []).length,
      episodes: (store.episodes || []).length,
      servers: store.servers.length,
      activeServers: store.servers.filter(s => s.is_active).length,
      premiumMembers: store.users.filter(u => u.membership === 'premium').length,
      suspended: store.users.filter(u => u.status === 'suspended').length
    };
  },

  // YouTube download tracking (per-user)
  createYoutubeDownload(data) {
    if (!store.youtube_downloads) store.youtube_downloads = [];
    if (!store.nextId.youtube_downloads) store.nextId.youtube_downloads = 1;
    const record = {
      id: getNextId('youtube_downloads'),
      user_id: parseInt(data.user_id),
      video_id: data.video_id,
      title: data.title || null,
      url: data.url,
      format: data.format || 'best',
      quality: data.quality || null,
      status: data.status || 'queued', // queued | downloading | completed | failed | expired
      progress: 0,
      filename: null,
      filesize: null,
      error: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      expires_at: data.expires_at || null
    };
    store.youtube_downloads.push(record);
    saveDB(store);
    return record;
  },
  updateYoutubeDownload(id, updates) {
    if (!store.youtube_downloads) return null;
    const rec = store.youtube_downloads.find(d => d.id === parseInt(id));
    if (!rec) return null;
    Object.assign(rec, updates, { updated_at: new Date().toISOString() });
    saveDB(store);
    return rec;
  },
  getYoutubeDownloadById(id) {
    if (!store.youtube_downloads) return null;
    return store.youtube_downloads.find(d => d.id === parseInt(id)) || null;
  },
  getYoutubeDownloadsByUser(userId, limit = 50) {
    if (!store.youtube_downloads) return [];
    return store.youtube_downloads
      .filter(d => d.user_id === parseInt(userId))
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
      .slice(0, limit);
  },
  countActiveYoutubeDownloads(userId) {
    if (!store.youtube_downloads) return 0;
    return store.youtube_downloads.filter(d =>
      d.user_id === parseInt(userId) &&
      (d.status === 'queued' || d.status === 'downloading')
    ).length;
  },
  cleanupExpiredYoutubeDownloads(maxAgeMs = 7 * 24 * 60 * 60 * 1000) {
    if (!store.youtube_downloads) return [];
    const now = Date.now();
    const removed = [];
    store.youtube_downloads = store.youtube_downloads.filter(d => {
      const age = now - new Date(d.created_at).getTime();
      const expired = (d.expires_at && new Date(d.expires_at).getTime() < now) ||
        (d.status === 'completed' && age > maxAgeMs) ||
        (d.status === 'failed' && age > 24 * 60 * 60 * 1000);
      if (expired) {
        removed.push(d);
        return false;
      }
      return true;
    });
    if (removed.length) saveDB(store);
    return removed;
  },

  // ── Series / Seasons / Episodes ─────────────────────────────────
  getAllSeries() {
    if (!store.series) return [];
    return store.series.slice().sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  },
  getSeriesById(id) {
    if (!store.series) return null;
    return store.series.find(s => s.id === parseInt(id)) || null;
  },
  createSeries(data) {
    if (!store.series) store.series = [];
    const series = {
      id: getNextId('series'),
      title: data.title,
      year: data.year || null,
      description: data.description || null,
      poster_url: data.poster_url || null,
      backdrop_url: data.backdrop_url || null,
      is_premium: data.is_premium ? 1 : 0,
      is_featured: data.is_featured ? 1 : 0,
      server_id: data.server_id || null,
      genres: Array.isArray(data.genres) ? data.genres : [],
      views: 0,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    store.series.push(series);
    saveDB(store);
    return series;
  },
  updateSeries(id, data) {
    const series = store.series.find(s => s.id === parseInt(id));
    if (!series) return null;
    series.title = data.title;
    series.year = data.year || null;
    series.description = data.description || null;
    if (data.poster_url !== undefined) series.poster_url = data.poster_url;
    if (data.backdrop_url !== undefined) series.backdrop_url = data.backdrop_url;
    series.is_premium = data.is_premium ? 1 : 0;
    series.is_featured = data.is_featured ? 1 : 0;
    series.server_id = data.server_id || null;
    if (data.genres) series.genres = Array.isArray(data.genres) ? data.genres : [];
    series.updated_at = new Date().toISOString();
    saveDB(store);
    return series;
  },
  deleteSeries(id) {
    const sid = parseInt(id);
    store.series = (store.series || []).filter(s => s.id !== sid);
    const seasonIds = (store.seasons || []).filter(s => s.series_id === sid).map(s => s.id);
    store.seasons = (store.seasons || []).filter(s => s.series_id !== sid);
    store.episodes = (store.episodes || []).filter(e => e.series_id !== sid);
    saveDB(store);
  },
  incrementSeriesViews(id) {
    const s = store.series.find(x => x.id === parseInt(id));
    if (s) { s.views = (s.views || 0) + 1; saveDB(store); }
  },

  getSeasonsBySeries(seriesId) {
    return (store.seasons || [])
      .filter(s => s.series_id === parseInt(seriesId))
      .sort((a, b) => a.season_number - b.season_number);
  },
  getSeasonById(id) {
    return (store.seasons || []).find(s => s.id === parseInt(id)) || null;
  },
  createSeason(data) {
    if (!store.seasons) store.seasons = [];
    const season = {
      id: getNextId('seasons'),
      series_id: parseInt(data.series_id),
      season_number: parseInt(data.season_number) || 1,
      title: data.title || `Season ${data.season_number || 1}`,
      poster_url: data.poster_url || null,
      created_at: new Date().toISOString()
    };
    store.seasons.push(season);
    saveDB(store);
    return season;
  },
  updateSeason(id, data) {
    const season = store.seasons.find(s => s.id === parseInt(id));
    if (!season) return null;
    if (data.season_number != null) season.season_number = parseInt(data.season_number);
    if (data.title != null) season.title = data.title;
    if (data.poster_url !== undefined) season.poster_url = data.poster_url;
    saveDB(store);
    return season;
  },
  deleteSeason(id) {
    const sid = parseInt(id);
    store.seasons = (store.seasons || []).filter(s => s.id !== sid);
    store.episodes = (store.episodes || []).filter(e => e.season_id !== sid);
    saveDB(store);
  },

  getEpisodesBySeries(seriesId) {
    return (store.episodes || [])
      .filter(e => e.series_id === parseInt(seriesId))
      .sort((a, b) => a.season_number - b.season_number || a.episode_number - b.episode_number);
  },
  getEpisodesBySeason(seasonId) {
    return (store.episodes || [])
      .filter(e => e.season_id === parseInt(seasonId))
      .sort((a, b) => a.episode_number - b.episode_number);
  },
  getEpisodeById(id) {
    return (store.episodes || []).find(e => e.id === parseInt(id)) || null;
  },
  createEpisode(data) {
    if (!store.episodes) store.episodes = [];
    const episode = {
      id: getNextId('episodes'),
      series_id: parseInt(data.series_id),
      season_id: parseInt(data.season_id),
      season_number: parseInt(data.season_number) || 1,
      episode_number: parseInt(data.episode_number) || 1,
      title: data.title,
      description: data.description || null,
      duration_sec: data.duration_sec ? parseInt(data.duration_sec) : null,
      poster_url: data.poster_url || null,
      stream_url: data.stream_url || null,
      archive_id: data.archive_id || null,
      download_url: data.download_url || null,
      server_id: data.server_id || null,
      intro_end_sec: data.intro_end_sec != null ? parseInt(data.intro_end_sec) : 0,
      credits_start_sec: data.credits_start_sec != null ? parseInt(data.credits_start_sec) : null,
      is_premium: data.is_premium ? 1 : 0,
      views: 0,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    store.episodes.push(episode);
    saveDB(store);
    return episode;
  },
  updateEpisode(id, data) {
    const ep = store.episodes.find(e => e.id === parseInt(id));
    if (!ep) return null;
    ['title', 'description', 'poster_url', 'stream_url', 'archive_id', 'download_url'].forEach(k => {
      if (data[k] !== undefined) ep[k] = data[k];
    });
    if (data.season_id != null) ep.season_id = parseInt(data.season_id);
    if (data.season_number != null) ep.season_number = parseInt(data.season_number);
    if (data.episode_number != null) ep.episode_number = parseInt(data.episode_number);
    if (data.duration_sec != null) ep.duration_sec = parseInt(data.duration_sec) || null;
    if (data.server_id != null) ep.server_id = parseInt(data.server_id) || null;
    if (data.intro_end_sec != null) ep.intro_end_sec = parseInt(data.intro_end_sec) || 0;
    if (data.credits_start_sec != null) ep.credits_start_sec = parseInt(data.credits_start_sec) || null;
    if (data.is_premium != null) ep.is_premium = data.is_premium ? 1 : 0;
    ep.updated_at = new Date().toISOString();
    saveDB(store);
    return ep;
  },
  deleteEpisode(id) {
    store.episodes = (store.episodes || []).filter(e => e.id !== parseInt(id));
    saveDB(store);
  },
  incrementEpisodeViews(id) {
    const ep = store.episodes.find(e => e.id === parseInt(id));
    if (ep) { ep.views = (ep.views || 0) + 1; saveDB(store); }
  },

  /** Next episode in series order after the given episode id */
  getNextEpisode(episodeId) {
    const ep = this.getEpisodeById(episodeId);
    if (!ep) return null;
    const all = this.getEpisodesBySeries(ep.series_id);
    const idx = all.findIndex(e => e.id === ep.id);
    if (idx < 0 || idx >= all.length - 1) return null;
    return all[idx + 1];
  },

  addEpisodeHistory(userId, episodeId, progress = 0) {
    if (!store.episode_history) store.episode_history = [];
    store.episode_history.push({
      id: getNextId('episode_history'),
      user_id: parseInt(userId),
      episode_id: parseInt(episodeId),
      progress,
      watched_at: new Date().toISOString()
    });
    if (store.episode_history.length > 5000) {
      store.episode_history = store.episode_history.slice(-3000);
    }
    saveDB(store);
  },
  getEpisodeProgress(userId, episodeId) {
    if (!store.episode_history || !userId) return 0;
    const rows = store.episode_history
      .filter(h => h.user_id === parseInt(userId) && h.episode_id === parseInt(episodeId))
      .sort((a, b) => new Date(b.watched_at) - new Date(a.watched_at));
    return rows[0] ? rows[0].progress : 0;
  }
};

module.exports = { db: api, initDatabase };
