import { readFileSync } from "node:fs";

function splitCsvLine(line) {
  const out = [];
  let cur = "";
  let q = false;
  for (const ch of line) {
    if (ch === '"') {
      q = !q;
      continue;
    }
    if (ch === "," && !q) {
      out.push(cur);
      cur = "";
      continue;
    }
    cur += ch;
  }
  out.push(cur);
  return out;
}

const text = readFileSync(
  new URL("../src/data/tml_alignment.csv", import.meta.url),
  "utf8",
);
const lines = text.split(/\r?\n/).filter((l) => l.length);
const hdr = splitCsvLine(lines[0]);
console.log("=== header ===");
hdr.forEach((h, i) => console.log(String(i).padStart(2), JSON.stringify(h)));

const iName = hdr.findIndex((h) => /alignment name/i.test(h));
const iType = hdr.findIndex((h) => /point type/i.test(h));
const iPref = hdr.findIndex((h) => /chainage prefix/i.test(h));
const iCh = hdr.findIndex((h) => /^chainage$/i.test(h.trim()));
const iN = hdr.findIndex((h) => /^northing$/i.test(h.trim()));
const iE = hdr.findIndex((h) => /^easting$/i.test(h.trim()));
const iSp = hdr.findIndex((h) => /sp[ir]+al length/i.test(h));
const iR = hdr.findIndex((h) => /^radius$/i.test(h.trim()));
const iTn1 = hdr.findIndex((h) => /tangent northing 1/i.test(h));
const iTe1 = hdr.findIndex((h) => /tangent easting 1/i.test(h));
const iTn2 = hdr.findIndex((h) => /tangent northing 2/i.test(h));
const iTe2 = hdr.findIndex((h) => /tangent easting 2/i.test(h));

console.log("\nindices", { iName, iType, iPref, iCh, iN, iE, iSp, iR, iTn1, iTe1, iTn2, iTe2 });

console.log("\n=== TML_Up around 135900..136250 ===");
for (let li = 1; li < lines.length; li++) {
  const c = splitCsvLine(lines[li]);
  if ((c[iName] || "").trim() !== "TML_Up") continue;
  const ch = Number(c[iCh]);
  if (!(ch >= 135850 && ch <= 136300)) continue;
  console.log({
    type: c[iType],
    pref: c[iPref],
    ch,
    N: c[iN],
    E: c[iE],
    Sp: c[iSp],
    R: c[iR],
    TN1: c[iTn1],
    TE1: c[iTe1],
    TN2: c[iTn2],
    TE2: c[iTe2],
  });
}

console.log("\n=== Any TML_Up rows WITH tangent data (sample) ===");
let n = 0;
for (let li = 1; li < lines.length; li++) {
  const c = splitCsvLine(lines[li]);
  if ((c[iName] || "").trim() !== "TML_Up") continue;
  if (!(c[iTn1] || "").trim() && !(c[iTn2] || "").trim()) continue;
  console.log({
    type: c[iType],
    pref: c[iPref],
    ch: c[iCh],
    N: c[iN],
    E: c[iE],
    Sp: c[iSp],
    R: c[iR],
    TN1: c[iTn1],
    TE1: c[iTe1],
    TN2: c[iTn2],
    TE2: c[iTe2],
  });
  if (++n >= 20) break;
}
