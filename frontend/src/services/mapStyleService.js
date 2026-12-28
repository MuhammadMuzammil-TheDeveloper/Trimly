// Public map resources never use the authenticated Trimly HTTP client.
const STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';

export async function fetchMapStyle(signal) {
  const response = await fetch(STYLE_URL, { signal });
  if (!response.ok) throw new Error('Map style unavailable');
  const style = await response.json();
  if (!Array.isArray(style?.layers) || style.layers.some(layer => !layer?.type)) {
    throw new Error('Invalid map style');
  }
  return style;
}
