// Keep the provider's sources, attribution, geometry, zoom rules and line widths.
// Symbol layers need fonts the current tile service doesn't provide.
export default function exploreMapStyle(style, palette) {
  if (!style) return null;
  const layers = style.layers.filter(layer => layer.type !== 'symbol');
  if (!palette) return { ...style, layers };
  return { ...style, layers: layers.map(layer => {
    const kind = layer.type;
    if (!['background', 'fill', 'line', 'fill-extrusion'].includes(kind)) return layer;
    const source = layer['source-layer'] || '';
    let color = palette.blocks;
    if (kind === 'background') color = palette.ground;
    else if (/water/.test(source)) color = palette.water;
    else if (/park|landcover/.test(source)) color = palette.park;
    else if (/building/.test(source)) color = palette.building;
    else if (kind === 'line') color = /casing|outline/i.test(layer.id) ? palette.casing : palette.road;
    const paint = { ...layer.paint, [kind + '-color']: color };
    delete paint[kind + '-pattern'];
    if (kind === 'fill' && paint['fill-outline-color']) paint['fill-outline-color'] = palette.casing;
    return { ...layer, paint };
  }) };
}
