# remusa Shiru extensions

Personal [Shiru](https://github.com/RockinChaos/Shiru) extension repository.

## Install

Add this source in Shiru: **Settings -> Extensions -> Sources**

```
gh:remusa/shiru-extensions
```

Or add one extension directly:

```
gh:remusa/shiru-extensions/onepace
gh:remusa/shiru-extensions/nyaa
```

Raw manifest alternative:

```
https://raw.githubusercontent.com/remusa/shiru-extensions/master/index.json
```

## Extensions

### One Pace

Maps [One Pace](https://onepace.net) recut releases onto the One Piece anime episode numbers they cover.

AniList has no One Pace entry, and Shiru extensions cannot add catalog entries. Results therefore appear in the torrent picker under **One Piece** (AniList `21`), for the episode you are watching. One One Pace release can cover several One Piece episodes; the result title shows the covered range.

Data is rebuilt by `onepace/scripts/build-catalog.mjs` from:

- the One Pace episode Google Sheets (per-episode anime mapping and CRC32),
- the [onepace.net releases RSS](https://onepace.net/en/releases/rss.xml) (infohash, magnet, date),
- Nyaa search pages (seeders, size), joined by infohash.

The extension reads the generated `onepace/catalog.json` from GitHub raw. `onepace.net` and `nyaa.si` send no CORS headers, and Shiru only bypasses CORS on Android; GitHub raw is CORS-enabled everywhere.

Rebuild:

```
node onepace/scripts/build-catalog.mjs
```

Optional flags:

```
node onepace/scripts/build-catalog.mjs --no-nyaa
```

Cached HTTP responses live in `onepace/scripts/.cache/` and are gitignored. Delete it to force fresh fetches.

### Nyaa

Nyaa and Sukebei torrent search. Ported from [Spithskia/Shiru-Extensions](https://github.com/Spithskia/Shiru-Extensions).

## License

GPL-3.0. See `LICENSE`. The Nyaa source is derived from Spithskia's GPL-3.0 repository.
