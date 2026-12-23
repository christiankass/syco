/** Position du centre, puis des postes qui lui envoient leurs rapports. */
const hub = { x: 300, y: 270 };
const posts = [
  { x: 92, y: 96, r: 9, path: "M92 96Q210 130 300 270", signal: "[animation-delay:0s]" },
  { x: 286, y: 48, r: 6, path: "M286 48Q330 150 300 270", signal: "[animation-delay:2.1s]" },
  { x: 498, y: 104, r: 10, path: "M498 104Q380 140 300 270", signal: "[animation-delay:3.4s]" },
  { x: 556, y: 292, r: 7, path: "M556 292Q430 330 300 270", signal: "[animation-delay:1.2s]" },
  { x: 446, y: 470, r: 9, path: "M446 470Q340 400 300 270", signal: "[animation-delay:4.3s]" },
  { x: 216, y: 492, r: 7, path: "M216 492Q220 380 300 270", signal: "[animation-delay:2.8s]" },
  { x: 48, y: 344, r: 10, path: "M48 344Q160 350 300 270", signal: "[animation-delay:5.1s]" },
];
/** Liaisons entre postes voisins. */
const links = "M92 96L286 48L498 104L556 292L446 470L216 492L48 344Z";

/** Réseau de coordination : les postes envoient leurs signaux au centre. Décoratif. */
export function Network({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 600 540" fill="none" aria-hidden="true" className={className}>
      <path d={links} className="stroke-white/15" strokeWidth="1.500" strokeDasharray="3 9" strokeLinecap="round" />
      {posts.map(({ path }) => <path key={path} d={path} className="stroke-white/30" strokeWidth="1.500" />)}
      <circle cx={hub.x} cy={hub.y} r="40" className="wave stroke-white/60" strokeWidth="1.500" />
      <circle cx={hub.x} cy={hub.y} r="40" className="wave stroke-white/60 [animation-delay:2s]" strokeWidth="1.500" />
      {posts.map(({ path, signal }) => <path key={path} d={path} pathLength="100" className={`signal stroke-signal ${signal}`} strokeWidth="9" strokeLinecap="round" />)}
      {posts.map(({ x, y, r }) => <circle key={x} cx={x} cy={y} r={r} className="fill-brand-deep stroke-white" strokeWidth="2.500" />)}
      <circle cx={hub.x} cy={hub.y} r="40" className="fill-white" />
      <path transform="translate(268 238) scale(2)" d="M21 11.500c-1-1.800-2.800-2.700-5-2.700-2.900 0-5 1.400-5 3.600 0 4.900 10 2.400 10 7.200 0 2.200-2.100 3.600-5 3.600-2.300 0-4.200-.9-5.200-2.800" className="stroke-brand" strokeWidth="2.800" strokeLinecap="round" />
    </svg>
  );
}
