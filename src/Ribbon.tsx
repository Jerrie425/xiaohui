import { memo, useId } from "react";

// Each pair of cubic splines defines the two edges of a folded strip.
// The interpolated hairlines are all vector paths, including on a Retina display.
type Curve = number[];
const ribbons: { a: Curve; b: Curve; colors: string[]; alpha: number }[] = [
  {
    a: [
      150, 158, 151, 196, 111, 302, 113, 450, 115, 469, 268, 603, 265, 732, 262,
      751, 95, 873, 110, 939, 118, 972, 154, 1080, 148,
    ],
    b: [
      150, 164, 150, 197, 174, 303, 173, 443, 172, 470, 297, 605, 284, 747, 271,
      758, 159, 873, 150, 938, 145, 982, 162, 1080, 148,
    ],
    colors: ["#63dfea", "#0a91ff", "#3235ea", "#8069ff", "#fc66af", "#ffb863"],
    alpha: 0.73,
  },
  {
    a: [
      152, 151, 151, 211, 202, 309, 202, 443, 202, 477, 45, 587, 42, 742, 38,
      768, 183, 882, 183, 950, 183, 983, 149, 1080, 150,
    ],
    b: [
      152, 162, 152, 210, 250, 318, 237, 452, 221, 484, 93, 598, 101, 712, 109,
      765, 211, 881, 201, 954, 194, 995, 149, 1080, 150,
    ],
    colors: ["#baf4fa", "#20b5fd", "#105aff", "#9150fb", "#fd4da6", "#fc975f"],
    alpha: 0.88,
  },
  {
    a: [
      151, 117, 144, 181, 125, 271, 132, 395, 141, 446, 251, 558, 244, 699, 235,
      723, 65, 836, 66, 950, 66, 965, 149, 1080, 147,
    ],
    b: [
      151, 119, 154, 178, 205, 286, 198, 381, 192, 438, 268, 559, 257, 702, 245,
      759, 111, 844, 110, 949, 109, 964, 146, 1080, 147,
    ],
    colors: ["#4cfcfb", "#3675fa", "#9985fd", "#8843eb", "#ff376d", "#ffbd3c"],
    alpha: 0.84,
  },
  {
    a: [
      150, 101, 150, 169, 106, 279, 114, 392, 122, 415, 206, 543, 208, 710, 211,
      716, 90, 828, 94, 951, 98, 950, 157, 1080, 149,
    ],
    b: [
      150, 129, 149, 188, 178, 282, 179, 385, 180, 439, 228, 543, 215, 709, 195,
      717, 184, 832, 180, 948, 175, 953, 150, 1080, 149,
    ],
    colors: ["#29daf3", "#60e2ff", "#14b7fc", "#f4c9ff", "#ff6887", "#ffe768"],
    alpha: 0.7,
  },
  {
    a: [
      149, 135, 150, 173, 48, 293, 49, 413, 50, 464, 259, 598, 258, 724, 257,
      775, 128, 873, 128, 955, 128, 982, 151, 1080, 151,
    ],
    b: [
      149, 134, 150, 170, 136, 284, 137, 406, 138, 469, 278, 598, 266, 721, 254,
      776, 177, 877, 175, 949, 173, 980, 150, 1080, 151,
    ],
    colors: ["#29e4de", "#56ccff", "#035af3", "#5c24e6", "#fc48b5", "#ffce6f"],
    alpha: 0.93,
  },
  {
    a: [
      151, 121, 154, 176, 181, 289, 180, 404, 179, 450, 19, 571, 17, 703, 15,
      721, 226, 858, 221, 961, 217, 959, 153, 1080, 149,
    ],
    b: [
      151, 106, 149, 202, 221, 285, 211, 432, 193, 461, 96, 580, 95, 706, 94,
      721, 246, 855, 229, 966, 216, 978, 152, 1080, 149,
    ],
    colors: ["#71f7f2", "#059dfa", "#2959fe", "#7532ff", "#ff3c88", "#ffb45a"],
    alpha: 0.94,
  },
];
function path(values: Curve, start = true) {
  return (start ? "M0 " + values[0] : "") + "C" + values.slice(1).join(" ");
}
function reverse(values: Curve) {
  const xy = [0, ...values];
  let result = "C";
  for (let i = xy.length - 4; i >= 0; i -= 2)
    result += xy[i] + " " + xy[i + 1] + " ";
  return result + "Z";
}

export const Ribbon = memo(function Ribbon({
  className = "",
}: {
  className?: string;
}) {
  const key = "silk" + useId().replace(/[^a-z0-9]/gi, "");
  return (
    <svg
      viewBox="0 0 1080 300"
      className={"sound-ribbon " + className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={key + "mask"}>
          {[
            [0, 0],
            [0.09, 0.48],
            [0.25, 1],
            [0.76, 1],
            [0.91, 0.55],
            [1, 0],
          ].map(([t, opacity]) => (
            <stop key={t} offset={t} stopColor="white" stopOpacity={opacity} />
          ))}
        </linearGradient>
        <mask id={key + "fade"}>
          <rect width="1080" height="300" fill={"url(#" + key + "mask)"} />
        </mask>
        {ribbons.map(({ colors }, i) => (
          <linearGradient id={key + i} key={i} x1="0" y1=".4" x2="1" y2=".6">
            {colors.map((c, n) => (
              <stop
                key={c + n}
                offset={n / (colors.length - 1)}
                stopColor={c}
              />
            ))}
          </linearGradient>
        ))}
      </defs>
      <g mask={"url(#" + key + "fade)"}>
        {ribbons.map(({ a, b, alpha }, i) => (
          <g key={i}>
            <path
              d={path(a) + reverse(b)}
              fill={"url(#" + key + i + ")"}
              opacity={alpha}
            />
            {Array.from({ length: 25 }, (_, n) => {
              const t = (1 - Math.cos((Math.PI * n) / 25)) / 2;
              const line = a.map(
                (v, k) => Math.round((v + (b[k] - v) * t) * 10) / 10,
              );
              return (
                <path
                  key={n}
                  d={path(line)}
                  fill="none"
                  stroke="white"
                  strokeWidth={n === 0 ? 1.45 : 0.7}
                  opacity={
                    n === 0
                      ? 0.83
                      : 0.08 + 0.42 * Math.pow(Math.sin(t * Math.PI), 3)
                  }
                />
              );
            })}
          </g>
        ))}
      </g>
    </svg>
  );
});
