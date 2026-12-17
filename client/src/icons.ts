// Pixel-art icon set, drawn as tiny crisp-edged SVGs and inlined as data URIs.

const svg = (body: string): string =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" shape-rendering="crispEdges">${body}</svg>`,
  )}`;

const INK = '#2b2d42';

export const icons = {
  logo: svg(
    `<rect x="6" y="1" width="4" height="4" fill="#ff2e88"/><rect x="3" y="5" width="10" height="8" fill="#ff2e88" stroke="${INK}" stroke-width="1"/><rect x="6" y="8" width="4" height="5" fill="#fdf6e3" stroke="${INK}"/>`,
  ),
  layers: svg(
    `<rect x="2" y="2" width="12" height="3" fill="#a06cd5" stroke="${INK}"/><rect x="3" y="6" width="12" height="3" fill="#7b2cbf" stroke="${INK}"/><rect x="4" y="10" width="12" height="3" fill="#5a189a" stroke="${INK}"/>`,
  ),
  locate: svg(
    `<rect x="7" y="1" width="2" height="14" fill="${INK}"/><rect x="1" y="7" width="14" height="2" fill="${INK}"/><rect x="5" y="5" width="6" height="6" fill="none" stroke="#ff2e88" stroke-width="1.5"/>`,
  ),
  search: svg(
    `<rect x="2" y="2" width="7" height="7" fill="none" stroke="${INK}" stroke-width="1.5"/><rect x="9" y="9" width="2" height="6" fill="${INK}" transform="rotate(-45 10 12)"/>`,
  ),
  close: svg(
    `<rect x="3" y="3" width="10" height="2" fill="${INK}" transform="rotate(45 8 8)"/><rect x="3" y="11" width="10" height="2" fill="${INK}" transform="rotate(-45 8 8)"/>`,
  ),
  building: svg(
    `<rect x="3" y="2" width="10" height="12" fill="#ef8354" stroke="${INK}"/><rect x="5" y="4" width="2" height="2" fill="#fdf6e3"/><rect x="9" y="4" width="2" height="2" fill="#fdf6e3"/><rect x="5" y="8" width="2" height="2" fill="#fdf6e3"/><rect x="9" y="8" width="2" height="2" fill="#fdf6e3"/><rect x="7" y="12" width="2" height="2" fill="${INK}"/>`,
  ),
  tree: svg(
    `<rect x="7" y="10" width="2" height="4" fill="#6b4226"/><rect x="4" y="5" width="8" height="6" fill="#2d6a4f"/><rect x="5" y="2" width="6" height="4" fill="#40916c"/>`,
  ),
  forest: svg(
    `<rect x="2" y="6" width="5" height="5" fill="#2d6a4f"/><rect x="9" y="3" width="6" height="8" fill="#40916c"/><rect x="3" y="11" width="2" height="3" fill="#6b4226"/><rect x="11" y="11" width="2" height="3" fill="#6b4226"/>`,
  ),
  road: svg(
    `<rect x="2" y="5" width="12" height="6" fill="#9aa7b8" stroke="${INK}"/><rect x="4" y="7" width="2" height="2" fill="#fdf6e3"/><rect x="9" y="7" width="2" height="2" fill="#fdf6e3"/>`,
  ),
  lamp: svg(
    `<rect x="7" y="5" width="2" height="9" fill="${INK}"/><rect x="5" y="1" width="6" height="4" fill="#f4d35e" stroke="#8a6d1a"/><rect x="6" y="14" width="4" height="1" fill="${INK}"/>`,
  ),
  bolt: svg(
    `<rect x="8" y="1" width="3" height="4" fill="#f4d35e"/><rect x="6" y="4" width="3" height="4" fill="#f4d35e"/><rect x="8" y="7" width="3" height="4" fill="#f4d35e"/><rect x="6" y="10" width="3" height="4" fill="#f4d35e"/><rect x="6" y="1" width="2" height="3" fill="#8a6d1a"/><rect x="9" y="13" width="2" height="2" fill="#8a6d1a"/>`,
  ),
  park: svg(
    `<rect x="2" y="3" width="12" height="10" fill="#8fd3ee" stroke="#4aa3c7" stroke-width="1"/><rect x="5" y="6" width="6" height="2" fill="#fdf6e3"/><rect x="7" y="9" width="2" height="2" fill="#4aa3c7"/>`,
  ),
  parking: svg(
    `<rect x="2" y="2" width="12" height="12" fill="#3d5a80" stroke="${INK}"/><rect x="4" y="3" width="2" height="10" fill="#fdf6e3"/><rect x="6" y="3" width="4" height="2" fill="#fdf6e3"/><rect x="6" y="6" width="4" height="2" fill="#fdf6e3"/><rect x="9" y="4" width="2" height="3" fill="#fdf6e3"/>`,
  ),
  fit: svg(
    `<rect x="2" y="2" width="4" height="2" fill="${INK}"/><rect x="2" y="2" width="2" height="4" fill="${INK}"/><rect x="10" y="2" width="4" height="2" fill="${INK}"/><rect x="12" y="2" width="2" height="4" fill="${INK}"/><rect x="2" y="12" width="4" height="2" fill="${INK}"/><rect x="2" y="10" width="2" height="4" fill="${INK}"/><rect x="10" y="12" width="4" height="2" fill="${INK}"/><rect x="12" y="10" width="2" height="4" fill="${INK}"/>`,
  ),
};

/** Pick a pixel icon for a layer name, e.g. "buildings" -> building icon. */
export function iconFor(layer: string): string {
  const n = layer.toLowerCase();
  if (n.includes('build')) return icons.building;
  if (n.includes('woodland') || n.includes('forest')) return icons.forest;
  if (n.includes('tree')) return icons.tree;
  if (n.includes('road')) return icons.road;
  if (n.includes('lamp') || n.includes('light')) return icons.lamp;
  if (n.includes('power') || n.includes('pole')) return icons.bolt;
  if (n.includes('park') || n.includes('recreation') || n.includes('play')) return icons.park;
  if (n.includes('parking')) return icons.parking;
  return icons.logo;
}
