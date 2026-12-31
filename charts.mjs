// Saves Apple Music's most-played albums to charts.json. Browsers can't read
// Apple's chart directly, so a daily GitHub Action runs this.
import { writeFileSync } from "node:fs";

const res = await fetch("https://rss.marketingtools.apple.com/api/v2/us/music/most-played/100/albums.json");
if (!res.ok) throw new Error(`Apple answered ${res.status}`);
const albums = (await res.json()).feed.results
  .filter((r) => !/ - Single$/.test(r.name))
  .map((r) => ({
    id: Number(r.id),
    artistId: Number(r.artistId),
    title: r.name,
    artist: r.artistName,
    year: (r.releaseDate || "").slice(0, 4),
    released: r.releaseDate || "",
    genre: r.genres.map((g) => g.name).find((n) => n !== "Music") || "",
    art: r.artworkUrl100,
  }));
if (albums.length < 20) throw new Error("Chart looks broken; keeping the old one");
writeFileSync("charts.json", JSON.stringify({ albums }) + "\n");
console.log(`Saved ${albums.length} albums`);
