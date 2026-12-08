// lib/radarr.ts
// Find films and send them to Radarr to download, through Home Assistant (see lib/arr.ts).

import { arrGet, arrPost, findReleases, pickProfile, posterOf, rootFolder } from './arr';

export interface MovieResult {
  tmdbId: number;
  title: string;
  year?: number;
  studio?: string;
  /** minutes */
  runtime?: number;
  certification?: string;
  overview?: string;
  poster?: string;
  /** Already in Radarr */
  inLibrary: boolean;
  /** Radarr's id for it, when it's already in Radarr */
  libraryId?: number;
  /** Radarr has the file */
  downloaded?: boolean;
  /** Radarr's own lookup record, sent back when adding */
  raw: any;
}

/** Search for films by name. Films already in Radarr say so, and whether they've downloaded. */
export async function searchMovies(term: string): Promise<MovieResult[]> {
  const [found, library] = await Promise.all([
    arrGet('radarr', `movie/lookup?term=${encodeURIComponent(term)}`),
    arrGet('radarr', 'movie').catch(() => []),
  ]);
  const byTmdb = new Map<number, any>((library || []).map((m: any) => [m.tmdbId, m]));
  return (Array.isArray(found) ? found : []).filter((m: any) => m.tmdbId).slice(0, 20).map((m: any) => {
    const mine = byTmdb.get(m.tmdbId);
    return {
      tmdbId: m.tmdbId,
      title: m.title,
      year: m.year || undefined,
      studio: m.studio || undefined,
      runtime: m.runtime || undefined,
      certification: m.certification || undefined,
      overview: m.overview || undefined,
      poster: posterOf(m),
      inLibrary: !!mine,
      libraryId: mine?.id,
      downloaded: !!mine?.hasFile,
      raw: m,
    };
  });
}

/** Add a film to Radarr. With `search` it starts looking straight away (Radarr picks); without,
 *  nothing downloads until a release is chosen (or Radarr is told to pick). Uses the HD-1080p profile (set up in
 *  Radarr as 1080p or 720p, no 4K, remuxes or disc copies, about 6 GB max for a 2-hour film). */
export async function addMovie(movie: MovieResult, search = true): Promise<{ id: number }> {
  const library = await arrGet('radarr', 'movie').catch(() => []);
  const [qualityProfileId, rootFolderPath] = await Promise.all([pickProfile('radarr', library, 'HD-1080p'), rootFolder('radarr')]);
  return arrPost('radarr', 'movie', {
    ...movie.raw,
    qualityProfileId,
    rootFolderPath,
    monitored: true,
    minimumAvailability: 'released',
    addOptions: { searchForMovie: search, monitor: 'movieOnly' },
  });
}

/** Everything the indexers have for this film. */
export const movieReleases = (movieId: number) => findReleases('radarr', `movieId=${movieId}`);

/** Let Radarr pick and download one, as it normally would. */
export const autoGetMovie = (movieId: number) => arrPost('radarr', 'command', { name: 'MoviesSearch', movieIds: [movieId] });
