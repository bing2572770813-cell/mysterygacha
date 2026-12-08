const api = "https://commons.wikimedia.org/w/api.php";
const q = process.argv.slice(2);
const url = api + "?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=4&gsrsearch=" + encodeURIComponent(q.join(" ")) +
  "&prop=imageinfo&iiprop=url|extmetadata|size&iiurlwidth=480";
const r = await fetch(url, { headers: { "user-agent": "symbol-gacha/0.9 (research)" } });
console.log("status", r.status);
const j = await r.json();
const pages = j.query?.pages || {};
for (const p of Object.values(pages)) {
  const ii = p.imageinfo?.[0] || {};
  const md = ii.extmetadata || {};
  console.log("-", p.title, "|", ii.width + "x" + ii.height, "|", (md.LicenseShortName?.value || "?"), "|", ii.thumburl);
}
