// Progress storage: each exam track loads and saves its own progress document through the
// local helper, at /api/progress/<track>. A store only ever reads and writes its own track.

export class LoadError extends Error {}
export class ConflictError extends Error {}
export class SaveError extends Error {}

async function errorMessage(response) {
  try {
    return (await response.json()).error || response.statusText;
  } catch {
    return response.statusText;
  }
}

export function createStore(track) {
  const endpoint = `/api/progress/${track}`;
  let current = null;

  // Load progress at startup. Throws LoadError (message names the track) instead of starting fresh.
  async function load() {
    let response;
    try {
      response = await fetch(endpoint);
    } catch (err) {
      throw new LoadError(`Could not reach the helper to read ${track} progress: ${err.message}`);
    }
    if (!response.ok) {
      throw new LoadError(await errorMessage(response));
    }
    current = await response.json();
    return current;
  }

  async function putOnce(doc) {
    let response;
    try {
      response = await fetch(endpoint, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(doc),
      });
    } catch (err) {
      throw new SaveError(err.message);
    }
    if (response.status === 409) {
      throw new ConflictError(await errorMessage(response));
    }
    if (!response.ok) {
      throw new SaveError(await errorMessage(response));
    }
    return response.json();
  }

  // Save the whole document at its loaded revision. On success the stored copy (with the new
  // revision) becomes current. On a conflict, progress is reloaded and ConflictError is thrown.
  // If that reload fails, its LoadError is thrown instead. Any other failure is thrown as is;
  // the caller decides how to retry.
  async function save(doc = current) {
    try {
      current = await putOnce(doc);
      return current;
    } catch (err) {
      if (err instanceof ConflictError) await load();
      throw err;
    }
  }

  return { track, load, save, getProgress: () => current };
}
