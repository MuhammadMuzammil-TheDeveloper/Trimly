import { useEffect, useState } from 'react';
import salonService from '../services/salonService';
import useAuthStore from '../store/useAuthStore';
import { publicPhotos } from '../utils/salonMap';

// Salon lists carry no photos, so the few salons on screen read theirs from the detail endpoint.
// Answers are shared by every screen, each salon is asked once, and only a few at a time.
const KEEP = 10 * 60 * 1000;
const RETRY = 60 * 1000;
const AT_ONCE = 3;
const PER_SCREEN = 12;
const LIMIT = 200;

const saved = new Map();
const asking = new Set();
const screens = new Set();
const NONE = [];

const known = id => {
  const entry = saved.get(id);
  return entry && Date.now() < entry.until ? entry : null;
};

const save = (id, photos, time) => {
  saved.delete(id);
  saved.set(id, { photos, until: Date.now() + time });
  if (saved.size > LIMIT) saved.delete(saved.keys().next().value);
};

// Takes the next salon any screen still wants. Salons scrolled out of view are never asked for.
function askNext() {
  const token = useAuthStore.getState().token;
  if (!token) return;
  while (asking.size < AT_ONCE) {
    let next;
    for (const screen of screens) {
      next = screen.wanted.find(id => !asking.has(id) && !known(id));
      if (next) break;
    }
    if (!next) return;
    const id = next;
    asking.add(id);
    salonService.getSalonDetails(id, token)
      .then(detail => save(id, publicPhotos(detail), KEEP), () => save(id, saved.get(id)?.photos || [], RETRY))
      .then(() => {
        asking.delete(id);
        screens.forEach(screen => screen.show());
        askNext();
      });
  }
}

// A screen that already read the salon shares its photos.
export const rememberPhotos = (id, detail) => { if (id) save(String(id), publicPhotos(detail), KEEP); };

// ids in order of importance. Returns id => photo addresses ([] until known).
export default function useSalonPhotos(ids) {
  const [, setVersion] = useState(0);
  const key = [...new Set((ids || []).filter(Boolean).map(String))].slice(0, PER_SCREEN).join(',');
  useEffect(() => {
    const screen = { wanted: key ? key.split(',') : [], show: () => setVersion(value => value + 1) };
    screens.add(screen);
    askNext();
    return () => { screens.delete(screen); };
  }, [key]);
  return id => saved.get(String(id))?.photos || NONE;
}
