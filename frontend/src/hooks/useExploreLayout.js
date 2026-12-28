import { useCallback, useMemo, useState } from 'react';

const MARKER_HEIGHT = 60;

// One set of measurements drives both the sheet positions and camera padding.
export default function useExploreLayout(selected, stop) {
  const [size, setSize] = useState({ screen: 0, top: 130, heading: 76, preview: 190 });
  const measure = (name, ignore) => event => {
    const height = Math.round(event.nativeEvent.layout.height);
    // The keyboard shrinks the screen for a moment; the sheet must not jump with it.
    if (!height || ignore?.()) return;
    setSize(previous => (Math.abs(previous[name] - height) < 2 ? previous : { ...previous, [name]: height }));
  };

  const screenHeight = size.screen || 600;
  const sheetMax = Math.max(200, screenHeight - size.top - 8);
  // Leave a strip of map visible above the preview on short phones.
  const photoHeight = sheetMax < 390 ? 0 : Math.min(144, sheetMax - 310);
  const stops = useMemo(() => {
    const fit = height => Math.min(sheetMax, height);
    if (selected) return { collapsed: fit(size.heading), half: fit(size.heading + size.preview) };
    return { collapsed: fit(size.heading), half: fit(Math.round(screenHeight * 0.5)), full: sheetMax };
  }, [selected, size.heading, size.preview, screenHeight, sheetMax]);
  const currentStop = stops[stop] ? stop : 'half';

  // Space the search bar and the sheet take from the map, so nothing is centred behind them.
  const padding = useCallback((sheet) => {
    const bottom = sheet + 16;
    const top = Math.max(0, Math.min(size.top + MARKER_HEIGHT, screenHeight - bottom - 40));
    return { top, bottom, left: 60, right: 60 };
  }, [size.top, screenHeight]);

  return { measure, size, screenHeight, sheetMax, photoHeight, stops, currentStop, padding };
}
